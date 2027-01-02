export const MAX_AMOUNT = 100_000_000; // 1 000 000,00

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const fail = (message, status = 400, extra) => {
  throw new HttpError(status, message, extra);
};
export function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store', ...headers } });
}
export async function body(ctx) {
  const data = await ctx.request.json().catch(() => null);
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('Неверный запрос');
  return data;
}
export const text = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
export const nameKey = (s) => s.toLocaleLowerCase('uk').replace(/ё/g, 'е').replace(/[ʼ’`]/g, "'");
export const now = () => new Date().toISOString();
export const shiftDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
export async function sha256(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  return Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
}
export const randomHex = (bytes) => Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('hex');
export function money(kop, currency) {
  const whole = String(Math.floor(Math.abs(kop) / 100)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
  return `${kop < 0 ? '−' : ''}${whole}${kop % 100 ? `,${String(Math.abs(kop) % 100).padStart(2, '0')}` : ''}\u00a0${currency}`;
}
export function plural(n, one, few, many) {
  const a = n % 100, b = n % 10;
  return `${n} ${a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many}`;
}
export const putSetting = (db, k, v) => db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v);

// 12 знаков по 5 бит: 60 бит случайности, подобрать перебором через сеть нельзя.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export function newCode() {
  const raw = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => ALPHABET[b & 31]).join('');
  return raw.match(/.{4}/g).join('-');
}
export const codeHash = (code) => sha256(`code:${code.toUpperCase().replace(/[^0-9A-Z]/g, '')}`);
