import { ledger } from './ledger.js';
import { recognizeAct, RecognizeError } from './recognize.js';

const SESSION_DAYS = 90;
const MAX_AMOUNT = 100_000_000; // 1 000 000,00
const MAX_PHOTO = 1_400_000; // в base64 это меньше предела строки D1 (2 МБ)
const DEFAULTS = { school: 'Школа английского', currency: '₴', tz: 'Europe/Kyiv' };

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const fail = (message, status = 400, extra) => {
  throw new HttpError(status, message, extra);
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await route(request, env, url);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
      if (e instanceof RecognizeError) return json({ error: e.message }, 502);
      console.error(e);
      return json({ error: 'Сбой на сервере. Запись не сохранена, повторите.' }, 500);
    }
  },
};

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store', ...headers } });
}

const routes = [
  ['GET', /^\/api\/status$/, status, 'public'],
  ['POST', /^\/api\/setup$/, setup, 'public'],
  ['POST', /^\/api\/login$/, login, 'public'],
  ['POST', /^\/api\/logout$/, logout],
  ['GET', /^\/api\/state$/, state],
  ['GET', /^\/api\/month$/, month, 'owner'],
  ['GET', /^\/api\/operations$/, listOperations],
  ['GET', /^\/api\/operations\/(\d+)$/, getOperation],
  ['POST', /^\/api\/payments$/, addPayments],
  ['POST', /^\/api\/operations$/, addOperation],
  ['POST', /^\/api\/operations\/(\d+)\/confirm$/, confirmHandover],
  ['POST', /^\/api\/operations\/(\d+)\/void$/, voidOperation],
  ['GET', /^\/api\/export\.csv$/, exportCsv],
  ['POST', /^\/api\/students$/, addStudents],
  ['GET', /^\/api\/students\/(\d+)$/, getStudent],
  ['PATCH', /^\/api\/students\/(\d+)$/, editStudent],
  ['POST', /^\/api\/students\/(\d+)\/charges$/, addCharge],
  ['POST', /^\/api\/photos$/, addPhoto],
  ['GET', /^\/api\/photos\/(\d+)$/, getPhoto],
  ['POST', /^\/api\/photos\/(\d+)\/recognize$/, recognizePhoto],
  ['POST', /^\/api\/users$/, addUser, 'owner'],
  ['POST', /^\/api\/users\/(\d+)\/code$/, resetCode, 'owner'],
  ['PATCH', /^\/api\/users\/(\d+)$/, editUser, 'owner'],
  ['PATCH', /^\/api\/settings$/, editSettings, 'owner'],
];

async function route(request, env, url) {
  for (const [method, pattern, handler, access] of routes) {
    const match = request.method === method && url.pathname.match(pattern);
    if (!match) continue;
    // Чужой сайт не может добавить этот заголовок без разрешения CORS.
    if (method !== 'GET' && request.headers.get('x-kassa') !== '1') fail('Запрос отклонён', 403);
    const ctx = { request, env, db: env.DB, url, settings: await loadSettings(env.DB) };
    ctx.today = new Intl.DateTimeFormat('en-CA', { timeZone: ctx.settings.tz }).format(new Date());
    if (access !== 'public') {
      ctx.user = await currentUser(ctx);
      if (!ctx.user) fail('Войдите по своему коду', 401);
      if (access === 'owner' && ctx.user.role !== 'owner') fail('Доступно только владельцу', 403);
    }
    return handler(ctx, match[1] && Number(match[1]));
  }
  fail('Не найдено', 404);
}

// ---------- проверка ввода ----------

