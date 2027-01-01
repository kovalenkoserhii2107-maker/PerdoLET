#!/usr/bin/env bash
# Builds the web version into build/web. tools/publish-web.sh puts it on the server, which serves it at /app/.
set -euo pipefail
cd "$(dirname "$0")/.."
./gradlew -q -p web wasmJsBrowserDistribution
site=build/web
rm -rf "$site"; mkdir -p "$site"
cp -r web/build/dist/wasmJs/productionExecutable/. "$site/"
find "$site" \( -name '*.map' -o -name META-INF -o -name composeResources \) -prune -exec rm -rf {} +
python3 - "$site" <<'P'
import hashlib, json, re, sys, time
from pathlib import Path
site = Path(sys.argv[1]); android = Path('app/build.gradle.kts').read_text()
name = re.search(r'versionName = "([\d.]+)"', android)[1]; code = int(re.search(r'versionCode = (\d+)', android)[1])
files = sorted(p for p in site.rglob('*') if p.is_file() and p.name not in ('sw.js', 'version.json') and not p.name.endswith('LICENSE.txt'))
digest = hashlib.sha256((site / 'sw.js').read_bytes())
for p in files: digest.update(p.relative_to(site).as_posix().encode() + p.read_bytes())
names = ['./' if p.name == 'index.html' else p.relative_to(site).as_posix() for p in files]
sw = (site / 'sw.js').read_text()
(site / 'sw.js').write_text(sw.replace('__VERSION__', f'{name}-{digest.hexdigest()[:12]}').replace('__BUILD__', digest.hexdigest()[:12]).replace('__FILES__', json.dumps(names)))
size = sum(p.stat().st_size for p in files)
(site / 'version.json').write_text(json.dumps({'versionCode': code, 'versionName': name, 'sha256': digest.hexdigest(), 'size': size, 'url': '/app/', 'notes': json.loads(Path('release-notes.json').read_text())}, ensure_ascii=False))
print(f'web {name}: {len(files)} files, {size / 1e6:.1f} MB')
P
