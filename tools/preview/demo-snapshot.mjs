// Usage: node tools/preview/demo-snapshot.mjs <out.json>
// Writes an invented OrchSnapshot (no real projects, handles or paths) for listing screenshots.
import fs from 'node:fs'

const RUN = 'run_demo0000001'
const T0 = Date.parse('2026-12-18T14:00:00Z')
const iso = (min) => new Date(T0 + min * 60_000).toISOString()

// handle, task, class, title, agent, provider, model, effort, phase
const W = [
  ['sync-engine', 'T1', 'feature', 'Offline sync engine', 'claude', 'claude', 'claude-sonnet-5-5', 'medium', 'succeeded'],
  ['conflict-merge', 'T2', 'hard', 'Three-way note merge', 'claude', 'claude', 'claude-opus-5-5', 'medium', 'working'],
  ['schema-migrate', 'T3', 'small', 'IndexedDB schema v4 migration', 'hermes', 'other', 'nvidia/qwen/qwen4-35b-a3b', 'low', 'succeeded'],
  ['search-index', 'T4', 'feature', 'Full-text search index', 'antigravity', 'antigravity', 'gemini-4-neon', 'low', 'working'],
  ['settings-ui', 'T5', 'ui', 'Sync settings screen', 'opencode2', 'other', 'google-ai-plan/gemini-4-helium', 'medium', 'succeeded'],
  ['attachment-upload', 'T6', 'small', 'Resumable attachment upload', 'zcode', 'other', 'GLM-5.4', 'low', 'failed'],
  ['attachment-upload-r2', 'T6', 'feature', 'Resumable attachment upload', 'claude', 'claude', 'claude-sonnet-5-5', 'medium', 'working'],
  ['offline-tests', 'T7', 'small', 'Offline mode test suite', 'freebuff', 'other', 'freebuff/glm-5.3-flash-2026-09-05', null, 'succeeded'],
  ['sync-status-badge', 'T8', 'mechanical', 'Sync status badge', 'hermes', 'other', 'nvidia/thinkingmachines/inkling-2-small', 'low', 'succeeded'],
  ['docs-sync-guide', 'T9', 'small', 'Docs: how sync works', 'kilo', 'other', 'kilo/~z-ai/glm-latest:free', 'low', 'waiting'],
  ['verifier', null, 'review', 'Review gate for free-pool diffs', 'claude', 'claude', 'claude-opus-5-5', 'medium', 'working'],
  ['monitor', null, 'lookup', 'Watch for stalls', 'hermes', 'other', 'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b', 'low', 'idle'],
]

const workers = W.map(([h, t, , title, agent, provider, model, effort, phase], i) => ({
  dispatchId: `ctx_demo${String(i + 1).padStart(4, '0')}`,
  taskId: `task_demo${i + 1}`,
  title: `@${h} · ${t ? t + ' ' : ''}${title}`,
  agent, provider, model, effort, phase,
  rawState: phase === 'succeeded' ? 'completed' : phase,
  stage: null, presence: phase === 'working' ? 'active' : null,
  worktreeName: `lumen-${h}`, worktreeId: null,
  progressNote: phase === 'working' ? 'tests green locally, cleaning up' : null,
  spec: `# ${t || ''} ${title} (@${h})\n\nOwns: src/sync/${h}.ts\nDone when: the focused tests pass.`,
  resultSummary: phase === 'succeeded' ? `${title} done; tests pass.` : null,
  lastError: phase === 'failed' ? 'Stopped after 3 review rounds: upload resumes from byte 0.' : null,
  createdAt: iso(i * 4),
  completedAt: phase === 'succeeded' ? iso(60 + i * 7) : null,
}))
const byH = Object.fromEntries(W.map(([h], i) => [h, workers[i]]))