async function body(ctx) {
  const data = await ctx.request.json().catch(() => null);
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('Неверный запрос');
  return data;
}
const text = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const nameKey = (s) => s.toLocaleLowerCase('uk').replace(/ё/g, 'е').replace(/[ʼ’`]/g, "'");
const now = () => new Date().toISOString();

function amountOf(v) {
  if (!Number.isSafeInteger(v) || v <= 0) fail('Укажите сумму больше нуля');
  if (v > MAX_AMOUNT) fail('Сумма слишком большая, проверьте её');
  return v;
}
function clientIdOf(v) {
  if (typeof v !== 'string' || !/^[\w-]{8,64}$/.test(v)) fail('Неверный запрос');
  return v;
}
function isDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}
function dateOf(ctx, v) {
  if (v === undefined || v === null || v === '') return ctx.today;
  if (!isDate(v)) fail('Неверная дата');
  if (v > ctx.today) fail('Дата ещё не наступила');
  return v;
}
function monthOf(v) {
  if (typeof v !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(v)) fail('Укажите месяц');
  return v;
}
function signatureOf(v) {
  if (v === undefined || v === null) return null;
  const ok =
    Array.isArray(v) && v.length > 0 && v.length <= 200 &&
    v.every((s) => Array.isArray(s) && s.length >= 2 && s.length % 2 === 0 &&
      s.every((n) => Number.isInteger(n) && n >= 0 && n <= 1000)) &&
    v.reduce((n, s) => n + s.length, 0) <= 8000;
  if (!ok) fail('Подпись не читается, попросите расписаться ещё раз');
  return JSON.stringify(v);
}

// ---------- вход ----------

async function loadSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  return { ...DEFAULTS, ...Object.fromEntries(results.map((r) => [r.key, r.value])) };
}

async function sha256(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  return Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
}

// 12 знаков по 5 бит: 60 бит случайности, подобрать перебором через сеть нельзя.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() {
  const raw = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => ALPHABET[b & 31]).join('');
  return raw.match(/.{4}/g).join('-');
}
const codeHash = (code) => sha256(`code:${code.toUpperCase().replace(/[^0-9A-Z]/g, '')}`);

function cookie(ctx, value, maxAge) {
  return `kassa=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

async function currentUser(ctx) {
  const token = (ctx.request.headers.get('cookie') ?? '').match(/(?:^|;\s*)kassa=([0-9a-f]{64})/)?.[1];
  if (!token) return null;
  ctx.tokenHash = await sha256(token);
  return ctx.db
    .prepare(`SELECT u.id, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
              WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`)
    .bind(ctx.tokenHash, Date.now())
    .first();
}

async function openSession(ctx, userId) {
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
  const maxAge = SESSION_DAYS * 86400;
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
    ctx.db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').bind(await sha256(token), userId, Date.now() + maxAge * 1000),
  ]);
  return { 'set-cookie': cookie(ctx, token, maxAge) };
}

async function status(ctx) {
  const row = await ctx.db.prepare('SELECT COUNT(*) AS n FROM users').first();
  return json({ ready: row.n > 0, school: ctx.settings.school });
}

// Первый запуск; он же выдаёт владельцу новый код, если старый потерян.
async function setup(ctx) {
  const data = await body(ctx);
  const expected = ctx.env.SETUP_CODE ?? '';
  if (expected.length < 16) fail('На сервере не задан SETUP_CODE (не короче 16 символов)', 503);
  if ((await sha256(String(data.setup_code ?? '').trim())) !== (await sha256(expected))) fail('Код первого запуска не подходит', 403);

  const code = newCode();
  const hash = await codeHash(code);
  const owner = await ctx.db.prepare("SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1").first();
  if (owner) {
    await ctx.db.batch([
      ctx.db.prepare('UPDATE users SET code_hash = ?, active = 1 WHERE id = ?').bind(hash, owner.id),
      ctx.db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(owner.id),
    ]);
    return json({ code }, 200, await openSession(ctx, owner.id));
  }
  const name = text(data.name, 80) || fail('Укажите имя владельца');
  const school = text(data.school, 80) || DEFAULTS.school;
  const [created] = await ctx.db.batch([
    ctx.db.prepare(`INSERT INTO users (name, role, code_hash, created_at)
                    SELECT ?, 'owner', ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)`).bind(name, hash, now()),
    ctx.db.prepare("INSERT INTO settings VALUES ('school', ?) ON CONFLICT(key) DO NOTHING").bind(school),
  ]);
  if (!created.meta.changes) fail('Владелец уже создан', 409);
  return json({ code }, 200, await openSession(ctx, created.meta.last_row_id));
}

async function login(ctx) {
  const { code } = await body(ctx);
  const user = await ctx.db.prepare('SELECT id FROM users WHERE code_hash = ? AND active = 1').bind(await codeHash(String(code ?? ''))).first();
  if (!user) fail('Код не подходит. Проверьте его или попросите владельца выдать новый.', 403);
  return json({ ok: true }, 200, await openSession(ctx, user.id));
}

async function logout(ctx) {
  await ctx.db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(ctx.tokenHash).run();
  return json({ ok: true }, 200, { 'set-cookie': cookie(ctx, '', 0) });
}

// ---------- чтение ----------

const OP_SELECT = `SELECT o.id, o.kind, o.method, o.amount, o.holder_id, h.name AS holder, o.to_id, t.name AS recipient,
  o.student_id, s.name AS student, s.grp, o.parent_id, o.op_date, o.comment, o.counted,
  o.signature IS NOT NULL AS has_signature, o.paper_signed, o.photo_id, o.created_at, o.confirmed_at,
  o.voided_at, v.name AS voided_by, o.void_reason
  FROM operations o JOIN users h ON h.id = o.holder_id LEFT JOIN users t ON t.id = o.to_id
  LEFT JOIN students s ON s.id = o.student_id LEFT JOIN users v ON v.id = o.voided_by`;

const BALANCE = '(SELECT COALESCE(SUM(delta), 0) FROM cash_moves WHERE user_id = ?)';
const PENDING = "(SELECT COALESCE(SUM(amount), 0) FROM operations WHERE holder_id = ? AND kind = 'handover' AND confirmed_at IS NULL AND voided_at IS NULL)";

