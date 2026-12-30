#!/bin/sh
# Usage: bundle.sh <version> [identity]
# Builds a signed app in ~/Applications. Without an identity the signature is ad-hoc.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
version=$1
identity=${2:--}
name="Sharely Spike"
stage=$(mktemp -d)
app="$stage/$name.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
SPIKE_BUILD=$version cargo build --release --manifest-path "$here/src-tauri/Cargo.toml"
cp "$here/src-tauri/target/release/spike" "$app/Contents/MacOS/spike"
cp "$here/src-tauri/icons/icon.icns" "$app/Contents/Resources/"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>spike</string>
<key>CFBundleIdentifier</key><string>stream.sharely.spike.mac</string>
<key>CFBundleName</key><string>$name</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.0.$version</string>
<key>CFBundleVersion</key><string>$version</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
codesign --force --sign "$identity" "$app"
target="$HOME/Applications/$name.app"
mkdir -p "$HOME/Applications"
# Replaced as a whole, like an installer or updater does.
rm -rf "$target"
mv "$app" "$target"
rmdir "$stage"
codesign -d -r- "$target" 2>&1 | grep designated
