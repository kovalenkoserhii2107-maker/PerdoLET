#!/usr/bin/env bash
# Opens the built web version in Chromium and goes through it like a person would. Run tools/build-web.sh first.
set -euo pipefail
cd "$(dirname "$0")/../server"
store=$(mktemp -d); port=${PORT:-8812}; export WRANGLER_SEND_METRICS=false CI=1
npx wrangler d1 execute perdolet --local --persist-to "$store" --file schema.sql >/dev/null 2>&1
now=$(date +%s)000; sql="INSERT INTO garages VALUES('g1','Test',$now);"
for code in ABCD2345 ABCD2346; do sql+="INSERT INTO codes(code_hash,garage_id,kind,expires_at) VALUES('$(printf %s $code | sha256sum | cut -d' ' -f1)','g1','device',$((now+3600000)));"; done
npx wrangler d1 execute perdolet --local --persist-to "$store" --command "$sql" >/dev/null 2>&1
../tools/publish-web.sh --local --persist-to "$store" >/dev/null 2>&1
setsid npx wrangler dev --local --port "$port" --persist-to "$store" >"$store/log" 2>&1 & server=$!
trap 'kill -- -$server 2>/dev/null || true; rm -rf "$store"' EXIT
for _ in $(seq 60); do curl -s -o /dev/null "localhost:$port" && break; sleep .3; done
SITE="http://localhost:$port/app/" node ../web/test/flows.js
