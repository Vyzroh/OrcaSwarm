// The repo tsconfig has no @types/node in `types` (src/ui/model.test.ts hits the
// same TS2591), so these Node builtin imports are suppressed locally.
// @ts-expect-error node builtins are not typed in this project
import assert from 'node:assert/strict'
// @ts-expect-error node builtins are not typed in this project
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
// @ts-expect-error node builtins are not typed in this project
import os from 'node:os'
// @ts-expect-error node builtins are not typed in this project
import path from 'node:path'
// @ts-expect-error node builtins are not typed in this project
import test from 'node:test'
import { findLedgerForRun, parseLedger } from './ledger.ts'

// The sample ledger from skills/swarm/references/ledger-format.md.
const SAMPLE = `# Swarm ledger — plan: docs/swarm/plans/2026-12-17-orca-swarm.md
run: run_5f514e9929f4
spec: docs/swarm/specs/2026-12-17-orca-swarm.md
started: 2026-12-17T18:00:00Z

## Tasks
- [x] T1 @coordinator — Contracts | status: done
- [ ] T2 @swarm-core feature — Entry + dispatch skills | status: working | dispatch: ctx_ab12 | agent: claude/claude-sonnet-5-5/medium | review: trusted
- [ ] T3 @planner small — Brainstorm + plan skills | status: review | dispatch: ctx_cd34 | agent: freebuff | review: pending
- [ ] T8 @ui feature — UI parity | status: todo | after: T7

## Rulings
- Ruling: T3 keeps spec and plan as separate files — the plugin links both — merging later is a rename

## Log
- 2026-12-17T18:05:00Z T2 dispatched → ctx_ab12 (claude sonnet medium)
`

const LEDGER_PATH = 'C:/work/repo/.swarm/2026-12-17-orca-swarm/progress.md'
const MTIME = 1_797_460_000_000

function parse(text: string): ReturnType<typeof parseLedger> {
  return parseLedger(text, LEDGER_PATH, MTIME)
}

test('parses the ledger-format.md sample', () => {
  const ledger = parse(SAMPLE)

  assert.equal(ledger.ledgerPath, LEDGER_PATH)
  assert.equal(ledger.planPath, 'docs/swarm/plans/2026-12-17-orca-swarm.md')
  assert.equal(ledger.runId, 'run_5f514e9929f4')
  assert.equal(ledger.specPath, 'docs/swarm/specs/2026-12-17-orca-swarm.md')
  assert.equal(ledger.startedAt, '2026-12-17T18:00:00Z')
  assert.equal(ledger.updatedAtMs, MTIME)
  assert.equal(ledger.tasks.length, 4)

  const [t1, t2, t3, t8] = ledger.tasks
  assert.deepEqual(t1, {
    id: 'T1',
    handle: 'coordinator',
    taskClass: null,
    title: 'Contracts',
    checked: true,
    status: 'done',
    dispatchId: null,
    agent: null,
    review: null,
    after: [],
    commit: null,
    extra: {}
  })
  assert.equal(t2.id, 'T2')
  assert.equal(t2.handle, 'swarm-core')
  assert.equal(t2.taskClass, 'feature')
  assert.equal(t2.title, 'Entry + dispatch skills')
  assert.equal(t2.status, 'working')
  assert.equal(t2.dispatchId, 'ctx_ab12')
  assert.equal(t2.agent, 'claude/claude-sonnet-5-5/medium')
  assert.equal(t2.review, 'trusted')
  assert.equal(t3.taskClass, 'small')
  assert.equal(t3.status, 'review')
  assert.equal(t3.agent, 'freebuff')
  assert.equal(t3.review, 'pending')
  assert.equal(t8.checked, false)
  assert.equal(t8.status, 'todo')
  assert.deepEqual(t8.after, ['T7'])

  assert.deepEqual(ledger.rulings, [
    {
      decision: 'T3 keeps spec and plan as separate files',
      why: 'the plugin links both',
      cost: 'merging later is a rename'
    }
  ])
  assert.deepEqual(ledger.log, [
    { at: '2026-12-17T18:05:00Z', text: 'T2 dispatched → ctx_ab12 (claude sonnet medium)' }
  ])
})

