import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Disposable, JsonValue, OrcaWorkerApi } from 'orca/worker'
import { fitSnapshot, readOrchestrationSnapshot, resolveOrcaDataDir } from './db'
import type { OrchSnapshot } from './protocol'

const PLUGIN_KEY = 'local.swarm-board'
const RUN_NAMES_STORAGE_KEY = 'runNames'
const DEFAULT_POLL_MS = 2000
const MIN_POLL_MS = 1000
const MAX_POLL_MS = 15000
const WATCH_DEBOUNCE_MS = 200

interface PluginSettings {
  pollIntervalMs: number
  hideStatusBarWhenInactive: boolean
}

interface WorkerState {
  orca: OrcaWorkerApi
  disposed: boolean
  disposables: Disposable[]
  watcher: FSWatcher | null
  pollTimer: ReturnType<typeof setInterval> | null
  debounceTimer: ReturnType<typeof setTimeout> | null
  settings: PluginSettings
  focusedWorkspaceId: string | null
  focusedWorkspaceName: string | null
  selectionMode: 'auto' | 'manual'
  selectedRunId: string | null
  runNames: Record<string, string>
  lastFingerprint: string
  lastStatusSig: string
  lastSnapshot: OrchSnapshot | null
}

let activeState: WorkerState | null = null

function parseSettings(raw: Record<string, JsonValue> | undefined): PluginSettings {
  const rawPoll = typeof raw?.pollIntervalMs === 'number' ? raw.pollIntervalMs : DEFAULT_POLL_MS
  const pollIntervalMs = Math.max(MIN_POLL_MS, Math.min(MAX_POLL_MS, Math.round(rawPoll)))
  const hideStatusBarWhenInactive =
    typeof raw?.hideStatusBarWhenInactive === 'boolean' ? raw.hideStatusBarWhenInactive : false
  return { pollIntervalMs, hideStatusBarWhenInactive }
}

function fingerprintSnapshot(snap: OrchSnapshot): string {
  return JSON.stringify({
    focusedWorkspaceId: snap.focusedWorkspaceId,
    selectionMode: snap.selectionMode,
    selectedRunId: snap.selectedRunId,
    activeRun: snap.activeRun,
    recentRuns: snap.recentRuns,
    dbError: snap.dbError
  })
}

// Orca reports the focused workspace as `identity:wt2:local:<instance>`, while orchestration rows
// store worktrees as `<repoId>::<path>`. Map one to the other through `orca worktree list --json`.
const identityToWorktreeId = new Map<string, string>()
let worktreeListLoadedAt = 0

