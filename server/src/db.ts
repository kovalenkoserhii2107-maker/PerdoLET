import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';

export interface Env {
  DB: D1Database;
  FILES: KVNamespace;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  PUBLIC_ORIGIN: string;
}

export interface Rec<T = Record<string, unknown>> {
  id: string;
  vehicleId: string;
  type: string;
  data: T;
  updatedAt: number;
  deleted: boolean;
  author: string;
}

interface Row {
  id: string; vehicle_id: string; type: string; data: string;
  updated_at: number; rev: number; deleted: number; author: string;
}

export const now = () => Date.now();

// No 0/O, 1/I/L: codes are read off one phone and typed into another.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function randomCode(length = 8): string {
  let out = '';
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length))) {
      if (b < 248 && out.length < length) out += ALPHABET[b % 31];
    }
  }
  return out;
}

export function randomToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^0-9A-Z]/g, '');

export async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const toRec = <T>(r: Row): Rec<T> => ({
  id: r.id, vehicleId: r.vehicle_id, type: r.type, data: JSON.parse(r.data) as T,
  updatedAt: r.updated_at, deleted: r.deleted === 1, author: r.author,
});

// ---- codes ---------------------------------------------------------------

const FAIL_WINDOW = 60 * 60_000;
const FAIL_LIMIT = 10;

export async function tooManyFailures(env: Env, ip: string): Promise<boolean> {
  const r = await env.DB.prepare('SELECT COUNT(*) n FROM failed_codes WHERE ip = ?1 AND at > ?2')
    .bind(ip, now() - FAIL_WINDOW).first<{ n: number }>();
  return (r?.n ?? 0) >= FAIL_LIMIT;
}

export async function recordFailure(env: Env, ip: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO failed_codes (ip, at) VALUES (?1, ?2)').bind(ip, now()),
    env.DB.prepare('DELETE FROM failed_codes WHERE at < ?1').bind(now() - FAIL_WINDOW),
  ]);
}

export async function createCode(env: Env, garageId: string, kind: 'device' | 'mcp', ttlMs: number) {
  const code = randomCode();
  const expiresAt = now() + ttlMs;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM codes WHERE expires_at < ?1').bind(now()),
    env.DB.prepare('INSERT INTO codes (code_hash, garage_id, kind, expires_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(await sha256(code), garageId, kind, expiresAt),
  ]);
  return { code, expiresAt };
}

export async function isCodeValid(env: Env, code: string, kind: 'device' | 'mcp'): Promise<boolean> {
  const r = await env.DB.prepare(
    'SELECT 1 ok FROM codes WHERE code_hash = ?1 AND kind = ?2 AND used_at IS NULL AND expires_at > ?3',
  ).bind(await sha256(normalizeCode(code)), kind, now()).first();
  return r !== null;
}

/** Atomically spends a code; returns its garage, or null if it is wrong, expired or already used. */
export async function spendCode(env: Env, code: string, kind: 'device' | 'mcp'): Promise<string | null> {
  const r = await env.DB.prepare(
    `UPDATE codes SET used_at = ?3 WHERE code_hash = ?1 AND kind = ?2 AND used_at IS NULL AND expires_at > ?3
     RETURNING garage_id`,
  ).bind(await sha256(normalizeCode(code)), kind, now()).first<{ garage_id: string }>();
  return r?.garage_id ?? null;
}

// ---- records -------------------------------------------------------------

export interface Change {
  id: string; vehicleId?: string; type: string; data: unknown; updatedAt: number; deleted?: boolean;
}

/**
 * Last write wins by updatedAt. One statement whatever the batch size, so each row gets its own
 * consecutive revision and the free-plan query limit is never an issue.
 */
export async function upsertRecords(env: Env, garageId: string, author: string, changes: Change[]): Promise<void> {
  if (changes.length === 0) return;
  const maxTime = now() + 5 * 60_000; // a phone with a wrong clock must not win forever
  const payload = JSON.stringify(changes.map((c) => ({
    i: c.id, v: c.vehicleId ?? '', t: c.type, d: JSON.stringify(c.data ?? {}),
    u: Math.min(Math.trunc(c.updatedAt), maxTime), x: c.deleted ? 1 : 0,
  })));
  await env.DB.prepare(
    `INSERT INTO records (garage_id, id, vehicle_id, type, data, updated_at, rev, deleted, author)
     SELECT ?1, json_extract(value,'$.i'), json_extract(value,'$.v'), json_extract(value,'$.t'),
            json_extract(value,'$.d'), json_extract(value,'$.u'),
            (SELECT COALESCE(MAX(rev), 0) FROM records WHERE garage_id = ?1) + key + 1,
            json_extract(value,'$.x'), ?2
     FROM json_each(?3) WHERE true
     ON CONFLICT (garage_id, id) DO UPDATE SET
       vehicle_id = excluded.vehicle_id, type = excluded.type, data = excluded.data,
       updated_at = excluded.updated_at, rev = excluded.rev, deleted = excluded.deleted, author = excluded.author
     WHERE excluded.updated_at > records.updated_at`,
  ).bind(garageId, author, payload).run();
}

export async function pullRecords(env: Env, garageId: string, cursor: number, limit: number) {
  // Sizes first: trip samples and raw logs are big, and one reply must stay small enough for a phone.
  const head = await env.DB.prepare(
    'SELECT rev, LENGTH(data) len FROM records WHERE garage_id = ?1 AND rev > ?2 ORDER BY rev LIMIT ?3',
  ).bind(garageId, cursor, limit + 1).all<{ rev: number; len: number }>();
  let bytes = 0;
  let take = 0;
  for (const r of head.results) {
    bytes += r.len;
    if (take === limit || (take > 0 && bytes > 3_000_000)) break;
    take++;
  }
  if (take === 0) return { cursor, hasMore: false, changes: [] as Rec[] };
  const last = head.results[take - 1]!.rev;
  const rows = await env.DB.prepare(
    'SELECT * FROM records WHERE garage_id = ?1 AND rev > ?2 AND rev <= ?3 ORDER BY rev',
  ).bind(garageId, cursor, last).all<Row>();
  return { cursor: last, hasMore: take < head.results.length, changes: rows.results.map((r) => toRec(r)) };
}

export async function listRecords<T>(
  env: Env, garageId: string, type: string, opts: { vehicleId?: string; limit?: number } = {},
): Promise<Rec<T>[]> {
  const rows = await env.DB.prepare(
    `SELECT * FROM records WHERE garage_id = ?1 AND type = ?2 AND deleted = 0
       AND (?3 = '' OR vehicle_id = ?3)
     ORDER BY COALESCE(json_extract(data,'$.at'), json_extract(data,'$.startedAt'), updated_at) DESC LIMIT ?4`,
  ).bind(garageId, type, opts.vehicleId ?? '', opts.limit ?? 500).all<Row>();
  return rows.results.map((r) => toRec<T>(r));
}

export async function getRecord<T>(env: Env, garageId: string, id: string): Promise<Rec<T> | null> {
  const r = await env.DB.prepare('SELECT * FROM records WHERE garage_id = ?1 AND id = ?2 AND deleted = 0')
    .bind(garageId, id).first<Row>();
  return r ? toRec<T>(r) : null;
}
