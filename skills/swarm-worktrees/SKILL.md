---
name: swarm-worktrees
description: Use after the plan is written and before wave 1 dispatch, to decide isolation per lane. Covers when Orca child worktrees are needed versus --worktree current, the base-commit requirement, integrating child work back into the parent, and run-scoped cleanup.
---

# Swarm Worktrees

Isolation comes from Orca, never from raw git. Orca owns placement, branching,
terminal wiring and cleanup for child worktrees; a hand-made `git worktree
add` is invisible to the orchestration ledger and strands state nobody will
clean up.

Binding: `skills/swarm/references/conventions.md`, the CLAUDE.md Orca rules,
and the plan's task table (owned files, waves). Worktree choices are recorded
in the ledger Log, one line per lane.

## Step 1 — Check the repo state

```sh
git rev-parse --show-toplevel
git rev-parse --verify HEAD || echo unborn
git status --porcelain
```

- `unborn` means **no base commit exists**. `new-child` worktrees need one, so
  at that point every lane runs `--worktree current` with disjoint owned
  files. Ask the user before making the first commit — creating a repo's
  initial commit is the user's call, not a `[ruling]`; if they approve, commit
  once, record the sha, and only then consider child lanes.
- Uncommitted changes in the parent belong to someone (maybe an earlier
  worker). Never stash, reset or commit them to "clean up" for a worktree.

## Step 2 — Choose isolation per lane

Decide lane by lane, from the plan's file-ownership columns:

| Situation | Dispatch flag |
|---|---|
| Lane owns files no other live lane touches | `--worktree current` |
| Read-only work: lookup, review, verify, hypothesis checks | `--worktree current` |
| Two live lanes edit the same file(s), or a lane rebuilds shared scaffolding | separate waves, or `--worktree new-child --name <x>` |
| Whole-suite churn (rename, config, format) | serial `--worktree current` lane between waves, never parallel children |

Prefer `current`. Parallel lanes that own disjoint files are already safe, and
shared-state work (`.swarm/`, ledger, briefs) only stays coherent when
everyone writes the one parent checkout. Reach for a child worktree only when
two editors genuinely collide and the collision cannot be sequenced by waves.

## Step 3 — Create child worktrees through Orca only

Never `git worktree add` by hand. The router creates the worktree as part of
the dispatch:

```sh
node $HOME/.claude/orca-route.mjs dispatch <class> \
  --handle <h> --spec-file .swarm/<plan>/briefs/T<n>.md \
  --task-title "T<n> <title>" --worktree new-child --name <area>
```

`--name <area>` names the worktree after the lane (`@parser` → the parse
lane's child), not the model. Pre-checks before dispatching any `new-child`:

- A base commit exists (`git rev-parse --verify HEAD`) — otherwise use
  `current` (Step 1).
- The child should start from the parent's HEAD holding the contracts and any
  landed waves; if the router reports a different base, stop and reconcile
  before the worker edits anything.
- Record the lane in the ledger Log (`T7 new-child worktree <name>`).

Setup inside a child is the worker's first brief step: install dependencies
only if the repo has a lockfile, then run the lane's baseline verify command
(`node --test src/ src/ui/`, `npx -y -p typescript tsc -p .`) and report before editing.
A lane whose baseline is already red reports that immediately — it does not
start implementing on top of it.

## Step 4 — Integrate child work

The coordinator integrates; workers never merge their own lane.

1. Wait for the lane's `[done]` and `settle`. Apply the review gate as usual:
   paid lanes trusted, free/Colab lanes reviewed (`swarm-dispatch`).
2. Read the real diff from the child worktree — `git -C <child-path> diff
   <base>...HEAD` plus its uncommitted changes — against the brief, not
   against the report.
3. Land it in the parent, smallest-history-first:
   - fast-forward or rebase the child branch onto parent HEAD when the parent
     has not moved (`git merge --ff-only`), otherwise cherry-pick the lane's
     commits, or `git -C <parent> merge --no-ff` when the history should show
     the lane;
   - conflicts are a `[ruling]` plus a `[fix]` round to the lane's worker
     with the exact conflicted files — the coordinator does not silently
     hand-resolve a large gap, and never discards either side without saying
     so.
4. Re-run the whole-suite verify commands in the **parent** before marking
   the task done in the ledger. Integration is not done until the parent's
   tests pass.

## Step 5 — Cleanup, run-scoped only

- Retire the lane's worker through Orca (`orca orchestration worker-stop
  --dispatch <id>`), then `node $HOME/.claude/orca-route.mjs settle`.
  Let Orca retire the child worktree it created.
- Remove a child worktree only if this run created it, only after its work is
  landed and verified in the parent, and preferably by letting Orca's own
  worktree handling do it. Worktrees from earlier runs or the user's own
  sessions stay untouched.
- Before ending the run: no child worktree created this run still holds
  unmerged commits; check `git worktree list` against the ledger's lane list
  and report anything unaccounted for instead of deleting it.

## Red flags

| Thought | Reality |
|---|---|
| "`git worktree add` is quicker" | Orca cannot see it; cleanup and terminals desync. |
| "Isolate every lane, it's safer" | Disjoint lanes share the ledger; `current` is the default. |
| "No commits yet, child worktrees anyway" | `new-child` needs a base commit; ask the user before the first commit. |
| "I'll stash these changes first" | Never stash, reset or commit changes you did not make. |
| "Worker can merge its own lane" | Workers never merge; the coordinator lands and re-verifies. |
| "That old worktree looks abandoned" | Only this run's worktrees are yours to clean. |

Adapted from obra/superpowers (MIT).
