![OrcaSwarm](assets/brand/banner.jpg)

# Swarm Board for Orca

An [Orca](https://github.com/stablyai/orca) plugin that shows a multi-agent run as a team, plus the `/swarm` skills that run that team.

- **Overview**: plan progress, the Tasks and Questions threads, and the team, with each worker drawn as a pixel orca.
- **Board**: every message in the run, tagged (`[brief]`, `[done]`, `[verify]`, `[fix]`, `[ruling]`, `[question]`, `[peer]`…) and filterable by member and tag.
- **Members**: each worker's role, model and reasoning level, and its last post.
- **Graph**: a Hive view (workers grouped by state around the coordinator) and a Mentions view (who messaged whom) with a timeline you can scrub or play, and **Export GIF**.

The plugin is read-only. It reads Orca's orchestration database, the run's ledger (`.swarm/<plan>/progress.md`) and, if present, the router ledger (`~/.config/orca-route/ledger.json`) to fill in the models of free-tier workers.

## Install the plugin

Requires Orca 1.4.274 or later.

```sh
orca plugin install Vyzroh/OrcaSwarm   # from GitHub
orca plugin install /path/to/this/repo # or from a local clone
```

Orca will ask you to approve it, because it runs a worker. It reads your workspaces and agents, and its own settings and storage. It writes only to its own storage and to a temp folder when you copy or open an exported GIF.

## The `/swarm` skills

`skills/` has the skills that drive a run: `swarm` (entry point), `swarm-brainstorm`, `swarm-plan`, `swarm-worktrees`, `swarm-dispatch`, `swarm-review`, `swarm-tdd`, `swarm-debug` and `swarm-finish`. `skills/swarm/references/conventions.md` is the shared contract between the skills and the plugin: handles, titles, post tags and ledger grammar.

To use them with Claude Code, link each folder into `~/.claude/skills/`:

```sh
for d in skills/*/; do ln -s "$PWD/$d" ~/.claude/skills/; done
```

**Heads-up:** the skills are written for the author's setup. They route workers through a separate router (`orca-route.mjs`, `orca-burn-rate.mjs`, `orca-build.mjs`, `orca-colab-gpu.mjs` in `~/.claude/`) that is not part of this repo, and they name its pools and pacing rules. Without that router, read them as a worked example and swap the dispatch commands for plain `orca orchestration dispatch`.

## Development

Needs Node 23.6+ (TypeScript type stripping and `node:sqlite`).

```sh
npm install          # esbuild, for the preview harness
npm run types        # writes Orca's plugin typings into .orca/ (needed by tsconfig.json)
npm test             # node --test on the db, ledger and model tests
npm run check        # orca plugin check
orca plugin dev watch .   # load this folder into Orca and reload on save
```

**Preview without Orca:** `sh tools/preview/build.sh <runId>` bundles the panel with a stub `orca` object and a snapshot of a real run from your local Orca database. `sh tools/preview/shot.sh <name> "tab=graph"` then takes a headless Edge screenshot. Output goes to `tools/preview/out/` (git-ignored, since it holds your run data).

**Branding:** `assets/brand/` holds the plugin icon (`icon.webp`, set in `orca-plugin.json`), the logo and this README's banner.

**Sprites:** `assets/sprites/*.jpg` are the source images (pure `#00FF00` background). `python -I tools/sprites/build.py` snaps them to a 48-cell grid and regenerates `src/ui/sprites.ts`. Workers are tinted magenta, blue or orange from a hash of their handle; the coordinator is always magenta.

## Layout

```
orca-plugin.json        plugin manifest
src/worker.ts           plugin worker: polls the DB, answers panel requests, GIF copy/open
src/db.ts               reads Orca's orchestration.db (read-only) and the router ledger
src/ledger.ts           parses .swarm/<plan>/progress.md
src/panel.ts            panel shell, header, tabs, events, GIF export dialog
src/ui/                 model, views, graph, avatars, sprites, GIF encoder
skills/                 /swarm skills (see above)
docs/swarm/plans/       plans this repo was built from
tools/preview/          browser preview harness
tools/sprites/          sprite grid builder
```

## License

MIT, see [LICENSE](LICENSE). Parts of the skills are adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT); its notice is included in LICENSE.
