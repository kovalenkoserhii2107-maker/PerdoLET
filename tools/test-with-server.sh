#!/usr/bin/env bash
# Runs the app's sync test against a throwaway local copy of the server.
set -euo pipefail
cd "$(dirname "$0")/.."
store=$(mktemp -d); port=${PORT:-8811}; code=ABCD2345
export WRANGLER_SEND_METRICS=false CI=1
cd server
npx wrangler d1 execute perdolet --local --persist-to "$store" --file schema.sql >/dev/null 2>&1
hash=$(printf %s "$code" | sha256sum | cut -d' ' -f1); now=$(date +%s)000
npx wrangler d1 execute perdolet --local --persist-to "$store" --command \
  "INSERT INTO garages VALUES('g1','Test',$now); INSERT INTO codes(code_hash,garage_id,kind,expires_at) VALUES('$hash','g1','device',$((now+3600000)))" >/dev/null 2>&1
setsid npx wrangler dev --local --port "$port" --persist-to "$store" >"$store/log" 2>&1 & server=$!
trap 'kill -- -$server 2>/dev/null || true; rm -rf "$store"' EXIT
cd ..
for _ in $(seq 60); do curl -s -o /dev/null "localhost:$port" && break; sleep .3; done
SERVER="http://localhost:$port" CODE="$code" ./gradlew :app:testDebugUnitTest --tests '*AppWithServer' "$@"
