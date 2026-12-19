// The repo tsconfig has no @types/node in `types` (src/db.test.ts hits the same TS2591),
// so these two Node builtin imports are suppressed locally.
// @ts-expect-error node builtins are not typed in this project
import assert from 'node:assert/strict'
// @ts-expect-error node builtins are not typed in this project
import test from 'node:test'
import type { OrchMessage, RunDetail, WorkerMember, WorkerPhase } from '../protocol'
import {
  buildHiveGroups,
  buildMentionEdges,
  buildSwarmModel,
  mentionedHandles,
  postTag
} from './model.ts'

const DEFAULT_WORKER: WorkerMember = {
  dispatchId: 'd-0',
  taskId: 't-0',
  title: 'Untitled',
  agent: 'claude',
  provider: 'claude',
  model: 'claude-sonnet-4',
  effort: 'high',
  phase: 'working',
  rawState: 'working',
  stage: null,
  presence: null,
  worktreeName: null,
  worktreeId: null,
  progressNote: null,
  spec: 'do things',
  resultSummary: null,
  lastError: null,
  createdAt: '2024-01-01 00:00:00',
  completedAt: null
}

function worker(overrides: Partial<WorkerMember>): WorkerMember {
  return { ...DEFAULT_WORKER, ...overrides }
}

const DEFAULT_MESSAGE: OrchMessage = {
  id: 'm-0',
  seq: 0,
  runId: 'r-1',
  type: 'status',
  subject: null,
  body: '',
  fromHandle: 'coordinator',
  toHandle: 'worker',
  fromKey: 'coordinator',
  toKey: 'unknown',
  fromLabel: 'Coordinator',
  toLabel: 'Worker',
  fromProvider: 'coordinator',
  toProvider: 'other',
  fromModel: null,
  toModel: null,
  replyTo: null,
  threadId: null,
  questionStatus: null,
  createdAt: '2024-01-01 00:00:00',
  read: true
}

function message(overrides: Partial<OrchMessage>): OrchMessage {
  return { ...DEFAULT_MESSAGE, ...overrides }
}

function runOf(workers: WorkerMember[], messages: OrchMessage[]): RunDetail {
  return {
    runId: 'r-1',
    objective: 'test objective',
    customName: null,
    coordinatorSessionId: null,
    createdAt: '2024-01-01 00:00:00',
    updatedAt: '2024-01-01 00:01:00',
    workers,
    messages,
    questions: []
  } as RunDetail
}

test('duplicate titles get -2 suffixes by createdAt, oldest keeps the bare handle', () => {
  const model = buildSwarmModel(
    runOf(
      [
        worker({ dispatchId: 'd-new', title: 'Fix Router Bugs', createdAt: '2024-01-02 00:00:00' }),
        worker({ dispatchId: 'd-old', title: 'fix Router  BUGS!', createdAt: '2024-01-01 00:00:00' })
      ],
      []
    )
  )
  const byKey = (key: string) => model.byKey.get(key)
  assert.equal(byKey('d-old')?.handle, 'fix-router-bugs')
  assert.equal(byKey('d-new')?.handle, 'fix-router-bugs-2')
  assert.deepEqual(model.workers.map((m) => m.key), ['d-new', 'd-old']) // both live, newest first
})

test('long titles truncate to 24 chars; empty titles fall back to worker', () => {
  const model = buildSwarmModel(
    runOf(
      [
        worker({ dispatchId: 'd-long', title: 'A Very Long Title That Definitely Exceeds The Limit By Far' }),
        worker({ dispatchId: 'd-empty', title: '??? ---' })
      ],
      []
    )
  )
  const long = model.byKey.get('d-long')?.handle ?? ''
  assert.ok(long.length <= 24, `handle too long: ${long}`)
  assert.equal(long, 'a-very-long-title-that-d')
  assert.equal(model.byKey.get('d-empty')?.handle, 'worker')
})

