---
name: swarm-finish
description: Use when the swarm run is done or the session is ending — verify in the main session, settle the router, confirm Colab is down, check the ledger, then offer the user merge, push + PR, keep, or discard. Covers worktree cleanup and the final per-task report.
---

# Swarm Finish

Ending the run: verify, settle, ledger, then the user picks what happens to the work. Nothing is committed, pushed, merged, or deleted without the user's choice.

## 1. Verify in the main session

Run the project's full check here, fresh, on the tree you are about to integrate:

```bash
npm test          # or: cargo test / pytest / go test ./... — plus build/lint if the repo has one
```

A green run only proves the tree it ran on. Failures: report them and stop — finishing comes after a green suite. Heavy builds go through the wrapper: `node $HOME/.claude/orca-build.mjs -- <build command>`. Keep evidence per task: what was run and what it printed.

## 2. Settle the router, stop Colab

```bash
node $HOME/.claude/orca-route.mjs settle
node $HOME/.claude/orca-colab-gpu.mjs status
```

`settle` closes finished dispatch entries and stops Colab when no Colab worker is left. `status` must show DOWN for runtimes this run started — if it is UP with no workers left, run `node $HOME/.claude/orca-colab-gpu.mjs down`. Run this pair before ending any session, even mid-run: a session that ends with Colab UP burns compute units for nothing. Never stop runtimes this tooling did not create.

## 3. Ledger check

Open `.swarm/<plan>/progress.md`. Every task line is `[x]` done or parked with the reason in Rulings; no `review:` left `pending`; log the finish line. After a context compaction the ledger and `git log` are the truth, not memory — leave them honest.

## 4. Offer the integration menu

```
Swarm complete. What now?

1. Merge to <base> locally
2. Push and open a PR
3. Keep as-is (I'll handle it later)
4. Discard the work

Which?
```

The decision is the user's — commit, push, and merge only after they pick. Discard is never offered as a suggestion; it runs only when the user asks in so many words, and only after the confirmation in step 6.

- **1 Merge locally**: checkout base, `git pull`, merge the branch, re-run the suite on the merged result. Failing merged result: stop, leave the branch and worktree in place, investigate — nothing was pushed, it is recoverable.
- **2 Push + PR**: `git push -u origin <branch>`, then `gh pr create` against base, following the repo's template. Copy parked minors and deferred findings into the description under "Deferred items". Keep the worktree for PR feedback. Report the PR URL.
- **3 Keep as-is**: report the branch name and worktree path; leave everything in place.

## 5. Clean up worktrees this run created

Only worktrees this run created, and only with Orca's commands:

```bash
orca worktree list --json                    # copy the full id: <repoId>::<path>
git -C <path> status --porcelain -uall       # must print nothing
orca worktree rm --worktree id:<repoId>::<path> --force
```

Files that were never committed exist nowhere else — not on a branch, not in git history. If the status listing is non-empty, stop: leave the worktree and ask the user what to do with those specific files. No `rm`, no `git clean`, no `git stash`, no `--force` past this check. Worktrees this run did not create belong to someone else — leave them.

## 6. Discard — explicit request only, with confirmation

The user asks to throw the work away. List exactly what dies, then wait for the exact word:

```
This permanently deletes:
- Branch <name>
- Commits: <list>
- Worktree <path> and any uncommitted files in it

Type 'discard' to confirm.
```

Only the typed word `discard` authorizes it — not "yeah, get rid of it". Then remove the worktree (the confirmation above covers its uncommitted files, which is what step 5's status check would otherwise block on) and force-delete the branch: `git branch -D <branch>`.

## 7. Final report

Per task, three lines: outcome, evidence (the verify command and its result), open items (parked tasks, deferred minors, PR URL). A run that ends with parked work is still finished — say what is parked and why, so the next session resumes from the ledger.

## Red flags

| Red flag | Reality |
|---|---|
| "Tests passed earlier" | Run them on the tree you are about to integrate. |
| "They obviously want it merged" | Integration is the user's decision; show the menu and wait. |
| "I'll clean up that stale worktree too" | Only worktrees this run created; the rest belong to their owner. |
| "Removal refused — --force finishes the job" | Refusal means uncommitted files exist only there; ask, don't force. |
| "'Get rid of it' is confirmation" | Only the typed word `discard` deletes. |
| "Colab status can wait" | Colab must be DOWN for runtimes this run started before you end. |

Adapted from obra/superpowers (MIT).
