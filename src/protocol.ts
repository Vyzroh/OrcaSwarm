export type ProviderKind = 'coordinator' | 'claude' | 'antigravity' | 'other'

export type WorkerPhase = 'working' | 'waiting' | 'succeeded' | 'failed' | 'blocked' | 'stopped' | 'idle'

export interface RunSummary {
  runId: string
  objective: string
  customName?: string | null
  createdAt: string
  updatedAt: string
  activeWorkers: number
  totalWorkers: number
  messageCount: number
  openQuestions: number
  matchScore: number
  projectName: string | null
}

export interface WorkerMember {
  dispatchId: string
  taskId: string
  title: string
  agent: string
  provider: ProviderKind
  model: string | null
  effort: string | null
  phase: WorkerPhase
  rawState: string
  stage: string | null
  presence: string | null
  worktreeName: string | null
  worktreeId: string | null
  progressNote: string | null
  spec: string
  resultSummary: string | null
  lastError: string | null
  createdAt: string
  completedAt: string | null
}

export interface OrchMessage {
  id: string
  seq: number
  runId: string
  type: string
  subject: string | null
  body: string
  fromHandle: string
  toHandle: string
  /** 'coordinator' | worker dispatchId | 'unknown' | 'unknown:<short>' */
  fromKey: string
  toKey: string
  fromLabel: string
  toLabel: string
  fromProvider: ProviderKind
  toProvider: ProviderKind
  fromModel: string | null
  toModel: string | null
  replyTo: string | null
  threadId: string | null
  questionStatus: 'open' | 'answered' | null
  createdAt: string
  read: boolean
}

export interface QuestionSummary {
  messageId: string
  dispatchId: string | null
  askerLabel: string
  askerProvider: ProviderKind
  status: 'open' | 'answered'
  questionPreview: string
  answerPreview: string | null
  createdAt: string
  answeredAt: string | null
}

export interface RunDetail {
  runId: string
  objective: string
  customName?: string | null
  coordinatorSessionId: string | null
  createdAt: string
  updatedAt: string
  workers: WorkerMember[]
  messages: OrchMessage[]
  questions: QuestionSummary[]
}

export type PlanTaskStatus = 'todo' | 'queued' | 'working' | 'review' | 'fixing' | 'done' | 'failed' | 'parked'

/** One task line of a swarm ledger (.swarm/<plan>/progress.md); see skills/swarm/references/ledger-format.md. */
export interface PlanTask {
  id: string                 // 'T3'
  handle: string             // without '@'
  taskClass: string | null   // 'small', 'feature', ...
  title: string
  checked: boolean
  status: PlanTaskStatus
  dispatchId: string | null
  agent: string | null
  review: string | null      // pending | approved | changes | trusted | n/a | other
  after: string[]
  commit: string | null
  extra: Record<string, string>
}

export interface PlanRuling {
  decision: string
  why: string | null
  cost: string | null
}

export interface PlanLogEntry {
  at: string
  text: string
}

export interface PlanLedger {
  /** Absolute path of the progress.md file. */
  ledgerPath: string
  planPath: string | null
  /** Ledger `title:` header; the panel header shows it instead of the run objective. */
  title: string | null
  runId: string | null
  specPath: string | null
  startedAt: string | null
  tasks: PlanTask[]
  rulings: PlanRuling[]
  log: PlanLogEntry[]
  /** File mtime, ms. */
  updatedAtMs: number
}

export interface OrchSnapshot {
  generatedAtMs: number
  focusedWorkspaceId: string | null
  focusedWorkspaceName: string | null
  selectionMode: 'auto' | 'manual'
  selectedRunId: string | null
  activeRun: RunDetail | null
  recentRuns: RunSummary[]
  /** Ledger whose `run:` matches activeRun.runId, else null. */
  plan: PlanLedger | null
  dbError: string | null
}

declare module 'orca' {
  interface PluginRequests {
    'orch.getState': {
      input?: { selectedRunId?: string | null }
      output: OrchSnapshot
    }
    'orch.selectRun': {
      input: { runId: string | null }
      output: OrchSnapshot
    }
    'orch.refresh': {
      input?: Record<string, never>
      output: OrchSnapshot
    }
    'orch.renameRun': {
      input: { runId: string; name: string | null }
      output: OrchSnapshot
    }
  }

  interface PluginPanelEvents {
    'orch.updated': OrchSnapshot
    'orch.changed': { generatedAtMs: number }
  }
}