async function cashOf(db, userId) {
  return db.prepare(`SELECT ${BALANCE} AS balance, ${PENDING} AS pending`).bind(userId, userId).first();
}

async function state(ctx) {
  const { db, user } = ctx;
  const owner = user.role === 'owner';
  const since = new Date(Date.parse(ctx.today) - 14 * 86400_000).toISOString().slice(0, 10);
  const [students, [cash, users, incoming, outgoing, attention, changes]] = await Promise.all([studentsWithDebt(ctx), db.batch([
    db.prepare(`SELECT ${BALANCE} AS balance, ${PENDING} AS pending`).bind(user.id, user.id),
    db.prepare(`SELECT id, name, role, active${owner ? ', (SELECT COALESCE(SUM(delta), 0) FROM cash_moves WHERE user_id = users.id) AS balance' : ''}
                FROM users ${owner ? '' : 'WHERE active = 1'} ORDER BY id`),
    db.prepare(`${OP_SELECT} WHERE o.kind = 'handover' AND o.to_id = ? AND o.confirmed_at IS NULL AND o.voided_at IS NULL ORDER BY o.id`).bind(user.id),
    db.prepare(`${OP_SELECT} WHERE o.kind = 'handover' AND o.holder_id = ? AND o.confirmed_at IS NULL AND o.voided_at IS NULL ORDER BY o.id`).bind(user.id),
    owner
      ? db.prepare(`${OP_SELECT} WHERE substr(COALESCE(o.voided_at, o.created_at), 1, 10) >= ? AND (
            o.voided_at IS NOT NULL
            OR (o.kind = 'count' AND o.amount <> 0)
            OR (o.kind = 'payment' AND o.method = 'cash' AND o.signature IS NULL AND o.paper_signed = 0)
          ) ORDER BY COALESCE(o.voided_at, o.created_at) DESC LIMIT 30`).bind(since)
      : db.prepare('SELECT 1 WHERE 0'),
    // Ручные уменьшения начислений: через них можно незаметно «погасить» долг.
    owner
      ? db.prepare(`SELECT c.id, c.student_id, s.name AS student, c.kind, c.month, c.amount, c.previous, c.note, u.name AS author, c.created_at
                    FROM charges c JOIN students s ON s.id = c.student_id JOIN users u ON u.id = c.created_by
                    WHERE c.previous > c.amount AND c.created_by <> ? AND substr(c.created_at, 1, 10) >= ? ORDER BY c.id DESC LIMIT 30`).bind(user.id, since)
      : db.prepare('SELECT 1 WHERE 0'),
  ])]);
  return json({
    user,
    settings: ctx.settings,
    today: ctx.today,
    recognition: Boolean(ctx.env.ANTHROPIC_API_KEY),
    cash: cash.results[0],
    users: users.results,
    students,
    incoming: incoming.results,
    outgoing: outgoing.results,
    attention: attention.results,
    changes: changes.results,
  });
}

const PAID = `SELECT student_id, SUM(CASE kind WHEN 'payment' THEN amount ELSE -amount END) AS paid,
  MAX(CASE kind WHEN 'payment' THEN op_date END) AS last_payment
  FROM operations WHERE kind IN ('payment', 'refund') AND voided_at IS NULL`;

async function studentsWithDebt(ctx) {
  const [students, charges, paid] = await ctx.db.batch([
    ctx.db.prepare('SELECT id, name, grp, phone, active FROM students ORDER BY name_key'),
    ctx.db.prepare('SELECT student_id, kind, month, amount, note FROM charges ORDER BY id'),
    ctx.db.prepare(`${PAID} GROUP BY student_id`),
  ]);
  const byStudent = Map.groupBy(charges.results, (c) => c.student_id);
  const money = new Map(paid.results.map((p) => [p.student_id, p]));
  const current = ctx.today.slice(0, 7);
  return students.results.map((s) => {
    const p = money.get(s.id);
    const { lines, debt, advance, fee } = ledger(byStudent.get(s.id) ?? [], p?.paid ?? 0, current);
    const unpaid = lines.filter((l) => !l.future && l.left > 0).map((l) => ({ month: l.month, left: l.left }));
    return { ...s, fee, debt, advance, unpaid, last_payment: p?.last_payment ?? null };
  });
}

async function getStudent(ctx, id) {
  const [student, charges, paid, ops] = await ctx.db.batch([
    ctx.db.prepare('SELECT id, name, grp, phone, active FROM students WHERE id = ?').bind(id),
    ctx.db.prepare('SELECT c.*, u.name AS author FROM charges c JOIN users u ON u.id = c.created_by WHERE c.student_id = ? ORDER BY c.id').bind(id),
    ctx.db.prepare(`${PAID} AND student_id = ?`).bind(id),
    ctx.db.prepare(`${OP_SELECT} WHERE o.student_id = ? ORDER BY o.op_date DESC, o.id DESC`).bind(id),
  ]);
  if (!student.results.length) fail('Ученик не найден', 404);
  return json({
    student: student.results[0],
    account: ledger(charges.results, paid.results[0].paid ?? 0, ctx.today.slice(0, 7)),
    charges: charges.results.reverse(),
    operations: ops.results,
  });
}