const messages = []
let seq = 100
const post = (min, from, to, type, subject, body, extra = {}) => {
  const f = from === 'coordinator' ? null : byH[from]
  const t = to === 'coordinator' ? null : to === 'all' ? null : byH[to]
  messages.push({
    id: `msg_demo${seq}`, seq: seq++, runId: RUN, type, subject, body,
    fromHandle: f ? `dispatch:${f.dispatchId}` : 'orca_session_id:demo-coordinator',
    toHandle: t ? `dispatch:${t.dispatchId}` : to === 'all' ? '@all' : `run:${RUN}`,
    fromKey: f ? f.dispatchId : 'coordinator', toKey: t ? t.dispatchId : 'coordinator',
    fromLabel: f ? f.title : 'Coordinator', toLabel: t ? t.title : to === 'all' ? '@all' : 'Coordinator',
    fromProvider: f ? f.provider : 'coordinator', toProvider: t ? t.provider : 'coordinator',
    fromModel: f ? f.model : null, toModel: t ? t.model : null,
    replyTo: null, threadId: null, questionStatus: null, createdAt: iso(min), read: true, ...extra,
  })
}

let m = 1
for (const [h, t, , title] of W.filter((w) => w[1]).slice(0, 3)) {
  post(m++, h, 'coordinator', 'status', `[brief] ${t} ${title}`, `Owns: src/sync/${h}.ts\nMust not touch: src/ui/editor/*\nDone when: focused tests pass`)
}
post(m += 2, 'schema-migrate', 'coordinator', 'question', '[question] Keep v3 notes readable during migration?', 'Should the v4 migration keep a read-only copy of v3 notes until the first successful sync, or migrate in place?', { questionStatus: 'answered' })
post(m++, 'coordinator', 'schema-migrate', 'status', 'Re: Keep v3 notes readable', 'Migrate in place, but write a backup store first. @sync-engine reads from the backup if the migration fails.')
post(m++, 'coordinator', 'all', 'status', '[ruling] Last-writer-wins only for titles', 'Note bodies use three-way merge; titles use last-writer-wins — merge on titles confused testers — a stray rename is cheap to undo.')
post(m++, 'sync-engine', 'conflict-merge', 'status', '[peer] merge input shape', 'I pass you { base, local, remote } as Delta[] per note. Are you expecting plain strings instead?')
post(m++, 'conflict-merge', 'sync-engine', 'status', '[peer] Re: merge input shape', 'Delta[] is right; please include the base revision id so I can detect stale bases.')
post(m++, 'schema-migrate', 'coordinator', 'worker_done', '[done] T3 IndexedDB schema v4 migration', 'Migrated notes, tags and attachments to v4 with a backup store. Found two orphaned attachment rows in old data and dropped them. Nothing left.')
post(m++, 'coordinator', 'verifier', 'status', '[brief] Review T3', 'Review the T3 diff: migration order, backup store, rollback path. Re-run npm test -- migrate.')
post(m += 3, 'verifier', 'schema-migrate', 'status', '[verify] T3 migration', 'PASS\n1. Backup store written before the first write.\n2. Rollback tested with a forced failure.')
post(m++, 'attachment-upload', 'coordinator', 'worker_done', '[done] T6 Resumable attachment upload', 'Upload resumes after reconnect. Chunk size fixed at 1 MB. Not yet tested on flaky networks.')
post(m++, 'verifier', 'attachment-upload', 'status', '[verify] T6 upload', 'FAIL\n1. After a dropped connection the upload restarts from byte 0; the saved offset is never read.\n2. No test covers resume.')
post(m++, 'coordinator', 'attachment-upload', 'status', '[fix] T6 resume offset', 'Read the stored offset before the first PUT and add a test that drops the socket at 40%.')
post(m += 4, 'coordinator', 'attachment-upload-r2', 'dispatch', '[brief] T6 Resumable attachment upload (r2)', 'Escalated to feature after 3 rounds. Start from the r1 branch; the resume offset is the open issue.')
post(m++, 'settings-ui', 'coordinator', 'worker_done', '[done] T5 Sync settings screen', 'Added the sync settings screen with interval, Wi-Fi only and a "sync now" button. Matched the existing settings layout. Nothing left.')
post(m++, 'offline-tests', 'coordinator', 'worker_done', '[done] T7 Offline mode test suite', '18 tests for airplane mode, flaky reconnect and quota errors; all pass. Two tests are slow (4 s). Nothing left.')
post(m++, 'sync-status-badge', 'coordinator', 'worker_done', '[done] T8 Sync status badge', 'Badge shows synced, syncing, offline and error states in the toolbar. Reused the existing icon set. Nothing left.')
post(m++, 'sync-engine', 'coordinator', 'worker_done', '[done] T1 Offline sync engine', 'Queue-based sync with retry and backoff; deltas batched per note. @conflict-merge owns merging. Nothing left on my side.')
post(m++, 'search-index', 'coordinator', 'status', '[progress] T4 search index', 'Tokenizer and index done; ranking next. @offline-tests, can I reuse your fixture notes?')
post(m++, 'docs-sync-guide', 'coordinator', 'question', '[question] Document the conflict UI yet?', 'The merge UI is still changing. Should the guide cover it now or leave a placeholder?', { questionStatus: 'open' })
post(m++, 'monitor', 'coordinator', 'status', '[stall] quiet lanes', 'No posts from @search-index for 25 minutes while its task is still open.')
post(m++, 'conflict-merge', 'coordinator', 'status', '[progress] T2 merge', 'Three-way merge passes 41/44 cases; the three left are overlapping list edits.')