test('status and retired mapping, plus coordinator member fields', () => {
  const model = buildSwarmModel(
    runOf(
      [
        worker({ dispatchId: 'd-ok', phase: 'succeeded' as WorkerPhase, taskId: 't-a' }),
        worker({ dispatchId: 'd-bad', phase: 'failed' as WorkerPhase, taskId: 't-a' }),
        worker({ dispatchId: 'd-live', phase: 'waiting' as WorkerPhase, taskId: 't-a' })
      ],
      [
        message({ seq: 1, fromKey: 'coordinator', fromModel: 'claude-opus-4' }),
        message({ seq: 2, fromKey: 'coordinator', fromModel: 'claude-haiku' }),
        message({ seq: 3, fromKey: 'd-ok', subject: '  Finished the thing  ' })
      ]
    )
  )
  assert.equal(model.coordinator.status, 'live')
  assert.equal(model.coordinator.retired, false)
  assert.equal(model.coordinator.model, 'claude-opus-4') // first coordinator message wins
  assert.equal(model.coordinator.postCount, 2)
  assert.equal(model.coordinator.lastPostSeq, 2)
  assert.equal(model.coordinator.lastPostSummary, null) // latest message has no subject/body

  const ok = model.byKey.get('d-ok')
  assert.equal(ok?.status, 'done')
  assert.equal(ok?.retired, true)
  assert.equal(ok?.postCount, 1)
  assert.equal(ok?.lastPostSummary, 'Finished the thing')
  assert.equal(ok?.lastPostAt, '2024-01-01 00:00:00')

  assert.equal(model.byKey.get('d-bad')?.status, 'failed')
  assert.equal(model.byKey.get('d-live')?.status, 'live')
  assert.equal(model.byKey.get('d-live')?.retired, false)

  // live first, then the rest newest-first among equals by createdAt
  assert.equal(model.workers[0].key, 'd-live')
})

test('lastPostSummary falls back to first non-empty body line and truncates at 140', () => {
  const bodyLine = 'y'.repeat(200)
  const model = buildSwarmModel(
    runOf([worker({ dispatchId: 'd-1' })], [
      message({ seq: 1, fromKey: 'd-1', body: `\n   \n  ${bodyLine}\nlater line`, subject: null })
    ])
  )
  const member = model.byKey.get('d-1')
  assert.equal(member?.lastPostSummary?.length, 140)
  assert.ok(member?.lastPostSummary?.endsWith('…'))
})

test('task progress counts group by taskId with precedence done > active > failed', () => {
  const model = buildSwarmModel(
    runOf(
      [
        worker({ dispatchId: 'd-1', taskId: 't-mixed', phase: 'succeeded' as WorkerPhase }),
        worker({ dispatchId: 'd-2', taskId: 't-mixed', phase: 'working' as WorkerPhase }),
        worker({ dispatchId: 'd-3', taskId: 't-active', phase: 'blocked' as WorkerPhase }),
        worker({ dispatchId: 'd-4', taskId: 't-active', phase: 'idle' as WorkerPhase }),
        worker({ dispatchId: 'd-5', taskId: 't-dead', phase: 'failed' as WorkerPhase }),
        worker({ dispatchId: 'd-6', taskId: 't-dead', phase: 'failed' as WorkerPhase }),
        worker({ dispatchId: 'd-7', taskId: 't-idle', phase: 'idle' as WorkerPhase })
      ],
      []
    )
  )
  assert.deepEqual(model.tasks, { total: 4, done: 1, active: 2, failed: 1 })
})

test('spanMs uses seq-sorted posts, normalises SQL timestamps, never negative', () => {
  const model = buildSwarmModel(
    runOf([], [
      message({ seq: 2, createdAt: '2024-01-01 00:00:10' }),
      message({ seq: 1, createdAt: '2024-01-01 00:00:00' })
    ])
  )
  assert.equal(model.spanMs, 10_000)
  assert.deepEqual(
    model.posts.map((p) => p.seq),
    [1, 2]
  )

  const backwards = buildSwarmModel(
    runOf([], [
      message({ seq: 1, createdAt: '2024-01-01 00:00:10' }),
      message({ seq: 2, createdAt: '2024-01-01 00:00:00' })
    ])
  )
  assert.equal(backwards.spanMs, 0)

  const lonely = buildSwarmModel(runOf([], [message({ seq: 1 })]))
  assert.equal(lonely.spanMs, 0)
})

