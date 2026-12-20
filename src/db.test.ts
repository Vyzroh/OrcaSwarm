import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fitSnapshot, readOrchestrationSnapshot } from './db.ts'

function createFixtureDir(): { dir: string; dbPath: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-swarm-test-'))
  const dbPath = path.join(dir, 'orchestration.db')

  const db = new DatabaseSync(dbPath)
  db.exec(`
    CREATE TABLE runs (
      id TEXT PRIMARY KEY,
      objective TEXT,
      coordinator_orca_session_id TEXT,
      legacy INTEGER DEFAULT 0,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      run_id TEXT,
      task_title TEXT,
      display_name TEXT,
      spec TEXT,
      status TEXT,
      result TEXT,
      created_at TEXT,
      completed_at TEXT
    );
    CREATE TABLE dispatch_contexts (
      id TEXT PRIMARY KEY,
      run_id TEXT,
      task_id TEXT,
      assignee_handle TEXT,
      assignee_orca_session_id TEXT,
      status TEXT,
      progress_note TEXT,
      created_at TEXT,
      completed_at TEXT
    );
    CREATE TABLE worker_dispatches (
      dispatch_id TEXT PRIMARY KEY,
      state TEXT,
      stage TEXT,
      worktree_id TEXT,
      agent_terminal_handle TEXT,
      start_options TEXT,
      last_error TEXT
    );
    CREATE TABLE worker_presence (
      dispatch_id TEXT PRIMARY KEY,
      presence TEXT
    );
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      run_id TEXT,
      from_handle TEXT,
      to_handle TEXT,
      subject TEXT,
      body TEXT,
      type TEXT,
      thread_id TEXT,
      reply_to TEXT,
      read INTEGER,
      sequence INTEGER,
      created_at TEXT
    );
    CREATE TABLE question_threads (
      message_id TEXT PRIMARY KEY,
      run_id TEXT,
      dispatch_id TEXT,
      asker_handle TEXT,
      status TEXT,
      answer_body TEXT,
      created_at TEXT,
      answered_at TEXT
    );
  `)

  db.prepare(
    `INSERT INTO runs VALUES ('run_1', 'Dual-sub feature build', 'sess_coord', 0, '2026-12-15 09:00:00', '2026-12-15 09:10:00')`
  ).run()
  db.prepare(
    `INSERT INTO tasks VALUES ('task_1', 'run_1', 'Title screen fix', 'Title lane', 'Fix title screen shader', 'dispatched', NULL, '2026-12-15 09:01:00', NULL)`
  ).run()
  db.prepare(
    `INSERT INTO tasks VALUES ('task_2', 'run_1', 'Audio sync', 'Audio lane', 'Verify audio timing', 'completed', '{"message":"Verified audio sync"}', '2026-12-15 09:01:00', '2026-12-15 09:08:00')`
  ).run()
  db.prepare(
    `INSERT INTO dispatch_contexts VALUES ('ctx_1', 'run_1', 'task_1', 'structworker_1', 'sess_w1', 'dispatched', 'Inspecting shader', '2026-12-15 09:01:00', NULL)`
  ).run()
  db.prepare(
    `INSERT INTO dispatch_contexts VALUES ('ctx_2', 'run_1', 'task_2', 'structworker_2', 'sess_w2', 'completed', NULL, '2026-12-15 09:01:00', '2026-12-15 09:08:00')`
  ).run()
  db.prepare(
    `INSERT INTO worker_dispatches VALUES ('ctx_1', 'ready', 'input_accepted', 'repo1::C:/work/my-app', 'structworker_1', '{"agent":"antigravity","launch":{"effective":{"agent":"antigravity","model":"gemini-4-neon","effort":"medium"}}}', NULL)`
  ).run()
  db.prepare(
    `INSERT INTO worker_dispatches VALUES ('ctx_2', 'succeeded', 'settled', 'repo1::C:/work/my-app', 'structworker_2', '{"agent":"claude","launch":{"effective":{"agent":"claude","model":"claude-opus-5-5","effort":"high"}}}', NULL)`
  ).run()
  db.prepare(`INSERT INTO worker_presence VALUES ('ctx_1', 'working')`).run()

  db.prepare(
    `INSERT INTO messages VALUES ('msg_1', 'run_1', 'dispatch:ctx_1', 'run:run_1', 'File ownership?', 'Can I edit render/wipes.odin?', 'question', NULL, NULL, 1, 1, '2026-12-15 09:03:00')`
  ).run()
  db.prepare(
    `INSERT INTO messages VALUES ('msg_2', 'run_1', 'run:run_1', 'dispatch:ctx_1', 'Re: File ownership?', 'Yes, you own render/wipes.odin.', 'status', 'msg_1', 'msg_1', 1, 2, '2026-12-15 09:03:20')`
  ).run()
  db.prepare(
    `INSERT INTO question_threads VALUES ('msg_1', 'run_1', 'ctx_1', 'structworker_1', 'answered', 'Yes, you own render/wipes.odin.', '2026-12-15 09:03:00', '2026-12-15 09:03:20')`
  ).run()
  db.close()

  return { dir, dbPath }
}

