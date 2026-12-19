// Usage: node tools/preview/snapshot.mjs <runId> <out.json>  — dump a real Orca snapshot for the preview harness.
import fs from 'node:fs'
import { readOrchestrationSnapshot } from '../../src/db.ts'
const [runId, out] = process.argv.slice(2)
const snap = readOrchestrationSnapshot({ selectionMode: runId ? 'manual' : 'auto', selectedRunId: runId || null })
fs.writeFileSync(out, JSON.stringify(snap))
console.log(`run=${snap.activeRun?.runId} members=${snap.activeRun?.workers?.length ?? '?'} msgs=${snap.activeRun?.messages?.length ?? '?'} plan=${!!snap.plan} dbError=${snap.dbError}`)