async function month(ctx) {
  const m = monthOf(ctx.url.searchParams.get('m'));
  const totals = await ctx.db
    .prepare(`SELECT kind, method, SUM(amount) AS sum, COUNT(*) AS n FROM operations
              WHERE op_date BETWEEN ? AND ? AND voided_at IS NULL GROUP BY kind, method`)
    .bind(`${m}-01`, `${m}-31`)
    .all();
  return json({ month: m, totals: totals.results });
}

function range(ctx) {
  const from = ctx.url.searchParams.get('from') ?? ctx.today;
  const to = ctx.url.searchParams.get('to') ?? ctx.today;
  if (!isDate(from) || !isDate(to) || from > to) fail('Неверный период');
  return [from, to];
}

// Сотрудник видит свою кассу, владелец видит все.
async function queryOperations(ctx, { full = false } = {}) {
  const where = [];
  const args = [];
  where.push('o.op_date BETWEEN ? AND ?');
  args.push(...range(ctx));
  const holder = ctx.user.role === 'owner' ? Number(ctx.url.searchParams.get('user')) : ctx.user.id;
  if (holder) {
    where.push('(o.holder_id = ? OR o.to_id = ?)');
    args.push(holder, holder);
  }
  const select = full ? OP_SELECT.replace('o.signature IS NOT NULL', 'o.signature, o.signature IS NOT NULL') : OP_SELECT;
  const { results } = await ctx.db.prepare(`${select} WHERE ${where.join(' AND ')} ORDER BY o.op_date DESC, o.id DESC LIMIT 5000`).bind(...args).all();
  return results;
}

async function listOperations(ctx) {
  return json({ operations: await queryOperations(ctx, { full: ctx.url.searchParams.get('full') === '1' }) });
}

async function findOperation(ctx, id) {
  const op = await ctx.db
    .prepare(`${OP_SELECT.replace('o.signature IS NOT NULL', 'o.signature, o.signature IS NOT NULL')} WHERE o.id = ?`)
    .bind(id)
    .first();
  const mine = op && (op.holder_id === ctx.user.id || op.to_id === ctx.user.id);
  const studentHistory = op && (op.kind === 'payment' || op.kind === 'refund');
  if (!op || (ctx.user.role !== 'owner' && !mine && !studentHistory)) fail('Запись не найдена', 404);
  return op;
}

async function getOperation(ctx, id) {
  const op = await findOperation(ctx, id);
  const refunds = await ctx.db
    .prepare("SELECT COALESCE(SUM(amount), 0) AS sum FROM operations WHERE parent_id = ? AND kind = 'refund' AND voided_at IS NULL")
    .bind(id)
    .first();
  return json({ operation: op, refunded: refunds.sum, can_void: canVoid(ctx, op) });
}

const KIND_NAMES = { payment: 'Оплата', refund: 'Возврат', expense: 'Расход', handover: 'Передача', count: 'Пересчёт' };

