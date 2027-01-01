#!/usr/bin/env bash
# Puts build/web into the server's storage and makes it live: tools/publish-web.sh --remote
# For a local server: tools/publish-web.sh --local --persist-to <folder>
set -euo pipefail
cd "$(dirname "$0")/../server"
[ $# -gt 0 ] || { echo "say --remote or --local"; exit 1; }
site=../build/web; build=$(cut -c1-12 <<<"$(jq -r .sha256 $site/version.json)")
export WRANGLER_SEND_METRICS=false CI=1
list=$(mktemp); trap 'rm -f "$list"' EXIT
python3 - "$site" "$build" >"$list" <<'P'
import base64, json, sys
from pathlib import Path
site, build = Path(sys.argv[1]), sys.argv[2]
print(json.dumps([{'key': f'web:{build}:{p.relative_to(site).as_posix()}', 'value': base64.b64encode(p.read_bytes()).decode(), 'base64': True}
                  for p in site.rglob('*') if p.is_file() and not p.name.endswith('LICENSE.txt')]))
P
before=$(npx wrangler kv key get web:live --binding FILES --text "$@" 2>/dev/null | grep -oE '^[0-9a-f]{12}(,[0-9a-f]{12})*$' || true)
# The two builds before this one stay for phones that are in the middle of loading them; older ones go.
keep=$(tr , '\n' <<<"$build,$before" | awk 'NF && !seen[$0]++' | head -3 | paste -sd,)
npx wrangler kv bulk put "$list" --binding FILES "$@"
# New files need a moment to reach every Cloudflare location.
[ "$1" = --remote ] && sleep 30
npx wrangler kv key put web:live "$keep" --binding FILES "$@"
npx wrangler kv key list --binding FILES --prefix web: "$@" | jq --arg keep "$keep" '[.[].name | select(. != "web:live" and (split(":")[1] as $b | $keep | split(",") | index($b) | not))]'  >"$list"
[ "$(jq length "$list")" = 0 ] || npx wrangler kv bulk delete "$list" --binding FILES --force "$@"
echo "web build $build is live"
