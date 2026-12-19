// Data derivation for the Swarm-style panel: RunDetail -> SwarmModel.
// Pure data, no DOM. Rendering lives in avatars.ts / views.ts / graph.ts.
import type { OrchMessage, RunDetail, WorkerMember, WorkerPhase } from '../protocol'
import type {
  BuildHiveGroups,
  BuildMentionEdges,
  BuildSwarmModel,
  MentionedHandles,
  MemberStatus,
  MentionEdge,
  HiveGroup,
  PostTag,
  SwarmMember,
  SwarmModel,
  TaskProgress
} from './types'

/** `@handle · title` prefix written by orca-route.mjs (skills/swarm/references/conventions.md). */
const TITLE_PREFIX_RE = /^@([a-z][a-z0-9-]{1,23})\s*·\s*/i
const COLAB_PREFIX_RE = /^\s*\[Colab[^\]]*\]\s*/i
const PLAN_TASK_RE = /\bT(\d+)\b/
const POST_TAGS = new Set(['brief', 'progress', 'done', 'verify', 'fix', 'stall', 'ruling', 'question', 'peer'])

/** SQL 'YYYY-MM-DD HH:MM:SS' is UTC; ISO strings with 'T' parse as-is. */
function parseTs(value: string): number {
  if (!value) return NaN
  const norm = value.includes('T') ? value : value.replace(' ', 'T') + 'Z'
  return Date.parse(norm)
}

function kebabHandle(title: string): string {
  const kebab = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '')
  return kebab || 'worker'
}

/** Handle from the `@handle · ` title prefix, else null (fall back to kebab-case). */
function prefixHandle(title: string): string | null {
  const match = TITLE_PREFIX_RE.exec(title.trim())
  return match ? match[1].toLowerCase() : null
}

function stripTitlePrefix(title: string): string {
  return title.trim().replace(TITLE_PREFIX_RE, '')
}

/** Title after the prefix, the Colab bracket and the T<n> plan tag. */
function shortTitleOf(title: string): string {
  const stripped = stripTitlePrefix(title).replace(COLAB_PREFIX_RE, '')
  const shortened = stripped.replace(PLAN_TASK_RE, ' ').replace(/\s{2,}/g, ' ').trim()
  return shortened || title.trim()
}

/** First `T<n>` token after the `@handle · ` prefix. */
function planTaskIdOf(title: string): string | null {
  const match = PLAN_TASK_RE.exec(stripTitlePrefix(title))
  return match ? `T${match[1]}` : null
}

/** Roles come from the handle: handles starting with verifier or reviewer -> verifier, monitor -> monitor. */
function swarmRoleOf(handle: string): SwarmMember['swarmRole'] {
  const lower = handle.toLowerCase()
  if (lower === 'coordinator') return 'coordinator'
  if (lower.startsWith('verifier') || lower.startsWith('reviewer')) return 'verifier'
  if (lower.startsWith('monitor')) return 'monitor'
  return 'worker'
}

function statusOf(phase: WorkerPhase): MemberStatus {
  if (phase === 'succeeded') return 'done'
  if (phase === 'failed' || phase === 'stopped') return 'failed'
  return 'live'
}

function summarize(subject: string | null, body: string): string | null {
  const subjectTrimmed = (subject ?? '').trim()
  if (subjectTrimmed) return cutSummary(subjectTrimmed)
  for (const line of body.split('\n')) {
    const trimmed = line.trim()
    if (trimmed) return cutSummary(trimmed)
  }
  return null
}

function cutSummary(text: string): string {
  return text.length > 140 ? text.slice(0, 139) + '…' : text
}

function uniqueHandle(base: string, taken: Set<string>): string {
  if (!taken.has(base)) {
    taken.add(base)
    return base
  }
  let n = 2
  while (taken.has(`${base}-${n}`)) n++
  const handle = `${base}-${n}`
  taken.add(handle)
  return handle
}

function memberForMessages(member: SwarmMember, posts: OrchMessage[]): SwarmMember {
  let postCount = 0
  let last: OrchMessage | null = null
  for (const post of posts) {
    if (post.fromKey !== member.key) continue
    postCount++
    if (!last || post.seq > last.seq) last = post
  }
  member.postCount = postCount
  member.lastPostSeq = last ? last.seq : null
  member.lastPostSummary = last ? summarize(last.subject, last.body) : null
  member.lastPostAt = last ? last.createdAt : null
  return member
}

