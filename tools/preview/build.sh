#!/bin/sh
# Usage: sh tools/preview/build.sh <runId|--demo> [outDir]  then shot.sh  — builds a static preview of the panel with real data.
set -e
cd "$(dirname "$0")/../.."
OUT=${2:-tools/preview/out}; mkdir -p "$OUT"
if [ "$1" = "--demo" ]; then
  node tools/preview/demo-snapshot.mjs "$OUT/snap.json"
else
  npx --no-install esbuild tools/preview/snapshot.mjs --bundle --platform=node --format=esm --outfile="$OUT/snapshot.bundle.mjs" --log-level=warning
  node "$OUT/snapshot.bundle.mjs" "$1" "$OUT/snap.json"
fi
npx --no-install esbuild tools/preview/entry.ts --bundle --format=iife --outfile="$OUT/panel.js" --log-level=warning
{ printf '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#0a0a0a;color:#e5e5e5;font-family:system-ui,sans-serif}</style><script>window.__SNAP='; cat "$OUT/snap.json"; printf '</script></head><body><script src="panel.js"></script></body></html>'; } > "$OUT/index.html"
echo "built $OUT/index.html"
