import { existsSync, readFileSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { findLedgerForRun } from './ledger.ts'
import type {
  OrchMessage,
  OrchSnapshot,
  ProviderKind,
  QuestionSummary,
  RunDetail,
  RunSummary,
  WorkerMember,
  WorkerPhase
} from './protocol'

export interface ReadSnapshotOptions {
  orcaDataDir?: string
  dbPath?: string
  focusedWorkspaceId?: string | null
  focusedWorkspaceName?: string | null
  selectionMode?: 'auto' | 'manual'
  selectedRunId?: string | null
  nowMs?: number
}

interface RawRunRow {
  id: string
  objective: string | null
  coordinator_orca_session_id: string | null
  legacy: number
  created_at: string
  updated_at: string
}

interface RawDispatchJoinRow {
  dispatch_id: string
  task_id: string
  task_title: string | null
  display_name: string | null
  spec: string | null
  task_status: string | null
  task_result: string | null
  assignee_handle: string | null
  assignee_orca_session_id: string | null
  ctx_status: string | null
  progress_note: string | null
  ctx_created_at: string | null
  ctx_completed_at: string | null
  wd_state: string | null
  wd_stage: string | null
  worktree_id: string | null
  agent_terminal_handle: string | null
  start_options: string | null
  last_error: string | null
  presence: string | null
}

interface RawMessageRow {
  id: string
  run_id: string
  from_handle: string | null
  to_handle: string | null
  subject: string | null
  body: string | null
  type: string | null
  thread_id: string | null
  reply_to: string | null
  read: number | null
  sequence: number | null
  created_at: string
}

interface RawQuestionRow {
  message_id: string
  dispatch_id: string | null
  asker_handle: string | null
  status: string | null
  answer_body: string | null
  created_at: string
  answered_at: string | null
}

/** Matches the spec preview length in ui/views.ts. */
export const SPEC_PREVIEW_CHARS = 1200

/** Orca rejects plugin request replies over 1 MiB; stay well under it. */
export const MAX_SNAPSHOT_BYTES = 900 * 1024

function clip(text: string | null, max: number): string | null {
  return text && text.length > max ? text.slice(0, max) + '…' : text
}

/**
 * Shrinks a snapshot in place until its JSON fits in maxBytes: first clips long
 * result/progress/error text and message bodies, then drops the oldest messages.
 * Returns the number of messages dropped.
 */
export function fitSnapshot(snap: OrchSnapshot, maxBytes = MAX_SNAPSHOT_BYTES): number {
  const size = () => Buffer.byteLength(JSON.stringify(snap), 'utf8')
  const run = snap.activeRun
  if (!run || size() <= maxBytes) return 0
  for (const w of run.workers) {
    w.resultSummary = clip(w.resultSummary, 600)
    w.progressNote = clip(w.progressNote, 300)
    w.lastError = clip(w.lastError, 600)
  }
  if (size() <= maxBytes) return 0
  for (const m of run.messages) m.body = clip(m.body, 2000) ?? ''
  let dropped = 0
  while (run.messages.length > 20 && size() > maxBytes) {
    const n = Math.max(1, Math.floor(run.messages.length / 10))
    run.messages.splice(0, n)
    dropped += n
  }
  return dropped
}

export function resolveOrcaDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (process.platform === 'win32') {
    const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(appData, 'orca')
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'orca')
  }
  const xdg = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  return path.join(xdg, 'orca')
}

function safeJsonParse(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // ignore malformed JSON
  }
  return null
}

function classifyProvider(agent: string | null | undefined): ProviderKind {
  const norm = (agent || '').trim().toLowerCase()
  if (norm === 'claude' || norm.startsWith('claude')) return 'claude'
  if (norm === 'antigravity' || norm === 'agy' || norm === 'gemini') return 'antigravity'
  return 'other'
}

function extractWorktreeName(worktreeId: string | null | undefined): string | null {
  if (!worktreeId) return null
  const sep = worktreeId.indexOf('::')
  const rawPath = sep >= 0 ? worktreeId.slice(sep + 2) : worktreeId
  const trimmed = rawPath.replace(/[\\/]+$/, '')
  if (!trimmed) return null
  const parts = trimmed.split(/[\\/]/)
  return parts[parts.length - 1] || trimmed
}