async function exportCsv(ctx) {
  const ops = await queryOperations(ctx);
  // Апостроф не даёт Excel принять введённый текст за формулу.
  const cell = (v) => {
    const s = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(,\d+)?$/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const head = ['№', 'Дата', 'Тип', 'Ученик', 'Группа', 'Сумма', 'Способ', 'Касса', 'Кому передано', 'Подпись', 'Комментарий', 'Отменено', 'Внесено'];
  const rows = ops.reverse().map((o) => [
    o.id, o.op_date, KIND_NAMES[o.kind], o.student, o.grp, (o.amount / 100).toFixed(2).replace('.', ','),
    o.method === 'cash' ? 'Наличные' : 'Карта', o.holder, o.recipient,
    o.has_signature ? 'На экране' : o.paper_signed ? 'На бумаге' : '', o.comment,
    o.voided_at ? `${o.voided_by}: ${o.void_reason}` : '', o.created_at,
  ]);
  const [from, to] = range(ctx);
  return new Response('\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n'), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="kassa-${from}-${to}.csv"`,
      'cache-control': 'no-store',
    },
  });
}

// ---------- запись операций ----------

// Повтор того же запроса (плохая связь, двойное нажатие) возвращает уже созданную запись.
async function existing(ctx, clientIds) {
  const { results } = await ctx.db
    .prepare('SELECT id, client_id, holder_id FROM operations WHERE client_id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(clientIds))
    .all();
  if (results.some((r) => r.holder_id !== ctx.user.id)) fail('Неверный запрос', 409);
  return results;
}

async function addPayments(ctx) {
  const data = await body(ctx);
  if (!Array.isArray(data.rows) || !data.rows.length || data.rows.length > 100) fail('Добавьте хотя бы одну оплату');

  const photoId = data.photo_id ?? null;
  if (photoId !== null) await photoFor(ctx, photoId, 'id');

  const rows = data.rows.map((r, i) => {
    try {
      const name = text(r.new_name, 100);
      if (!Number.isInteger(r.student_id) && name.length < 2) fail('Выберите ученика');
      if (r.method !== 'cash' && r.method !== 'card') fail('Выберите способ оплаты');
      return {
        client_id: clientIdOf(r.client_id),
        student_id: Number.isInteger(r.student_id) ? r.student_id : null,
        name,
        amount: amountOf(r.amount),
        method: r.method,
        op_date: dateOf(ctx, r.op_date),
        comment: text(r.comment, 300),
        signature: signatureOf(r.signature),
        // Подпись на бумаге засчитывается, только если приложено фото.
        paper_signed: photoId !== null && r.paper_signed === true ? 1 : 0,
      };
    } catch (e) {
      if (e instanceof HttpError && data.rows.length > 1) fail(`Строка ${i + 1}: ${e.message}`);
      throw e;
    }
  });
  const ids = rows.map((r) => r.client_id);
  if (new Set(ids).size !== ids.length) fail('Неверный запрос');
  const done = await existing(ctx, ids);
  if (done.length === rows.length) return json({ ids: done.map((d) => d.id).sort((a, b) => a - b) });
  if (done.length) fail('Часть строк уже сохранена. Обновите страницу.', 409);

  const { results: known } = await ctx.db.prepare('SELECT id, name, name_key FROM students').all();
  const byId = new Map(known.map((s) => [s.id, s]));
  const byKey = new Map(known.map((s) => [s.name_key, s]));
  for (const r of rows) {
    if (r.student_id === null) r.student_id = byKey.get(nameKey(r.name))?.id ?? null;
    else if (!byId.has(r.student_id)) fail('Ученик не найден');
    r.label = byId.get(r.student_id)?.name ?? r.name;
    r.key = nameKey(r.label);
  }

  if (data.allow_duplicates !== true) {
    const { results } = await ctx.db
      .prepare(`SELECT o.id, s.name_key, o.amount, o.op_date FROM operations o JOIN students s ON s.id = o.student_id
                WHERE o.kind = 'payment' AND o.voided_at IS NULL AND o.op_date IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify([...new Set(rows.map((r) => r.op_date))]))
      .all();
    const seen = new Map(results.map((o) => [`${o.name_key}|${o.amount}|${o.op_date}`, o.id]));
    const duplicates = [];
    for (const r of rows) {
      const k = `${r.key}|${r.amount}|${r.op_date}`;
      if (seen.has(k)) duplicates.push({ student: r.label, amount: r.amount, op_date: r.op_date, id: seen.get(k) });
      else seen.set(k, null);
    }
    if (duplicates.length) fail('Похоже, эта оплата уже записана', 409, { duplicates });
  }

  const at = now();
  const fresh = new Map(rows.filter((r) => r.student_id === null).map((r) => [r.key, r.name]));
  const inserts = rows.map((r) =>
    ctx.db
      .prepare(`INSERT INTO operations (client_id, kind, method, amount, holder_id, student_id, op_date, comment, signature, paper_signed, photo_id, created_at)
                VALUES (?, 'payment', ?, ?, ?, (SELECT id FROM students WHERE name_key = ?), ?, ?, ?, ?, ?, ?)`)
      .bind(r.client_id, r.method, r.amount, ctx.user.id, r.key, r.op_date, r.comment, r.signature, r.paper_signed, photoId, at),
  );
  // batch в D1 выполняется одной транзакцией: либо весь акт, либо ничего.
  const results = await ctx.db.batch([
    ...[...fresh].map(([key, name]) =>
      ctx.db.prepare('INSERT INTO students (name, name_key, created_at) VALUES (?, ?, ?) ON CONFLICT(name_key) DO NOTHING').bind(name, key, at)),
    ...inserts,
  ]);
  return json({ ids: results.slice(-rows.length).map((r) => r.meta.last_row_id) }, 201);
}

