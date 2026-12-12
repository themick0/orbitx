#!/bin/sh
# Builds the app mac/build/Sverka.app: the Swift program plus a copy of the ui folder inside.
# Usage: sh mac/build.sh   then   open mac/build/Sverka.app
set -eu
cd "$(dirname "$0")"

APP=build/Sverka.app
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

swiftc -O -swift-version 5 -o "$APP/Contents/MacOS/Sverka" main.swift -framework Cocoa -framework WebKit
cp -R ../ui "$APP/Contents/Resources/ui"

cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>Sverka</string>
  <key>CFBundleIdentifier</key><string>local.callcheck.sverka</string>
  <key>CFBundleName</key><string>Sverka</string>
  <key>CFBundleDisplayName</key><string>Sverka</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.1</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

codesign --force --sign - "$APP" >/dev/null 2>&1 || echo "warning: could not sign the app with an ad-hoc signature"
echo "built: $(pwd)/$APP"
