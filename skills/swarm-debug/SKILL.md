---
name: swarm-debug
description: Use when a swarm task hits a bug, failing test, build failure or unexpected behaviour, before any fix is proposed. Covers the four root-cause phases and how the coordinator fans hypotheses out as parallel read-only lookup workers before one worker ships a tested fix.
---

# Swarm Debug

Root cause before fixes. A symptom patch is a failed debug, whatever the
report claims. The coordinator runs phases 1-3 and dispatches evidence
gathering; exactly one worker implements the fix, behind a failing test.

Binding: `skills/swarm/references/conventions.md`, the CLAUDE.md Orca rules,
and `swarm-tdd` for the test cycle. Debug tasks get normal ledger lines
(`status: working|fixing|done`) like any other task.

## Phase 1 — Reproduce and gather evidence

1. **Read the whole error.** Stack trace, line numbers, error codes, the
   command that produced it. Most Windows-agent bugs live in quoting, paths
   or CRLF; the error usually says so.
2. **Reproduce first.** Exact command, exact environment, every time. Not
   reproducible → gather more data; do not guess. In this repo the usual repro
   commands are `node --test <file>.test.ts`, `node --test src/ src/ui/` and
   `npx -y -p typescript tsc -p .`.
3. **Check what changed.** `git log --oneline -10`, the diff since the last
   green run, new files a worker just landed. A bug that appeared after a
   merge is usually that diff, not coincidence.
4. **Instrument boundaries before theorising.** For multi-component failures
   (CLI → router → Orca DB → panel), log what enters and exits each boundary
   and run once. The layer where the value first goes wrong is the layer to
   investigate; everything downstream is symptoms.

Every build or long repro runs through the wrapper so local inference is not
starved and Hermes offload can happen:

```sh
node $HOME/.claude/orca-build.mjs -- <build command>
```

## Phase 2 — Pattern analysis

Find the working twin: similar code in this repo that does the same thing and
works (`src/ledger.ts` parsing versus the failing parser, a passing test file
next to the failing one). Read it fully, list every difference from the broken
path, and check dependencies and config each side assumes. Do not propose a
fix until the difference list exists.

## Phase 3 — Hypotheses, fanned out

Write the candidate root causes as single, specific hypotheses ("the ledger
regex swallows the class token because `(\w+)` cannot match `small-feature`").
Then parallelise evidence gathering instead of guessing serially:

- Dispatch each hypothesis as its own read-only `lookup` worker through the
  router, one hypothesis per worker, `--worktree current`:

  ```sh
  node $HOME/.claude/orca-route.mjs dispatch lookup \
    --handle hyp-1 --spec-file .swarm/<plan>/briefs/D<k>-h1.md \
    --task-title "D<k> Hypothesis 1" --worktree current
  ```

  Handles follow `conventions.md`; retry adds `-r2`. One hypothesis, one
  worker — never bundle three guesses into one dispatch.
- Each hypothesis brief states the hypothesis, the files/logs to inspect, and
  the required report shape: **evidence found or not found**, with file paths
  and quoted lines. Read-only: no edits, no speculative patches.
- Keep hypotheses small enough for free pools; only open-ended root-causing
  goes out as `hard` to Claude/AgY. Tell free-tier hypothesis workers to keep
  reasoning short and direct.
- When evidence converges on one hypothesis, stop the fan-out: `settle`, then
  proceed. Two hypotheses surviving means the instrumentation in phase 1 was
  too weak — add evidence gathering, not another guess.

## Phase 4 — One worker implements the fix

- Turn the confirmed hypothesis into a **failing repro test** first
  (`swarm-tdd` cycle): exact test name, expected failure, written into the
  brief.
- Dispatch exactly **one** fix worker owning the affected files — class by
  size (`small` for a 1-3 file fix, `feature` for more), `--worktree current`
  unless the fix collides with live lanes. Its brief contains the repro test,
  the root cause, and the single change that addresses it: no bundled
  refactors, no "improvements".
- Verify like any task: re-run the repro test, the whole suite
  (`node --test src/ src/ui/`) and `npx -y -p typescript tsc -p .` here; free/Colab output
  still passes the review gate. Record the outcome as `[fix]`/`[verify]` posts
  and a ledger Log line.

**Three failed fix rounds is the ceiling.** After the third, stop patching:
the architecture or the plan's contract is wrong. Make a `[ruling]`
(ledger + board), re-plan the affected tasks, and re-dispatch — Colab
failures re-route with `--exclude colab`, one class up, never back to Colab.

## Environmental dead ends

If the evidence shows the failure is genuinely external (network, quota,
timing), say so in the report with the instrumentation that shows it, then
handle it in code (retry, timeout, clear error) and add a test for the
handling. "No root cause found" without gathered evidence is an unfinished
phase 1.

## Red flags

| Thought | Reality |
|---|---|
| "Quick fix first, investigate later" | The first guess sets the pattern; phases exist to break it. |
| "Probably X, patch it" | A hypothesis without evidence is a guess. |
| "I'll try a few changes and run tests" | You cannot isolate what worked; you create the next bug. |
| "One more fix attempt" (after two) | Three strikes means a wrong contract. Rule and re-plan. |
| "Run the build directly, it's short" | Builds go through `orca-build.mjs --`, always. |
| "Two workers both patching it" | One repro test, one fix worker. Everyone else is read-only. |

Adapted from obra/superpowers (MIT).