const questions = messages.filter((x) => x.type === 'question').map((q) => ({
  messageId: q.id, dispatchId: q.fromKey, askerLabel: q.fromLabel, askerProvider: q.fromProvider,
  status: q.questionStatus, questionPreview: q.body.slice(0, 120),
  answerPreview: q.questionStatus === 'answered' ? 'Migrate in place, but write a backup store first.' : null,
  createdAt: q.createdAt, answeredAt: q.questionStatus === 'answered' ? q.createdAt : null,
}))

const statusOf = { succeeded: 'done', working: 'working', failed: 'failed', waiting: 'review', idle: 'todo' }
const tasks = W.filter((w) => w[1] && !w[0].endsWith('-r2')).map(([h, t, cls, title, , , model, effort, phase]) => ({
  id: t, handle: h, taskClass: cls, title, checked: phase === 'succeeded',
  status: h === 'attachment-upload' ? 'fixing' : statusOf[phase] || 'todo',
  dispatchId: byH[h].dispatchId, agent: `${model}${effort ? '/' + effort : ''}`,
  review: phase === 'succeeded' ? 'approved' : 'pending', after: t === 'T2' ? ['T1'] : [], commit: null, extra: {},
}))
tasks.push({ id: 'T10', handle: 'release-notes', taskClass: 'small', title: 'Release notes for 2.0', checked: false, status: 'todo', dispatchId: null, agent: null, review: null, after: ['T1', 'T2', 'T6'], commit: null, extra: {} })

const end = iso(m + 5)
const snap = {
  generatedAtMs: Date.parse(end) + 60_000,
  focusedWorkspaceId: 'demo', focusedWorkspaceName: 'lumen-notes',
  selectionMode: 'auto', selectedRunId: RUN,
  activeRun: { runId: RUN, objective: 'Lumen Notes 2.0: offline sync', customName: null, coordinatorSessionId: 'demo-coordinator', createdAt: iso(0), updatedAt: end, workers, messages, questions },
  recentRuns: [{ runId: RUN, objective: 'Lumen Notes 2.0: offline sync', customName: null, createdAt: iso(0), updatedAt: end, activeWorkers: 5, totalWorkers: workers.length, messageCount: messages.length, openQuestions: 1, matchScore: 3, projectName: 'lumen-notes' }],
  plan: {
    ledgerPath: '/demo/.swarm/lumen-sync/progress.md', planPath: 'docs/swarm/plans/2026-12-18-lumen-sync.md',
    title: 'Lumen Notes 2.0: offline sync', runId: RUN, specPath: null, startedAt: iso(0), tasks,
    rulings: [{ decision: 'Last-writer-wins only for titles', why: 'merge on titles confused testers', cost: 'a stray rename is cheap to undo' }],
    log: [], updatedAtMs: Date.parse(end),
  },
  dbError: null,
}
fs.writeFileSync(process.argv[2], JSON.stringify(snap))
console.log(`demo: ${workers.length} workers, ${messages.length} posts, ${tasks.length} tasks`)