test('tolerates CRLF line endings', () => {
  const crlf = parse(SAMPLE.replace(/\n/g, '\r\n'))
  assert.equal(crlf.runId, 'run_5f514e9929f4')
  assert.equal(crlf.tasks.length, 4)
  assert.equal(crlf.tasks[1].title, 'Entry + dispatch skills')
  assert.equal(crlf.rulings.length, 1)
  assert.equal(crlf.log.length, 1)
})

test("tolerates '-' instead of the em dash in the title line and task separator", () => {
  const hyphenated = parse(
    SAMPLE.replace('— plan:', '- plan:').replace(/ — /g, ' - ')
  )
  assert.equal(hyphenated.planPath, 'docs/swarm/plans/2026-12-17-orca-swarm.md')
  assert.equal(hyphenated.tasks.length, 4)
  assert.equal(hyphenated.tasks[0].title, 'Contracts')
  assert.equal(hyphenated.tasks[1].taskClass, 'feature')
  assert.equal(hyphenated.tasks[1].title, 'Entry + dispatch skills')
})

test('tolerates extra spaces around the separators and header keys', () => {
  const spaced = parse(`#  Swarm ledger   —   plan:   docs/swarm/plans/x.md
run:    run_abc
spec:docs/swarm/specs/x.md

##   Tasks
-  [x]  T4  @parser   small   —   Parse   config   |   status:   done   |   commit:   abc123
`)
  assert.equal(spaced.planPath, 'docs/swarm/plans/x.md')
  assert.equal(spaced.runId, 'run_abc')
  assert.equal(spaced.specPath, 'docs/swarm/specs/x.md')
  assert.equal(spaced.startedAt, null)
  assert.equal(spaced.tasks.length, 1)
  assert.equal(spaced.tasks[0].title, 'Parse   config')
  assert.equal(spaced.tasks[0].taskClass, 'small')
  assert.equal(spaced.tasks[0].status, 'done')
  assert.equal(spaced.tasks[0].commit, 'abc123')
})

test('missing tail: status comes from the checkbox, class is optional', () => {
  const ledger = parse(`# Swarm ledger — plan: plan.md
## Tasks
- [ ] T5 @solo — No tail here
- [x] T6 @solo feature — Done already
- [ ] T7 @solo small
`)
  assert.equal(ledger.tasks.length, 2) // the bare line has no title, so it is ignored
  assert.deepEqual(
    ledger.tasks.map((t) => [t.id, t.taskClass, t.title, t.status, t.review, t.after]),
    [
      ['T5', null, 'No tail here', 'todo', null, []],
      ['T6', 'feature', 'Done already', 'done', null, []]
    ]
  )
  assert.equal(ledger.runId, null)
  assert.equal(ledger.specPath, null)
  assert.equal(ledger.startedAt, null)
})

test('unknown tail keys land in extra; known keys are normalised', () => {
  const ledger = parse(`# Swarm ledger — plan: plan.md
run: run_x
## Tasks
- [ ] T2 @ui feature — UI parity | owner: alice | STATUS: Working | estimate: 3d | after: t7, T8 | dispatch: ctx_9 | commit: deadbeef
`)
  const task = ledger.tasks[0]
  assert.equal(task.status, 'working')
  assert.deepEqual(task.after, ['T7', 'T8'])
  assert.equal(task.dispatchId, 'ctx_9')
  assert.equal(task.commit, 'deadbeef')
  assert.deepEqual(task.extra, { owner: 'alice', estimate: '3d' })
})

test('invalid status falls back to the checkbox default', () => {
  const ledger = parse(`# Swarm ledger — plan: plan.md
## Tasks
- [ ] T1 @a — one | status: in-progress
- [x] T2 @b — two | status: nope
`)
  assert.equal(ledger.tasks[0].status, 'todo')
  assert.equal(ledger.tasks[1].status, 'done')
})

test('rulings may have 1, 2 or 3 parts', () => {
  const ledger = parse(`# Swarm ledger — plan: plan.md
## Rulings
- Ruling: only a decision
- Ruling: decision two — because
- Ruling: decision three — because — cost
`)
  assert.deepEqual(ledger.rulings, [
    { decision: 'only a decision', why: null, cost: null },
    { decision: 'decision two', why: 'because', cost: null },
    { decision: 'decision three', why: 'because', cost: 'cost' }
  ])
})

