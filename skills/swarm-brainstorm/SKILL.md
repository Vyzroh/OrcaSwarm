---
name: swarm-brainstorm
description: Use at the start of a swarm run, before any code or worker, to turn a request into an approved spec. It reads the code first, sizes the work, compares approaches and gets the user's yes.
---

# Swarm brainstorm

You are `@coordinator`. This stage ends with an approved spec at
`docs/swarm/specs/YYYY-MM-DD-<slug>.md` and nothing else: no product code, no
dispatch, no worker beyond read-only lookups.

## 1. Look before you ask

- Read what the request names, then the code it connects to, until you can say
  how the relevant parts work today and what this change would touch.
- Never ask what the repo or the user's own context already answers, and never
  reopen what they have already decided.
- If the reading spans many files, fan it out as `lookup` workers (see
  Fanning out lookups). You read summaries and spot-check claims; you do not
  have to read everything yourself.

## 2. Decide the size

| What the request is | What you do |
|---|---|
| Fully specified, a few lines, one obvious edit | Make it yourself, say what changed and how you checked it. No spec, no plan. |
| One new standalone file with obvious defaults | Build it, state the defaults you chose. They will say what to change. |
| Anything else | The conversation below, then a spec. |

If it grows mid-task, stop, say so, and step up a size. Process calls (where
files go, whether to write it down, how to check it) are yours: make them and
say so.

## 3. Ask only what changes the build

- Ask one question at a time, in their words, about the part you cannot see
  from here (who it is for, who gets a say, what success looks like).
- Say what the answer would change. A question that would not change what gets
  built is not worth asking; state your call instead and let them correct it.
- Once you know the why, name each open choice concretely with its trade-off
  and your pick.
- Match their vocabulary. No process jargon, no skill names.

## 4. Play it back

Describe the understanding in 200-300 words as you go: what it is for, who it
serves, how each piece behaves. Only what they said goes in as theirs; anything
you filled in is labelled as your proposal with a reason. End each playback
with "what is wrong or missing?". Playback and questions alternate.

Keep it in text. This pack has no visual companion.

## 5. Lay out the approaches

Before writing anything up, send a message of its own with the real ways to
build it:

- Two or three alternatives that survive the constraints, each concrete enough
  to picture, with what it trades off.
- Drop the weak ones, including any that work against why they want it and any
  the existing code rules out.
- Recommend one and say why. Ask which way they want to go.
- If there is genuinely one sensible way, say so and why the others do not
  fit; the design follows.

## 6. Write the spec

Path: `docs/swarm/specs/YYYY-MM-DD-<slug>.md` (slug matches the plan slug).
Short for a small change, longer for a project, but never code:

```markdown
# <Title>

Approved: <date> — <their yes, quoted briefly>

## Intent
Why this exists, who it serves, what success looks like.

## Goals / Non-goals / Anti-goals
One line each. Anti-goals: what would make this a failure even if it works.

## Constraints
Platform, versions, dependencies, anything fixed by the project.

## Approaches
The two or three considered, what each trades off, the one chosen and why.

## Design
What gets built, in their terms: the parts they will see and the rules that
matter. Names and signatures only where already decided; the plan settles the
rest.

## Open
What is still undecided and who decides it.
```

Then ask for a yes on the file, not on the idea. "Sounds good" before the file
existed is not approval. When they approve, write the `Approved:` line with
their words and go to `swarm-plan`.

## Fanning out lookups

Use this when the questions are "where is X", "how does Y work", "what would
this touch", and answering means reading many files.

1. If more than one worker is about to start, check pacing first:
   `node $HOME/.claude/orca-burn-rate.mjs` and follow its GREEN /
   YELLOW / RED line.
2. Preview the route: `node $HOME/.claude/orca-route.mjs pick lookup --count 3`.
3. Write one brief per lookup under `.swarm/<plan-slug>/briefs/`, e.g.
   `lookup-1.md` (`<plan-slug>` is the slug the plan will use): the question,
   the files or directories to start from, what the answer must name, and
   "read-only: do not edit files". Reports go to
   `.swarm/<plan-slug>/reports/lookup-1.md`. Create the two directories first.
4. Dispatch each with a handle from `conventions.md`, a short title and the
   current worktree, because the work is read-only:

   ```bash
   node $HOME/.claude/orca-route.mjs dispatch lookup \
     --spec-file .swarm/<plan-slug>/briefs/lookup-1.md \
     --handle lookup-1 --task-title "Find auth call sites" --worktree current
   ```
5. After each `worker_done`, run `node $HOME/.claude/orca-route.mjs settle`,
   read the report, and open the files it cites. Free-tier and Colab findings
   are reviewed before they count as fact: `gate` class, or your own review
   when this session is `claude-opus-5-5` / `gemini-4-neon` at `medium+`.

A lookup that answers with "I could not find it" is a useful result: say so and
ask the user, rather than guessing.

## Checklist before handoff

- [ ] Code read, or lookups done and spot-checked.
- [ ] Size decided and stated.
- [ ] 2-3 approaches shown, one recommended, their choice recorded.
- [ ] Spec written, Approaches section filled, no code in it.
- [ ] Their explicit yes on the spec is quoted in the `Approved:` line.
- [ ] Next step is `swarm-plan`; no implementation dispatched yet.

## Red flags

| Thought | Reality |
|---|---|
| "It is obvious, I will start coding" | If it were obvious the request would be fully specified. Size it first. |
| "I will guess why they want it" | State the guess as a reading they can correct, or ask. |
| "I will offer a menu of options" | Options steer. Get them describing first. |
| "They said the idea sounds good" | Approval covers what you showed. An unwritten spec is not approved. |
| "The plan will cover the design" | The plan argues from the spec. Missing intent stays missing. |
| "A quick spike will settle it" | A spike needs a yes and stays labelled throwaway. Keeping it is a new request. |

Adapted from obra/superpowers (MIT).
