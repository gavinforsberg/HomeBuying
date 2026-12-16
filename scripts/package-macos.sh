#!/bin/sh
# Local, ad-hoc signed universal bundle for environments without a file watcher.
# Arguments are the two Cargo release binaries and an output directory.
set -eu
if [ "$#" != 3 ]; then
  echo "Usage: $0 intel-binary apple-silicon-binary output-directory" >&2
  exit 2
fi
root=$(cd "$(dirname "$0")/.." && pwd)
cfg="$root/src-tauri/tauri.conf.json"
version=$(plutil -extract version raw "$cfg")
identifier=$(plutil -extract identifier raw "$cfg")
minimum=$(plutil -extract bundle.macOS.minimumSystemVersion raw "$cfg")
if [ -e "$3/Hearth.app" ]; then
  echo "Use an empty output directory to preserve the existing app." >&2
  exit 1
fi
lipo "$1" -verify_arch x86_64
lipo "$2" -verify_arch arm64
# Build outside any file-provider directory. Finder metadata can break codesign.
staging=$(mktemp -d "${TMPDIR:-/tmp}/Hearth-XXXXXXXX")
trap 'rm -rf "$staging"' EXIT
app="$staging/Hearth.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$3"
lipo -create "$1" "$2" -output "$app/Contents/MacOS/hearth"
chmod 755 "$app/Contents/MacOS/hearth"
cp "$root/src-tauri/icons/icon.icns" "$app/Contents/Resources/"
cat "$root/LUCIDE-LICENSE.txt" > "$app/Contents/Resources/LUCIDE-LICENSE.txt"
cat >"$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Hearth</string>
  <key>CFBundleDisplayName</key><string>Hearth</string>
  <key>CFBundleIdentifier</key><string>$identifier</string>
  <key>CFBundleExecutable</key><string>hearth</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>CFBundleIconFile</key><string>icon.icns</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.finance</string>
  <key>LSMinimumSystemVersion</key><string>$minimum</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>NSApplication</string>
</dict>
</plist>
EOF
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --deep --strict --all-architectures "$app"
lipo -archs "$app/Contents/MacOS/hearth"
ditto "$app" "$3/Hearth.app"
codesign --verify --all-architectures "$3/Hearth.app"
