// Reads the swarm ledger the coordinator writes at <workspace>/.swarm/<plan>/progress.md.
// Grammar (binding): skills/swarm/references/ledger-format.md.
// Read-only: the plugin never writes the ledger.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import type { PlanLedger, PlanLogEntry, PlanRuling, PlanTask, PlanTaskStatus } from './protocol'

const PLAN_TASK_STATUSES: readonly PlanTaskStatus[] = [
  'todo',
  'queued',
  'working',
  'review',
  'fixing',
  'done',
  'failed',
  'parked'
]

// The contract writes an em dash, but a plain hyphen is tolerated everywhere a
// separator is written by hand. En dash too, since editors like to autoformat.
const DASH = '[\\u2014\\u2013-]'
const TITLE_RE = new RegExp(`^#\\s*Swarm\\s+ledger\\s*${DASH}\\s*plan\\s*:\\s*(.+)$`, 'i')
const HEADER_KEY_RE = /^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/
const SECTION_RE = /^##\s+(.+)$/
const TASK_HEAD_RE = new RegExp(
  `^-\\s+\\[([ xX])\\]\\s+(T\\d+)\\s+@([A-Za-z][A-Za-z0-9-]*)(?:\\s+(.*))?$`
)
const DASH_SEP_RE = new RegExp(`(?:^|\\s)${DASH}\\s+`)
const PIPE_SEP_RE = /\s+\|\s+/
const FIELD_SPLIT_RE = /\s*\|\s*/
const FIELD_RE = /^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/
const RULING_RE = /^-\s+Ruling\s*:\s*(.+)$/i
const RULING_SPLIT_RE = /\s+[\u2014\u2013]\s+/
const LOG_RE = /^-\s+(\S+)\s+(.+)$/
const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/

function isPlanTaskStatus(value: string): value is PlanTaskStatus {
  return (PLAN_TASK_STATUSES as readonly string[]).includes(value)
}

function parseTaskLine(line: string): PlanTask | null {
  const head = TASK_HEAD_RE.exec(line)
  if (!head) return null

  const checked = head[1].toLowerCase() === 'x'
  const id = head[2].toUpperCase()
  const handle = head[3].toLowerCase()
  const rest = (head[4] ?? '').trim()

  // `class? — title` : the class is the single token sitting right before the
  // separator, so a title whose first word is plain prose is not mistaken for one.
  // The separator is required by the grammar; a line without it is not a task.
  let taskClass: string | null = null
  const sep = DASH_SEP_RE.exec(rest)
  if (!sep) return null
  const pre = rest.slice(0, sep.index).trim()
  if (pre && /^[A-Za-z0-9_.-]+$/.test(pre)) taskClass = pre
  const body = rest.slice(sep.index + sep[0].length)

  // `title | key: value | key: value`
  let title = body
  let tail = ''
  const pipe = PIPE_SEP_RE.exec(body)
  if (pipe) {
    title = body.slice(0, pipe.index)
    tail = body.slice(pipe.index + pipe[0].length)
  }
  title = title.trim()

  let status: PlanTaskStatus | null = null
  let dispatchId: string | null = null
  let agent: string | null = null
  let review: string | null = null
  let after: string[] = []
  let commit: string | null = null
  const extra: Record<string, string> = {}

  if (tail.trim()) {
    for (const field of tail.split(FIELD_SPLIT_RE)) {
      const text = field.trim()
      if (!text) continue
      const kv = FIELD_RE.exec(text)
      if (!kv) continue
      const key = kv[1].toLowerCase()
      const value = kv[2].trim()
      switch (key) {
        case 'status': {
          const lowered = value.toLowerCase()
          if (isPlanTaskStatus(lowered)) status = lowered
          break
        }
        case 'dispatch':
          dispatchId = value || null
          break
        case 'agent':
          agent = value || null
          break
        case 'review':
          review = value || null
          break
        case 'after':
          after = value
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => (/^t\d+$/i.test(part) ? part.toUpperCase() : part))
          break
        case 'commit':
          commit = value || null
          break
        default:
          extra[kv[1]] = value
      }
    }
  }

  return {
    id,
    handle,
    taskClass,
    title,
    checked,
    status: status ?? (checked ? 'done' : 'todo'),
    dispatchId,
    agent,
    review,
    after,
    commit,
    extra
  }
}

