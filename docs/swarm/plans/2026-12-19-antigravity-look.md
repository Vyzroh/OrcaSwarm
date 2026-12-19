# Swarm Board: closer visual match to Antigravity's Swarm pane

Repo: this one (Orca plugin, plain TypeScript, no deps). Panel code: `src/panel.ts` (shell, header, tabs, base `STYLES`, events), `src/ui/views.ts` (Overview/Board/Members + `VIEW_STYLES`), `src/ui/graph.ts` (Hive/Mentions + `GRAPH_STYLES`), `src/ui/avatars.ts`.

**Reference** (Antigravity, the target look): `tools/preview/reference/ag-*.png` (local only, git-ignored) — open and study every one before starting.
**Current** (ours, same run data): `tools/preview/before/*.png`.

**Preview harness** (use it constantly, compare side by side with the reference):
- `sh tools/preview/build.sh run_f36f0f430556` — bundles the panel with a real Orca snapshot into `tools/preview/out/index.html`.
- `sh tools/preview/shot.sh <name> "<query>" [W,H]` — headless Edge screenshot to `tools/preview/out/<name>.png`. Query: `tab=board|members|graph`, `click=<css selector>` (after 300 ms), `click2=<css selector>` (after 700 ms, URL-encode it), e.g. `tab=graph&click2=%5Bdata-graph-view%3D%22mentions%22%5D`, `click2=%5Bdata-vw-act%3D%22toggle-tasks%22%5D`.
- Read the PNGs to check your work. Final shots go to `tools/preview/after/` with the same names as `before/`.

## Scope rules
- Visual/markup changes only. Keep every existing feature and interaction working (run switcher, rename, refresh, filters, search, retired section, Questions/Rulings threads, timeline play/pacing/speed, Hide inactive, Expand @all, light theme via `applyTheme`).
- Keep our own avatar sprites (do not recreate Antigravity's bee artwork). Do adopt their *tile* treatment: avatar on a rounded-square tile tinted with the member's colour.
- `node --test src/**/*.test.ts` (or however the existing tests run; see `src/*.test.ts`) must still pass. Typecheck with `npx --no-install tsc --noEmit -p .` if it worked before your change (record before/after).
- Don't touch `orca-plugin.json` except to bump `version` to 0.4.0.

## Differences to close (ours → Antigravity)

**Global**
1. Palette: neutral near-black page (~#0a0a0a), cards ~#141416 with subtle ~#262628 1px border, radius ~10–12px. No blue tint anywhere (ours is GitHub-blue #0d1117). Text white / grey (#9ca3af-ish) only; accent green (#7fb069-ish muted) for done/live.
2. Content column centred with max-width ~780px and side padding (ours stretches full width).
3. Header: bold white run title on the left, `● Live` as plain small grey text with a green dot at the far right (no pill). Our pencil/refresh/Runs/Live buttons move into one compact overflow `⋯` button at the far right that opens a small menu (Rename, Refresh, Switch run…, Back to live run); keep double-click rename.
4. Tabs: active tab white with a 2px white underline; inactive grey; counts as plain grey text after the label (no pill). Thin divider under the tab row.
5. Section headings ("Threads", "The team") sentence case, bold white, ~14px — not uppercase grey.
6. Handles are never coloured by provider/status in text; names white bold, secondary text grey.

**Overview** (`ag-overview*.png`)
7. Tasks card: filled dark-green circle with check, "**4 of 4** tasks done" (numbers bold, rest normal), chevron down at right; expanded = rows with green check, bold task title, grey one-line summary (ellipsis), member chip on the right (pill: small avatar + handle without @, dark bg). Our expanded list currently shows coloured dots + raw titles + pool names; switch to the chip + summary layout.
8. Threads: "● Tasks  Done" row with a short green progress bar + `4/4` + chevron; expands inline to a nested list with check + title + member chip. Keep our Questions row in the same style.
9. Team: coordinator card with large avatar on a hex-patterned tile, bold "Coordinator", grey single-line summary. Member row: square rounded tinted tiles (~44px), grey `@handle` label below (truncate), the "All" tile shows a mini collage and gets a white 2px border when selected. No blue borders.

**Board** (`ag-board.png`)
10. Search: full-width rounded dark input; the filter icon sits outside on the right as a bare icon (no box).
11. Posts: no divider lines, generous vertical spacing. Avatar tile 32px. Line 1: **@from** (white bold) `→ @to` (grey, smaller); right side grey `#130 · Dec 15, 3:00 AM`. Body light grey, 14px.
12. Body markdown-lite: `` `code` `` → mono chip (dark bg, slightly blue text, 4px radius); `@handle` mentions in body → bold white chip; `- ` lines → bullets; preserve line breaks. Tags like `[done]`/`[ruling]` render as plain text (no chip). Long bodies clamp (~8 lines) with a bottom fade and click to expand (we have `expandedMsgs`).

**Members** (`ag-members.png`)
13. Coordinator: a highlighted card (card bg) with 40px tile, `@coordinator` bold + "Coordinator" grey, right side mono grey `model · #seq`, 2-line clamped summary.
14. Divider, then `TEAM 4` small grey caps label.
15. Team rows are flat (no card border): 40px tile, `@handle` bold + role/description grey (ellipsis), right mono `model-effort · #seq`, second line last-post summary (ellipsis). Show the model+effort when known; fall back to the agent name.

**Graph** (`ag-graph-hive.png`, `ag-graph-mentions.png`)
16. Transport: bare grey icons `|◀ ‹ ▶ ›`; play sits in a filled dark rounded square; slider thin light-grey track with white round knob (no blue); right `● Live` green dot text.
17. Second row: left "**138 posts** over 2h 28m"; right a dark segmented control Hive | Mentions (selected segment lighter), then borderless "Even pacing ⌄" and "1× ⌄" dropdowns (style native selects to look like this). Mentions adds toggle *switches* (not checkboxes) "Hide inactive", "Expand @all" in that row, and an "⤓ Export GIF" text link below only if we already support it (otherwise omit).
18. Hive: honeycomb — hexes touch/nest (Done hex directly above the coordinator hex, Working/Failed placed beside as in a honeycomb, not a tall vertical list with gaps). Muted coloured 2px borders (green done, blue working, red failed), dark fill. Members inside keep full colour (ours greys out Done members — don't), labels are handle without @, small status dot top-right of each avatar. Coordinator hex: big avatar, bold "Coordinator", grey "N of M done". Legend under the graph: `— Tasks done  — Message just sent  ⇢ Waiting on` (green / blue / dashed yellow), only for lines we actually draw.
19. Mentions: nodes are compact pills (~32px tall, dark bg, 1px border): small avatar + bold name without @. Coordinator pill gets a dashed outer ring when it posted with no mention. Edges: curved, grey, width = count, small arrowheads, small grey count labels. Layout fits the pane (pentagon-ish ring like the reference, not a tall spread). Legend row at the bottom like the reference (`→ @mention, width = count`, `⇢ via @all`, `◌ posted with no mention`, `@all N` chip).

## Report
Before/after typecheck + test output, list of files changed, the `tools/preview/after/*.png` paths, and anything from the list you could not match and why.

## Baseline (measured before your change)
- `node --test src/db.test.ts src/ledger.test.ts src/ui/model.test.ts`: 32 pass, 1 fail (`src/db.test.ts` fails to load at baseline — not yours to fix; ledger + model tests must stay green).
- No TypeScript compiler installed; `npx --no-install esbuild` bundling via `tools/preview/build.sh` is the build check (must stay warning-free).
