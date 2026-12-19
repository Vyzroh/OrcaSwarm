---
name: swarm-plan
description: Use after the user approves a spec, to turn it into a task plan and ledger for a swarm run. Covers file structure, task sizing, owned files, waves, verifiers and the ledger skeleton.
---

# Swarm plan

Input: the approved spec. Output: `docs/swarm/plans/YYYY-MM-DD-<slug>.md` and
the ledger skeleton at `.swarm/<plan-slug>/progress.md` (same slug as the
plan file).

Read the spec and the repo first. Follow `skills/swarm/references/conventions.md`
(handles, roles, groups, titles, briefs, files) and `ledger-format.md` (same
directory: ledger grammar); do not restate them in the plan.

## 1. File structure first

List every file created or modified, one line of responsibility each. Tasks come
out of this map.

- One responsibility per file; files that change together live together. Follow
  existing patterns; prefer focused files (a worker holds less context).

## 2. Contracts before dispatch

Anything two tasks share is a contract: types, interfaces, signatures, data
shapes, flag or event names, file formats, CSS class prefixes.

- Decide them in the plan's **Contracts** section with exact paths and names,
  and write them as real files before wave 1; wave 1 then fills them in.
- No task invents a name another consumes; a worker that needs a contract change
  asks instead of editing a file it does not own.

## 3. Right-size tasks

A task is the smallest unit that carries its own test cycle and is worth a
reviewer's gate. Fold setup, config and docs into the task that needs them;
split only where a reviewer could reject one task and approve its neighbour.

The plan's `## Agents` table maps each class to the agent that runs it (see
`skills/swarm/references/dispatch.md`). When there is no table, the default
mapping applies:

| Class | Default agent | Effort |
|---|---|---|
| `lookup`, `mechanical` | the user's cheapest capable agent | low |
| `small`, `feature`, `ui` | the user's default agent | medium |
| `hard`, `review`, `gate` | the user's strongest agent | medium; high only for genuinely open problems |

- Tasks over ~5 files should be split, or made `hard` for the strongest agent.
  Code that must not leave the machine goes only to agents that run locally; say so on the task.

## 4. Plan header

```markdown
# <Feature> implementation plan

> Coordinator: `skills/swarm/SKILL.md` drives stages; dispatch follows `skills/swarm/references/dispatch.md`.

**Goal:** one sentence.
**Architecture:** two or three sentences.
**Tech stack:** languages, libraries, commands.
**Spec:** docs/swarm/specs/YYYY-MM-DD-<slug>.md
**Contracts:** paths and what each defines; written before dispatch.

## Global constraints

- Exact values from the spec: versions, dependency limits, naming, platform.
- Workers started per `skills/swarm/references/dispatch.md`; review follows the `## Agents` table.

## Agents

| Class | Agent | Model / effort | Trusted |
|---|---|---|---|
| `lookup`, `mechanical` | <cheap agent> | <model> / low | no |
| `small`, `feature`, `ui` | <default agent> | <model> / medium | <yes/no> |
| `hard`, `review`, `gate` | <strongest agent> | <model> / medium | yes |

Max parallel workers: 4
```

Fill the `## Agents` table from what the user has enabled in Orca (ask once if unsure). Leave the model column blank for agents that take their model from their own config. Mark an agent trusted only when the user says its output can integrate without a review pass.

## 5. Task table and blocks

One table row per task, then a block per task.

```markdown
| # | Handle | Class | Owns | After | Verify |
|---|---|---|---|---|---|
| T1 | @coordinator | - | `src/ui/types.ts`, `src/protocol.ts` | - | `npx tsc --noEmit` |
| T2 | @parser | feature | `src/parse.ts`, `src/parse.test.ts` | T1 | `npx vitest run src/parse.test.ts` |
```

```markdown
### T2 @parser - feature - Parse config

Files: create `src/parse.ts`, `src/parse.test.ts`; no other file.
After: T1
Verify: `npx vitest run src/parse.test.ts` passes.

- [ ] Failing test `parses nested sections`, with the spec's values.
- [ ] Run it, expect FAIL.
- [ ] Implement `parseConfig(text: string): Config` in `src/parse.ts`.
- [ ] Run it, expect PASS; commit when the brief asks.
```

