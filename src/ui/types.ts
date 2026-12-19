// Shared contract for the Swarm-style panel modules.
// model.ts derives these from RunDetail; avatars.ts / views.ts / graph.ts render them.
// Do not change this file inside a worker chunk; ask the coordinator instead.
import type { OrchMessage, ProviderKind, RunDetail, WorkerMember, WorkerPhase } from '../protocol'

export type { OrchMessage, ProviderKind, RunDetail, WorkerMember, WorkerPhase }

/** Live = working/waiting/blocked/idle. Done = succeeded. Failed = failed. Coordinator is always 'live'. */
export type MemberStatus = 'live' | 'done' | 'failed'

export interface SwarmMember {
  /** 'coordinator' or the worker dispatchId; matches OrchMessage.fromKey/toKey. */
  key: string
  /** Unique per run, kebab-case, no '@': 'coordinator', 'route-test-hermes', 'route-test-hermes-2'. */
  handle: string
  /** Worker title, or 'Coordinator'. */
  label: string
  role: 'coordinator' | 'worker'
  /** From the handle (skills/swarm/references/conventions.md): handles starting verifier or reviewer -> verifier, monitor -> monitor. */
  swarmRole: 'coordinator' | 'worker' | 'verifier' | 'monitor'
  /** Plan task id parsed from the title ('T3'), else null. */
  planTaskId: string | null
  /** Title with the '@handle · ' prefix and the T<n> tag removed. */
  shortTitle: string
  provider: ProviderKind
  /** Orca agent id ('claude', 'antigravity', 'freebuff', ...); 'coordinator' for the coordinator. */
  agent: string
  model: string | null
  effort: string | null
  status: MemberStatus
  /** Worker phase; null for the coordinator. */
  phase: WorkerPhase | null
  /** Retired = not live AND not the coordinator (shown greyed / in the "Retired" list). */
  retired: boolean
  postCount: number
  lastPostSeq: number | null
  /** Subject of the member's latest sent message, else its first non-empty body line, trimmed to 140 chars. */
  lastPostSummary: string | null
  lastPostAt: string | null
  worker: WorkerMember | null
}

export interface MentionEdge {
  fromKey: string
  toKey: string
  /** Number of messages fromKey -> toKey within the considered posts. */
  count: number
}

export interface HiveGroup {
  id: 'live' | 'done' | 'failed'
  title: 'Working' | 'Done' | 'Failed'
  /** Worker members only (never the coordinator). */
  members: SwarmMember[]
}

export interface TaskProgress {
  /** Distinct taskIds among workers. */
  total: number
  /** Distinct taskIds for which at least one worker succeeded. */
  done: number
  /** Distinct taskIds with a live worker and no success yet. */
  active: number
  /** Distinct taskIds whose workers all failed. */
  failed: number
}

export interface SwarmModel {
  coordinator: SwarmMember
  /** Workers, live first, then by createdAt desc. */
  workers: SwarmMember[]
  /** Map from member key to member (includes coordinator). Unknown keys are absent. */
  byKey: Map<string, SwarmMember>
  /** Messages sorted by seq asc. */
  posts: OrchMessage[]
  tasks: TaskProgress
  /** Time span of posts (first -> last), ms; 0 when < 2 posts. */
  spanMs: number
}

// ---- Function signatures each module must export ----

// src/ui/model.ts
export type BuildSwarmModel = (run: RunDetail) => SwarmModel
/** Edges from posts[0..uptoIndex] inclusive (uptoIndex = posts.length-1 for all). Skips edges whose ends are not both in model.byKey. */
export type BuildMentionEdges = (model: SwarmModel, uptoIndex: number) => MentionEdge[]
/** Groups worker members by status, as of posts[0..uptoIndex] (a worker counts only once it has created). Omits empty groups except 'done'. */
export type BuildHiveGroups = (model: SwarmModel, uptoIndex: number) => HiveGroup[]
/** Handles addressed by a message: the recipient first, then members whose '@handle' appears in subject/body, expanding '@all' (every live member) and '@<prefix>' groups (handles starting with '<prefix>-'). Unique, sender excluded. */
export type MentionedHandles = (model: SwarmModel, message: OrchMessage) => string[]

/** Post tag from the subject's leading '[tag]' (brief, progress, done, verify, fix, stall, ruling, question), else derived from message type (worker_done -> done, escalation -> stall, question -> question), else null. */
export type PostTag = (message: OrchMessage) => string | null

// src/ui/avatars.ts
/** Inline SVG string, pixel-art orca, `size` px square, crisp-edges. Coordinator gets a crown. Retired = greyscale + 45% opacity. */
export type RenderAvatar = (member: SwarmMember, size: number) => string
