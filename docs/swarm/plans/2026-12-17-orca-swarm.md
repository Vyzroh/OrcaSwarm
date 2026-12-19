# Orca Swarm (Superpowers + /swarm) Implementation Plan

**Goal:** One `/swarm` command that turns this Claude session into `@coordinator` and runs a named team of Orca workers through brainstorm → plan → dispatch → verify → finish, with the Orca Swarm plugin showing it the way Antigravity's Swarm pane does.

**Architecture:** Skills live in this repo under `skills/` (source of truth) and are linked into `~/.claude/skills` (which OpenCode/Colab workers also read). The entry skill `swarm` drives stage skills (`swarm-brainstorm`, `swarm-plan`, `swarm-worktrees`, `swarm-dispatch`, `swarm-tdd`, `swarm-review`, `swarm-debug`, `swarm-finish`). All routing still goes through `orca-route.mjs`. State that must survive compaction lives in a ledger file `.swarm/<plan>/progress.md`. The plugin reads Orca's orchestration DB (members, board) plus that ledger (plan tasks, rulings).

**Tech stack:** Markdown skills; Node `orca-route.mjs`; plugin in plain TypeScript (no deps).

**Contracts (binding for every task):**
- `skills/swarm/references/conventions.md`: handles, roles, groups, title format, brief, post tags.
- `skills/swarm/references/ledger-format.md`: ledger file grammar the plugin parses.
- `src/ui/types.ts` + `src/protocol.ts`: plugin data contract (extended by T7).

**Source material:** obra/superpowers (MIT), downloaded to `%TEMP%\superpowers\<skill>\SKILL.md`. Adapt ideas, rewrite text for Orca; credit "Adapted from obra/superpowers (MIT)" at the bottom of each adapted skill.

## Global constraints
- Never bypass the CLAUDE.md Orca rules: router for every worker, review gate for free/Colab output, `settle` after each report, Colab stop rule, Hermes build exclusion, quota pacing, Freebuff prose prompts.
- Skills must be concise (entry skill ≤ ~250 lines, stage skills ≤ ~180 lines); no "1% chance, MUST invoke" language.
- Plugin: no new npm deps; all data text escaped; CSS classes prefixed per module.
- Workers in this plan share `--worktree current` and own disjoint files (repo has no base commit yet).

## Tasks

| # | Handle | Class | Owns | Depends | Verify |
|---|---|---|---|---|---|
| T1 | coordinator | — | `skills/swarm/references/{conventions,ledger-format}.md`, this plan | — | files exist, reviewed |
| T2 | @swarm-core | feature (Claude) | `skills/swarm/SKILL.md`, `skills/swarm-dispatch/SKILL.md`, `skills/swarm-dispatch/brief-template.md` | T1 | dry-run read-through by coordinator |
| T3 | @planner | small | `skills/swarm-brainstorm/SKILL.md`, `skills/swarm-plan/SKILL.md` | T1 | coordinator review |
| T4 | @reviewer-kit | small | `skills/swarm-review/SKILL.md`, `skills/swarm-finish/SKILL.md` | T1 | coordinator review |
| T5 | @disciplines | small | `skills/swarm-tdd/SKILL.md`, `skills/swarm-debug/SKILL.md`, `skills/swarm-worktrees/SKILL.md` | T1 | coordinator review |
| T6 | @router | small | `~/.claude/orca-route.mjs` (`--handle` flag only) | T1 | `dispatch --help`/dry pick shows title `@h · title` |
| T7 | @data | feature | `src/db.ts`, `src/protocol.ts`, `src/ledger.ts`, `src/ledger.test.ts`, `src/ui/model.ts`, `src/ui/types.ts`, `src/ui/model.test.ts` | T1 | tests pass, tsc clean |
| T8 | @ui | feature | `src/ui/views.ts`, `src/ui/graph.ts`, `src/panel.ts` | T7 | headless render of all tabs, no console errors |
| T9 | @pixel | small | `src/ui/avatars.ts` | — | preview HTML |
| T10 | coordinator | — | link skills, reinstall plugin, end-to-end `/swarm` smoke run | all | panel screenshot in Orca |

Waves: **A** = T2, T3, T4, T5, T6, T7, T9 in parallel. **B** = T8 after T7 (uses its contract). **C** = T10.

## UI target (Antigravity Swarm pane parity)
- Header: run title + `● Live` pill on the right; run switcher folded into a compact menu.
- Tabs: Overview · Board N · Members N · Graph.
- Overview: "X of Y tasks done" card expanding to **plan tasks from the ledger** (falls back to Orca tasks); Threads (Tasks, Questions, Rulings); The team: coordinator card + avatar row with role badges.
- Board: search + filter menu (by member, by tag); posts `@from → @to · #seq · HH:MM`; tags `[brief] [done] [stall] [verify] [ruling]`; `@all`/`@group` shown.
- Members: `@handle Role` + mono `model-effort` + `#lastSeq`; roles coordinator/worker/verifier/monitor; RETIRED collapsible.
- Graph: Hive (Working/Done/Failed hexes + coordinator hex), Mentions (Hide inactive, Expand @all); timeline with play, pacing (Even/Real time) and speed (1×/2×/4×).
