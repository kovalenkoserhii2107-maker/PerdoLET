// End-to-end: runs the real Worker in workerd with a local D1 and KV.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const state = mkdtempSync(join(tmpdir(), 'perdolet-'));
const wrangler = (...a) => execFileSync('npx', ['wrangler', ...a, '--local', '--persist-to', state], { stdio: 'pipe', env: { ...process.env, CI: '1' } });
const sha = (s) => createHash('sha256').update(s).digest('hex');
let proc;

before(async () => {
  wrangler('d1', 'execute', 'perdolet', '--file', 'schema.sql');
  const t = Date.now(), exp = t + 3_600_000;
  const codes = [['AAAA2222', 'g1'], ['BBBB2222', 'g1'], ['CCCC2222', 'g2']].map(([c, g]) => `('${sha(c)}','${g}','device',${exp})`).join(',');
  wrangler('d1', 'execute', 'perdolet', '--command',
    `INSERT INTO garages VALUES ('g1','Mine',${t}),('g2','Other',${t}); INSERT INTO codes (code_hash,garage_id,kind,expires_at) VALUES ${codes}, ('${sha('DEAD2222')}','g1','device',1)`);
  proc = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--persist-to', state, '--var', `PUBLIC_ORIGIN:${BASE}`], { stdio: 'pipe', detached: true, env: { ...process.env, CI: '1' } });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('worker did not start');
}, { timeout: 60_000 });
after(() => { try { process.kill(-proc.pid); } catch { /* gone */ } rmSync(state, { recursive: true, force: true }); });