async function addOperation(ctx) {
  const data = await body(ctx);
  const clientId = clientIdOf(data.client_id);
  const [done] = await existing(ctx, [clientId]);
  if (done) return json({ id: done.id });

  const me = ctx.user.id;
  const comment = text(data.comment, 300);
  const at = now();
  const money = (v) => `${(v / 100).toLocaleString('ru-RU')} ${ctx.settings.currency}`;
  // Проверка остатка стоит в самом INSERT, поэтому два запроса сразу не уведут кассу в минус.
  const enough = `${BALANCE} - ${PENDING} >= ?`;
  let insert;

  if (data.kind === 'expense') {
    const amount = amountOf(data.amount);
    if (!comment) fail('Напишите, на что потрачены деньги');
    insert = ctx.db
      .prepare(`INSERT INTO operations (client_id, kind, method, amount, holder_id, op_date, comment, created_at)
                SELECT ?, 'expense', 'cash', ?, ?, ?, ?, ? WHERE ${enough}`)
      .bind(clientId, amount, me, dateOf(ctx, data.op_date), comment, at, me, me, amount);
  } else if (data.kind === 'handover') {
    const amount = amountOf(data.amount);
    const to = await ctx.db.prepare('SELECT id FROM users WHERE id = ? AND active = 1').bind(Number(data.to_id) || 0).first();
    if (!to || to.id === me) fail('Выберите, кому передаёте деньги');
    insert = ctx.db
      .prepare(`INSERT INTO operations (client_id, kind, method, amount, holder_id, to_id, op_date, comment, created_at)
                SELECT ?, 'handover', 'cash', ?, ?, ?, ?, ?, ? WHERE ${enough}`)
      .bind(clientId, amount, me, to.id, ctx.today, comment, at, me, me, amount);
  } else if (data.kind === 'refund') {
    const amount = amountOf(data.amount);
    const parent = await findOperation(ctx, Number(data.parent_id) || 0);
    if (parent.kind !== 'payment' || parent.voided_at) fail('Вернуть можно только действующую оплату');
    if (!comment) fail('Напишите причину возврата');
    const left = `(SELECT p.amount - COALESCE((SELECT SUM(r.amount) FROM operations r WHERE r.parent_id = p.id AND r.kind = 'refund' AND r.voided_at IS NULL), 0)
                   FROM operations p WHERE p.id = ? AND p.voided_at IS NULL)`;
    const available = await ctx.db.prepare(`SELECT ${left} AS n`).bind(parent.id).first();
    if (amount > available.n) fail(`По этой оплате можно вернуть не больше ${money(available.n)}`);
    const cash = parent.method === 'cash';
    insert = ctx.db
      .prepare(`INSERT INTO operations (client_id, kind, method, amount, holder_id, student_id, parent_id, op_date, comment, signature, created_at)
                SELECT ?, 'refund', ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${left} >= ?${cash ? ` AND ${enough}` : ''}`)
      .bind(clientId, parent.method, amount, me, parent.student_id, parent.id, ctx.today, comment,
        signatureOf(data.signature), at, parent.id, amount, ...(cash ? [me, me, amount] : []));
  } else if (data.kind === 'count') {
    const { counted, expected } = data;
    if (!Number.isSafeInteger(counted) || counted < 0 || counted > MAX_AMOUNT * 10) fail('Введите, сколько денег насчитали');
    if (!Number.isSafeInteger(expected)) fail('Неверный запрос');
    const cash = await cashOf(ctx.db, me);
    if (cash.pending) fail('Сначала дождитесь, пока получатель подтвердит передачу денег');
    if (counted !== expected && !comment) fail('Сумма не сходится. Напишите, в чём может быть причина.');
    insert = ctx.db
      .prepare(`INSERT INTO operations (client_id, kind, method, amount, holder_id, op_date, comment, counted, created_at)
                SELECT ?, 'count', 'cash', ?, ?, ?, ?, ?, ? WHERE ${BALANCE} = ? AND ${PENDING} = 0`)
      .bind(clientId, counted - expected, me, ctx.today, comment, counted, at, me, expected, me);
  } else {
    fail('Неверный запрос');
  }

  const result = await insert.run();
  if (!result.meta.changes) {
    if (data.kind === 'count') fail('Пока вы считали, касса изменилась. Пересчитайте ещё раз.', 409);
    const cash = await cashOf(ctx.db, me);
    fail(`В вашей кассе доступно только ${money(cash.balance - cash.pending)}`, 409);
  }
  return json({ id: result.meta.last_row_id }, 201);
}

async function confirmHandover(ctx, id) {
  const result = await ctx.db
    .prepare("UPDATE operations SET confirmed_at = ? WHERE id = ? AND kind = 'handover' AND to_id = ? AND confirmed_at IS NULL AND voided_at IS NULL")
    .bind(now(), id, ctx.user.id)
    .run();
  if (!result.meta.changes) fail('Эта передача уже подтверждена или отменена', 409);
  return json({ ok: true });
}

function canVoid(ctx, op) {
  if (op.voided_at) return false;
  if (ctx.user.role === 'owner') return true;
  const pending = op.kind === 'handover' && !op.confirmed_at;
  if (pending) return op.holder_id === ctx.user.id || op.to_id === ctx.user.id;
  if (op.kind === 'handover' || op.kind === 'count') return false;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: ctx.settings.tz }).format(new Date(op.created_at));
  return op.holder_id === ctx.user.id && day === ctx.today;
}