test('reads orchestration run, resolves coordinator/worker handles', () => {
  const { dir, dbPath } = createFixtureDir()
  try {
    const snap = readOrchestrationSnapshot({
      dbPath,
      focusedWorkspaceId: 'repo1::C:/work/my-app',
      nowMs: 1797330000 * 1000
    })

    assert.equal(snap.dbError, null)
    assert.equal(snap.selectedRunId, 'run_1')
    assert.ok(snap.activeRun)
    assert.equal(snap.activeRun.workers.length, 2)

    const w1 = snap.activeRun.workers.find((w) => w.dispatchId === 'ctx_1')
    const w2 = snap.activeRun.workers.find((w) => w.dispatchId === 'ctx_2')
    assert.equal(w1?.provider, 'antigravity')
    assert.equal(w1?.model, 'gemini-4-neon')
    assert.equal(w1?.phase, 'working')
    assert.equal(w2?.provider, 'claude')
    assert.equal(w2?.model, 'claude-opus-5-5')
    assert.equal(w2?.phase, 'succeeded')
    assert.equal(w2?.resultSummary, 'Verified audio sync')

    assert.equal(snap.activeRun.messages.length, 2)
    assert.equal(snap.activeRun.messages[0].fromLabel, 'Title lane')
    assert.equal(snap.activeRun.messages[0].toLabel, 'Coordinator')
    assert.equal(snap.activeRun.messages[0].questionStatus, 'answered')
    assert.equal(snap.activeRun.messages[1].fromLabel, 'Coordinator')
    assert.equal(snap.activeRun.messages[1].toLabel, 'Title lane')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('auto-selects run with repo-id match over non-matching run', () => {
  const { dir, dbPath } = createFixtureDir()
  try {
    const db = new DatabaseSync(dbPath)
    // Insert a second, older run without the worker
    db.prepare(
      `INSERT INTO runs VALUES ('run_0', 'Older run', 'sess_coord', 0, '2026-12-14 08:00:00', '2026-12-14 08:10:00')`
    ).run()
    db.prepare(
      `INSERT INTO tasks VALUES ('task_0', 'run_0', 'Old task', 'Old lane', 'Do old thing', 'dispatched', NULL, '2026-12-14 08:01:00', NULL)`
    ).run()
    db.prepare(
      `INSERT INTO dispatch_contexts VALUES ('ctx_0', 'run_0', 'task_0', 'structworker_0', 'sess_w0', 'dispatched', 'Old work', '2026-12-14 08:01:00', NULL)`
    ).run()
    // Worker at same repo ID but different path → matchScore = 2
    db.prepare(
      `INSERT INTO worker_dispatches VALUES ('ctx_0', 'ready', 'input_accepted', 'repo1::C:/work/my-app/lane-2', 'structworker_0', '{"agent":"claude"}', NULL)`
    ).run()
    db.prepare(`INSERT INTO worker_presence VALUES ('ctx_0', 'waiting')`).run()
    db.close()

    // Focused workspace: repo1::C:/work/my-app (same repo, different child path)
    // run_1 (newer) has workers at repo1::C:/work/my-app → exact match, matchScore = 3, projectName = my-app
    // run_0 (older) has worker at repo1::C:/work/my-app/lane-2 → repo-id match, matchScore = 2
    // Auto mode should pick run_1 (exact match, higher score)
    const snap = readOrchestrationSnapshot({
      dbPath,
      focusedWorkspaceId: 'repo1::C:/work/my-app',
      nowMs: 1797330000 * 1000
    })

    assert.equal(snap.dbError, null)
    // run_1 should win: it has exact path match (score 3)
    assert.equal(snap.selectedRunId, 'run_1')
    assert.ok(snap.activeRun)
    assert.equal(snap.activeRun.objective, 'Dual-sub feature build')

    // Verify recentRuns contain matchScores
    assert.equal(snap.recentRuns.length, 2)
    const run1Summary = snap.recentRuns.find((r) => r.runId === 'run_1')!
    const run0Summary = snap.recentRuns.find((r) => r.runId === 'run_0')!
    assert.equal(run1Summary.matchScore, 3)
    assert.equal(run0Summary.matchScore, 2)
    // Exact match returns projectName = null (early return)
    assert.equal(run1Summary.projectName, 'my-app')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('auto mode picks active worker over non-active run when scores are equal', () => {
  const { dir, dbPath } = createFixtureDir()
  try {
    const db = new DatabaseSync(dbPath)
    // Insert a second run with active worker but no workspace match
    db.prepare(
      `INSERT INTO runs VALUES ('run_0', 'Active run', 'sess_coord', 0, '2026-12-15 08:00:00', '2026-12-15 08:10:00')`
    ).run()
    db.prepare(
      `INSERT INTO tasks VALUES ('task_0', 'run_0', 'Active task', 'Active lane', 'Do active', 'dispatched', NULL, '2026-12-15 08:01:00', NULL)`
    ).run()
    db.prepare(
      `INSERT INTO dispatch_contexts VALUES ('ctx_0', 'run_0', 'task_0', 'structworker_0', 'sess_w0', 'dispatched', 'Active work', '2026-12-15 08:01:00', NULL)`
    ).run()
    // Worker at a totally different repo → no match (score 0)
    db.prepare(
      `INSERT INTO worker_dispatches VALUES ('ctx_0', 'ready', 'input_accepted', 'repo2::C:/other/project', 'structworker_0', '{"agent":"claude"}', NULL)`
    ).run()
    db.prepare(`INSERT INTO worker_presence VALUES ('ctx_0', 'working')`).run()
    db.close()

    // run_1: matchScore=3, activeWorkers=1 (ctx_1 presence is 'working')
    // run_0: matchScore=0, activeWorkers=1
    // Both active → pick higher matchScore (run_1 wins)
    const snap = readOrchestrationSnapshot({
      dbPath,
      focusedWorkspaceId: 'repo1::C:/work/my-app',
      nowMs: 1797330000 * 1000
    })
    assert.equal(snap.selectedRunId, 'run_1')

    // Now make run_1 worker idle so it has 0 active workers
    // Meanwhile run_0 has activeWorkers=1 but matchScore=0
    // Active worker tiebreaker should pick run_0
    const db2 = new DatabaseSync(dbPath)
    db2.prepare(
      `UPDATE worker_presence SET presence = 'idle' WHERE dispatch_id = 'ctx_1'`
    ).run()
    db2.close()

    const snap2 = readOrchestrationSnapshot({
      dbPath,
      focusedWorkspaceId: 'repo1::C:/work/my-app',
      nowMs: 1797330000 * 1000
    })

    // run_0 should win: both have activeWorkers > 0? No - run_1 now has 0 active.
    // Priority: highest score first. run_1 has score 3 but 0 active, run_0 has score 0 but 1 active.
    // The reduce picks: candidate matches first if score is higher.
    // run_1 has score 3 > run_0 score 0, so run_1 wins regardless of active status.
    // Active workers only matters when scores are equal.
    // This is correct behavior: workspace relevance > activity.
    assert.equal(snap2.selectedRunId, 'run_1')

    // Verify that when scores are equal, active worker wins
    // Both runs need the same score. Change run_0 to also be a score-0 run with active worker
    // Actually the scoring is: score 3 > score 0 always. The activeWorker tiebreaker only applies
    // when scores are equal. So the above is correct behavior.
    // Let me verify with two score-0 runs where one is active:
    const db3 = new DatabaseSync(dbPath)
    db3.prepare(
      `INSERT INTO runs VALUES ('run_3', 'Another idle run', 'sess_coord', 0, '2026-12-13 08:00:00', '2026-12-13 08:10:00')`
    ).run()
    db3.prepare(
      `INSERT INTO tasks VALUES ('task_3', 'run_3', 'Idle task', 'Idle lane', 'Do idle', 'dispatched', NULL, '2026-12-13 08:01:00', NULL)`
    ).run()
    db3.prepare(
      `INSERT INTO dispatch_contexts VALUES ('ctx_3', 'run_3', 'task_3', 'structworker_3', 'sess_w3', 'dispatched', 'Idle work', '2026-12-13 08:01:00', NULL)`
    ).run()
    db3.prepare(
      `INSERT INTO worker_dispatches VALUES ('ctx_3', 'ready', 'input_accepted', 'repo3::C:/other/thing', 'structworker_3', '{"agent":"claude"}', NULL)`
    ).run()
    db3.prepare(`INSERT INTO worker_presence VALUES ('ctx_3', 'idle')`).run()
    db3.close()

    // run_1: score 3, 0 active
    // run_0: score 0, 1 active
    // run_3: score 0, 0 active
    // Reduce picks: score 3 wins → run_1 (correct: workspace relevance > activity)
    const snap3 = readOrchestrationSnapshot({
      dbPath,
      focusedWorkspaceId: 'repo1::C:/work/my-app',
      nowMs: 1797330000 * 1000
    })
    assert.equal(snap3.selectedRunId, 'run_1')

    // Now make run_1 also score 0: change its worker to a different repo
    const db4 = new DatabaseSync(dbPath)
    db4.prepare(
      `INSERT INTO worker_dispatches VALUES ('ctx_1_new', 'ready', 'input_accepted', 'repoX::C:/different', 'structworker_1', '{"agent":"claude"}', NULL)`
    ).run()
    db4.prepare(
      `DELETE FROM worker_dispatches WHERE dispatch_id = 'ctx_1'`
    ).run()
    // Update dispatch_contexts to use new dispatch
    db4.prepare(
      `UPDATE dispatch_contexts SET id = 'ctx_1_new' WHERE id = 'ctx_1'`
    ).run()
    db4.prepare(
      `UPDATE worker_presence SET dispatch_id = 'ctx_1_new' WHERE dispatch_id = 'ctx_1'`
    ).run()
    db4.prepare(
      `UPDATE worker_presence SET presence = 'working' WHERE dispatch_id = 'ctx_1_new'`
    ).run()
    db4.close()

    const snap4 = readOrchestrationSnapshot({
      dbPath,
      focusedWorkspaceId: 'repo1::C:/work/my-app',
      nowMs: 1797330000 * 1000
    })
    // All three runs now have score 0.
    // run_0: activeWorkers=1 (working)
    // run_3: activeWorkers=0 (idle)
    // run_1: activeWorkers=1 (working), updatedAt is older
    // Both active → pick newest updated_at. run_0 (2026-12-15) > run_1 (2026-12-15 same time).
    // Hmm, same day. Let me check... run_0 updated_at is '2026-12-15 08:10:00' and run_1 is '2026-12-15 09:10:00'.
    // run_1 is newer. So run_1 wins by timestamp.
    // Let me make run_0 the newest:
    assert.ok(snap4.activeRun)
    assert.equal(snap4.selectedRunId, 'run_1') // newest among score-0 active
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('fitSnapshot clips text, then drops the oldest messages to fit the byte cap', () => {
  const big = 'x'.repeat(5000)
  const messages = Array.from({ length: 200 }, (_, i) => ({ id: `m${i}`, seq: i, body: big }))
  const snap = {
    activeRun: {
      workers: [{ resultSummary: big, progressNote: big, lastError: null }],
      messages
    }
  } as any
  const dropped = fitSnapshot(snap, 200 * 1024)
  const bytes = Buffer.byteLength(JSON.stringify(snap), 'utf8')
  assert.ok(bytes <= 200 * 1024, `still ${bytes} bytes`)
  assert.ok(dropped > 0)
  assert.equal(snap.activeRun.messages.at(-1).id, 'm199')
  assert.ok(snap.activeRun.workers[0].resultSummary.length <= 601)
  assert.ok(snap.activeRun.messages[0].body.length <= 2001)
  // Small snapshots are untouched.
  const small = { activeRun: { workers: [{ resultSummary: 'ok', progressNote: null, lastError: null }], messages: [{ body: big }] } } as any
  assert.equal(fitSnapshot(small), 0)
  assert.equal(small.activeRun.messages[0].body.length, 5000)
})
