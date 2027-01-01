import {
  type Change, createCode, type Env, now, pullRecords, randomToken, recordFailure, sha256, spendCode, tooManyFailures, upsertRecords,
} from './db';
import { dropLink, getLink, makeLink } from './link';

const MAX_BODY = 1_900_000; // D1 refuses a bound value over 2 MB
const MAX_FILE = 3_000_000;
const ID = /^[A-Za-z0-9:_-]{1,80}$/;
const TYPES = new Set(['vehicle', 'odometer', 'service_item', 'service_record', 'expense', 'scan', 'scan_raw', 'fault', 'trip', 'trip_chunk', 'advice']);

interface Device { id: string; garage_id: string; name: string; last_seen: number }

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const err = (status: number, error: string) => reply({ error }, status);

async function authenticate(req: Request, env: Env): Promise<Device | null> {
  const token = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('Authorization') ?? '')?.[1];
  if (!token) return null;
  const d = await env.DB.prepare('SELECT id, garage_id, name, last_seen FROM devices WHERE token_hash = ?1').bind(await sha256(token)).first<Device>();
  if (d && now() - d.last_seen > 3_600_000) {
    await env.DB.prepare('UPDATE devices SET last_seen = ?2 WHERE id = ?1').bind(d.id, now()).run();
  }
  return d;
}

async function readBody(req: Request, max: number): Promise<ArrayBuffer | null> {
  if (Number(req.headers.get('Content-Length') ?? 0) > max) return null;
  const b = await req.arrayBuffer();
  return b.byteLength > max ? null : b;
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  const b = await readBody(req, MAX_BODY);
  if (!b) return null;
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(b));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch { return null; }
}

function parseChanges(v: unknown): Change[] | null {
  if (!Array.isArray(v) || v.length > 500) return null;
  const seen = new Set<string>();
  for (const c of v as Partial<Change>[]) {
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !ID.test(c.id) || seen.has(c.id)) return null;
    if (typeof c.type !== 'string' || !TYPES.has(c.type) || typeof c.updatedAt !== 'number' || !Number.isFinite(c.updatedAt)) return null;
    if (c.vehicleId !== undefined && (typeof c.vehicleId !== 'string' || (c.vehicleId !== '' && !ID.test(c.vehicleId)))) return null;
    if (!c.data || typeof c.data !== 'object' || Array.isArray(c.data)) return null;
    seen.add(c.id);
  }
  return v as Change[];
}

export async function handleApi(req: Request, env: Env, path: string): Promise<Response> {
  const route = `${req.method} ${path}`;

  if (route === 'POST /v1/join') {
    const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
    if (await tooManyFailures(env, ip)) return err(429, 'too_many_attempts');
    const b = await readJson(req);
    const garageId = typeof b?.code === 'string' ? await spendCode(env, b.code, 'device') : null;
    if (!garageId) {
      await recordFailure(env, ip);
      return err(403, 'bad_code');
    }
    const token = randomToken();
    const id = crypto.randomUUID();
    const name = String(b?.deviceName ?? 'Android').slice(0, 60);
    await env.DB.prepare('INSERT INTO devices (id, garage_id, name, token_hash, created_at, last_seen) VALUES (?1,?2,?3,?4,?5,?5)')
      .bind(id, garageId, name, await sha256(token), now()).run();
    const g = await env.DB.prepare('SELECT name FROM garages WHERE id = ?1').bind(garageId).first<{ name: string }>();
    return reply({ token, deviceId: id, garageId, garageName: g?.name ?? '' });
  }

  const device = await authenticate(req, env);
  if (!device) return err(401, 'unauthorized');
  const garage = device.garage_id;

  if (route === 'POST /v1/sync') {
    const b = await readJson(req);
    if (!b) return err(413, 'too_large_or_invalid');
    const changes = parseChanges(b.changes ?? []);
    const cursor = Number(b.cursor ?? 0);
    if (!changes || !Number.isInteger(cursor) || cursor < 0) return err(400, 'invalid_changes');
    await upsertRecords(env, garage, device.name, changes);
    return reply(await pullRecords(env, garage, cursor, 300));
  }

  if (route === 'GET /v1/garage') {
    const [g, devices, grants, link] = await Promise.all([
      env.DB.prepare('SELECT name FROM garages WHERE id = ?1').bind(garage).first<{ name: string }>(),
      env.DB.prepare('SELECT id, name, last_seen AS lastSeen FROM devices WHERE garage_id = ?1 ORDER BY created_at').bind(garage).all(),
      env.OAUTH_PROVIDER.listUserGrants(garage), getLink(env, garage),
    ]);
    return reply({
      name: g?.name ?? '', thisDevice: device.id, devices: devices.results, mcpUrl: `${env.PUBLIC_ORIGIN}/mcp`, link,
      assistants: grants.items.map((i) => ({ id: i.id, name: (i.metadata as { clientName?: string } | null)?.clientName ?? 'AI', connectedAt: i.createdAt * 1000 })),
    });
  }

  if (route === 'POST /v1/codes') {
    const b = await readJson(req);
    if (b?.kind !== 'device' && b?.kind !== 'mcp') return err(400, 'bad_kind');
    return reply(await createCode(env, garage, b.kind, b.kind === 'device' ? 24 * 3_600_000 : 30 * 60_000));
  }

  if (route === 'POST /v1/link') return reply(await makeLink(env, garage));
  if (route === 'DELETE /v1/link') { await dropLink(env, garage); return reply({ ok: true }); }

  const del = /^\/v1\/(devices|assistants)\/([A-Za-z0-9_-]{1,80})$/.exec(path);
  if (del && req.method === 'DELETE') {
    if (del[1] === 'devices') await env.DB.prepare('DELETE FROM devices WHERE id = ?1 AND garage_id = ?2').bind(del[2], garage).run();
    else await env.OAUTH_PROVIDER.revokeGrant(del[2]!, garage);
    return reply({ ok: true });
  }

  const file = /^\/v1\/files\/([A-Za-z0-9_-]{8,80})$/.exec(path);
  if (file) {
    const key = `file:${garage}:${file[1]}`;
    if (req.method === 'PUT') {
      const b = await readBody(req, MAX_FILE);
      const head = b ? new Uint8Array(b.slice(0, 3)) : null;
      if (!b || !head || head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) return err(400, 'jpeg_up_to_3mb_only');
      await env.FILES.put(key, b);
      return reply({ ok: true });
    }
    if (req.method === 'GET') {
      const b = await env.FILES.get(key, 'arrayBuffer');
      return b ? new Response(b, { headers: { 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable' } }) : err(404, 'not_found');
    }
  }

  // Decoding rules can be corrected here without releasing a new APK.
  if (route === 'GET /v1/profile') {
    const p = await env.FILES.get('profile:outlander-phev');
    return p ? new Response(p, { headers: { 'Content-Type': 'application/json' } }) : err(404, 'not_found');
  }

  return err(404, 'not_found');
}