function buildTasks(workers: WorkerMember[]): TaskProgress {
  const groups = new Map<string, WorkerMember[]>()
  for (const worker of workers) {
    const list = groups.get(worker.taskId)
    if (list) list.push(worker)
    else groups.set(worker.taskId, [worker])
  }
  let done = 0
  let active = 0
  let failed = 0
  for (const list of groups.values()) {
    if (list.some((w) => w.phase === 'succeeded')) done++
    else if (list.some((w) => statusOf(w.phase) === 'live')) active++
    else failed++
  }
  return { total: groups.size, done, active, failed }
}

export const buildSwarmModel: BuildSwarmModel = (run) => {
  const posts = [...run.messages].sort((a, b) => a.seq - b.seq)

  const coordModelSource = posts.find((m) => m.fromKey === 'coordinator')
  const coordinator: SwarmMember = memberForMessages(
    {
      key: 'coordinator',
      handle: 'coordinator',
      label: 'Coordinator',
      role: 'coordinator',
      swarmRole: 'coordinator',
      planTaskId: null,
      shortTitle: 'Coordinator',
      provider: 'coordinator',
      agent: 'coordinator',
      model: coordModelSource ? coordModelSource.fromModel : null,
      effort: null,
      status: 'live',
      phase: null,
      retired: false,
      postCount: 0,
      lastPostSeq: null,
      lastPostSummary: null,
      lastPostAt: null,
      worker: null
    },
    posts
  )

  // Oldest dispatch keeps the bare handle; later duplicates get -2, -3, ...
  // A prefix handle (`@parser · ...`) wins over the kebab-case fallback, and a
  // retry handle (`@parser-r2`) is kept verbatim.
  const byDispatch = [...run.workers].sort((a, b) => parseTs(a.createdAt) - parseTs(b.createdAt))
  const taken = new Set<string>(['coordinator'])
  const handles = new Map<string, string>()
  for (const worker of byDispatch) {
    const base = prefixHandle(worker.title) ?? kebabHandle(worker.title)
    handles.set(worker.dispatchId, uniqueHandle(base, taken))
  }

  const workerMembers: SwarmMember[] = run.workers.map((worker) => {
    const handle = handles.get(worker.dispatchId) ?? 'worker'
    return memberForMessages(
      {
        key: worker.dispatchId,
        handle,
        label: worker.title,
        role: 'worker',
        swarmRole: swarmRoleOf(handle),
        planTaskId: planTaskIdOf(worker.title),
        shortTitle: shortTitleOf(worker.title),
        provider: worker.provider,
        agent: worker.agent,
        model: worker.model,
        effort: worker.effort,
        status: statusOf(worker.phase),
        phase: worker.phase,
        retired: statusOf(worker.phase) !== 'live',
        postCount: 0,
        lastPostSeq: null,
        lastPostSummary: null,
        lastPostAt: null,
        worker
      },
      posts
    )
  })

  // Live first; within each bucket, newest dispatch first.
  const workers = workerMembers
    .map((member, index) => ({ member, index }))
    .sort((a, b) => {
      const liveDiff = Number(a.member.status === 'live' ? 0 : 1) - Number(b.member.status === 'live' ? 0 : 1)
      if (liveDiff !== 0) return liveDiff
      const createdDiff =
        parseTs(b.member.worker?.createdAt ?? '') - parseTs(a.member.worker?.createdAt ?? '')
      if (createdDiff !== 0) return createdDiff
      return a.index - b.index
    })
    .map((entry) => entry.member)

  let spanMs = 0
  if (posts.length >= 2) {
    const start = parseTs(posts[0].createdAt)
    const end = parseTs(posts[posts.length - 1].createdAt)
    if (Number.isFinite(start) && Number.isFinite(end)) spanMs = Math.max(0, end - start)
  }

  const byKey = new Map<string, SwarmMember>()
  byKey.set(coordinator.key, coordinator)
  for (const member of workers) byKey.set(member.key, member)

  const model: SwarmModel = {
    coordinator,
    workers,
    byKey,
    posts,
    tasks: buildTasks(run.workers),
    spanMs
  }
  return model
}