function orcaCli(): string {
  const env = process.env.ORCA_CLI_COMMAND?.trim()
  if (env) return env
  // Plugin workers may not inherit ORCA_CLI_COMMAND; Orca ships its CLI next to the app.
  const local = process.env.LOCALAPPDATA
  if (local) {
    const bundled = path.join(local, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
    if (existsSync(bundled)) return bundled
  }
  return 'orca'
}

function loadWorktreeList(): Promise<void> {
  const cli = orcaCli()
  return new Promise((resolve) => {
    execFile(cli, ['worktree', 'list', '--json'], { timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      worktreeListLoadedAt = Date.now()
      if (err) {
        console.log(`[swarm] worktree list failed via ${cli}: ${err.message}`)
        return resolve()
      }
      try {
        const parsed = JSON.parse(String(stdout)) as {
          result?: { worktrees?: unknown[] }
          worktrees?: unknown[]
        }
        const list = (parsed.result?.worktrees ?? parsed.worktrees ?? []) as Array<{
          id?: string
          instanceId?: string
          identity?: { key?: string; instanceId?: string }
        }>
        for (const w of list) {
          if (!w.id) continue
          if (w.identity?.key) identityToWorktreeId.set(w.identity.key, w.id)
          const inst = w.identity?.instanceId || w.instanceId
          if (inst) identityToWorktreeId.set(`wt2:local:${inst}`, w.id)
        }
      } catch (e) {
        console.log(`[swarm] worktree list unparseable: ${(e as Error).message}`)
      }
      console.log(`[swarm] worktree map: ${identityToWorktreeId.size} keys`)
      resolve()
    })
  })
}

/** Turn whatever Orca reports into the `<repoId>::<path>` form the orchestration DB uses. */
export async function resolveWorkspaceId(raw: string | null | undefined): Promise<string | null> {
  if (!raw) return null
  if (raw.includes('::')) return raw
  const key = raw.startsWith('identity:') ? raw.slice('identity:'.length) : raw
  let hit = identityToWorktreeId.get(key)
  // Unknown key (new worktree, first call): reload the list, at most every 5 s.
  if (!hit && Date.now() - worktreeListLoadedAt > 5000) {
    await loadWorktreeList()
    hit = identityToWorktreeId.get(key)
  }
  return hit ?? raw
}

async function readWorkspaceContext(st: WorkerState): Promise<void> {
  try {
    const ctx = await st.orca.host.call('workspace.readContext')
    st.focusedWorkspaceId = await resolveWorkspaceId(ctx?.workspaceId)
    st.focusedWorkspaceName = ctx?.displayName ?? null
  } catch {
    // ignore if unavailable
  }
}

async function updateStatusBar(st: WorkerState, snap: OrchSnapshot): Promise<void> {
  const run = snap.activeRun
  const activeCount = run
    ? run.workers.filter((w) => w.phase === 'working' || w.phase === 'waiting' || w.phase === 'blocked').length
    : 0
  const openQuestions = run ? run.questions.filter((q) => q.status === 'open').length : 0
  const msgCount = run ? run.messages.length : 0

  const visible = !(st.settings.hideStatusBarWhenInactive && activeCount === 0 && msgCount === 0)
  let text = 'Orca Swarm'
  let tone: 'neutral' | 'accent' | 'warning' = 'neutral'
  if (openQuestions > 0) {
    text = `Swarm: ${openQuestions} waiting · ${msgCount} msgs`
    tone = 'warning'
  } else if (activeCount > 0) {
    text = `Swarm: ${activeCount} active · ${msgCount} msgs`
    tone = 'accent'
  } else if (msgCount > 0) {
    text = `Swarm: ${msgCount} msgs`
  }

  const sig = `${visible}|${text}|${tone}`
  if (sig === st.lastStatusSig) return
  st.lastStatusSig = sig

  try {
    await st.orca.host.call('statusBar.update', {
      id: 'orch-swarm-status',
      text,
      tone,
      visible,
      tooltip: run ? `${run.customName || run.objective} (${activeCount} active, ${msgCount} messages)` : 'Open Orca Swarm Panel'
    })
  } catch {
    // ignore if host doesn't support status bar
  }
}

async function refreshState(
  st: WorkerState,
  opts: { broadcast: boolean; forceBroadcast?: boolean }
): Promise<OrchSnapshot> {
  const snap = readOrchestrationSnapshot({
    focusedWorkspaceId: st.focusedWorkspaceId,
    focusedWorkspaceName: st.focusedWorkspaceName,
    selectionMode: st.selectionMode,
    selectedRunId: st.selectedRunId
  })

  if (snap.activeRun) {
    snap.activeRun.customName = st.runNames[snap.activeRun.runId] ?? null
  }
  for (const r of snap.recentRuns) {
    r.customName = st.runNames[r.runId] ?? null
  }

  fitSnapshot(snap)
  st.lastSnapshot = snap
  await updateStatusBar(st, snap)

  const fp = fingerprintSnapshot(snap)
  const changed = fp !== st.lastFingerprint
  st.lastFingerprint = fp

  if (opts.broadcast && (changed || opts.forceBroadcast)) {
    try {
      // Orca drops panel posts over 256 KiB; big runs get a ping and the panel pulls via orch.getState.
      const bytes = Buffer.byteLength(JSON.stringify(snap), 'utf8')
      if (bytes < 240 * 1024) st.orca.panels.post('orch.updated', snap)
      else st.orca.panels.post('orch.changed', { generatedAtMs: snap.generatedAtMs })
    } catch {
      // no panel open
    }
  }
  return snap
}

function scheduleDebouncedRefresh(st: WorkerState): void {
  if (st.disposed) return
  if (st.debounceTimer) clearTimeout(st.debounceTimer)
  st.debounceTimer = setTimeout(() => {
    st.debounceTimer = null
    if (!st.disposed) {
      void refreshState(st, { broadcast: true })
    }
  }, WATCH_DEBOUNCE_MS)
}

function startWatcher(st: WorkerState): void {
  const dir = resolveOrcaDataDir()
  if (!existsSync(dir)) return
  try {
    st.watcher = watch(dir, { persistent: false }, (_eventType, filename) => {
      if (!filename) return
      const name = String(filename).toLowerCase()
      if (name.startsWith('orchestration.db')) {
        scheduleDebouncedRefresh(st)
      }
    })
    st.watcher.on('error', () => {
      // fallback polling continues
    })
  } catch {
    st.watcher = null
  }
}

function restartPollTimer(st: WorkerState): void {
  if (st.pollTimer) {
    clearInterval(st.pollTimer)
    st.pollTimer = null
  }
  st.pollTimer = setInterval(() => {
    if (!st.disposed) {
      void refreshState(st, { broadcast: true })
    }
  }, st.settings.pollIntervalMs)
}

function openPanelViaCli(): Promise<string> {
  const cli = process.env.ORCA_CLI_COMMAND?.trim() || 'orca'
  return new Promise((resolve) => {
    execFile(cli, ['plugin', 'open', PLUGIN_KEY, '--panel', 'board'], { timeout: 5000 }, (err) => {
      resolve(err ? 'Could not open panel via CLI' : 'Opened Orca Swarm panel')
    })
  })
}

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  if (activeState) deactivate()

  const st: WorkerState = {
    orca,
    disposed: false,
    disposables: [],
    watcher: null,
    pollTimer: null,
    debounceTimer: null,
    settings: parseSettings(undefined),
    focusedWorkspaceId: null,
    focusedWorkspaceName: null,
    selectionMode: 'auto',
    selectedRunId: null,
    runNames: {},
    lastFingerprint: '',
    lastStatusSig: '',
    lastSnapshot: null
  }
  activeState = st

  try {
    const res = await orca.host.call('settings.get')
    st.settings = parseSettings(res.settings)
  } catch {
    // use defaults
  }

  try {
    const stored = await orca.host.call('storage.get', { key: RUN_NAMES_STORAGE_KEY })
    if (stored.value && typeof stored.value === 'object' && !Array.isArray(stored.value)) {
      const map: Record<string, string> = {}
      for (const [k, v] of Object.entries(stored.value)) {
        if (typeof v === 'string' && v.trim()) map[k] = v.trim()
      }
      st.runNames = map
    }
  } catch {
    // ignore storage read error
  }

  await readWorkspaceContext(st)
  if (st.disposed) return

  st.disposables.push(
    orca.panels.handle('orch.getState', async (input) => {
      if (input && typeof input === 'object' && 'selectedRunId' in input) {
        if (typeof input.selectedRunId === 'string' && input.selectedRunId.trim()) {
          st.selectionMode = 'manual'
          st.selectedRunId = input.selectedRunId.trim()
        } else if (input.selectedRunId === null) {
          st.selectionMode = 'auto'
          st.selectedRunId = null
        }
      }
      return refreshState(st, { broadcast: false })
    })
  )

  st.disposables.push(
    orca.panels.handle('orch.selectRun', async (input) => {
      if (typeof input?.runId === 'string' && input.runId.trim()) {
        st.selectionMode = 'manual'
        st.selectedRunId = input.runId.trim()
      } else {
        st.selectionMode = 'auto'
        st.selectedRunId = null
      }
      return refreshState(st, { broadcast: true, forceBroadcast: true })
    })
  )

  st.disposables.push(
    orca.panels.handle('orch.refresh', async () => {
      await readWorkspaceContext(st)
      return refreshState(st, { broadcast: true, forceBroadcast: true })
    })
  )

  // The panel frame can't download, open tabs or write images to the clipboard, so the GIF
  // dialog hands the bytes here: write a temp file, then copy it (as a file) or open it.
  // Panel messages are size-capped (posts over 256 KiB are dropped), so the GIF arrives in pieces.
  const gifParts = new Map<string, string[]>()
  st.disposables.push(
    orca.panels.handle('orch.gifChunk', async (input) => {
      const id = typeof input?.id === 'string' ? input.id : ''
      const index = typeof input?.index === 'number' ? input.index : -1
      const data = typeof input?.data === 'string' ? input.data : ''
      if (!id || index < 0 || index > 10000) return { ok: false }
      if (index === 0) {
        gifParts.clear()
        gifParts.set(id, [])
      }
      const parts = gifParts.get(id)
      if (!parts) return { ok: false }
      parts[index] = data
      return { ok: true }
    })
  )
  st.disposables.push(
    orca.panels.handle('orch.gifFile', async (input) => {
      const action = input?.action === 'open' ? 'open' : 'copy'
      const id = typeof input?.id === 'string' ? input.id : ''
      const b64 = (gifParts.get(id) ?? []).join('')
      const rawName = typeof input?.name === 'string' ? input.name : 'swarm-graph.gif'
      const name = rawName.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+/, '').slice(0, 100) || 'swarm-graph.gif'
      if (!b64) return { ok: false, error: 'no data' }
      const dir = path.join(os.tmpdir(), 'orca-swarm-gifs')
      mkdirSync(dir, { recursive: true })
      const file = path.join(dir, name.endsWith('.gif') ? name : `${name}.gif`)
      writeFileSync(file, Buffer.from(b64, 'base64'))
      const run = (cmd: string, args: string[]): Promise<string | null> =>
        new Promise((resolve) => execFile(cmd, args, { windowsHide: true, timeout: 15000 }, (err) => resolve(err ? err.message : null)))
      let error: string | null = null
      if (process.platform === 'win32') {
        const lit = `'${file.replace(/'/g, "''")}'`
        error =
          action === 'copy'
            ? await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Set-Clipboard -LiteralPath ${lit}`])
            : await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Invoke-Item -LiteralPath ${lit}`])
      } else if (process.platform === 'darwin') {
        error =
          action === 'copy'
            ? await run('osascript', ['-e', `set the clipboard to (POSIX file ${JSON.stringify(file)})`])
            : await run('open', [file])
      } else {
        error = action === 'copy' ? await run('sh', ['-c', 'xclip -selection clipboard -t image/gif -i "$0"', file]) : await run('xdg-open', [file])
      }
      return error ? { ok: false, error, path: file } : { ok: true, path: file }
    })
  )

  st.disposables.push(
    orca.panels.handle('orch.renameRun', async (input) => {
      const runId = typeof input?.runId === 'string' ? input.runId.trim() : ''
      if (runId) {
        const trimmed = typeof input?.name === 'string' ? input.name.trim() : ''
        if (trimmed) {
          st.runNames[runId] = trimmed
        } else {
          delete st.runNames[runId]
        }
        try {
          await st.orca.host.call('storage.set', {
            key: RUN_NAMES_STORAGE_KEY,
            value: st.runNames
          })
        } catch {
          // ignore storage write error
        }
      }
      return refreshState(st, { broadcast: true, forceBroadcast: true })
    })
  )

  st.disposables.push(
    orca.commands.register('orcaSwarm.openPanel', async () => {
      return openPanelViaCli()
    })
  )

  st.disposables.push(
    orca.commands.register('orcaSwarm.refresh', async () => {
      await readWorkspaceContext(st)
      const snap = await refreshState(st, { broadcast: true, forceBroadcast: true })
      return `Refreshed Orca Swarm (${snap.recentRuns.length} runs)`
    })
  )

  st.disposables.push(
    orca.events.on('workspace.changed', async (payload) => {
      const prev = st.focusedWorkspaceId
      st.focusedWorkspaceId = await resolveWorkspaceId(payload.context?.workspaceId)
      st.focusedWorkspaceName = payload.context?.displayName ?? null
      if (prev !== st.focusedWorkspaceId) {
        st.selectionMode = 'auto'
        st.selectedRunId = null
      }
      const snap = await refreshState(st, { broadcast: true })
      const top = snap.recentRuns.filter((r) => r.matchScore > 0).map((r) => `${r.runId}:${r.matchScore}`).join(',')
      console.log(
        `[swarm] focus ${prev ?? 'none'} -> ${st.focusedWorkspaceId ?? 'none'} (${st.focusedWorkspaceName ?? ''}); ` +
          `mode=${snap.selectionMode} picked=${snap.activeRun?.runId ?? 'none'} matches=[${top}]`
      )
    })
  )

  st.disposables.push(
    orca.events.on('agent.status.changed', async () => {
      scheduleDebouncedRefresh(st)
    })
  )

  st.disposables.push(
    orca.settings.onDidChange(() => {
      void (async () => {
        const prevPoll = st.settings.pollIntervalMs
        try {
          const res = await orca.host.call('settings.get')
          st.settings = parseSettings(res.settings)
        } catch {
          return
        }
        if (st.disposed) return
        if (st.settings.pollIntervalMs !== prevPoll) restartPollTimer(st)
        await refreshState(st, { broadcast: true, forceBroadcast: true })
      })()
    })
  )

  await refreshState(st, { broadcast: false })
  startWatcher(st)
  restartPollTimer(st)
}

export function deactivate(): void {
  const st = activeState
  if (!st) return
  st.disposed = true
  activeState = null

  if (st.pollTimer) {
    clearInterval(st.pollTimer)
    st.pollTimer = null
  }
  if (st.debounceTimer) {
    clearTimeout(st.debounceTimer)
    st.debounceTimer = null
  }
  if (st.watcher) {
    try {
      st.watcher.close()
    } catch {
      // ignore
    }
    st.watcher = null
  }
  for (const d of st.disposables) {
    try {
      d.dispose()
    } catch {
      // ignore
    }
  }
  st.disposables.length = 0
}