const call = async (method, path, token, body) => {
  const r = await fetch(BASE + path, { method, headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const s = {};
const rec = (id, type, data, updatedAt = Date.now(), extra = {}) => ({ id, vehicleId: type === 'vehicle' ? '' : 'car1', type, data, updatedAt, ...extra });

test('join: codes work once; wrong and expired ones fail', async () => {
  for (const [k, c] of [['a', 'aaaa-2222'], ['b', 'BBBB2222'], ['x', 'CCCC2222']]) {
    const r = await call('POST', '/v1/join', null, { code: c, deviceName: `phone-${k}` });
    assert.equal(r.status, 200); s[k] = r.body.token;
  }
  assert.equal((await call('POST', '/v1/join', null, { code: 'AAAA2222' })).status, 403);
  assert.equal((await call('POST', '/v1/join', null, { code: 'DEAD2222' })).status, 403);
  assert.equal((await call('POST', '/v1/sync', null, { cursor: 0 })).status, 401);
  assert.equal((await call('POST', '/v1/sync', 'f'.repeat(64), { cursor: 0 })).status, 401);
});

test('sync: second phone gets the data, newest edit wins, other garages see nothing', async () => {
  const t = Date.now() - 10_000;
  const day = 86_400_000;
  const r = await call('POST', '/v1/sync', s.a, { cursor: 0, changes: [
    rec('car1', 'vehicle', { name: 'Outlander', year: 2018, odometerKm: 150000, odometerAt: t }, t),
    rec('item1', 'service_item', { key: 'engine_oil', intervalKm: 15000, intervalMonths: 12, enabled: true }, t),
    rec('item2', 'service_item', { key: 'brake_fluid', intervalKm: 30000, intervalMonths: 24, enabled: true }, t),
    rec('sr1', 'service_record', { at: t - 30 * day, km: 134000, items: ['engine_oil'], cost: 2500, currency: 'UAH' }, t),
    rec('scan1', 'scan', { startedAt: t, finishedAt: t, kind: 'quick', score: 88, readings: [{ id: 'hv_capacity_ah', value: 31.2, unit: 'Ah', level: 'warn', verified: true }], dtcs: [{ code: 'U0141', ecu: 'PHEV', state: 'stored' }], cells: Array(80).fill(3.9) }, t),
    rec('scan1:raw', 'scan_raw', { log: [{ q: '2101', r: '61 01' }] }, t),
    rec('trip1', 'trip', { startedAt: t, finishedAt: t + 1000, kind: 'free', distanceKm: 12 }, t),
    rec('trip1:0', 'trip_chunk', { tripId: 'trip1', index: 0, columns: ['t', 'speed'], rows: [[0, 0], [1, 5], [2, 9]] }, t),
  ] });
  assert.equal(r.status, 200); assert.equal(r.body.changes.length, 8);
  const b = await call('POST', '/v1/sync', s.b, { cursor: 0, changes: [] });
  assert.equal(b.body.changes.length, 8); assert.equal(b.body.changes[0].author, 'phone-a');

  await call('POST', '/v1/sync', s.b, { cursor: b.body.cursor, changes: [rec('item1', 'service_item', { key: 'engine_oil', intervalKm: 10000, enabled: true }, t + 500)] });
  await call('POST', '/v1/sync', s.a, { cursor: 0, changes: [rec('item1', 'service_item', { key: 'engine_oil', intervalKm: 99, enabled: true }, t + 100)] });
  const c = await call('POST', '/v1/sync', s.a, { cursor: r.body.cursor, changes: [] });
  assert.equal(c.body.changes.length, 1); assert.equal(c.body.changes[0].data.intervalKm, 10000);

  // Same record id from another garage must neither read nor overwrite ours.
  const x = await call('POST', '/v1/sync', s.x, { cursor: 0, changes: [rec('car1', 'vehicle', { name: 'Hijack' }, Date.now())] });
  assert.deepEqual(x.body.changes.map((v) => v.data.name), ['Hijack']);
  const again = await call('POST', '/v1/sync', s.a, { cursor: 0, changes: [] });
  assert.equal(again.body.changes.find((v) => v.id === 'car1').data.name, 'Outlander');
});

test('sync: big pulls arrive in pages, deletions travel, bad input is refused', async () => {
  const many = Array.from({ length: 450 }, (_, i) => rec(`o${i}`, 'odometer', { at: 1000 + i, km: i, source: 'manual' }));
  const start = (await call('POST', '/v1/sync', s.x, { cursor: 0, changes: many })).body;
  assert.equal(start.hasMore, true);
  let cursor = start.cursor, n = start.changes.length, more = true;
  while (more) { const p = (await call('POST', '/v1/sync', s.x, { cursor, changes: [] })).body; n += p.changes.length; cursor = p.cursor; more = p.hasMore; }
  assert.equal(n, 451);
  const d = await call('POST', '/v1/sync', s.x, { cursor, changes: [rec('o1', 'odometer', { at: 1, km: 1 }, Date.now() + 1000, { deleted: true })] });
  assert.equal(d.body.changes[0].deleted, true);
  for (const bad of [[rec('has space', 'odometer', {})], [rec('ok', 'nonsense', {})], [{ id: 'q', type: 'scan' }], 'text']) {
    assert.equal((await call('POST', '/v1/sync', s.x, { cursor: 0, changes: bad })).status, 400);
  }
});

test('photos: only JPEG, only inside the garage', async () => {
  const put = (token, body) => fetch(`${BASE}/v1/files/photo-0001`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body });
  assert.equal((await put(s.a, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]))).status, 200);
  assert.equal((await put(s.a, '<html>')).status, 400);
  const get = (t) => fetch(`${BASE}/v1/files/photo-0001`, { headers: { Authorization: `Bearer ${t}` } });
  assert.equal((await get(s.b)).headers.get('content-type'), 'image/jpeg');
  assert.equal((await get(s.x)).status, 404);
});

