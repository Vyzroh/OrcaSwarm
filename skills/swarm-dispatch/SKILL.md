---
name: swarm-dispatch
description: Use when a swarm plan and ledger exist and tasks need executing. Dispatches each task to a named Orca worker with plain orca orchestration commands, keeps the pipeline full, reviews every report, runs the fix loop, and recovers from compaction via the ledger.
---

# Swarm Dispatch

Execute the plan with one named Orca worker per task. You are @coordinator: dispatch, review, integrate — never implement. Binding: `skills/swarm/references/conventions.md`, `skills/swarm/references/ledger-format.md`, and `skills/swarm/references/dispatch.md`. `dispatch.md` says how workers are started, picked, paced, reviewed, retried and stopped; the plan's `## Agents` table maps each class to an agent. Override (`--agent A --model M --effort E`) only with a stated reason.

Inputs: the plan, the ledger `.swarm/<plan-slug>/progress.md`, and `brief-template.md` in this directory.

## Dispatch a task

1. **Pick the next ready task**: `status: todo` and every id in its `after:` is done. Classify honestly with the class table in `dispatch.md`: `lookup`/`mechanical`/`small` (1–3 files) are small, clear chunks; `feature`/`hard`/`ui` are larger. The plan's `## Agents` table picks the agent for each class. Split a feature into small chunks whenever the pieces are independent.
2. **Write the brief** to `.swarm/<plan-slug>/briefs/T<n>.md` from `brief-template.md`. The brief is the single source of requirements — exact values verbatim. Never paste the whole plan or session history into a dispatch. Record BASE (`git rev-parse HEAD`) if the repo has commits. Match the brief to the class: `lookup` and `mechanical` tasks stay small and self-contained.
3. **Pace the wave**: keep at most 4 workers running at once unless the plan sets another number, and respect each task's `after:` (see `dispatch.md`). If the user's quota is tight, keep fewer running; ask once when unsure. When a worker finishes and ready tasks remain, start the next one before anything else.
4. **Pick the agent**: read the plan's `## Agents` table for the task's class. If the class is wrong for the chunk, change the class rather than forcing an agent.
5. **Dispatch**:

```sh
orca orchestration worker-start --agent <agent> [--model <id> --effort <level>] \
  --spec-file .swarm/<plan>/briefs/T<n>.md \
  --task-title "@<h> · T<n> <short title>" \
  --worktree current            # or: --worktree new-child --name <h>
```

   Use the plan's handle; if the task was added mid-run, name it per "Choosing a good handle" in `conventions.md` (`<area>-<job>`, no sibling digits or path abbreviations). Write the `@<h> · T<n> <short title>` prefix yourself; the plugin reads it (see `conventions.md`). State the pick (agent/model/effort) to the user in one line. The first start creates and binds the run: write its run id into the ledger's `run:` line right away (see `dispatch.md`).
   **Peers:** when the plan marks two same-wave tasks as sharing an interface, dispatch one, put its `dispatch:<id>` in the other's `Team` section, dispatch that one, then send the first a one-line `[peer]` post naming the second (`@<h> is dispatch:<id>, owns <files>`). Its pre-start `check` picks that up. Only real shared interfaces; most tasks have no Team section.
6. **Ledger immediately**: edit the task line to `status: working | dispatch: <id> | agent: <agent/model/effort> | review: pending` (`trusted` when the plan marks the agent trusted), and append a Log line. One write per state change, in the same call as the work.

## Keep the pipeline full

Dispatch independent tasks in parallel waves per the plan; respect `after:`. Whenever a worker finishes and ready tasks remain, dispatch the next one before anything else. **Never poll**: Orca wakes you on `worker_done`, escalations and questions — no sleep loops, no repeated `check`. While waiting, do local bookkeeping (ledger, next brief, reading reports).

## On worker_done

1. Read the report file and the actual diff (`git diff <BASE>...HEAD` plus uncommitted changes), not just the summary.
2. **Review gate**:
   - Trusted agent (marked in the plan's `## Agents` table): read the diff and re-run the verify command, then set `review: trusted` and integrate. Do a review pass only on a concrete doubt.
   - Everything else: mandatory review (swarm-review) before integration — by this session when it runs a strong model, otherwise by a `@verifier` worker on the `review` class with `--handle verifier` (one verifier per 2–4 implementers; reuse it across their diffs). Verdict arrives as `[verify]` with PASS/FAIL.
3. Update the ledger: `status: done` + `[x]`, `review: approved|trusted`, `commit: <sha>`; Log line. Re-run the task's verify command here before marking done.
4. Dispatch the next ready task. Retire the finished worker once its work landed: `orca orchestration worker-stop --dispatch <id>`.

## Fix loop

On FAIL or concrete gaps: send fixes back to the **same worker** as a plain list — `orca orchestration send --to dispatch:<id> --subject "[fix] T<n> round <k>" --body "<fixes>"` (or `reply` to its message). Ledger `status: fixing` and a Log line per round.

- Max **3 rounds**. Still failing or the worker died → stop it and re-dispatch the task under a `-r2` handle with a fresh brief, one class up (`small`→`feature`) or with a different agent when the first one was the problem (see `dispatch.md` for `--task` and `--retry-of`). A new name instead if the retry's scope changed; never stack counters like `-2-r2`.
- A worker question (`[question]` / `ask`): answer decisively; if it changes the plan, record a `[ruling]` in ledger and board.

## Monitor duty

On an escalation, or when every worker is quiet and tasks remain: `orca orchestration worker-list`, then nudge the quiet one with a `[stall]` post. No response or a dead terminal → retry under `-r2` or with another agent. Never let the run park silently.

## Recovery after compaction

Memory is not the record. Read, in order: the ledger, `git log --oneline -20`, `orca orchestration worker-list`. Tasks marked done stay done — **never re-dispatch them**. Reconcile live workers against ledger `working` lines; chase any that finished without reporting. Resume at the first non-done task whose `after:` is satisfied. If the ledger is gone, reconstruct task state from git log and worker-list before dispatching anything.

## Red flags

| Thought | Reality |
|---|---|
| "I'll check on the worker in a minute" | Orca wakes you. Polling burns your context for nothing. |
| "The summary says tests pass, mark done" | Read the diff, re-run the verify command here. |
| "One more fix round will converge" | Past 3 rounds the failure is structural. Escalate a class. |
| "A different worker will fix it faster" | Fixes go back to the same worker first; escalate only after 3 rounds. |
| "I remember T4 is done" | The ledger and git log decide, not memory. |

Adapted from obra/superpowers (MIT).
