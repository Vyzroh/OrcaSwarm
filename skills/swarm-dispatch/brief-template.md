# Brief template

Copy to `.swarm/<plan-slug>/briefs/T<n>.md`, fill every `<…>`, delete the guidance lines (in italics) and any section that does not apply. The brief is the worker's single source of requirements — exact values (names, numbers, signatures, test cases) live here verbatim, nowhere else. Keep it to one task; never paste the plan or session history.

---

# T<n> — <title> (@<handle>)

*One or two sentences: where this task fits in the project and what consumes its output.*

## Files

Owns: <exact file paths this task may create or edit>
Must not touch: <files owned by other tasks, shared contracts, config — everything else>

## Read first

- <contract paths, e.g. skills/swarm/references/conventions.md — only the ones this task needs>
- <spec section / interface from an earlier task this task consumes, with the exact values it must match>
- <ledger ruling that affects this task, if any>

## Team

*Only when this task shares an interface with a worker running at the same time; otherwise delete. List the peer, not everyone. Finished dependencies don't go here: put their output in Read first.*

- @<handle> (`dispatch:<id>`) owns <files>; ask them about <the shared interface>.

For a question about their side of that interface, or to warn them about a change at it, send `orca orchestration send --to dispatch:<id> --subject "[peer] <topic>"`. Anything that changes scope or the spec goes to the coordinator as `[question]`. Don't wait on a peer: no answer when you need it means ask the coordinator.

## Requirements

*Exact, checkable statements. What to build, with the precise names/formats/values. No vague goals.*

1. <requirement>
2. <requirement>

## Steps

*For behaviour changes, TDD order. For docs/mechanical work, plain ordered steps.*

1. Write the failing test `<test name>` covering <behaviour>; run `<focused test command>` and watch it fail for the right reason.
2. Implement <change>; run the focused test until green.
3. Run the full suite once: `<suite command>`.

## Verify

`<exact command>` — expected: <exit status / output summary>.

## Reasoning

*Pick one line per pool, delete the rest:*
- Free tier: keep your reasoning short and direct; no long thinking chains.
- Colab: think normally; take the time the problem needs.
- Paid: (delete this section.)

## Report contract

0. Run `orca orchestration check` before you start and again before `[done]`; handle any `[fix]`, `[ruling]` or `[peer]` you find first.
1. First post, before starting work:

```sh
orca orchestration send --subject "[brief] T<n> <title>" --body "Owns: <files>
Must not touch: <files>
Done when: <one-line acceptance>"
```

2. Write the full report to `.swarm/<plan-slug>/reports/T<n>.md`: what you implemented, files changed, test commands and results (RED→GREEN evidence when TDD), concerns.
3. Finish with `worker_done` whose subject starts `[done]` — body: three sentences (what you did, what you found, what is left), plus commits and a one-line test summary. The detail stays in the report file.

Do all the work yourself — never dispatch subagents or your own reviewer; review comes from the coordinator. Blocked or unsure? Ask with `orca orchestration ask` (subject `[question] …`) instead of guessing.

---

## Freebuff prose variant

For Freebuff, rewrite the whole brief as 1–2 short paragraphs of natural developer prose — no headers, no jargon, no "worker/dispatch/contract" language. Same facts, human voice. Example:

> Hey, could you add the ledger parser to this repo? The file to create is src/ledger.ts — it reads .swarm/<plan>/progress.md and pulls out the task lines. The exact line format is in skills/swarm/references/ledger-format.md, please follow it literally (the regex there is the contract). There's a test file src/ledger.test.ts you own too; write the failing tests first, then make them pass with `node --test src/ledger.test.ts`. Please don't touch src/ui or src/protocol.ts — other people are editing those. Before starting and again before you finish, run `orca orchestration check` in case someone left you a note. If you need to check the task shape @board-model expects, you can message them with `orca orchestration send --to dispatch:<id> --subject "[peer] task shape"`; for anything bigger, ask instead. When you're done, send a first message with subject "[brief] T7 Ledger parser" saying which files you own and when you'll call it done, put the details in .swarm/orca-swarm/reports/T7.md, and finish with a worker_done whose subject starts with "[done]". Keep your thinking short and direct. If anything's unclear, ask instead of guessing.

Adapted from obra/superpowers (MIT).