export const buildMentionEdges: BuildMentionEdges = (model, uptoIndex) => {
  if (uptoIndex < 0) return []
  const end = Math.min(uptoIndex, model.posts.length - 1)
  const counts = new Map<string, MentionEdge>()
  for (let i = 0; i <= end; i++) {
    const post = model.posts[i]
    if (post.fromKey === post.toKey) continue
    if (!model.byKey.has(post.fromKey) || !model.byKey.has(post.toKey)) continue
    const key = `${post.fromKey}\u0000${post.toKey}`
    const existing = counts.get(key)
    if (existing) existing.count++
    else counts.set(key, { fromKey: post.fromKey, toKey: post.toKey, count: 1 })
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.fromKey.localeCompare(b.fromKey) || a.toKey.localeCompare(b.toKey))
}

export const buildHiveGroups: BuildHiveGroups = (model, uptoIndex) => {
  const posts = model.posts
  let cutoffMs = Number.POSITIVE_INFINITY
  let cutoffWorkerCreatedAt = Number.POSITIVE_INFINITY
  if (posts.length > 0 && uptoIndex < posts.length - 1) {
    const post = posts[Math.max(0, Math.min(uptoIndex, posts.length - 1))]
    const ts = parseTs(post.createdAt)
    if (Number.isFinite(ts)) {
      cutoffMs = ts
      cutoffWorkerCreatedAt = ts
    }
  }

  const buckets: Record<HiveGroup['id'], SwarmMember[]> = { live: [], done: [], failed: [] }
  for (const member of model.workers) {
    const worker = member.worker
    if (!worker) continue
    const created = parseTs(worker.createdAt)
    if (Number.isFinite(created) && Number.isFinite(cutoffWorkerCreatedAt) && created > cutoffWorkerCreatedAt) continue
    let snapshot = member.status
    if (worker.completedAt) {
      const completed = parseTs(worker.completedAt)
      if (Number.isFinite(completed) && Number.isFinite(cutoffMs) && completed > cutoffMs) snapshot = 'live'
    }
    buckets[snapshot].push(member)
  }

  const groups: HiveGroup[] = [
    { id: 'live', title: 'Working', members: buckets.live },
    { id: 'done', title: 'Done', members: buckets.done },
    { id: 'failed', title: 'Failed', members: buckets.failed }
  ]
  return groups.filter((group) => group.id === 'done' || group.members.length > 0)
}

export const mentionedHandles: MentionedHandles = (model, message) => {
  const sender = model.byKey.get(message.fromKey)
  const senderHandle = sender ? sender.handle.toLowerCase() : null
  const seen = new Set<string>()
  const result: string[] = []
  const members = [...model.byKey.values()]
  const byHandle = new Map<string, SwarmMember>()
  for (const member of members) byHandle.set(member.handle.toLowerCase(), member)

  const push = (handle: string): void => {
    const lower = handle.toLowerCase()
    if (lower === senderHandle) return
    if (seen.has(lower)) return
    seen.add(lower)
    result.push(handle)
  }

  // `@all` = every live member; `@<prefix>` without an exact handle = the group
  // whose handles start with `<prefix>-` (conventions.md).
  const expand = (rawToken: string): void => {
    const token = rawToken.trim().replace(/^@/, '').toLowerCase()
    if (!token) return
    if (token === 'all') {
      for (const member of members) {
        if (member.status === 'live') push(member.handle)
      }
      return
    }
    const exact = byHandle.get(token)
    if (exact) {
      push(exact.handle)
      return
    }
    for (const member of members) {
      if (member.handle.toLowerCase().startsWith(`${token}-`)) push(member.handle)
    }
  }

  const recipient = model.byKey.get(message.toKey)
  if (recipient) push(recipient.handle)
  else {
    // Unknown toKey (e.g. a group address): fall back to the raw handle/label.
    for (const raw of [message.toHandle, message.toLabel]) {
      const trimmed = (raw ?? '').trim()
      if (trimmed.startsWith('@')) expand(trimmed)
    }
  }

  const text = `${message.subject ?? ''}\n${message.body}`
  const mention = /@([a-z0-9-]+)/gi
  let match: RegExpExecArray | null
  while ((match = mention.exec(text)) !== null) expand(match[1])
  return result
}

/** Board tag from the subject's leading `[tag]`, else from the message type. */
export const postTag: PostTag = (message) => {
  const subject = (message.subject ?? '').trim()
  const tagged = /^\[([A-Za-z][A-Za-z0-9_-]*)\]/.exec(subject)
  if (tagged) {
    const tag = tagged[1].toLowerCase()
    if (POST_TAGS.has(tag)) return tag
  }
  const type = (message.type ?? '').toLowerCase()
  if (type === 'worker_done') return 'done'
  if (type === 'escalation') return 'stall'
  if (type === 'question') return 'question'
  return null
}
