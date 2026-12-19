---
name: swarm-dispatch
description: Use when a swarm plan and ledger exist and tasks need executing. Dispatches each task to a named Orca worker through orca-route.mjs, keeps the pipeline full, settles and reviews every report, runs the fix loop, and recovers from compaction via the ledger.
---

# Swarm Dispatch

Execute the plan with one named Orca worker per task. You are @coordinator: dispatch, settle, review, integrate — never implement. Binding: `skills/swarm/references/conventions.md`, `skills/swarm/references/ledger-format.md`, and the CLAUDE.md Orca rules. The router (`node $HOME/.claude/orca-route.mjs`) picks agent, model and effort from the class; you pick the class. Override (`--agent A --model M --effort E`) only with a stated reason.

Inputs: the plan, the ledger `.swarm/<plan-slug>/progress.md`, and `brief-template.md` in this directory.

## Dispatch a task

1. **Pick the next ready task**: `status: todo` and every id in its `after:` is done. Classify honestly — `lookup`/`mechanical`/`small` (1–3 files) go to free pools; `feature`/`hard`/`ui` to paid. Split a feature into small chunks whenever the pieces are independent.
2. **Write the brief** to `.swarm/<plan-slug>/briefs/T<n>.md` from `brief-template.md`. The brief is the single source of requirements — exact values verbatim. Never paste the whole plan or session history into a dispatch. Record BASE (`git rev-parse HEAD`) if the repo has commits.
3. **Pace the wave**: before a batch (and between waves) run `node $HOME/.claude/orca-burn-rate.mjs`; the router enforces GREEN/YELLOW/RED. If it blocks a class, queue or split smaller — tell the user, don't invent a workaround.
4. **Preview**: `node $HOME/.claude/orca-route.mjs pick <class>` shows the pick and the skipped pools. If the class is wrong for the chunk, change the class rather than forcing a model.
5. **Dispatch**:

```sh
node $HOME/.claude/orca-route.mjs dispatch <class> \
  --handle <h> --spec-file .swarm/<plan>/briefs/T<n>.md \
  --task-title "T<n> <short title>" [--worktree current|new-child --name X]
```

   Use the plan's handle; if the task was added mid-run, name it per "Choosing a good handle" in `conventions.md` (`<area>-<job>`, no sibling digits or path abbreviations). The title becomes `@<h> · T<n> <short title>` (Colab adds `[Colab …]` after the prefix). State the pick (agent/model/effort) to the user in one line.
   **Peers:** when the plan marks two same-wave tasks as sharing an interface, dispatch one, put its `dispatch:<id>` in the other's `Team` section, dispatch that one, then send the first a one-line `[peer]` post naming the second (`@<h> is dispatch:<id>, owns <files>`). Its pre-start `check` picks that up. Only real shared interfaces; most tasks have no Team section.
6. **Ledger immediately**: edit the task line to `status: working | dispatch: <id> | agent: <agent/model/effort> | review: pending` (`trusted` for paid), and append a Log line. One write per state change, in the same call as the work.

Pool-specific brief rules:
- **Freebuff**: rewrite the brief as plain prose (see the variant in brief-template.md) — no headers, no orchestration jargon, never call it a worker.
- **Free tier** (freebuff/zcode/opencode2/qoder/kiro/gemini/mimo-code/hermes): the brief says keep reasoning short and direct; small self-contained chunks only.
- **Colab**: do NOT tell it to limit reasoning; let it think normally. Chunks up to ~5 files with a clear contract.

## Keep the pipeline full

Dispatch independent tasks in parallel waves per the plan; respect `after:`. Whenever a worker settles and ready tasks remain, dispatch the next one before anything else. **Never poll**: Orca wakes you on `worker_done`, escalations and questions — no sleep loops, no repeated `check`. While waiting, do local bookkeeping (ledger, next brief, reading reports).

## On worker_done

1. `node $HOME/.claude/orca-route.mjs settle` — after every report/escalation/stop. It closes entries and brings Colab down when its last worker settles.
2. Read the report file and the actual diff (`git diff <BASE>...HEAD` plus uncommitted changes), not just the summary.
3. **Review gate**:
   - Paid (`claude`, `antigravity` incl. `agy-3p`): trusted → `review: trusted`, integrate. Higher-reasoning review only on concrete doubt.
   - Local/Colab/free-tier: mandatory review by `claude-opus-5-5` or `gemini-4-neon` at `medium+`. If this session is one of those, review here (swarm-review); otherwise dispatch a verifier through the router's `review`/`gate` class with `--handle verifier` (one verifier per 2–4 implementers; reuse it across their diffs). Verdict arrives as `[verify]` with PASS/FAIL.
4. Update the ledger: `status: done` + `[x]`, `review: approved|trusted`, `commit: <sha>`; Log line. Re-run the task's verify command here before marking done.
5. Dispatch the next ready task. Retire the finished worker once its work landed: `orca orchestration worker-stop --dispatch <id>`, then `settle`.

## Fix loop

On FAIL or concrete gaps: send numbered fixes back to the **same worker** — `orca orchestration send --to dispatch:<id> --subject "[fix] T<n> round <k>" --body "<numbered fixes>"` (or `reply` to its message). Ledger `status: fixing` and a Log line per round.

- Max **3 rounds**. Still failing → stop that worker, escalate one class (`small`→`feature`) and re-dispatch the task under a `-r2` handle with a fresh brief (a new name instead if the retry's scope changed; never stack counters like `-2-r2`).
- **Colab failures never go back to Colab**: re-dispatch with `--exclude colab`, usually one class up.
- A worker question (`[question]` / `ask`): answer decisively; if it changes the plan, record a `[ruling]` in ledger and board.

## Monitor duty

On an escalation, or when every worker is quiet and tasks remain: `orca orchestration worker-list`, then nudge the quiet one with a `[stall]` post. No response or a dead terminal → retry under `-r2` or re-route. Never let the run park silently.

## Recovery after compaction

Memory is not the record. Read, in order: the ledger, `git log --oneline -20`, `orca orchestration worker-list`. Tasks marked done stay done — **never re-dispatch them**. Reconcile live workers against ledger `working` lines; chase any that finished without reporting. Resume at the first non-done task whose `after:` is satisfied. If the ledger is gone, reconstruct task state from git log and worker-list before dispatching anything.

## Red flags

| Thought | Reality |
|---|---|
| "I'll check on the worker in a minute" | Orca wakes you. Polling burns your context for nothing. |
| "The summary says tests pass, mark done" | Read the diff, re-run the verify command here. |
| "One more fix round will converge" | Past 3 rounds the failure is structural. Escalate a class. |
| "Send the Colab fix back to Colab" | Never. `--exclude colab`, one class up. |
| "I remember T4 is done" | The ledger and git log decide, not memory. |

Adapted from obra/superpowers (MIT).