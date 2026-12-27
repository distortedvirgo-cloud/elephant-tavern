#!/usr/bin/env bash
# Builds the SillyTavern bundle that ships inside the APK:
#   app/src/main/assets/tavern.zip  — the SillyTavern fork (with Elephant Core) + node_modules
#   app/src/main/assets/tavern.json — version info and entry count (for the install progress bar)
#
# Requires: git, node >= 20, npm, zip, python3, tar.
# The SillyTavern fork (with Elephant Core) is tavern/SillyTavern in this repo.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TAVERN="$ROOT/tavern"
WORK="$ROOT/build/tavern"
ST="$WORK/SillyTavern"
ASSETS="$ROOT/app/src/main/assets"

ST_REF="$(node -p "require('$TAVERN/SillyTavern/package.json').version")-elephant"

echo "==> SillyTavern fork ($ST_REF)"
rm -rf "$WORK"
mkdir -p "$WORK"
# The fork lives in the repo (tavern/SillyTavern): copy it without local state.
(cd "$TAVERN/SillyTavern" && tar --exclude=./node_modules --exclude=./data --exclude=./dist --exclude=./config.yaml -cf - .) | (mkdir -p "$ST" && cd "$ST" && tar -xf -)

echo "==> npm ci (production)"
(cd "$ST" && npm ci --omit=dev --no-audit --no-fund --loglevel=error)

echo "==> Pre-compiling frontend libraries"
(cd "$ST" && node docker/build-lib.js > /dev/null)
test -s "$ST/dist/_webpack/"*/output/lib.js
# Ship the complete output (including licenses), without the build host's cache.
mv "$ST/dist/_webpack/"*/output "$ST/dist/elephant"
rm -rf "$ST/dist/_webpack"

echo "==> Pruning"
find "$ST/node_modules" -type f \( -name '*.map' -o -name '*.md' -o -name '*.markdown' -o -name '*.ts' ! -name '*.d.ts' \
    -o -name 'CHANGELOG*' -o -name '*.flow' -o -name '.npmignore' -o -name '.eslintrc*' -o -name '.travis.yml' \) -delete
find "$ST/node_modules" -type f -name '*.d.ts' -delete
find "$ST/node_modules" -depth -type d \( -name test -o -name tests -o -name __tests__ -o -name docs -o -name example -o -name examples -o -name .github \) \
    -exec rm -rf {} + 2>/dev/null || true
# Keep webpack available for recovery if the packaged frontend is missing.

echo "==> Packing"
mkdir -p "$ASSETS"
rm -f "$ASSETS/tavern.zip"
(cd "$ST" && zip -q -r -9 -X "$ASSETS/tavern.zip" .)
COUNT="$(python3 -c "import zipfile,sys;print(len(zipfile.ZipFile(sys.argv[1]).infolist()))" "$ASSETS/tavern.zip")"
SIZE="$(du -sm "$ST" | cut -f1)"
BUILD_ID="$(sha1sum "$ASSETS/tavern.zip" | cut -c1-12)"
cat > "$ASSETS/tavern.json" <<EOF
{
  "stVersion": "$ST_REF",
  "elephantMemory": "core",
  "build": "$BUILD_ID",
  "entries": $COUNT,
  "unpackedMb": $SIZE
}
EOF
cat "$ASSETS/tavern.json"
du -h "$ASSETS/tavern.zip"
