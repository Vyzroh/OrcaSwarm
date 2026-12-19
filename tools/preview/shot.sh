#!/bin/sh
# Usage: sh tools/preview/shot.sh <name> [query] [WxH]  — headless Edge screenshot of the built preview.
cd "$(dirname "$0")/out"
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
"$EDGE" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=${SCALE:-1} --virtual-time-budget=${BUDGET:-3000} --window-size="${3:-920,900}" --screenshot="$(cygpath -w "$PWD")\\$1.png" "file:///$(cygpath -m "$PWD")/index.html${2:+?$2}" >/dev/null 2>&1
echo "$PWD/$1.png"