test('content outside the known sections is ignored', () => {
  const ledger = parse(`# Swarm ledger — plan: plan.md
run: run_x
random: not a header key we use

## Notes
- [ ] T9 @ghost — should not parse
- Ruling: nor this

## Log
- [ ] T9 @ghost — task line in the log section
- 2026-12-17T18:05:00Z real log line
`)
  assert.equal(ledger.tasks.length, 0)
  assert.equal(ledger.rulings.length, 0)
  assert.deepEqual(ledger.log, [{ at: '2026-12-17T18:05:00Z', text: 'real log line' }])
})

test('empty text yields an empty ledger, not an error', () => {
  const ledger = parse('')
  assert.equal(ledger.planPath, null)
  assert.equal(ledger.runId, null)
  assert.deepEqual(ledger.tasks, [])
  assert.deepEqual(ledger.rulings, [])
  assert.deepEqual(ledger.log, [])
  assert.equal(ledger.updatedAtMs, MTIME)
})

function writeLedger(root: string, plan: string, body: string, mtimeMs: number): string {
  const dir = path.join(root, '.swarm', plan)
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'progress.md')
  writeFileSync(file, body, 'utf8')
  const when = new Date(mtimeMs)
  utimesSync(file, when, when)
  return file
}

test('findLedgerForRun picks the ledger whose run id matches', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'orca-swarm-ledger-'))
  try {
    const repoA = path.join(root, 'repo-a')
    const repoB = path.join(root, 'repo-b')
    const missing = path.join(root, 'does-not-exist')
    mkdirSync(repoA, { recursive: true })
    mkdirSync(repoB, { recursive: true })

    const fileA = writeLedger(repoA, 'plan-a', '# Swarm ledger — plan: plan-a.md\nrun: run_a\n', 1_000_000)
    const fileB = writeLedger(repoB, 'plan-b', '# Swarm ledger — plan: plan-b.md\nrun: run_b\n', 2_000_000)

    const b = findLedgerForRun([repoA, repoB, missing], 'run_b')
    assert.equal(b?.runId, 'run_b')
    assert.equal(b?.ledgerPath, fileB)
    assert.equal(b?.planPath, 'plan-b.md')

    const a = findLedgerForRun([missing, repoA, repoA], 'run_a')
    assert.equal(a?.ledgerPath, fileA)

    assert.equal(findLedgerForRun([repoA, repoB], 'run_zzz'), null)
    assert.equal(findLedgerForRun([], 'run_a'), null)
    assert.equal(findLedgerForRun([missing], 'run_a'), null)
    assert.equal(findLedgerForRun([repoA], ''), null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('findLedgerForRun returns the newest matching ledger when several match', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'orca-swarm-ledger-'))
  try {
    const repo = path.join(root, 'repo')
    mkdirSync(repo, { recursive: true })
    writeLedger(repo, 'plan-old', '# Swarm ledger — plan: old.md\nrun: run_x\n', 1_000_000)
    const newest = writeLedger(repo, 'plan-new', '# Swarm ledger — plan: new.md\nrun: run_x\n', 3_000_000)

    const found = findLedgerForRun([repo], 'run_x')
    assert.equal(found?.ledgerPath, newest)
    assert.equal(found?.planPath, 'new.md')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('findLedgerForRun skips broken entries without throwing', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'orca-swarm-ledger-'))
  try {
    const repo = path.join(root, 'repo')
    mkdirSync(path.join(repo, '.swarm', 'empty-plan'), { recursive: true })
    writeFileSync(path.join(repo, '.swarm', 'not-a-dir'), 'x', 'utf8')
    writeLedger(repo, 'plan-a', '# Swarm ledger — plan: a.md\nrun: run_a\n', 1_000_000)

    assert.equal(findLedgerForRun([repo], 'run_a')?.runId, 'run_a')
    assert.equal(findLedgerForRun([repo], 'run_none'), null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('parses the optional title header', () => {
  const l = parseLedger('# Swarm ledger — plan: p.md\ntitle: My plan\nrun: run_1\n\n## Tasks\n', 'x', 0)
  assert.equal(l.title, 'My plan')
  assert.equal(l.runId, 'run_1')
  assert.equal(parseLedger('# Swarm ledger — plan: p.md\n', 'x', 0).title, null)
})
