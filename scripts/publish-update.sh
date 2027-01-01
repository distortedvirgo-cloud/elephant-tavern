#!/usr/bin/env bash
# Only signed main builds reach this step. Versioned APKs keep a cached
# manifest valid while a new version is being uploaded.
set -euo pipefail
tag=android-updates
code=${GITHUB_RUN_NUMBER:?}
[[ "$code" =~ ^[1-9][0-9]*$ ]]
version="0.1.$code-dev"
apk="elephant-tavern-$code.apk"
mv "elephant-tavern-$version.apk" "$apk"
digest=$(sha256sum "$apk" | cut -d' ' -f1)
size=$(stat -c%s "$apk")
jq -n --argjson versionCode "$code" --arg versionName "$version" --arg sha256 "$digest" --argjson size "$size" \
  '{versionCode:$versionCode, versionName:$versionName, sha256:$sha256, size:$size}' > update.json

if ! gh release view "$tag" >/dev/null 2>&1; then
  # Never mark the automatic channel as the latest stable release.
  gh release create "$tag" "$apk" update.json --target "$GITHUB_SHA" --prerelease --latest=false \
    --title "Elephant Tavern · обновления Android" \
    --notes "Подписанные сборки из main. Приложение сверяет версию, размер, SHA-256 и подпись перед установкой. Для ручной установки выберите APK с наибольшим номером."
  exit 0
fi

assets=$(gh release view "$tag" --json assets --jq '.assets[].name')
latest=$(sed -nE 's/^elephant-tavern-([0-9]+)\.apk$/\1/p' <<<"$assets" | sort -nr | head -1)
# A slow older build must never roll back the feed. A retry of the same
# run may repair a missing manifest, but must not change an advertised APK.
if (( ${latest:-0} > code )); then exit 0; fi
if [[ "$latest" == "$code" ]]; then
  temp=$(mktemp -d)
  trap 'rm -rf "$temp"' EXIT
  gh release download "$tag" --pattern "$apk" --dir "$temp"
  # Rebuilding a run may change timestamps. Keep the first published file.
  jq --arg sha256 "$(sha256sum "$temp/$apk" | cut -d' ' -f1)" --argjson size "$(stat -c%s "$temp/$apk")" \
    '.sha256=$sha256 | .size=$size' update.json > "$temp/update.json"
  mv "$temp/update.json" update.json
else
  gh release upload "$tag" "$apk"
fi
gh release upload "$tag" update.json --clobber