function parseRuling(text: string): PlanRuling {
  const parts = text.split(RULING_SPLIT_RE)
  const decision = (parts[0] ?? '').trim()
  const why = parts.length > 1 ? parts[1].trim() || null : null
  const cost = parts.length > 2 ? parts.slice(2).join(' \u2014 ').trim() || null : null
  return { decision, why, cost }
}

export function parseLedger(text: string, ledgerPath: string, mtimeMs: number): PlanLedger {
  const lines = (text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)

  let planPath: string | null = null
  let title: string | null = null
  let runId: string | null = null
  let specPath: string | null = null
  let startedAt: string | null = null
  const tasks: PlanTask[] = []
  const rulings: PlanRuling[] = []
  const log: PlanLogEntry[] = []

  let section: 'header' | 'tasks' | 'rulings' | 'log' | 'other' = 'header'

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '')
    const trimmed = line.trim()
    if (!trimmed) continue

    const sectionMatch = SECTION_RE.exec(trimmed)
    if (sectionMatch) {
      const name = sectionMatch[1]
        .trim()
        .toLowerCase()
        .replace(/[:#]+$/, '')
        .trim()
      section = name === 'tasks' ? 'tasks' : name === 'rulings' ? 'rulings' : name === 'log' ? 'log' : 'other'
      continue
    }

    if (section === 'header') {
      const titleLine = TITLE_RE.exec(trimmed)
      if (titleLine) {
        if (!planPath) planPath = titleLine[1].trim() || null
        continue
      }
      const kv = HEADER_KEY_RE.exec(trimmed)
      if (!kv) continue
      const key = kv[1].toLowerCase()
      const value = kv[2].trim()
      if (!value) continue
      if (key === 'title') title = value || null
      else if (key === 'run') runId = value
      else if (key === 'spec') specPath = value
      else if (key === 'started') startedAt = value
      continue
    }

    if (section === 'tasks') {
      const task = parseTaskLine(trimmed)
      if (task) tasks.push(task)
      continue
    }

    if (section === 'rulings') {
      const ruling = RULING_RE.exec(trimmed)
      if (ruling) rulings.push(parseRuling(ruling[1]))
      continue
    }

    if (section === 'log') {
      const entry = LOG_RE.exec(trimmed)
      if (entry && ISO_TIMESTAMP_RE.test(entry[1])) {
        log.push({ at: entry[1], text: entry[2].trim() })
      }
    }
  }

  return {
    ledgerPath,
    planPath,
    title,
    runId,
    specPath,
    startedAt,
    tasks,
    rulings,
    log,
    updatedAtMs: mtimeMs
  }
}

function normalizeDirKey(dir: string): string {
  const resolved = path.resolve(dir).replace(/\\/g, '/').replace(/\/+$/, '')
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/**
 * Looks for `<dir>/.swarm/<plan>/progress.md` in each search dir (deduped, missing
 * dirs skipped) and returns the ledger whose `run:` matches `runId`, newest mtime
 * first. Never throws.
 */
export function findLedgerForRun(searchDirs: string[], runId: string): PlanLedger | null {
  const target = (runId || '').trim()
  if (!target) return null

  const seen = new Set<string>()
  const dirs: string[] = []
  for (const dir of searchDirs || []) {
    if (!dir || typeof dir !== 'string') continue
    const key = normalizeDirKey(dir)
    if (!key || seen.has(key)) continue
    seen.add(key)
    dirs.push(dir)
  }

  let best: PlanLedger | null = null
  for (const dir of dirs) {
    const swarmDir = path.join(dir, '.swarm')
    let entries: ReturnType<typeof readdirSync>
    try {
      if (!existsSync(swarmDir)) continue
      entries = readdirSync(swarmDir, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      const ledgerPath = path.join(swarmDir, entry.name, 'progress.md')
      let mtimeMs: number
      let text: string
      try {
        const stat = statSync(ledgerPath)
        if (!stat.isFile()) continue
        mtimeMs = stat.mtimeMs
        text = readFileSync(ledgerPath, 'utf8')
      } catch {
        continue
      }

      let ledger: PlanLedger
      try {
        ledger = parseLedger(text, ledgerPath, mtimeMs)
      } catch {
        continue
      }
      if (ledger.runId !== target) continue

      if (
        !best ||
        ledger.updatedAtMs > best.updatedAtMs ||
        (ledger.updatedAtMs === best.updatedAtMs && ledger.ledgerPath < best.ledgerPath)
      ) {
        best = ledger
      }
    }
  }

  return best
}
