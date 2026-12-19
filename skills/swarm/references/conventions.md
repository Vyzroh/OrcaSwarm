# Swarm conventions (binding contract)

Every swarm skill, the router's `--handle` flag and the Orca Swarm plugin follow these rules. Change them only here.

## Members and handles
- The main Claude session is always `@coordinator`. It plans, splits, dispatches, reviews, integrates and verifies. It does not do implementation work beyond glue fixes.
- Every dispatched worker gets a **handle**: `^[a-z][a-z0-9-]{1,23}$`, naming its role or area, not its model: `@parser`, `@ui`, `@fix-1`…`@fix-4`, `@verifier`, `@verifier-2`, `@monitor`.
- The handle is unique within a run. A retry of the same work keeps the handle and adds `-r2`, `-r3` (`@parser-r2`).

### Choosing a good handle
The handle is the name people read on the board, so it should say what the worker is doing to someone who has not read the plan.
- **Shape:** `<area>-<job>`, 1–3 plain words, ideally ≤16 chars (hard cap 24): `@menu-memcard`, `@camera-matrix`, `@vram-upload`, `@config-parser`, `@login-tests`.
- **Use the task's words, not file-path fragments.** Expand cryptic module or file abbreviations into what they do. Keep a module name only when it already reads as a word (`camera`, `render`, `parser`).
- **Siblings differ by what they do, not by a number.** Split one area by subject: `@menu-memcard`, `@menu-flow`, `@menu-wipe`, not `@menusub6`, `@menusub7`, `@menusub8`. Numbers are only for interchangeable roles doing the same kind of job (`@fix-1`…`@fix-4`, `@verifier-2`).
- **No filler or mood words** (`misc`, `new`, `stuff`, `wip`, `task`, `awful`, `final`), and no model, pool or agent names.
- **Retries:** keep the name and add `-r2`/`-r3`. Never stack counters (`@api2-r2`). A retry with a narrower or different scope gets a new name for the new job (`@prlib-wrappers` → `@prlib-leftover-wrappers`).
- `orca-route.mjs dispatch --count N` appends `-1`…`-N`; use it only for identical chunks. Chunks with different content get separate dispatches with their own handles.
- Before dispatching, read the handles back as one list: each should be distinct at a glance and guessable from the task title.

| Weak | Better | Why |
|---|---|---|
| `@menusub8` | `@menu-flow-calls` | says what the lane does instead of a sibling number |
| `@p3mc2-r2` | `@memcard-io-r2` | expands a file abbreviation; one counter only |
| `@prlib-api2-r2` | `@prlib-wrappers-r2` | names the job, drops the stacked counter |
| `@awful-r2` | `@awful-loader-r2` | adds the job to a bare module name |
| `@spram-init` | `@scratchpad-init` | spells out the hardware term |
- **Roles** come from the handle:
  - `verifier*` or `reviewer*` → verifier (reads diffs, re-runs tests, sends problems back to the author).
  - `monitor*` → monitor (only acts when the whole team is quiet and work remains).
  - anything else → worker.
- **Groups:** `@all` = every live member. `@<prefix>` with no exact match = every member whose handle starts with `<prefix>-` (`@fix` → `@fix-1..n`).

## Task titles
Every dispatch title is `@<handle> · <short title>`, with an optional plan task tag: `@parser · T3 Parse config`.
- `orca-route.mjs dispatch --handle <h>` builds this prefix. Colab prefixes go after it: `@parser · [Colab L4 · qwen] T3 Parse config`.
- The plugin takes the handle from this prefix and the plan task id from a `T<n>` token. Titles without a prefix fall back to a kebab-case handle made from the title.

## Board posts (Orca messages)
Subjects start with one tag so the board reads at a glance:
- `[brief]`: a worker's first post. The body has `Owns:`, `Must not touch:` and `Done when:` lines.
- `[progress]`: an optional mid-task status.
- `[done]`: the work is finished (this is the `worker_done` message itself).
- `[verify]`: a verifier's verdict, with `PASS` or `FAIL` first in the body, then numbered findings.
- `[fix]`: a coordinator or verifier sends specific fixes back to an author.
- `[stall]`: a monitor or escalation nudge.
- `[ruling]`: a coordinator decision. Body: `<decision> — <why> — <cost if wrong>`.
- `[question]`: a worker blocked on a decision, sent with `orca orchestration ask`.
- `[peer]`: a worker-to-worker note about a boundary they share (see below).

Address posts with `--to dispatch:<id>` for one member or `--to @group` for a group. Mention other members inline as `@handle`. Workers may post to each other (for example verifier → author). The coordinator still receives every `[done]` and `[verify]`.

### Worker-to-worker (`[peer]`)
Workers only know about peers the brief's `Team` section lists. A `[peer]` post is for exactly two things:
1. **A question about the peer's owned interface**: a signature, format, name or value the asker consumes or produces against.
2. **A heads-up about a change at a shared boundary** the peer will hit: a renamed export, a changed struct field, a header both include.

Rules:
- Send it with `orca orchestration send --to dispatch:<peer id> --subject "[peer] <topic>"`. Keep it to a few lines and lead with the concrete question or change.
- A peer can't change your scope, your owned files or the spec. Anything that would is a `[question]` to the coordinator; so is a disagreement between peers.
- Don't wait on a peer. If there's no answer by the time you need it, ask the coordinator with `[question]` and name the peer.
- No status chatter, thanks or progress updates between peers; those go in `[progress]`/`[done]` to the coordinator.

### Checking mail
Messages to a busy worker queue until it reads them, and some CLIs only read when asked. Every worker runs `orca orchestration check` at two points: **before starting the work** (rulings or fixes may already be waiting) and **before sending `[done]`** (a `[fix]`, `[ruling]` or `[peer]` that arrived mid-task must be handled first). It is not a polling loop: those two checks, plus one after every `ask`.

## Briefs
The coordinator writes each task brief to `.swarm/<plan>/briefs/T<n>.md` and passes its path. It never pastes the whole plan into a dispatch. Brief shape: see `skills/swarm-dispatch/brief-template.md`.

## Files
- Specs: `docs/swarm/specs/YYYY-MM-DD-<slug>.md`
- Plans: `docs/swarm/plans/YYYY-MM-DD-<slug>.md`
- Run state: `.swarm/<plan-slug>/`, holding `progress.md` (the ledger, see `ledger-format.md`), `briefs/`, `reports/` and `reviews/`. `.swarm/` is git-ignored.