test('mention edges aggregate counts, skip unknown keys, self edges, and clamp the index', () => {
  const model = buildSwarmModel(
    runOf(
      [worker({ dispatchId: 'd-1', phase: 'succeeded' as WorkerPhase })],
      [
        message({ seq: 1, fromKey: 'coordinator', toKey: 'd-1' }),
        message({ seq: 2, fromKey: 'coordinator', toKey: 'd-1' }),
        message({ seq: 3, fromKey: 'coordinator', toKey: 'unknown' }),
        message({ seq: 4, fromKey: 'unknown:zz', toKey: 'coordinator' }),
        message({ seq: 5, fromKey: 'd-1', toKey: 'd-1' }),
        message({ seq: 6, fromKey: 'd-1', toKey: 'coordinator' })
      ]
    )
  )
  const all = buildMentionEdges(model, 99)
  assert.deepEqual(all, [
    { fromKey: 'coordinator', toKey: 'd-1', count: 2 },
    { fromKey: 'd-1', toKey: 'coordinator', count: 1 }
  ])
  // ties sort by fromKey
  const tied = buildSwarmModel(
    runOf([worker({ dispatchId: 'd-1' })], [
      message({ seq: 1, fromKey: 'coordinator', toKey: 'd-1' }),
      message({ seq: 2, fromKey: 'd-1', toKey: 'coordinator' })
    ])
  )
  // counts tie -> sorted by fromKey ascending
  assert.deepEqual(buildMentionEdges(tied, 1), [
    { fromKey: 'coordinator', toKey: 'd-1', count: 1 },
    { fromKey: 'd-1', toKey: 'coordinator', count: 1 }
  ])
  assert.deepEqual(buildMentionEdges(model, -1), [])
})

test('hive groups honour the post cutoff: late completion shows as live, late creation is excluded', () => {
  const model = buildSwarmModel(
    runOf(
      [
        // succeeded long ago: Done at the snapshot
        worker({
          dispatchId: 'd-done',
          phase: 'succeeded' as WorkerPhase,
          createdAt: '2024-01-01 00:00:00',
          completedAt: '2024-01-01 00:00:30'
        }),
        // succeeded, but only after the snapshot cutoff: counts as live
        worker({
          dispatchId: 'd-late-done',
          phase: 'succeeded' as WorkerPhase,
          createdAt: '2024-01-01 00:00:00',
          completedAt: '2024-01-03 09:00:00'
        }),
        // failed after the cutoff: also counts as live
        worker({
          dispatchId: 'd-late-fail',
          phase: 'failed' as WorkerPhase,
          createdAt: '2024-01-01 00:00:00',
          completedAt: '2024-01-03 10:00:00'
        }),
        // created after the cutoff: not in the snapshot at all
        worker({ dispatchId: 'd-future', phase: 'working' as WorkerPhase, createdAt: '2024-01-03 08:00:00' })
      ],
      [
        message({ seq: 1, createdAt: '2024-01-01 12:00:00' }),
        message({ seq: 2, createdAt: '2024-01-02 12:00:00' }),
        message({ seq: 3, createdAt: '2024-01-03 12:00:00' })
      ]
    )
  )

  const snapshot = buildHiveGroups(model, 1) // cutoff: 2024-01-02 12:00:00
  assert.deepEqual(
    snapshot.map((g) => [g.id, g.title, g.members.map((m) => m.key)]),
    [
      ['live', 'Working', ['d-late-done', 'd-late-fail']],
      ['done', 'Done', ['d-done']]
    ]
  )

  const full = buildHiveGroups(model, model.posts.length - 1)
  assert.deepEqual(
    full.map((g) => [g.id, g.members.map((m) => m.key)]),
    [
      ['live', ['d-future']],
      ['done', ['d-done', 'd-late-done']],
      ['failed', ['d-late-fail']]
    ]
  )

  // no posts: include everyone; empty live/failed groups drop, done stays
  const empty = buildSwarmModel(
    runOf([worker({ dispatchId: 'd-done', phase: 'succeeded' as WorkerPhase })], [])
  )
  const groups = buildHiveGroups(empty, 0)
  assert.deepEqual(groups.map((g) => g.id), ['done'])
  assert.equal(groups[0].members.length, 1)
})

