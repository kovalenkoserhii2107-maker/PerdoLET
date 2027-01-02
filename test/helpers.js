import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const bin = join(root, 'node_modules/.bin/wrangler');
export const SETUP_CODE = 'test-setup-code-123456';

const freePort = () => new Promise((ok) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** Настоящий сервер во временной базе; вместо Claude API отвечает claudeReply. */
export async function startServer({ claudeReply, port, outside } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kassa-'));
  const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
  for (const k of Object.keys(env)) if (/_proxy$/i.test(k)) delete env[k];
  const requests = [];
  const claude = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    // outside изображает Telegram и банк: отвечает JSON или байтами файла.
    const other = outside?.(req, raw);
    if (other) {
      res.writeHead(other.status ?? 200, { 'content-type': other.bytes ? 'image/jpeg' : 'application/json' });
      return res.end(other.bytes ?? JSON.stringify(other.body));
    }
    requests.push(JSON.parse(raw));
    const reply = claudeReply?.(requests.length) ?? { status: 500, body: {} };
    res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(reply.body));
  });
  await new Promise((ok) => claude.listen(0, '127.0.0.1', ok));
  const run = (args) => spawn(bin, args, { cwd: root, env, detached: true });
  const wait = (p) => new Promise((ok, no) => { let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('exit', (c) => (c ? no(new Error(out)) : ok(out))); });
  await wait(run(['d1', 'migrations', 'apply', 'kassa', '--local', '--persist-to', dir]));
  port ??= await freePort();
  const vars = [`SETUP_CODE:${SETUP_CODE}`, ...(claudeReply ? ['ANTHROPIC_API_KEY:test', `ANTHROPIC_BASE_URL:http://127.0.0.1:${claude.address().port}`] : []),
    ...(outside ? ['TELEGRAM_BOT_TOKEN:bot-token', 'PRIVAT_TOKEN:bank-token', 'PRIVAT_ACCOUNTS:UA1', `TELEGRAM_API:http://127.0.0.1:${claude.address().port}/tg`, `PRIVAT_API:http://127.0.0.1:${claude.address().port}/bank`] : [])];
  const server = run(['dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(await freePort()), '--persist-to', dir, ...vars.flatMap((v) => ['--var', v])]);
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/api/status`).then((r) => r.ok, () => false)) break;
    if (i > 300) throw new Error(`Сервер не запустился:\n${log}`);
    await new Promise((ok) => setTimeout(ok, 100));
  }
  const client = () => {
    let cookie = '';
    return async (method, path, body, headers = {}) => {
      const raw = body instanceof Uint8Array;
      const res = await fetch(base + path, { method, headers: { 'x-kassa': '1', cookie, 'content-type': raw ? 'image/jpeg' : 'application/json', ...headers }, body: raw ? body : body && JSON.stringify(body) });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const type = res.headers.get('content-type') ?? '';
      return { status: res.status, data: type.includes('json') ? await res.json() : await res.arrayBuffer() };
    };
  };
  const stop = async () => {
    const gone = new Promise((ok) => server.on('exit', ok));
    process.kill(-server.pid, 'SIGTERM');
    await gone;
    claude.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { base, client, stop, requests, log: () => log };
}
