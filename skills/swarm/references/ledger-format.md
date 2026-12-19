# Swarm ledger format (binding contract)

Path: `<workspace>/.swarm/<plan-slug>/progress.md`. The coordinator writes it. The Orca Swarm plugin parses it read-only. After a context compaction, the ledger and `git log` are the truth, not memory.

Write a line every time state changes (a dispatch, a report, a review verdict, a ruling). Edit the task line in place; append to Rulings and Log.

```markdown
# Swarm ledger — plan: docs/swarm/plans/2026-12-17-orca-swarm.md
title: Orca Swarm skills + Swarm pane
run: run_5f514e9929f4
spec: docs/swarm/specs/2026-12-17-orca-swarm.md
started: 2026-12-17T18:00:00Z

## Tasks
- [x] T1 @coordinator — Contracts | status: done
- [ ] T2 @swarm-core feature — Entry + dispatch skills | status: working | dispatch: ctx_ab12 | agent: claude/claude-sonnet-5-5/medium | review: trusted
- [ ] T3 @planner small — Brainstorm + plan skills | status: review | dispatch: ctx_cd34 | agent: freebuff | review: pending
- [ ] T8 @ui feature — UI parity | status: todo | after: T7

## Rulings
- Ruling: T3 keeps spec and plan as separate files — the plugin links both — merging later is a rename

## Log
- 2026-12-17T18:05:00Z T2 dispatched → ctx_ab12 (claude sonnet medium)
```

## Grammar (what the plugin parses)
- Line 1: `# Swarm ledger — plan: <path>` (the em dash may also be written `-`).
- Header keys, one per line before the first `##`: `title:` (shown as the panel header), `run:`, `spec:`, `started:`. Missing keys are allowed.
- Task line regex: `^- \[( |x)\] (T\d+) @([a-z][a-z0-9-]*)(?: (\w+))? — (.+?)(?: \| (.*))?$`
  - Groups: checked, task id, handle, class (optional), title, then a pipe-separated tail.
  - Tail fields are `key: value`, split on ` | `. Known keys: `status`, `dispatch`, `agent`, `review`, `after`, `commit`. Unknown keys are kept as-is.
  - `status` ∈ `todo | queued | working | review | fixing | done | failed | parked`. Default: `done` if checked, else `todo`.
  - `review` ∈ `pending | approved | changes | trusted | n/a`.
  - `after` is a comma-separated list of task ids.
- Ruling line: `^- Ruling: (.+)$`, split on ` — ` into decision / why / cost (missing parts are allowed).
- Log line: `^- (\S+) (.+)$`, an ISO timestamp followed by text.
- Sections are found by `## Tasks`, `## Rulings` and `## Log` headings. Any other content is ignored.