test('mentionedHandles: recipient first, then body mentions, unique, sender excluded', () => {
  const model = buildSwarmModel(
    runOf(
      [
        worker({ dispatchId: 'd-router', title: 'Route Test Hermes' }),
        worker({ dispatchId: 'd-lint', title: 'Lint All' })
      ],
      []
    )
  )
  const routerHandle = model.byKey.get('d-router')?.handle
  assert.equal(routerHandle, 'route-test-hermes')
  const sender = model.byKey.get('d-lint')?.handle ?? ''

  const msg = message({
    fromKey: 'd-lint',
    toKey: 'd-router',
    subject: `ping @coordinator and @${sender}`,
    body: `hey @Route-Test-Hermes, also @route-test-hermes again, and @nobody-here`
  })
  assert.deepEqual(mentionedHandles(model, msg), [routerHandle, 'coordinator'])
})

test('mentionedHandles ignores unknown recipients', () => {
  const model = buildSwarmModel(runOf([], []))
  assert.deepEqual(
    mentionedHandles(model, message({ fromKey: 'coordinator', toKey: 'unknown', body: 'no mentions' })),
    []
  )
})

test('a worker titled Coordinator still cannot take the reserved handle', () => {
  const model = buildSwarmModel(runOf([worker({ dispatchId: 'd-c', title: 'Coordinator' })], []))
  assert.equal(model.byKey.get('d-c')?.handle, 'coordinator-2')
})

test('handle comes from the @handle · title prefix; planTaskId and shortTitle are derived', () => {
  const model = buildSwarmModel(
    runOf(
      [
        worker({ dispatchId: 'd-parse', title: '@parser · T3 Parse config' }),
        worker({ dispatchId: 'd-colab', title: '@planner · [Colab L4 · qwen] T2 Brainstorm + plan skills' }),
        worker({ dispatchId: 'd-plain', title: 'Fix Router Bugs' })
      ],
      []
    )
  )
  const parse = model.byKey.get('d-parse')
  assert.equal(parse?.handle, 'parser')
  assert.equal(parse?.planTaskId, 'T3')
  assert.equal(parse?.shortTitle, 'Parse config')
  assert.equal(parse?.label, '@parser · T3 Parse config')

  const colab = model.byKey.get('d-colab')
  assert.equal(colab?.handle, 'planner')
  assert.equal(colab?.planTaskId, 'T2')
  assert.equal(colab?.shortTitle, 'Brainstorm + plan skills')

  const plain = model.byKey.get('d-plain')
  assert.equal(plain?.handle, 'fix-router-bugs')
  assert.equal(plain?.planTaskId, null)
  assert.equal(plain?.shortTitle, 'Fix Router Bugs')

  assert.equal(model.coordinator.planTaskId, null)
  assert.equal(model.coordinator.shortTitle, 'Coordinator')
})

test('prefix handles are unique per run; a -r2 retry handle is kept as-is', () => {
  const model = buildSwarmModel(
    runOf(
      [
        worker({ dispatchId: 'd-a', title: '@ui · T8 UI parity', createdAt: '2024-01-01 00:00:00' }),
        worker({ dispatchId: 'd-b', title: '@ui · T8 UI parity again', createdAt: '2024-01-02 00:00:00' }),
        worker({ dispatchId: 'd-r2', title: '@ui-r2 · T8 UI parity', createdAt: '2024-01-03 00:00:00' })
      ],
      []
    )
  )
  assert.equal(model.byKey.get('d-a')?.handle, 'ui')
  assert.equal(model.byKey.get('d-b')?.handle, 'ui-2')
  assert.equal(model.byKey.get('d-r2')?.handle, 'ui-r2')
})

test('swarmRole comes from the handle', () => {
  const model = buildSwarmModel(
    runOf(
      [
        worker({ dispatchId: 'd-v', title: '@verifier · T7 Review data' }),
        worker({ dispatchId: 'd-v2', title: '@verifier-2 · T7 Review data again' }),
        worker({ dispatchId: 'd-r', title: '@reviewer-kit · T7 Review kit' }),
        worker({ dispatchId: 'd-m', title: '@monitor · Watch the team' }),
        worker({ dispatchId: 'd-w', title: '@ui · T8 UI parity' })
      ],
      []
    )
  )
  assert.equal(model.coordinator.swarmRole, 'coordinator')
  assert.equal(model.byKey.get('d-v')?.swarmRole, 'verifier')
  assert.equal(model.byKey.get('d-v2')?.swarmRole, 'verifier')
  assert.equal(model.byKey.get('d-r')?.swarmRole, 'verifier')
  assert.equal(model.byKey.get('d-m')?.swarmRole, 'monitor')
  assert.equal(model.byKey.get('d-w')?.swarmRole, 'worker')
})

