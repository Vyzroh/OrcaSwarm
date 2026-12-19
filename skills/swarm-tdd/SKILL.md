---
name: swarm-tdd
description: Use when the swarm implements any behaviour - features, fixes, refactors. Defines the red-green-refactor cycle workers follow, how the coordinator writes TDD steps into briefs with exact test names, and how reviewers verify by re-running tests instead of trusting reports.
---

# Swarm TDD

No production code without a failing test first. A worker that writes code
before the test deletes the code and starts over; "keep it as reference" is
testing after. The cycle is the deliverable, not a style preference.

Binding: `skills/swarm/references/conventions.md` (briefs, post tags) and
`skills/swarm/references/dispatch.md` (how workers run). Workers run tests
themselves; the coordinator and verifiers re-run them.

## Learn the project's test pattern first

Before writing TDD steps into any brief, find out how this project tests:
the test runner and assertion library, where test files live and how they are
named, the command for one file, the command for the whole suite, and any
separate type check or lint. Read an existing test file and run the suite once.
Write those exact commands into the plan's **Tech stack** line and every brief;
workers should never have to guess them. Note the project's traps too (import
extensions, required flags, a build step before tests). A passing test run is
not a passing type check when the project has both.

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
   (the suite command) plus the type check or lint, if the project has one. A failure the worker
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
  values (inputs and expected outputs verbatim). A worker must be able to write
  the test without re-reading the spec.
- State the expected RED failure shape ("fails with `expected … got
  undefined`") so the worker can tell a correct failure from a typo.
- State the verify commands with their pass meaning:
  the focused test command passes, the whole-suite command passes, the type
  check or lint exits clean.
- One test per behaviour; if the brief lists "and" in a test name, split it
  into two tests before dispatch.

Docs, data and pure-config tasks skip TDD but keep a verify command
(line count, lint, link check).

## Verifiers re-run, they do not trust

Review (coordinator or a `@verifier` worker on the `review`/`gate` class) never
accepts a `[done]` report's claim about tests:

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
| "I'll guess the test command" | Read an existing test and run the suite first; put the exact commands in the brief. |
| "Green file, mark done" | Green suite and a clean type check decide, not one file. |

Adapted from obra/superpowers (MIT).