async function voidOperation(ctx, id) {
  const reason = text((await body(ctx)).reason, 300);
  if (reason.length < 3) fail('Напишите причину отмены');
  const op = await findOperation(ctx, id);
  if (op.voided_at) fail('Запись уже отменена', 409);
  if (!canVoid(ctx, op)) fail('Отменить эту запись может только владелец', 403);
  // confirmed_at сверяем повторно: передачу могли подтвердить, пока открыта форма отмены.
  const result = await ctx.db
    .prepare(`UPDATE operations SET voided_at = ?, voided_by = ?, void_reason = ?
              WHERE id = ? AND voided_at IS NULL AND confirmed_at IS ?
              AND NOT EXISTS (SELECT 1 FROM operations r WHERE r.parent_id = operations.id AND r.voided_at IS NULL)`)
    .bind(now(), ctx.user.id, reason, id, op.confirmed_at)
    .run();
  if (!result.meta.changes) fail('По этой оплате был возврат или запись уже изменилась. Сначала отмените возврат.', 409);
  return json({ ok: true });
}

// ---------- ученики ----------

function studentOf(r) {
  const name = text(r.name, 100);
  if (name.length < 2) fail('Укажите фамилию и имя');
  return { name, key: nameKey(name), grp: text(r.grp, 60), phone: text(r.phone, 30) };
}
function chargeOf(v, label) {
  if (!Number.isSafeInteger(v) || v < 0 || v > MAX_AMOUNT) fail(`Неверная сумма: ${label}`);
  return v;
}

async function addStudents(ctx) {
  const data = await body(ctx);
  if (!Array.isArray(data.students) || !data.students.length || data.students.length > 300) fail('Добавьте хотя бы одного ученика');
  const list = data.students.map((r) => ({
    ...studentOf(r),
    fee: chargeOf(r.fee ?? 0, 'стоимость месяца'),
    opening: chargeOf(r.opening ?? 0, 'долг на начало'),
    from: r.from ? monthOf(r.from) : ctx.today.slice(0, 7),
  }));
  if (new Set(list.map((s) => s.key)).size !== list.length) fail('Одно и то же имя в списке дважды');
  const at = now();
  const { results: known } = await ctx.db.prepare('SELECT name_key FROM students').all();
  const keys = new Set(known.map((k) => k.name_key));
  const fresh = list.filter((s) => !keys.has(s.key));
  const skipped = list.filter((s) => keys.has(s.key)).map((s) => s.name);
  if (!fresh.length) fail(list.length === 1 ? 'Ученик с таким именем уже есть. Добавьте отчество или группу к имени.' : 'Все эти ученики уже есть в списке', 409);
  const charge = (s, kind, month, amount) =>
    ctx.db.prepare('INSERT INTO charges (student_id, kind, month, amount, created_by, created_at) SELECT id, ?, ?, ?, ?, ? FROM students WHERE name_key = ?')
      .bind(kind, month, amount, ctx.user.id, at, s.key);
  await ctx.db.batch(
    fresh.flatMap((s) => [
      ctx.db.prepare('INSERT INTO students (name, name_key, grp, phone, created_at) VALUES (?, ?, ?, ?, ?)').bind(s.name, s.key, s.grp, s.phone, at),
      ...(s.fee ? [charge(s, 'fee', s.from, s.fee)] : []),
      ...(s.opening ? [charge(s, 'opening', null, s.opening)] : []),
    ]),
  );
  return json({ added: fresh.length, skipped }, 201);
}

async function editStudent(ctx, id) {
  const s = studentOf(await body(ctx));
  const clash = await ctx.db.prepare('SELECT 1 FROM students WHERE name_key = ? AND id <> ?').bind(s.key, id).first();
  if (clash) fail('Ученик с таким именем уже есть', 409);
  const result = await ctx.db
    .prepare('UPDATE students SET name = ?, name_key = ?, grp = ?, phone = ? WHERE id = ?')
    .bind(s.name, s.key, s.grp, s.phone, id)
    .run();
  if (!result.meta.changes) fail('Ученик не найден', 404);
  return json({ ok: true });
}