/** `<uuid>::C:/path` -> `C:/path`; plain paths are returned unchanged. */
function worktreePath(worktreeId: string | null | undefined): string | null {
  if (!worktreeId) return null
  const sep = worktreeId.indexOf('::')
  const raw = (sep >= 0 ? worktreeId.slice(sep + 2) : worktreeId).trim()
  return raw || null
}

/** Compute a match score between focused workspace and a run's workers:
 * 3 when a worker's normalised path equals the focused path
 * 2 when the repo ids (uuid part before '::') are equal
 * 1 when one path is an ancestor of the other
 * 0 otherwise
 */
function workspacesMatch(
  focusedWorkspaceId: string | null | undefined,
  worktreeIds: readonly (string | null | undefined)[]
): { matchScore: number; matchShare: number; projectName: string | null } {
  const normFocused = normalizeWorkspacePath(focusedWorkspaceId)

  let matchScore = 0
  let matchedWorkers = 0
  const workerPaths: string[] = []

  for (const wt of worktreeIds) {
    if (!wt) continue
    const normWorker = normalizeWorkspacePath(wt)
    if (!normWorker) continue
    workerPaths.push(wt)

    if (!normFocused || !focusedWorkspaceId) continue

    // Score 3: same id or same path
    if (wt === focusedWorkspaceId || normWorker === normFocused) {
      matchScore = Math.max(matchScore, 3)
      matchedWorkers++
      continue
    }

    // Score 2: same repo id (uuid before '::')
    const sep = focusedWorkspaceId.indexOf('::')
    const wtSep = wt.indexOf('::')
    if (sep >= 0 && wtSep >= 0) {
      const focusedRepoId = focusedWorkspaceId.slice(0, sep)
      const workerRepoId = wt.slice(0, wtSep)
      if (focusedRepoId === workerRepoId) {
        matchScore = Math.max(matchScore, 2)
        matchedWorkers++
        continue
      }
    }

    // Score 1: the worker ran inside the focused folder. (Not the reverse: a worker in the home
    // folder would otherwise match every project under it.)
    if (normWorker.startsWith(normFocused + '/')) {
      matchScore = Math.max(matchScore, 1)
    }
  }

  // Derive projectName from worker paths
  let projectName: string | null = null
  if (workerPaths.length > 0) {
    // Find most common project name: if path is under /orca/workspaces/<Project>/, use <Project>
    const projectCounts = new Map<string, number>()
    for (const wt of workerPaths) {
      const path = worktreePath(wt)
      if (!path) continue
      const normPath = normalizeWorkspacePath(wt)
      const match = normPath.match(/\/orca\/workspaces\/([^/]+)\//)
      if (match) {
        const proj = match[1]
        projectCounts.set(proj, (projectCounts.get(proj) || 0) + 1)
      } else {
        // Fallback to basename
        const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
        const base = parts[parts.length - 1]
        if (base) projectCounts.set(base, (projectCounts.get(base) || 0) + 1)
      }
    }
    // Sort by count desc, then by name for determinism
    const sorted = Array.from(projectCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    if (sorted.length > 0) projectName = sorted[0][0]
  }

  const matchShare = workerPaths.length ? matchedWorkers / workerPaths.length : 0
  return { matchScore, matchShare, projectName }
}

// orca-route.mjs records the model/effort it picked per dispatch. Free pools are launched
// without --model (the router switches their config), so Orca's own record has none.
type RouteChoice = { model: string | null; effort: string | null }
let routeCache: { file: string; mtimeMs: number; map: Map<string, RouteChoice> } | null = null

function routeLedgerChoices(env: NodeJS.ProcessEnv = process.env): Map<string, RouteChoice> {
  const dir = env.ORCA_ROUTE_STATE_DIR || path.join(os.homedir(), '.config', 'orca-route')
  const file = path.join(dir, 'ledger.json')
  try {
    const mtimeMs = statSync(file).mtimeMs
    if (routeCache && routeCache.file === file && routeCache.mtimeMs === mtimeMs) return routeCache.map
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { workers?: unknown }
    const map = new Map<string, RouteChoice>()
    if (Array.isArray(parsed.workers)) {
      for (const w of parsed.workers as Record<string, unknown>[]) {
        if (typeof w?.dispatchId !== 'string') continue
        map.set(w.dispatchId, {
          model: typeof w.model === 'string' && w.model ? w.model : null,
          effort: typeof w.effort === 'string' && w.effort ? w.effort : null
        })
      }
    }
    routeCache = { file, mtimeMs, map }
    return map
  } catch {
    return routeCache?.map ?? new Map()
  }
}

function parseStartOptions(raw: string | null): {
  agent: string
  model: string | null
  effort: string | null
  resolvedWorktreeId: string | null
} {
  const obj = safeJsonParse(raw)
  if (!obj) {
    return { agent: 'unknown', model: null, effort: null, resolvedWorktreeId: null }
  }
  const launch =
    obj.launch && typeof obj.launch === 'object'
      ? (obj.launch as Record<string, unknown>)
      : null
  const effective =
    launch?.effective && typeof launch.effective === 'object'
      ? (launch.effective as Record<string, unknown>)
      : null
  const requested =
    launch?.requested && typeof launch.requested === 'object'
      ? (launch.requested as Record<string, unknown>)
      : null
  const runtime =
    obj.runtime && typeof obj.runtime === 'object'
      ? (obj.runtime as Record<string, unknown>)
      : null

  const agent =
    (typeof effective?.agent === 'string' && effective.agent) ||
    (typeof requested?.agent === 'string' && requested.agent) ||
    (typeof obj.agent === 'string' && obj.agent) ||
    'unknown'

  const model =
    (typeof runtime?.model === 'string' && runtime.model) ||
    (typeof effective?.model === 'string' && effective.model) ||
    (typeof requested?.model === 'string' && requested.model) ||
    null

  const effort =
    (typeof runtime?.effort === 'string' && runtime.effort) ||
    (typeof effective?.effort === 'string' && effective.effort) ||
    (typeof requested?.effort === 'string' && requested.effort) ||
    null

  const resolvedWorktreeId =
    typeof obj.resolvedWorktreeId === 'string' ? obj.resolvedWorktreeId : null

  return { agent, model, effort, resolvedWorktreeId }
}

function extractResultSummary(raw: string | null): string | null {
  if (!raw) return null
  const parsed = safeJsonParse(raw)
  if (parsed) {
    const msg = parsed.message ?? parsed.summary ?? parsed.result
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg.trim()
    }
  }
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : null
}

function classifyWorkerPhase(row: RawDispatchJoinRow, hasOpenQuestion: boolean): WorkerPhase {
  const state = (row.wd_state || row.ctx_status || row.task_status || '').toLowerCase()
  const taskStatus = (row.task_status || '').toLowerCase()
  const presence = (row.presence || '').toLowerCase()

  if (state === 'failed' || taskStatus === 'failed' || row.last_error) return 'failed'
  if (state === 'succeeded' || state === 'completed' || taskStatus === 'completed') return 'succeeded'
  if (state === 'stopped' || state === 'abandoned' || state === 'cancelled') return 'stopped'
  if (state === 'blocked' || taskStatus === 'blocked') return 'blocked'
  if (hasOpenQuestion || presence === 'waiting') return 'waiting'
  if (state === 'ready' || state === 'dispatched' || state === 'running' || presence === 'working') {
    return 'working'
  }
  return 'idle'
}

function isWorkerActive(phase: WorkerPhase): boolean {
  return phase === 'working' || phase === 'waiting' || phase === 'blocked'
}

function normalizeWorkspacePath(idOrPath: string | null | undefined): string {
  if (!idOrPath) return ''
  const sep = idOrPath.indexOf('::')
  const raw = sep >= 0 ? idOrPath.slice(sep + 2) : idOrPath
  return raw.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

export function readOrchestrationSnapshot(options: ReadSnapshotOptions = {}): OrchSnapshot {
  const nowMs = options.nowMs ?? Date.now()
  const orcaDataDir = options.orcaDataDir ?? resolveOrcaDataDir()
  const dbPath = options.dbPath ?? path.join(orcaDataDir, 'orchestration.db')
  const selectionMode = options.selectionMode ?? 'auto'
  const focusedWorkspaceId = options.focusedWorkspaceId ?? null
  const focusedWorkspaceName = options.focusedWorkspaceName ?? null

  if (!existsSync(dbPath)) {
    return {
      generatedAtMs: nowMs,
      focusedWorkspaceId,
      focusedWorkspaceName,
      selectionMode,
      selectedRunId: null,
      activeRun: null,
      recentRuns: [],
      plan: null,
      dbError: null
    }
  }

  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })

    const rawRuns = db
      .prepare(
        `SELECT id, objective, coordinator_orca_session_id, legacy, created_at, updated_at
         FROM runs
         WHERE legacy = 0
         ORDER BY updated_at DESC, created_at DESC
         LIMIT 20`
      )
      .all() as unknown as RawRunRow[]

    const recentRuns: RunSummary[] = []
    const runWorktrees = new Map<string, string[]>()
    const shareByRun = new Map<string, number>()

    const dispatchCountStmt = db.prepare(
      `SELECT dc.id AS dispatch_id,
              dc.status AS ctx_status,
              t.status AS task_status,
              wd.state AS wd_state,
              wd.worktree_id AS worktree_id,
              wd.start_options AS start_options,
              wd.last_error AS last_error,
              wp.presence AS presence
       FROM dispatch_contexts dc
       LEFT JOIN tasks t ON t.id = dc.task_id
       LEFT JOIN worker_dispatches wd ON wd.dispatch_id = dc.id
       LEFT JOIN worker_presence wp ON wp.dispatch_id = dc.id
       WHERE dc.run_id = ?`
    )
    const msgCountStmt = db.prepare(`SELECT COUNT(*) AS cnt FROM messages WHERE run_id = ?`)
    const openQStmt = db.prepare(
      `SELECT dispatch_id FROM question_threads WHERE run_id = ? AND status = 'open'`
    )

    for (const r of rawRuns) {
      const dispatches = dispatchCountStmt.all(r.id) as unknown as RawDispatchJoinRow[]
      const openQs = openQStmt.all(r.id) as unknown as { dispatch_id: string | null }[]
      const openQSet = new Set(openQs.map((q) => q.dispatch_id).filter(Boolean))
      const msgRow = msgCountStmt.get(r.id) as unknown as { cnt: number } | undefined

      let activeWorkers = 0
      const wts: string[] = []
      for (const d of dispatches) {
        const opts = parseStartOptions(d.start_options)
        const wt = d.worktree_id || opts.resolvedWorktreeId
        if (wt) wts.push(wt)
        const phase = classifyWorkerPhase(d, openQSet.has(d.dispatch_id))
        if (isWorkerActive(phase)) activeWorkers++
      }
      runWorktrees.set(r.id, wts)

      const { matchScore, matchShare, projectName } = workspacesMatch(focusedWorkspaceId, wts)
      shareByRun.set(r.id, matchShare)
      recentRuns.push({
        runId: r.id,
        objective: r.objective || r.id,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        activeWorkers,
        totalWorkers: dispatches.length,
        messageCount: msgRow?.cnt ?? 0,
        openQuestions: openQs.length,
        matchScore,
        projectName
      })
    }

    let chosenRunId: string | null = null
    if (selectionMode === 'manual' && options.selectedRunId) {
      if (recentRuns.some((r) => r.runId === options.selectedRunId)) {
        chosenRunId = options.selectedRunId
      }
    }
    if (!chosenRunId && recentRuns.length > 0) {
      // Priority: highest matchScore → activeWorkers > 0 → newest updated_at
      const best = recentRuns.reduce((best, candidate) => {
        if (!best) return candidate
        if (candidate.matchScore > best.matchScore) return candidate
        if (candidate.matchScore < best.matchScore) return best
        // Same tier: prefer the run whose workers mostly belong to this project (a run with one
        // stray worker here should not beat the project's own run).
        const cs = shareByRun.get(candidate.runId) ?? 0
        const bs = shareByRun.get(best.runId) ?? 0
        if (best.matchScore > 0 && Math.abs(cs - bs) >= 0.5) return cs > bs ? candidate : best
        if (candidate.activeWorkers > 0 && best.activeWorkers === 0) return candidate
        if (candidate.activeWorkers === 0 && best.activeWorkers > 0) return best
        return candidate.updatedAt > best.updatedAt ? candidate : best
      }, null as RunSummary | null)
      if (best) chosenRunId = best.runId
    }

    let activeRun: RunDetail | null = null
    if (chosenRunId) {
      const runRow = rawRuns.find((r) => r.id === chosenRunId)
      if (runRow) {
        const rawQuestions = db
          .prepare(
            `SELECT message_id, dispatch_id, asker_handle, status, answer_body, created_at, answered_at
             FROM question_threads
             WHERE run_id = ?
             ORDER BY created_at DESC`
          )
          .all(chosenRunId) as unknown as RawQuestionRow[]

        const questionStatusByMsgId = new Map<string, 'open' | 'answered'>()
        const openQDispatchIds = new Set<string>()
        for (const q of rawQuestions) {
          const st: 'open' | 'answered' = q.status === 'answered' ? 'answered' : 'open'
          questionStatusByMsgId.set(q.message_id, st)
          if (st === 'open' && q.dispatch_id) openQDispatchIds.add(q.dispatch_id)
        }

        const rawDispatches = db
          .prepare(
            `SELECT dc.id AS dispatch_id,
                    dc.task_id AS task_id,
                    t.task_title AS task_title,
                    t.display_name AS display_name,
                    t.spec AS spec,
                    t.status AS task_status,
                    t.result AS task_result,
                    dc.assignee_handle AS assignee_handle,
                    dc.assignee_orca_session_id AS assignee_orca_session_id,
                    dc.status AS ctx_status,
                    dc.progress_note AS progress_note,
                    dc.created_at AS ctx_created_at,
                    dc.completed_at AS ctx_completed_at,
                    wd.state AS wd_state,
                    wd.stage AS wd_stage,
                    wd.worktree_id AS worktree_id,
                    wd.agent_terminal_handle AS agent_terminal_handle,
                    wd.start_options AS start_options,
                    wd.last_error AS last_error,
                    wp.presence AS presence
             FROM dispatch_contexts dc
             LEFT JOIN tasks t ON t.id = dc.task_id
             LEFT JOIN worker_dispatches wd ON wd.dispatch_id = dc.id
             LEFT JOIN worker_presence wp ON wp.dispatch_id = dc.id
             WHERE dc.run_id = ?
             ORDER BY dc.created_at DESC`
          )
          .all(chosenRunId) as unknown as RawDispatchJoinRow[]

        const handleMap = new Map<
          string,
          { key: string; label: string; provider: ProviderKind; model: string | null }
        >()

        const coordInfo = {
          key: 'coordinator',
          label: 'Coordinator',
          provider: 'coordinator' as ProviderKind,
          model: 'Claude'
        }
        handleMap.set(`run:${runRow.id}`, coordInfo)
        if (runRow.coordinator_orca_session_id) {
          handleMap.set(`orca_session_id:${runRow.coordinator_orca_session_id}`, coordInfo)
          handleMap.set(`session:${runRow.coordinator_orca_session_id}`, coordInfo)
        }

        const routed = routeLedgerChoices()
        const workers: WorkerMember[] = rawDispatches.map((d) => {
          const opts = parseStartOptions(d.start_options)
          const choice = routed.get(d.dispatch_id)
          if (choice) {
            opts.model = opts.model || choice.model
            opts.effort = opts.effort || choice.effort
          }
          const provider = classifyProvider(opts.agent)
          const title = (d.display_name || d.task_title || d.dispatch_id).trim()
          const wtId = d.worktree_id || opts.resolvedWorktreeId
          const phase = classifyWorkerPhase(d, openQDispatchIds.has(d.dispatch_id))

          const info = { key: d.dispatch_id, label: title, provider, model: opts.model }
          handleMap.set(d.dispatch_id, info)
          handleMap.set(`dispatch:${d.dispatch_id}`, info)
          if (d.assignee_handle) handleMap.set(d.assignee_handle, info)
          if (d.agent_terminal_handle) handleMap.set(d.agent_terminal_handle, info)
          if (d.assignee_orca_session_id) {
            handleMap.set(`orca_session_id:${d.assignee_orca_session_id}`, info)
            handleMap.set(`session:${d.assignee_orca_session_id}`, info)
          }

          return {
            dispatchId: d.dispatch_id,
            taskId: d.task_id,
            title,
            agent: opts.agent,
            provider,
            model: opts.model,
            effort: opts.effort,
            phase,
            rawState: d.wd_state || d.ctx_status || d.task_status || 'unknown',
            stage: d.wd_stage,
            presence: d.presence,
            worktreeName: extractWorktreeName(wtId),
            worktreeId: wtId,
            progressNote: d.progress_note,
            // The panel shows at most SPEC_PREVIEW_CHARS; full specs pushed big runs past Orca's 1 MiB reply cap.
            spec: (d.spec || '').slice(0, SPEC_PREVIEW_CHARS),
            resultSummary: extractResultSummary(d.task_result),
            lastError: d.last_error,
            createdAt: d.ctx_created_at || runRow.created_at,
            completedAt: d.ctx_completed_at
          }
        })

        const resolveParticipant = (
          handle: string | null
        ): { key: string; label: string; provider: ProviderKind; model: string | null } => {
          if (!handle) return { key: 'unknown', label: 'Unknown', provider: 'other', model: null }
          const direct = handleMap.get(handle)
          if (direct) return direct
          if (handle.startsWith('run:')) return coordInfo
          if (handle.startsWith('orca_session_id:')) return coordInfo
          const short = handle.replace(/^dispatch:/, '').slice(0, 14)
          return { key: `unknown:${short}`, label: short, provider: 'other', model: null }
        }

        const rawMessages = db
          .prepare(
            // Newest 300, returned oldest first.
            `SELECT * FROM (
               SELECT id, run_id, from_handle, to_handle, subject, body, type, thread_id, reply_to, read, sequence, created_at,
                      rowid AS rid
               FROM messages
               WHERE run_id = ?
               ORDER BY COALESCE(sequence, 0) DESC, created_at DESC, rowid DESC
               LIMIT 300
             )
             ORDER BY COALESCE(sequence, 0) ASC, created_at ASC, rid ASC`
          )
          .all(chosenRunId) as unknown as RawMessageRow[]

        const msgBodyById = new Map<string, string>()
        const messages: OrchMessage[] = rawMessages.map((m, idx) => {
          const from = resolveParticipant(m.from_handle)
          const to = resolveParticipant(m.to_handle)
          const body = m.body || ''
          msgBodyById.set(m.id, body)
          return {
            id: m.id,
            seq: m.sequence ?? idx + 1,
            runId: m.run_id,
            type: m.type || 'message',
            subject: m.subject || null,
            body,
            fromHandle: m.from_handle || '',
            toHandle: m.to_handle || '',
            fromKey: from.key,
            toKey: to.key,
            fromLabel: from.label,
            toLabel: to.label,
            fromProvider: from.provider,
            toProvider: to.provider,
            fromModel: from.model,
            toModel: to.model,
            replyTo: m.reply_to || null,
            threadId: m.thread_id || null,
            questionStatus: questionStatusByMsgId.get(m.id) ?? null,
            createdAt: m.created_at,
            read: Boolean(m.read)
          }
        })

        const questions: QuestionSummary[] = rawQuestions.map((q) => {
          const asker = resolveParticipant(q.dispatch_id || q.asker_handle)
          const qBody = msgBodyById.get(q.message_id) || ''
          return {
            messageId: q.message_id,
            dispatchId: q.dispatch_id,
            askerLabel: asker.label,
            askerProvider: asker.provider,
            status: q.status === 'answered' ? 'answered' : 'open',
            questionPreview: qBody.length > 220 ? qBody.slice(0, 220) + '…' : qBody,
            answerPreview: q.answer_body
              ? q.answer_body.length > 220
                ? q.answer_body.slice(0, 220) + '…'
                : q.answer_body
              : null,
            createdAt: q.created_at,
            answeredAt: q.answered_at
          }
        })

        activeRun = {
          runId: runRow.id,
          objective: runRow.objective || runRow.id,
          coordinatorSessionId: runRow.coordinator_orca_session_id,
          createdAt: runRow.created_at,
          updatedAt: runRow.updated_at,
          workers,
          messages,
          questions
        }
      }
    }

    // The ledger lives in a workspace (.swarm/<plan>/progress.md); look in every
    // workspace this run touched, plus the focused one when it is a real path.
    let plan: OrchSnapshot['plan'] = null
    if (activeRun) {
      const searchDirs: string[] = []
      for (const worker of activeRun.workers) {
        const dir = worktreePath(worker.worktreeId)
        if (dir) searchDirs.push(dir)
      }
      const focusedDir = normalizeWorkspacePath(focusedWorkspaceId)
      if (focusedDir) searchDirs.push(focusedDir)
      plan = findLedgerForRun(searchDirs, activeRun.runId)
    }

    return {
      generatedAtMs: nowMs,
      focusedWorkspaceId,
      focusedWorkspaceName,
      selectionMode,
      selectedRunId: chosenRunId,
      activeRun,
      recentRuns,
      plan,
      dbError: null
    }
  } catch (err) {
    return {
      generatedAtMs: nowMs,
      focusedWorkspaceId,
      focusedWorkspaceName,
      selectionMode,
      selectedRunId: null,
      activeRun: null,
      recentRuns: [],
      plan: null,
      dbError: err instanceof Error ? err.message : String(err)
    }
  } finally {
    if (db) {
      try {
        db.close()
      } catch {
        // ignore close error
      }
    }
  }
}
