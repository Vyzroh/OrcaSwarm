---
name: swarm-tdd
description: Use when the swarm implements any behaviour - features, fixes, refactors. Defines the red-green-refactor cycle workers follow, how the coordinator writes TDD steps into briefs with exact test names, and how reviewers verify by re-running tests instead of trusting reports.
---

# Swarm TDD

No production code without a failing test first. A worker that writes code
before the test deletes the code and starts over; "keep it as reference" is
testing after. The cycle is the deliverable, not a style preference.

Binding: `skills/swarm/references/conventions.md` (briefs, post tags) and the
CLAUDE.md Orca rules. Workers run tests themselves; the coordinator and
verifiers re-run them.

## This repo's test pattern (no build step, no flags)

Tests use `node:test` and `node:assert/strict`, live next to the code as
`<name>.test.ts`, and import the module **with the `.ts` extension**:

```typescript
import assert from 'node:assert/strict'
import test from 'node:test'
import { parseLedger } from './ledger.ts'
```

Run one file or the whole suite with plain `node --test` — Node 26 strips
types natively, so never pass `--experimental-strip-types` and never compile
first:

```sh
node --test src/ledger.test.ts     # one file
node --test src/ src/ui/           # whole suite
```

Extension-less relative imports (`from './db'`) break under `node --test` with
`ERR_MODULE_NOT_FOUND`; always write `./x.ts`. Type-check separately with
`npx -y -p typescript tsc -p .` — a green test run is not a green type check.

## The cycle (worker side)

1. **RED — write one failing test.** Name it after the behaviour
   (`test('retries failed operations 3 times', ...)`), one behaviour per test,
   asserting on real return values, not mock call counts. The brief supplies
   the exact test name and case values; the worker does not invent new ones
   without posting a `[fix]`-style note back.
2. **Verify RED.** Run the file. The test must *fail* (assertion mismatch), not
   *error* (typo, bad import). A test that passes immediately tests existing
   behaviour — fix the test, not the code.
3. **GREEN — minimal code.** Simplest change that passes. No extra options, no
   "while I'm here" improvements, no code paths the test does not exercise.
4. **Verify GREEN.** Re-run the file, then the whole suite
   (`node --test src/ src/ui/`) plus `npx -y -p typescript tsc -p .`. A failure the worker
   did not cause still goes in its report, by name.
5. **REFACTOR.** Only after green: remove duplication, rename, extract
   helpers. Tests stay green throughout; no new behaviour sneaks in.
6. Repeat for the next test in the brief's list.

Bugs follow the same rule: reproduce with a failing test first
(see `swarm-debug`), then fix.

## Briefs carry the tests (coordinator side)

When planning (see `swarm-plan`), write the TDD steps into each task block and
then into the brief at `.swarm/<plan>/briefs/T<n>.md`:

- List each test by its **exact name** and the case it covers, with exact spec
  values (inputs and expected outputs verbatim). A free-pool worker must be
  able to write the test without re-reading the spec.
- State the expected RED failure shape ("fails with `expected … got
  undefined`") so the worker can tell a correct failure from a typo.
- State the verify commands with their pass meaning:
  `node --test src/<area>/<file>.test.ts` passes, whole-suite
  `node --test src/ src/ui/` passes, `npx -y -p typescript tsc -p .` exits clean.
- One test per behaviour; if the brief lists "and" in a test name, split it
  into two tests before dispatch.

Docs, data and pure-config tasks skip TDD but keep a verify command
(line count, lint, link check).

## Verifiers re-run, they do not trust

Review (coordinator or `@verifier`/`gate` worker) never accepts a `[done]`
report's claim about tests:

- Re-run the task's verify command here, in the worktree that produced the
  diff — not just the named file, the suite command from the brief.
- Read the diff for tests that assert nothing, test mocks instead of the
  module, or a test added in the same commit as the fix it "covers" without
  ever having failed.
- Ask the author for the RED run output when the brief required TDD and the
  report does not show it. No RED evidence and a green suite is a FAIL, not a
  pass.
- Findings go back as a `[verify]` post (PASS/FAIL first, then numbered
  points), per `conventions.md`.

## Reports stay honest

A worker's `[done]` report lists: tests written (exact names), the RED output
it saw, the GREEN output, suite and type-check results. A red test that
scrolled past unmentioned falsifies the report by omission. Coordinators
re-run anyway; verifiers re-run always.

## Red flags

| Thought | Reality |
|---|---|
| "Too simple to test" | Simple code breaks; the test takes a minute. |
| "I'll add tests after it works" | Tests written after pass immediately and prove nothing. |
| "Test errored, but it's basically failing" | An error is a wrong failure. Fix the test until it fails cleanly. |
| "The report says tests pass" | Re-run the suite here before marking done. |
| "Import it the tidy way, `./ledger`" | This repo needs `./ledger.ts` under `node --test`. |
| "Green file, mark done" | Green suite and clean `tsc --noEmit` decide, not one file. |

Adapted from obra/superpowers (MIT).
