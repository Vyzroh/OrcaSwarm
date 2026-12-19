![OrcaSwarm](assets/brand/banner.jpg)

# Swarm Board for Orca

An [Orca](https://github.com/stablyai/orca) plugin that shows a multi-agent run as a team, plus the `/swarm` skills that run that team.

- **Overview**: plan progress, the Tasks and Questions threads, and the team, with each worker drawn as a pixel orca.
- **Board**: every message in the run, tagged (`[brief]`, `[done]`, `[verify]`, `[fix]`, `[ruling]`, `[question]`, `[peer]`…) and filterable by member and tag.
- **Members**: each worker's role, model and reasoning level, and its last post.
- **Graph**: a Hive view (workers grouped by state around the coordinator) and a Mentions view (who messaged whom) with a timeline you can scrub or play, and **Export GIF**.

> **Inspired by Antigravity's Swarm.** This project is heavily inspired by the **Swarm plugin built into [Google Antigravity](https://antigravity.google)** by the Google Antigravity team ([swarms announcement](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.5.5)). Its board, members view, hive and mentions graph and GIF export set the bar, and this plugin's layout closely follows them. All credit for those ideas goes to them. The code, sprites and branding here are original, written for Orca; nothing was copied from Antigravity. This is an unofficial project, not affiliated with or endorsed by Google.

The plugin is read-only. It reads Orca's orchestration database, the run's ledger (`.swarm/<plan>/progress.md`) and, if present, the router ledger (`~/.config/orca-route/ledger.json`) to fill in the models of free-tier workers.

## Install the plugin

Requires Orca 1.4.274 or later. Orca will ask you to approve it, because it runs a worker. It reads your workspaces and agents, and its own settings and storage. It writes only to its own storage and to a temp folder when you copy or open an exported GIF.

### Option 1: by command

```sh
orca plugin install Vyzroh/OrcaSwarm   # from GitHub
orca plugin install /path/to/this/repo # or from a local clone
```

If it prints `approval_required`, check the access it lists, then re-run the command it prints with `--approve <fingerprint>`.

### Option 2: by prompt

Paste this into an agent running inside Orca (Claude Code, Codex, Gemini CLI…) and it will do the install for you:

````text
Install the Swarm Board plugin for Orca from https://github.com/Vyzroh/OrcaSwarm.

1. Find the Orca CLI: use $ORCA_CLI_COMMAND if it is set, otherwise `orca`. If neither works, stop and tell me Orca's CLI isn't available in this terminal.
2. Check `orca --version` is 1.4.274 or later. If it's older, stop and tell me to update Orca.
3. Run `orca plugin install Vyzroh/OrcaSwarm`.
   - If it fails with git_auth_failed, tell me which host it names and how to sign Git in there, then stop.
   - If it exits with approval_required (exit code 3), show me the publisher, the repository and the exact access it asks for, and ask whether to approve. Only after I say yes, re-run the exact command it printed with `--approve <fingerprint>`. Never approve on your own.
4. Confirm it with `orca plugin list`: `local.swarm-board` (or the id it printed) should be listed as running. If it's disabled, run `orca plugin enable <id>`.
5. Open it with `orca plugin open <id>` and tell me it's in Orca's right sidebar as "Orca Swarm".
6. Ask me whether I also want the /swarm skills for Claude Code. If yes: clone the repo (or reuse a clone), then link or copy each folder in its `skills/` into `~/.claude/skills/` (symlinks need Developer Mode on Windows; copy instead if linking fails), skipping any skill name that already exists there and listing those for me. Tell me the skills expect a separate router (orca-route.mjs) that isn't in the repo, so dispatch commands need adapting without it.

Don't change any other Orca settings or plugins. At the end, tell me what you installed and anything you skipped.
````

## The `/swarm` skills

`skills/` has the skills that drive a run: `swarm` (entry point), `swarm-brainstorm`, `swarm-plan`, `swarm-worktrees`, `swarm-dispatch`, `swarm-review`, `swarm-tdd`, `swarm-debug` and `swarm-finish`. `skills/swarm/references/conventions.md` is the shared contract between the skills and the plugin: handles, titles, post tags and ledger grammar.

To use them with Claude Code, link each folder into `~/.claude/skills/`:

```sh
for d in skills/*/; do ln -s "$PWD/$d" ~/.claude/skills/; done
```

The skills use plain `orca orchestration` commands and work with any agents you have enabled in Orca. `skills/swarm/references/dispatch.md` is the one place that says how a worker is started, which agent runs each class of task, how many run at once and which agents' output gets a mandatory review. To plug in your own router or wrapper, edit that file; the other skills only point to it.

## Development

Needs Node 23.6+ (TypeScript type stripping and `node:sqlite`).

```sh
npm install          # esbuild, for the preview harness
npm run types        # writes Orca's plugin typings into .orca/ (needed by tsconfig.json)
npm test             # node --test on the db, ledger and model tests
npm run check        # orca plugin check
orca plugin dev watch .   # load this folder into Orca and reload on save
```

**Preview without Orca:** `sh tools/preview/build.sh <runId>` (or `--demo` for an invented run, used for the listing screenshots) bundles the panel with a stub `orca` object and a snapshot of a real run from your local Orca database. `sh tools/preview/shot.sh <name> "tab=graph"` then takes a headless Edge screenshot. Output goes to `tools/preview/out/` (git-ignored, since it holds your run data).

**Branding:** `assets/brand/` holds the plugin icon (`icon.webp`, set in `orca-plugin.json`), the logo and this README's banner.

**Sprites:** `assets/sprites/*.webp` are 48×48 pixel art in a fixed palette (pure `#00FF00` background). `python -I tools/sprites/build.py` reads them and regenerates `src/ui/sprites.ts`; `tools/sprites/grid.py` snaps a large AI-generated image onto that grid when you add new art. Workers are tinted magenta, blue or orange from a hash of their handle; the coordinator is always magenta.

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

## Credits

- **[Google Antigravity](https://antigravity.google)'s built-in Swarm plugin**, by the Google Antigravity team: the design this plugin is modelled on.
- **[obra/superpowers](https://github.com/obra/superpowers)** by Jesse Vincent: parts of the `/swarm` skills are adapted from it.
- **Orca** by [Stably AI](https://github.com/stablyai/orca): the host app and plugin API.

## License

MIT, see [LICENSE](LICENSE). Parts of the skills are adapted from [obra/superpowers](https://github.com/obra/superpowers) (MIT); its notice is included in LICENSE.
