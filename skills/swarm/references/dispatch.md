# Dispatching workers (binding contract)

Every other swarm skill points here for *how* a worker is started, picked, paced, retried and
stopped. They use plain `orca orchestration` commands and nothing else. If your setup has its own
router or wrapper, change this file and leave the other skills alone.

Load Orca's version-matched guide once per session: `"$ORCA_CLI_COMMAND" skills get orchestration`.
`orca orchestration <command> --help` is the source of truth for flags.

## Classes and the agent table

Every plan task has a **class** that says how big and how hard it is:

| Class | Use for |
|---|---|
| `lookup` | Read-only questions: find, list, summarize. No edits. |
| `mechanical` | Edits where the brief spells out the change (renames, boilerplate, config). |
| `small` | 1–3 files, clear contract. |
| `feature` | Multi-file work with a clear contract. Split into `small` chunks when the pieces are independent. |
| `hard` | Open problems: tricky debugging, design-heavy changes. |
| `ui` | Visual or browser work. |
| `review` | Reviewing another worker's diff. |
| `gate` | The final whole-run review. |

The plan's `## Agents` table maps each class to the Orca agent (and optionally model and effort) that
runs it. Use the agents the user has enabled in Orca (`claude`, `codex`, `opencode`, `copilot`,
`cursor`, ...). Ask the user once at brainstorm time if they have a preference. The default when the
plan has no table:

| Class | Agent | Model / effort |
|---|---|---|
| `lookup`, `mechanical` | the user's cheapest capable agent | low effort |
| `small`, `feature`, `ui` | the user's default agent | medium effort |
| `hard`, `review`, `gate` | the user's strongest agent | medium effort; high only for genuinely open problems |

`--model` and `--effort` only work for agents that accept them (see `worker-start --help`); other
agents run with the model from their own config. Leave both off when unsure.

## Start a worker

```sh
orca orchestration worker-start --agent <agent> [--model <id> --effort <level>] \
  --spec-file .swarm/<plan-slug>/briefs/T<n>.md \
  --task-title "@<handle> · T<n> <short title>" \
  --worktree current            # or: --worktree new-child --name <handle>
```

- Write the `@<handle> · T<n> <short title>` prefix yourself. The plugin reads it (see
  `conventions.md`).
- `--worktree current` for read-only work and for lanes that own disjoint files;
  `--worktree new-child --name <handle>` for parallel lanes editing overlapping code (see swarm-worktrees).
- **The first start creates and binds the run.** Its receipt names the run id: write it into the
  ledger's `run:` line right away. Don't call `run-create` yourself, which would split the board
  across two runs. On a resume, `orca orchestration run-use <run id>` first.
- The receipt also gives the dispatch id (`ctx_…`). It goes into the ledger task line as
  `dispatch: <id>` and the agent you chose as `agent: <agent>[/<model>/<effort>]`.
- Tell the user the agent (and model/effort) of each worker in one line.

## Pacing

- Keep at most **4 workers running at once** unless the user sets another number in the plan.
  Fewer if their subscription or API quota is tight; ask once when unsure.
- Dispatch independent tasks in parallel waves, respecting `after:`. When a worker finishes and
  ready tasks remain, start the next one before anything else.
- Never poll. Orca wakes the coordinator on `worker_done`, escalations and questions.

## Trust and review

The plan's `## Agents` table may mark agents as **trusted**. Output from a trusted agent integrates
after the coordinator reads the diff and re-runs the verify command; a review pass happens only on a
concrete doubt. Everything else gets a **mandatory review** (swarm-review) before it is integrated:
by this session when it runs a strong model, otherwise by a `@verifier` worker on the `review` class.
With no table, treat every agent as needing review. Final build and tests always run in the
coordinator session.

## After a worker finishes

1. Read its report and the actual diff (swarm-review).
2. Once its work has landed: `orca orchestration worker-stop --dispatch <id>` if it is still open,
   or `worker-release` for a worker kept open in a new worktree. Log the retirement in the ledger.

## Retry and escalate

- Fixes go back to the same worker first: `orca orchestration send --to dispatch:<id> --subject
  "[fix] T<n> round <k>" --body "<numbered fixes>"`. At most 3 rounds.
- Still failing, or the worker died: start a new worker under a `-r2` handle. For the same task use
  `worker-start --task <task_id> --retry-of <dispatch_id>` (it reuses the workspace); move one class
  up (`small` → `feature`) or to a different agent when the first one was the problem.

## Status

`orca orchestration worker-list` shows who is running; `worker-show --dispatch <id>` and
`worker-read --dispatch <id>` show one worker. The ledger is the record of what is done.
