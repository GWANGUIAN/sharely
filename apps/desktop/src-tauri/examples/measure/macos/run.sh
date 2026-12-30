#!/bin/sh
# Usage: run.sh <suite> <app> <count>
# MEASURE_PEER is the folder of a virtual device in the same space as the installed app, as in
# `pnpm device join --as measure`. MEASURE_WORK is an empty folder for test files.
# An app of its own, because macOS gives the permission to apps, and keeps it for a certificate.
set -eu
crate=$(cd "$(dirname "$0")/../../.." && pwd)
app="$crate/target/measure/Sharely Measure.app"
: "${MEASURE_PEER:?}" "${MEASURE_WORK:?}"

cargo build --quiet --manifest-path "$crate/Cargo.toml" --example measure
if ! cmp -s "$crate/target/debug/examples/measure" "$crate/target/measure/signed-from"; then
  mkdir -p "$app/Contents/MacOS"
  cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>measure</string>
<key>CFBundleIdentifier</key><string>app.sharely.measure</string>
<key>CFBundleName</key><string>Sharely Measure</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
  cp "$crate/target/debug/examples/measure" "$app/Contents/MacOS/measure"
  codesign --force --sign Sharely "$app"
  cp "$crate/target/debug/examples/measure" "$crate/target/measure/signed-from"
fi

mkdir -p "$MEASURE_WORK"
touch "$MEASURE_WORK/results.jsonl"
before=$(wc -l < "$MEASURE_WORK/results.jsonl")
# The other device runs here: macOS would ask whether the app may read the folder of the project.
repo="$crate/../../.."
cp "$repo/packages/brand/icons/app-icon.png" "$MEASURE_WORK/picture.png"
rm -f "$MEASURE_WORK/peer-orders" "$MEASURE_WORK/peer-reports"
mkfifo "$MEASURE_WORK/peer-orders" "$MEASURE_WORK/peer-reports"
node "$repo/tools/device/scripts/peer.ts" "$MEASURE_PEER" \
  "${MEASURE_RELAY:-https://relay.sharely.stream}" \
  < "$MEASURE_WORK/peer-orders" > "$MEASURE_WORK/peer-reports" &
peer=$!
trap 'kill "$peer" 2> /dev/null || true' EXIT
open -n -W --env "MEASURE_WORK=$MEASURE_WORK" "$app" --args "$@" || true
tail -n "+$((before + 1))" "$MEASURE_WORK/results.jsonl"
