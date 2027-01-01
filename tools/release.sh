#!/usr/bin/env bash
# Builds, signs and publishes the version written in app/build.gradle.kts, the web version included.
#   PERDOLET_KEYSTORE=/path/perdolet.jks PERDOLET_KEYSTORE_PASSWORD=... tools/release.sh [--no-publish]
# Publishing also needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
# Every version must be signed with the same key, otherwise phones refuse the update.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PERDOLET_KEYSTORE:?set the path to the signing key}" "${PERDOLET_KEYSTORE_PASSWORD:?set its password}"
kv=c75f15e7c55e4b5ba5d26ada0bec720a
name=$(sed -nE 's/.*versionName = "([0-9]+\.[0-9]+\.[0-9]+)".*/\1/p' app/build.gradle.kts)
code=$(sed -nE 's/.*versionCode = ([0-9]+).*/\1/p' app/build.gradle.kts)
IFS=. read -r a b c <<<"$name"
[ "$code" = $((a * 10000 + b * 100 + c)) ] || { echo "versionCode $code does not match $name"; exit 1; }

./gradlew -q :app:assembleRelease
apk=app/build/outputs/apk/release/app-release.apk
"$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)/apksigner" verify --print-certs "$apk" | grep 'SHA-256 digest'
mkdir -p build; out=build/PerdoLET-$name.apk; cp "$apk" "$out"
sha=$(sha256sum "$out" | cut -d' ' -f1); size=$(stat -c %s "$out")
[ "$size" -lt 25000000 ] || { echo "the file is over the 25 MB storage limit"; exit 1; }
echo "$out $size bytes $sha"
[ "${1:-}" = --no-publish ] && exit 0

site=https://perdolet.kovalenkoserhii2107.workers.dev
live=$(curl -s "$site/v1/app" | jq -r '.versionCode // 0')
[ "$code" -gt "$live" ] || { echo "version code $live is already published; raise the version first"; exit 1; }
meta=$(mktemp); trap 'rm -f "$meta"' EXIT
jq -n --argjson code "$code" --arg name "$name" --arg sha "$sha" --argjson size "$size" --argjson at "$(date +%s)000" --slurpfile n release-notes.json \
  '{versionCode:$code,versionName:$name,sha256:$sha,size:$size,publishedAt:$at,notes:$n[0]}' >"$meta"
tools/build-web.sh
export WRANGLER_SEND_METRICS=false CI=1; root=$PWD; cd server
# The file goes first: phones must never be offered something that is not there yet.
npx wrangler kv key put --remote --namespace-id $kv "app:apk:$name" --path "$root/$out"
npx wrangler kv key put --remote --namespace-id $kv app:latest --path "$meta"
npx wrangler d1 execute perdolet --remote --yes --file schema.sql
npx wrangler deploy
../tools/publish-web.sh --remote
echo "published $name: $site/download"