// Меняет начисления: новая стоимость с месяца, сумма за один месяц, уход или возвращение ученика.
async function addCharge(ctx, id) {
  const data = await body(ctx);
  const student = await ctx.db.prepare('SELECT id FROM students WHERE id = ?').bind(id).first();
  if (!student) fail('Ученик не найден', 404);
  const leaving = data.kind === 'leave';
  const kind = leaving ? 'fee' : data.kind;
  if (!['opening', 'fee', 'month'].includes(kind)) fail('Неверный запрос');
  const month = kind === 'opening' ? null : monthOf(data.month);
  const amount = leaving ? 0 : chargeOf(data.amount, 'начисление');
  const note = leaving ? 'Больше не ходит' : text(data.note, 300);

  const { results: charges } = await ctx.db.prepare('SELECT kind, month, amount, note FROM charges WHERE student_id = ? ORDER BY id').bind(id).all();
  const current = ctx.today.slice(0, 7);
  let previous;
  if (kind === 'opening') previous = charges.findLast((c) => c.kind === 'opening')?.amount ?? 0;
  else {
    const until = month > current ? month : current;
    previous = ledger(charges, 0, until).lines.find((l) => l.month === month)?.charge ?? 0;
  }
  if (amount < previous && !note) fail('Сумма уменьшается. Напишите причину, её увидит владелец.');
  // Новая стоимость действует на всё время вперёд, поэтому более поздние значения гасим ею же.
  const later = kind === 'fee' ? [...new Set(charges.filter((c) => c.kind === 'fee' && c.month > month).map((c) => c.month))] : [];
  const add = (m) =>
    ctx.db.prepare('INSERT INTO charges (student_id, kind, month, amount, previous, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, kind, m, amount, m === month ? previous : null, note, ctx.user.id, now());
  await ctx.db.batch([
    ...[month, ...later].map(add),
    ctx.db.prepare('UPDATE students SET active = ? WHERE id = ?').bind(leaving ? 0 : 1, id),
  ]);
  return json({ ok: true });
}

// ---------- фото актов ----------

async function photoFor(ctx, id, columns) {
  const photo = Number.isInteger(id) && (await ctx.db.prepare(`SELECT ${columns}, created_by FROM photos WHERE id = ?`).bind(id).first());
  if (!photo || (ctx.user.role !== 'owner' && photo.created_by !== ctx.user.id)) fail('Фото не найдено', 404);
  return photo;
}

async function addPhoto(ctx) {
  const bytes = Buffer.from(await ctx.request.arrayBuffer());
  if (bytes.length > MAX_PHOTO) fail('Фото слишком большое', 413);
  if (bytes.length < 100 || bytes[0] !== 0xff || bytes[1] !== 0xd8) fail('Нужно фото в формате JPEG');
  const hash = await sha256(bytes);
  await ctx.db
    .prepare('INSERT INTO photos (sha256, data, created_by, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(sha256) DO NOTHING')
    .bind(hash, bytes.toString('base64'), ctx.user.id, now())
    .run();
  const photo = await ctx.db
    .prepare('SELECT id, created_by, (SELECT COUNT(*) FROM operations WHERE photo_id = photos.id AND voided_at IS NULL) AS used FROM photos WHERE sha256 = ?')
    .bind(hash)
    .first();
  if (photo.created_by !== ctx.user.id && ctx.user.role !== 'owner') fail('Это фото уже загрузил другой сотрудник', 409);
  return json({ id: photo.id, used: photo.used }, 201);
}

async function getPhoto(ctx, id) {
  const photo = await photoFor(ctx, id, 'data');
  return new Response(Buffer.from(photo.data, 'base64'), {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' },
  });
}

async function recognizePhoto(ctx, id) {
  if (!ctx.env.ANTHROPIC_API_KEY) fail('Распознавание не подключено. Введите строки вручную.', 503);
  const photo = await photoFor(ctx, id, 'data');
  const { results } = await ctx.db.prepare('SELECT id, name, grp FROM students WHERE active = 1 ORDER BY name_key').all();
  return json(await recognizeAct(ctx.env, photo.data, results, ctx.today));
}

// ---------- сотрудники и настройки ----------

async function addUser(ctx) {
  const data = await body(ctx);
  const name = text(data.name, 80) || fail('Укажите имя сотрудника');
  const code = newCode();
  await ctx.db
    .prepare('INSERT INTO users (name, role, code_hash, created_at) VALUES (?, ?, ?, ?)')
    .bind(name, data.role === 'owner' ? 'owner' : 'staff', await codeHash(code), now())
    .run();
  return json({ code }, 201);
}

async function resetCode(ctx, id) {
  const code = newCode();
  const [updated] = await ctx.db.batch([
    ctx.db.prepare('UPDATE users SET code_hash = ? WHERE id = ?').bind(await codeHash(code), id),
    ctx.db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').bind(id, ctx.tokenHash),
  ]);
  if (!updated.meta.changes) fail('Сотрудник не найден', 404);
  return json({ code });
}

async function editUser(ctx, id) {
  const active = (await body(ctx)).active === true;
  if (id === ctx.user.id) fail('Нельзя отключить самого себя');
  if (!active) {
    const cash = await cashOf(ctx.db, id);
    const incoming = await ctx.db
      .prepare("SELECT 1 FROM operations WHERE to_id = ? AND kind = 'handover' AND confirmed_at IS NULL AND voided_at IS NULL")
      .bind(id).first();
    if (cash.balance || cash.pending || incoming) fail('У сотрудника в кассе ещё есть деньги или незавершённая передача. Сначала закройте её.', 409);
  }
  await ctx.db.batch([
    ctx.db.prepare('UPDATE users SET active = ? WHERE id = ?').bind(active ? 1 : 0, id),
    ctx.db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
  ]);
  return json({ ok: true });
}

async function editSettings(ctx) {
  const data = await body(ctx);
  const school = text(data.school, 80) || fail('Укажите название школы');
  const currency = text(data.currency, 5) || fail('Укажите валюту');
  const put = (k, v) => ctx.db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v);
  await ctx.db.batch([put('school', school), put('currency', currency)]);
  return json({ ok: true });
}