test('postTag reads the subject tag, else the message type', () => {
  assert.equal(postTag(message({ subject: '[brief] Owns: src/ui/model.ts' })), 'brief')
  assert.equal(postTag(message({ subject: '  [VERIFY] PASS' })), 'verify')
  assert.equal(postTag(message({ subject: '[ruling] keep it' })), 'ruling')
  assert.equal(postTag(message({ subject: 'plain subject', type: 'worker_done' })), 'done')
  assert.equal(postTag(message({ subject: null, type: 'escalation' })), 'stall')
  assert.equal(postTag(message({ subject: null, type: 'question' })), 'question')
  assert.equal(postTag(message({ subject: 'plain subject', type: 'status' })), null)
  assert.equal(postTag(message({ subject: null, type: 'status' })), null)
  // unknown subject tag falls back to the message type
  assert.equal(postTag(message({ subject: '[nonsense] x', type: 'worker_done' })), 'done')
})

test('mentionedHandles expands @all to every live member except the sender', () => {
  const model = buildSwarmModel(
    runOf(
      [
        worker({ dispatchId: 'd-live', title: '@ui · T8 UI parity', phase: 'working' as WorkerPhase }),
        worker({ dispatchId: 'd-done', title: '@parser · T3 Parse config', phase: 'succeeded' as WorkerPhase })
      ],
      []
    )
  )
  const msg = message({ fromKey: 'd-live', toKey: 'unknown', subject: null, body: 'status for @all' })
  assert.deepEqual(mentionedHandles(model, msg), ['coordinator'])
})

test('mentionedHandles expands @<prefix> groups and @all/@group addresses', () => {
  const model = buildSwarmModel(
    runOf(
      [
        worker({ dispatchId: 'd-fix-1', title: '@fix-1 · T5 Fix one' }),
        worker({ dispatchId: 'd-fix-2', title: '@fix-2 · T5 Fix two' }),
        worker({ dispatchId: 'd-ui', title: '@ui · T8 UI parity' })
      ],
      []
    )
  )
  // inline @fix expands the group (sender excluded)
  const group = message({
    fromKey: 'd-ui',
    toKey: 'unknown',
    subject: 'group',
    body: 'ping @fix please'
  })
  assert.deepEqual(mentionedHandles(model, group), ['fix-1', 'fix-2'])

  // unknown toKey but the address is @all
  const all = message({
    fromKey: 'd-ui',
    toKey: 'unknown',
    toHandle: '@all',
    toLabel: '@all',
    subject: null,
    body: ''
  })
  assert.deepEqual(mentionedHandles(model, all), ['coordinator', 'fix-1', 'fix-2'])

  // unknown toKey but the address is a group
  const toGroup = message({
    fromKey: 'd-ui',
    toKey: 'unknown',
    toHandle: '@fix',
    toLabel: '@fix',
    subject: null,
    body: ''
  })
  assert.deepEqual(mentionedHandles(model, toGroup), ['fix-1', 'fix-2'])

  // an exact handle still wins over group expansion
  const exact = message({
    fromKey: 'd-ui',
    toKey: 'unknown',
    toHandle: '@fix-1',
    toLabel: '@fix-1',
    subject: null,
    body: '@fix-1'
  })
  assert.deepEqual(mentionedHandles(model, exact), ['fix-1'])
})


test('stopped workers are retired, not live', () => {
  const run = {
    runId: 'r', objective: 'o', coordinatorSessionId: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    workers: [{ ...DEFAULT_WORKER, dispatchId: 'd-stop', taskId: 't-stop', title: '@old · T1 thing', phase: 'stopped' as WorkerPhase }],
    messages: [], questions: []
  } as RunDetail
  const m = buildSwarmModel(run)
  const w = m.byKey.get('d-stop')!
  assert.equal(w.status, 'failed')
  assert.equal(w.retired, true)
  assert.equal(m.tasks.active, 0)
})
