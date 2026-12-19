---
name: swarm
description: Use when the user invokes /swarm or asks to run a plan as a named team. Turns this session into @coordinator and drives brainstorm, plan, worktrees, dispatch, verify and finish on Orca workers following the worker-start contract in references/dispatch.md.
---

# Orca Swarm

This session becomes **@coordinator**: plan, split, dispatch, review, integrate, verify. Implementation goes to named Orca workers; you do only triage, glue fixes after review, and final verification. Never replace Orca workers with built-in Agent/Task subagents.

Binding contracts — read before the first dispatch, do not edit:
- `skills/swarm/references/conventions.md` — handles, roles, groups, title format, post tags.
- `skills/swarm/references/ledger-format.md` — ledger grammar the plugin parses.
- `skills/swarm/references/dispatch.md` — how workers are started, paced, reviewed, retried, and stopped.

Follow the worker-start contract in `skills/swarm/references/dispatch.md` for how workers are started.

## 1. Detect Orca, size the work

1. Check `echo "${ORCA_CLI_COMMAND:-}|${ORCA_TERMINAL_HANDLE:-}"`. If neither is set, /swarm needs Orca — say so and stop (or work standalone only if the user asks).
2. If this session is itself a dispatched worker (preamble carries Task/Dispatch IDs), do not coordinate; do your task.
3. Load the version-matched guide: `"$ORCA_CLI_COMMAND" skills get orchestration`.
4. Size the work. Trivial (a direct question, a 1–2 file edit, one quick command) → just do it, no swarm. Otherwise continue.

## 2. Stages

Run the stages in order; each stage skill carries the detail.

1. **swarm-brainstorm** → agree the spec with the user, write `docs/swarm/specs/YYYY-MM-DD-<slug>.md`. Skip only if a spec already exists and the user confirms it.
2. **swarm-plan** → write `docs/swarm/plans/YYYY-MM-DD-<slug>.md`: tasks with a handle, class (`lookup|mechanical|small|feature|hard|ui|...`), owned files (disjoint across parallel tasks), `after:` dependencies, and a verify command each. Group tasks into waves.
3. **swarm-worktrees** → set up the workspace the plan calls for (`new-child` worktrees for parallel editing lanes; `current` is fine for disjoint-file or read-only work).
4. **Create the ledger** at `.swarm/<plan-slug>/progress.md` (grammar: ledger-format.md). The first `orca orchestration worker-start` creates and binds the Orca run (its receipt prints `runId=`); write that id into the ledger's `run:` line right away. Do not call `run-create` yourself — it would split the board across two runs. Create `briefs/`, `reports/`, `reviews/` beside it. If a ledger for this plan already exists, this is a resume: read it, `orca orchestration run-use <run id>`, and follow swarm-dispatch's recovery rules — never re-dispatch done tasks. Skeleton:

```markdown
# Swarm ledger — plan: docs/swarm/plans/<file>.md
run: <run id>
spec: docs/swarm/specs/<file>.md
started: <ISO timestamp>

## Tasks
- [ ] T1 @<handle> <class> — <title> | status: todo
- [ ] T2 @<handle> <class> — <title> | status: todo | after: T1

## Rulings

## Log
- <ISO timestamp> run created, ledger initialised
```

5. **swarm-dispatch** → run the team. In short:
   - Dispatch parallel waves following the worker-start contract in `skills/swarm/references/dispatch.md`; every worker gets a named handle: `orca orchestration worker-start` with `--task-title "@<handle> · T<n> <title>"`.
   - The receipt prints `runId=` and `dispatch:` — write these into the ledger's `run:` and task lines.
   - Add a **verifier** (`@verifier`, `@verifier-2`, …) for every 2–4 implementers, dispatched through the `review` or `gate` class.
   - Review gate: trusted agents (see `dispatch.md` for what counts as trusted) integrate after the coordinator reads the diff and re-runs the verify command. Untrusted agents require a mandatory review pass by `@verifier` on the `review` class before integration. Final build/tests run here regardless.
   - Keep the pipeline full; never poll — Orca wakes you on reports.
6. **Monitor duty** (you, or a quiet `@monitor` member on big teams — it only acts when the whole team is quiet and work remains):
   - On an Orca escalation, or when every worker is quiet and tasks remain: check `orca orchestration worker-list`, nudge the quiet worker with a `[stall]` post.
   - Still stuck or dead → retry the same work under a `-r2` handle (`worker-start --task <task_id> --retry-of <dispatch_id>`, see `dispatch.md`), one class up or with another agent.
7. **Retire members**: once a worker's work has landed (review approved or trusted, integrated), `orca orchestration worker-stop --dispatch <id>` (see `dispatch.md` for the full retirement pattern). Log the retirement.
8. **swarm-finish** → final whole-run review, integration, final verification, report to the user (include every ruling and its cost-if-wrong).

## 3. Rulings, not stalls

A running plan does not wait on a human. Conflicts, ambiguities, plan defects — decide them: the spec is the binding authority, the plan is its argument, your judgment settles the rest. Record each decision in the ledger (`- Ruling: <decision> — <why> — <cost if wrong>`) and post it to the board as `[ruling]` to `@all`. Then keep going. Do not ask "should I continue?" between tasks.

Stop and ask the user only for:
1. A destructive or irreversible operation.
2. A security-sensitive action.
3. An outward-facing side effect: merge, push to a shared branch, publish.
4. A plan so broken that every path forward is a guess.

## 4. Talking to the user

- Status on request: read the ledger and `orca orchestration worker-list`, answer in a few lines (X of Y tasks done, who is working, what is blocked).
- The user changes scope mid-run → make the call a `[ruling]` (ledger + board), update the plan/ledger task lines, and send affected workers a `[fix]` post or an amended brief. Do not silently re-plan.
- Between tool calls narrate at most one short line; the ledger and the board carry the record.

## 5. The plugin panel

The Orca Swarm panel shows this run — Overview, Board, Members, Graph — from Orca's orchestration DB plus the ledger, read-only. It only reads what you write: keep dispatch titles (`@handle · T<n> …`), post tags (`[brief] [done] [verify] [fix] [stall] [ruling]`) and the ledger grammar exact, or the panel shows nothing useful.

## Red flags

| Thought | Reality |
|---|---|
| "Faster if I just implement it myself" | Dispatch. Solo work is for trivial edits and glue fixes only. |
| "All workers are busy, I'll use a subagent" | Split smaller or queue until a slot frees. Never built-in subagents. |
| "Trusted agent, but I'll review anyway" | Trusted means trusted; review only on concrete doubt. |
| "Untrusted output looks fine, integrate it" | Mandatory gate first. No exceptions. |
| "I'll ask the user about this ambiguity" | Rule it, ledger it, post it. Only the four stops stop you. |
| "I remember which tasks are done" | After compaction the ledger and git log are the truth, not memory. |

Adapted from obra/superpowers (MIT).