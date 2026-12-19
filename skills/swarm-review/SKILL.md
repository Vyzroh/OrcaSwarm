---
name: swarm-review
description: Use when a swarm worker posts [done] and its output needs the review gate, when a verdict comes back, or when [fix] feedback lands on your own work. Covers the mandatory free/local/Colab gate, the review package and checklist, verdicts, fixes back to authors, PR checks, and receiving review feedback.
---

# Swarm Review

The swarm's review gate. Output from free/local/Colab pools is never integrated, committed, or pushed until it passes review. Paid output is trusted unless there is a concrete reason to doubt it.

## 1. Does this work need a gate?

| Worker pool | Gate |
|---|---|
| `claude` Max, `antigravity` Gemini/AgY (incl. `agy-3p`) | Trusted — integrate. Review only with a concrete reason: high-stakes change, the worker flagged uncertainty, or the output contradicts what you see. |
| `freebuff`, `zcode`, `mimo-code`, `opencode2`, `qoder`, `kiro`, `gemini`, `hermes`, `colab/*` | Mandatory gate: `claude-opus-5-5` or `gemini-4-neon` at `medium+` before anything leaves the workspace. |

The mandatory gate uses the router's `gate` class. Paid work reviewed because of a concrete doubt uses `review` (second opinion).

## 2. Run the gate

If this session is Opus or Neon at `medium+`, review it here. Otherwise dispatch a gate worker through the router — never a built-in subagent, never a hand-picked model:

```bash
node $HOME/.claude/orca-route.mjs pick gate      # preview agent/model, say it aloud
node $HOME/.claude/orca-route.mjs dispatch gate \
  --handle verifier \
  --spec-file .swarm/<plan>/reviews/T<n>-review.md \
  --worktree current \
  --task-title "T<n> <short title>"
```

A `verifier*` or `reviewer*` handle gets the verifier role. While the gate runs, set the ledger task line `review: pending`. When it settles, run `node $HOME/.claude/orca-route.mjs settle`.

## 3. Build the review package

Write `.swarm/<plan>/reviews/T<n>-review.md`. The reviewer gets this package, not your session history:

1. The diff, limited to the task's owned files:
   ```bash
   git -C <worktree> diff <base>...HEAD -- <owned paths>   # committed work
   git -C <worktree> diff -- <owned paths>                 # uncommitted work
   git -C <worktree> status --porcelain                    # untracked files in owned paths
   ```
   No base commit yet? The uncommitted diff is the review surface.
2. The brief: `.swarm/<plan>/briefs/T<n>.md`.
3. The worker's `[done]` report (path or pointer).
4. The verify command the worker claims to have run, plus any other tests/build/lint that touch these files.

## 4. Review checklist

Review is read-only: never modify the working tree while reviewing.

- **Scope/ownership**: only files under the brief's `Owns:` changed; nothing under `Must not touch:`; no unrelated files.
- **Correctness**: the change does what the brief says; deviations are justified improvements or flagged departures.
- **Edge cases**: empty input, error paths, boundaries, concurrency, cleanup.
- **Escaping/security**: injection, unsafe eval/shell, exposed secrets, `.env` or keys in the diff.
- **No stray debug files**: debug prints, scratch scripts, temp files, dead code left behind.
- **Re-run the claimed verify command here.** A green run only proves the tree it ran on; re-run it against this diff. Lookup/research tasks: spot-check the claims against the cited files.

## 5. Post the verdict

A gate worker's `worker_done` subject carries the tag: `[verify] PASS — ...` or `[verify] FAIL — ...`. The body puts `PASS` or `FAIL` first, then numbered findings. When the coordinator reviewed in-session, post the verdict to the author the same way:

```bash
orca orchestration send --to dispatch:<worker-id> \
  --subject "[verify] FAIL — T3 Parse config" \
  --body "FAIL

1. src/db.ts:40 — unescaped id in SQL — injectable via user input — use a parameterized query"
```

Each finding: file:line, what's wrong, why it matters, how to fix. Nitpicks go under a `PASS` verdict, not dressed as blockers. Save the verdict to `.swarm/<plan>/reviews/T<n>.md` and update the ledger task line: `review: approved` (PASS), `review: changes` (FAIL), `review: trusted` or `review: n/a` when no gate ran.

## 6. FAIL — send fixes back to the author

Post the findings back as `[fix]` to the same worker, each item specific:

```bash
orca orchestration send --to dispatch:<worker-id> \
  --subject "[fix] T3 Parse config" \
  --body "1. src/db.ts:40 — parameterize the query — SQL injection

2. src/db.ts:112 — handle empty results — crashes on no rows"
```

The worker fixes, re-posts `[done]`, and the gate runs again. Do not silently patch large gaps yourself — glue fixes only.

**Colab FAIL never goes back to Colab.** Re-route elsewhere, usually one class up:

```bash
node $HOME/.claude/orca-route.mjs dispatch small --exclude colab ...   # e.g. small -> feature
```

## 7. PRs from free workers

A free/local/Colab worker opening a PR changes nothing: the gate still applies to the diff.

```bash
gh pr view <n> && gh pr diff <n> && gh pr checks <n>
```

Review as in step 4; leave review comments for problems; merge only after the diff is approved here and checks are green. Paid-worker PRs: merge once checks are green. **Workers never merge their own PRs — the coordinator merges.**

## 8. Receiving review (when `[fix]` reaches you)

- Verify each finding against the code before acting. Findings are evidence, not orders.
- Push back with evidence when a finding is wrong: point at the code or a passing test. No performative agreement — state the fix or the evidence, then act.
- YAGNI check: if a fix asks for a feature nothing calls, grep for usage and ask before building it.
- Unclear items: ask (`orca orchestration ask` / `reply`) before implementing; don't guess.
- Order: blocking/security first, simple fixes, then complex ones; test each fix.
- Pushed back and were wrong? Say what you checked and fix it. No apology theater.

## Red flags

| Red flag | Reality |
|---|---|
| "The diff is small, skip the gate" | The gate is mandatory for free/local/Colab output, full stop. |
| "The worker said tests pass" | Re-run the claimed verify command on this diff. |
| "Just patch it myself" | Small gaps are glue; large gaps go back to the author as [fix]. |
| "Colab failed — give it another try" | Colab FAIL re-routes elsewhere; never back to Colab. |
| "The PR looks fine, merge it" | Free-worker PRs merge only after the gate and green checks. |
| "Great point, doing that now" | Performative agreement; verify first, then act. |

Adapted from obra/superpowers (MIT).