/** The same steps ChatGPT, Claude and Gemini go through. */
async function connect(code) {
  const meta = await (await fetch(`${BASE}/.well-known/oauth-authorization-server`)).json();
  assert.ok(meta.code_challenge_methods_supported.includes('S256'));
  const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect';
  const reg = await (await fetch(meta.registration_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'ChatGPT <b>', redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) })).json();
  const verifier = randomBytes(32).toString('base64url');
  const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: redirect, scope: 'garage', state: 'st', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', resource: `${BASE}/mcp` });
  const pg = await fetch(`${meta.authorization_endpoint}?${q}`, { headers: { 'Accept-Language': 'uk' } });
  const html = await pg.text();
  assert.match(html, /просить доступ/); assert.doesNotMatch(html, /ChatGPT <b>/);
  const cookie = pg.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const handle = /name="handle" value="([^"]+)"/.exec(html)[1];
  const post = (c) => fetch(`${meta.authorization_endpoint}?${q}`, { method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded', Origin: BASE }, body: new URLSearchParams({ handle, code: c, decision: 'approve', n: 'ChatGPT', h: 'chatgpt.com', l: '' }) });
  assert.equal((await post('WRONG123')).status, 400);
  const ok = await post(code);
  assert.equal(ok.status, 302);
  const back = new URL(ok.headers.get('location'));
  assert.equal(back.origin, 'https://chatgpt.com'); assert.equal(back.searchParams.get('state'), 'st');
  const tok = await (await fetch(meta.token_endpoint, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code'), client_id: reg.client_id, redirect_uri: redirect, code_verifier: verifier, resource: `${BASE}/mcp` }) })).json();
  assert.ok(tok.access_token); assert.ok(tok.refresh_token);
  const client = new Client({ name: 't', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${tok.access_token}` } } }));
  return client;
}

test('assistant: connects with a code, reads, adds, and cannot reach other garages', async () => {
  assert.equal((await fetch(`${BASE}/mcp`, { method: 'POST' })).status, 401);
  const { body: { code } } = await call('POST', '/v1/codes', s.a, { kind: 'mcp' });
  assert.equal((await call('POST', '/v1/join', null, { code })).status, 403, 'an assistant code must not join a phone');
  const c = await connect(code);
  const tool = async (name, args = {}) => { const r = await c.callTool({ name, arguments: args }); return { err: r.isError, v: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) }; };

  const { tools } = await c.listTools();
  assert.ok(tools.length >= 15); assert.ok(tools.every((t) => typeof t.annotations.readOnlyHint === 'boolean'));
  const o = (await tool('get_overview')).v;
  assert.equal(o.vehicle.name, 'Outlander'); assert.equal(o.odometer.km, 150000);
  assert.equal(o.service[0].key, 'engine_oil'); assert.equal(o.service[0].status, 'overdue'); assert.equal(o.service[0].km_left, -6000);
  assert.equal(o.service.find((i) => i.key === 'brake_fluid').status, 'never_recorded');

  assert.equal((await tool('add_service_record', { date: '2026-12-30', odometer_km: 150000, items: ['engine_oil'], cost: 3000 })).v.saved, true);
  assert.equal((await tool('get_service_plan')).v.items.find((i) => i.key === 'engine_oil').status, 'ok');
  assert.match((await tool('add_service_record', { date: '2026-12-30', items: ['nope'] })).v, /Unknown item keys/);
  assert.match((await tool('add_odometer', { odometer_km: 5 })).v, /Less than/);
  await tool('add_advice', { title: 'Проверьте', body: 'Текст', priority: 'soon' });
  await tool('add_expense', { date: '2026-12-31', category: 'fuel', amount: 1500, liters: 25 });
  assert.equal((await tool('list_expenses')).v.totals['service UAH'], 5500);
  assert.equal((await tool('get_check', { check_id: 'scan1', include_raw: true })).v.raw.log[0].q, '2101');
  assert.equal((await tool('get_trip', { trip_id: 'trip1', every_nth: 2 })).v.samples.length, 2);
  assert.equal((await tool('get_reading_history', { reading_id: 'hv_capacity_ah' })).v[0].value, 31.2);
  assert.ok((await tool('get_check', { check_id: 'o5' })).err);

  const phone = await call('POST', '/v1/sync', s.b, { cursor: 0, changes: [] });
  assert.equal(phone.body.changes.find((r) => r.type === 'advice').author, 'ChatGPT <b>');

  const g = (await call('GET', '/v1/garage', s.a)).body;
  assert.equal(g.assistants.length, 1); assert.equal(g.devices.length, 2);
  assert.equal((await call('DELETE', `/v1/assistants/${g.assistants[0].id}`, s.a)).status, 200);
  await assert.rejects(tool('get_overview'));
});

test('one link: a page for a chat, tools for the settings, and it can be switched off', async () => {
  const day = Date.now();
  await call('POST', '/v1/sync', s.a, { cursor: 0, changes: [rec('car1', 'vehicle', { name: 'Outlander', year: 2018, vin: 'TESTVIN0000000001', odometerKm: 150000, odometerAt: day }, day), rec('bad1', 'fault', { at: day, title: '<script>x</script>', status: 'active' }, day)] });
  const { url } = (await call('POST', '/v1/link', s.a)).body;
  assert.match(url, /\/a\/[2-9A-Z]{26}$/);
  assert.equal((await call('POST', '/v1/link', s.b)).body.url, url, 'both phones get the same link');
  const open = async (u) => { const r = await fetch(u); return [r.status, await r.text(), r]; };
  const [status, html, res] = await open(url);
  assert.equal(status, 200); assert.match(res.headers.get('x-robots-tag'), /noindex/); assert.equal(res.headers.get('cache-control'), 'no-store');
  for (const part of ['How to analyse', 'hv_capacity_ah', 'U0141', 'engine_oil', 'trouble-codes-en.tsv', '/check/scan1', '/trip/trip1']) assert.ok(html.includes(part), part);
  assert.ok(!html.includes('<script>') && !html.includes('TESTVIN'), 'records are escaped and the VIN stays out');
  assert.ok((await open(`${url}/check/scan1`))[1].includes('31.2')); assert.ok((await open(`${url}/trip/trip1`))[1].includes('speed'));
  assert.equal((await open(`${url}/check/o5`))[0], 404); assert.equal((await open(`${url.slice(0, -1)}9`))[0], 404);

  const c = new Client({ name: 't', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { 'User-Agent': 'Claude-User' } } }));
  const tool = async (name, args = {}) => (await c.callTool({ name, arguments: args })).content[0].text;
  assert.match(await tool('get_guide'), /Limits used by the app/);
  assert.equal(JSON.parse(await tool('get_overview')).vehicle.vin, undefined);
  await tool('add_odometer', { odometer_km: 150500 });
  const last = (await call('POST', '/v1/sync', s.b, { cursor: 0, changes: [] })).body.changes.find((r) => r.data.km === 150500);
  assert.equal(last.author, 'Claude');

  assert.ok((await call('GET', '/v1/garage', s.a)).body.link.usedAt > 0); assert.equal((await call('GET', '/v1/garage', s.x)).body.link, null);
  assert.equal((await call('DELETE', '/v1/link', s.b)).status, 200);
  assert.equal((await open(url))[0], 404); await assert.rejects(c.callTool({ name: 'get_overview', arguments: {} }));
  assert.notEqual((await call('POST', '/v1/link', s.a)).body.url, url);
});

test('updates: the phone sees the newest version and downloads exactly that file', async () => {
  assert.equal((await call('GET', '/v1/app')).status, 404);
  assert.match(await (await fetch(`${BASE}/download`)).text(), /nothing to download/);
  const apk = randomBytes(50_000);
  const file = join(state, 'a.apk');
  writeFileSync(file, apk);
  const meta = { versionCode: 2, versionName: '0.0.2', sha256: sha(apk), size: apk.length, publishedAt: 1, notes: { en: ['<b>New</b>'], ru: ['Новое'] } };
  wrangler('kv', 'key', 'put', 'app:apk:0.0.2', '--binding', 'FILES', '--path', file);
  wrangler('kv', 'key', 'put', 'app:latest', JSON.stringify(meta), '--binding', 'FILES');
  const r = (await call('GET', '/v1/app')).body;
  assert.equal(r.versionCode, 2); assert.equal(new URL(r.url).origin, BASE);
  const got = Buffer.from(await (await fetch(r.url)).arrayBuffer());
  assert.equal(sha(got), r.sha256);
  const page = await (await fetch(`${BASE}/download`, { headers: { 'Accept-Language': 'en' } })).text();
  assert.ok(page.includes('0.0.2') && !page.includes('<b>New'));
  assert.equal((await fetch(`${BASE}/download/PerdoLET-9.9.9.apk`)).status, 404);
});

test('guessing codes gets locked out', async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await call('POST', '/v1/join', null, { code: `ZZZZ99${10 + i}` });
  assert.equal(last.status, 429);
});

test('a page that loads while a new web version comes out still gets its files', async () => {
  const [now, old] = ['a'.repeat(12), 'b'.repeat(12)], wasm = (c) => `${c.repeat(20)}.wasm`;
  const items = { 'web:live': `${now},${old}`, [`web:${now}:app.js`]: 'new', [`web:${old}:app.js`]: 'old', [`web:${now}:${wasm('1')}`]: 'n', [`web:${old}:${wasm('2')}`]: 'o' };
  const file = join(state, 'web.json'); writeFileSync(file, JSON.stringify(Object.entries(items).map(([key, value]) => ({ key, value }))));
  wrangler('kv', 'bulk', 'put', file, '--binding', 'FILES');
  const get = async (path) => { const r = await fetch(`${BASE}/app/${path}`); return [r.status, r.headers.get('content-type'), await r.text()]; };
  assert.deepEqual(await get('app.js'), [200, 'text/javascript; charset=utf-8', 'new']);
  assert.deepEqual(await get(`app.js?v=${old}`), [200, 'text/javascript; charset=utf-8', 'old']);
  assert.deepEqual(await get(wasm('1')), [200, 'application/wasm', 'n']);
  assert.deepEqual(await get(wasm('2')), [200, 'application/wasm', 'o']);
  assert.equal((await get(wasm('3')))[0], 404);
});