- `T<n>` ids; handles follow "Choosing a good handle" in `conventions.md`:
  `<area>-<job>` in plain words a reader understands without the plan, siblings told
  apart by what they do rather than by a number, no file-path abbreviations or
  filler, never the model. A retry adds `-r2`.
- Owned files are disjoint inside a wave; a later wave may take a file over.
  When two tasks in one wave meet at an interface (one calls what the other
  writes, both edit against one header), note `Peer: T<n> (<interface>)` in both
  task descriptions so dispatch can introduce them.
  `After` lists dependencies (the ledger's `after:`); empty means wave 1.
- `Verify` is a runnable command plus the result that means pass. Every task
  has one, docs included (lint, link check, line count).
- TDD wherever there is behaviour: test, fail, implement, pass; docs, data and
  config tasks skip TDD but keep the verify command. Steps say what to write,
  not how, unless the algorithm is not determined by the signature and test.

## 6. Waves

A wave dispatches as one batch: no `after:` edges or owned-file overlap inside
it, and the repo stays buildable after it. List waves in the plan
(`Wave A = T2, T3, T5; Wave B = T8 after T7`); wave 1 holds contracts and leaves.

## 7. Verifiers

- One `@verifier` per 2-4 implementers whose output needs review (per the plan's
  `## Agents` table), as a `gate` task listed after the tasks it checks, in
  the same or next wave, with its own ledger line. Trusted agents (marked in the
  table) skip the verifier task; the coordinator reads the diff and re-runs the
  verify command instead. The final build and tests always run in the coordinator
  session.
- A verifier owns no product files: it reads the diff, re-runs each verify
  command and sends `[verify] PASS/FAIL` plus numbered points to the author.

## 8. Self-review

Run this yourself before saving; fix inline.

- [ ] Every spec goal maps to a task; no task implements nothing.
- [ ] Every task has id, handle, class, owned files, after and a verify command
      that runs as written with its expected result stated.
- [ ] Read the handle column top to bottom: every name says its job, none differ only by a digit, none are path abbreviations
- [ ] Owned files are disjoint within each wave, and each wave dispatches as
      one batch.
- [ ] Names, types and paths match Contracts and each other.
- [ ] No task over ~5 files or carrying an open design decision.
- [ ] Tasks needing review have verifier coverage per the `## Agents` table.

## 9. Ledger skeleton

Before wave 1, create `.swarm/<plan-slug>/{briefs,reports,reviews}` and
`.swarm/<plan-slug>/progress.md` in the grammar of `ledger-format.md`:

```markdown
# Swarm ledger — plan: docs/swarm/plans/YYYY-MM-DD-<slug>.md
title: <short plan title>
run: run_<id>
spec: docs/swarm/specs/YYYY-MM-DD-<slug>.md
started: <ISO 8601 UTC, e.g. 2026-12-17T18:00:00Z>

## Tasks
- [ ] T1 @coordinator — Contracts | status: todo
- [ ] T2 @parser feature — Parse config | status: todo | after: T1

## Rulings

## Log
- <ISO 8601 UTC> plan written and self-reviewed
```

- One line per plan task, `status: todo`, class when not obvious, `after:` for
  dependencies. Write `run: pending` until the first worker start prints the
  run id (dispatch creates and binds the run), then replace it; never call
  `run-create` yourself. Add `title: <plan goal>` so the panel header names the
  run.
- After wave 1 starts, edit task lines in place and append to Log; the ledger
  and `git log` are the truth.

## 10. Handoff

Show the user the plan path and waves, and get a yes before wave 1.
`swarm-dispatch` then runs one wave at a time; plan and ledger change together.

## Red flags

| Thought | Reality |
|---|---|
| "The plan can leave the design to the workers" | Design goes in the spec and Contracts. Workers without design authority cannot decide it. |
| "One task for the whole thing" | One worker, serially, unreviewed. Split it. |
| "Workers will agree on the shared types" | Contracts are yours, written before dispatch. |
| "I will build the ledger as we go" | The skeleton exists before wave 1; the plugin parses it. |
| "Verifiers cost a slot" | Output needing review must pass the gate. |

Adapted from obra/superpowers (MIT).
