// Поступления, которые пришли сами: платежи из банка и строки с фото ведомостей.
// Понятные сразу становятся оплатой ученика, остальные ждут человека в «Разобрать».
import { findStudents, journalKey, matchJournal, payerKey, personIn } from './match.js';
import { bankReady, BankError, fetchCredits } from './privat.js';
import { recognizeAct } from './recognize.js';
import { body, fail, json, MAX_AMOUNT, now, putSetting, shiftDay, text } from './util.js';

const insertIncoming = (db, r) => db
  .prepare(`INSERT INTO incoming (external_id, source, amount, op_date, payer, payer_key, purpose, hint_id, reason, photo_id, user_id, signed, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(external_id) DO NOTHING`)
  .bind(r.external_id, r.source, r.amount, r.op_date, r.payer, r.payer_key ?? '', r.purpose ?? '', r.hint_id ?? null, r.reason, r.photo_id ?? null, r.user_id, r.signed ? 1 : 0, r.at);

// changes() = 1, только если поступление новое. Проверка похожей наличной оплаты стоит
// в самом запросе: две фотографии одной страницы могут обрабатываться одновременно.
const insertPayment = (db, r, studentId) => db
  .prepare(`INSERT INTO operations (client_id, kind, method, amount, holder_id, student_id, op_date, paper_signed, photo_id, incoming_id, created_at)
            SELECT 'in-' || i.id, 'payment', CASE i.source WHEN 'bank' THEN 'bank' ELSE 'cash' END, i.amount, i.user_id, ?, i.op_date, i.signed, i.photo_id, i.id, i.created_at
            FROM incoming i WHERE i.external_id = ? AND changes() = 1
              AND NOT (i.source = 'photo' AND EXISTS (SELECT 1 FROM operations o WHERE o.kind = 'payment' AND o.method = 'cash' AND o.voided_at IS NULL
                AND o.student_id = ? AND o.amount = i.amount AND o.op_date = i.op_date AND o.photo_id IS NOT i.photo_id))`)
  .bind(studentId, r.external_id, studentId);

async function save(db, rows) {
  const statements = rows.map((r) => [insertIncoming(db, r), ...(r.student_id ? [insertPayment(db, r, r.student_id)] : [])]);
  const size = 40;
  // Одна ведомость записывается целиком или никак; длинная выписка делится на части.
  if (rows[0]?.source === 'photo') return db.batch(statements.flat());
  for (let i = 0; i < statements.length; i += size) await db.batch(statements.slice(i, i + size).flat());
}

export const loadStudents = async (db) => (await db
  .prepare(`SELECT id, name, grp, active, (SELECT u.name FROM group_teachers g JOIN users u ON u.id = g.teacher_id WHERE g.grp = students.grp) AS teacher, (SELECT amount FROM charges WHERE student_id = students.id AND kind = 'price' ORDER BY id DESC LIMIT 1) AS price
            FROM students ORDER BY name_key`).all()).results;

// ---------- банк ----------

/** Загружает новые поступления. Возвращает, сколько записано и сколько ждёт разбора. */
export async function syncBank(ctx, wantedFrom) {
  const { db, env, settings, today } = ctx;
  if (!bankReady(env)) fail('ПриватБанк ещё не подключён', 503);
  const first = wantedFrom ?? settings.bank_from ?? today;
  // Банк может провести платёж задним числом, поэтому каждый раз перечитываем последние дни.
  const recent = settings.bank_synced_at ? shiftDay(settings.bank_synced_at.slice(0, 10), -7) : first;
  const from = wantedFrom || recent < first ? first : recent;
  let credits;
  try {
    credits = await fetchCredits(env, from, today);
  } catch (e) {
    if (!(e instanceof BankError)) throw e;
    await putSetting(db, 'bank_error', e.message).run();
    fail(e.message, 502);
  }

  const [known, memory, manual, owner] = await db.batch([
    db.prepare('SELECT external_id FROM incoming WHERE source = \'bank\' AND external_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(credits.map((c) => c.external_id))),
    db.prepare(`SELECT i.payer_key, o.student_id FROM incoming i JOIN operations o ON o.incoming_id = i.id
                WHERE i.source = 'bank' AND i.payer_key <> '' AND o.voided_at IS NULL GROUP BY i.payer_key, o.student_id`),
    db.prepare(`SELECT id, student_id, amount, op_date FROM operations
                WHERE kind = 'payment' AND method = 'card' AND voided_at IS NULL AND op_date >= ?`).bind(shiftDay(from, -4)),
    db.prepare("SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1"),
  ]);
  const seen = new Set(known.results.map((r) => r.external_id));
  const fresh = credits.filter((c) => !seen.has(c.external_id));
  const students = await loadStudents(db);
  const at = now();
  const rows = fresh.map((c) => {
    const person = personIn(c.counterparty, c.purpose);
    const key = person ? payerKey(person) : '';
    const r = { ...c, source: 'bank', payer: person || c.counterparty, payer_key: key, user_id: owner.results[0].id, at };
    return { ...r, ...decideBank(r, students, memory.results.filter((m) => key && m.payer_key === key).map((m) => m.student_id), manual.results) };
  });
  if (rows.length) await save(db, rows);
  await db.batch([putSetting(db, 'bank_from', first), putSetting(db, 'bank_synced_at', at), putSetting(db, 'bank_error', '')]);
  return { added: rows.filter((r) => r.student_id).length, review: rows.filter((r) => !r.student_id).length };
}

export function decideBank(r, students, paidBefore, manual = []) {
  const active = students.filter((s) => s.active);
  const { strong, weak } = findStudents(r.purpose, active);
  const wait = (reason, hint) => ({ student_id: null, hint_id: hint ?? null, reason });
  let student = null;
  if (strong.length > 1) return wait('В платеже названы несколько учеников');
  if (strong.length === 1) [student] = strong;
  else if (paidBefore.length === 1) student = active.find((s) => s.id === paidBefore[0]) ?? null;
  if (!student) {
    const payer = findStudents(r.payer, active);
    const similar = [weak, payer.strong, payer.weak].find((l) => l.length) ?? [];
    if (paidBefore.length > 1) return wait('Этот человек платит за нескольких учеников');
    return similar.length === 1 ? wait('Ученик не назван, похожа фамилия', similar[0].id) : wait('Не указано, за какого ученика');
  }
  const double = manual.find((m) => m.student_id === student.id && m.amount === r.amount && Math.abs(Date.parse(m.op_date) - Date.parse(r.op_date)) <= 3 * 86400_000);
  if (double) return wait(`Похожая оплата картой уже записана: чек № ${double.id}`, student.id);
  return { student_id: student.id, hint_id: student.id, reason: '' };
}

// ---------- ведомость с фото ----------

/** Как узнавать людей из журнала: имена преподавателей и прошлые решения человека. */
export async function journalRules(db) {
  const [teachers, memory] = await db.batch([
    db.prepare("SELECT name FROM users WHERE role = 'teacher'"),
    db.prepare(`SELECT i.payer_key, MIN(o.student_id) AS student_id FROM incoming i JOIN operations o ON o.incoming_id = i.id
                WHERE i.source = 'photo' AND o.voided_at IS NULL GROUP BY i.payer_key HAVING COUNT(DISTINCT o.student_id) = 1`),
  ]);
  return { teachers: teachers.results.map((t) => t.name), memory: new Map(memory.results.map((m) => [m.payer_key, m.student_id])) };
}

/** Читает ведомость и записывает понятные строки. Повторное фото той же страницы ничего не задваивает. */
export async function recordSheet(ctx, photoId, userId) {
  const { db, env, today } = ctx;
  const done = await db.prepare('SELECT COUNT(*) AS n FROM incoming WHERE photo_id = ?').bind(photoId).first();
  if (done.n) return { saved: [], review: [], repeated: done.n, mismatch: false };
  const [photo, students] = await Promise.all([db.prepare('SELECT data FROM photos WHERE id = ?').bind(photoId).first(), loadStudents(db)]);
  const active = students.filter((s) => s.active);
  const read = await recognizeAct(env, photo.data, active, today);
  const rules = await journalRules(db);
  // Владелец может разрешить и старые страницы журнала, если заполняет учёт задним числом.
  const from = ctx.settings.paper_from || shiftDay(today, -31);
  const since = shiftDay(from, -14);
  const [paid, waiting] = await db.batch([
    db.prepare(`SELECT student_id, amount, op_date FROM operations WHERE kind = 'payment' AND method = 'cash' AND voided_at IS NULL AND op_date >= ?`).bind(since),
    db.prepare(`SELECT payer_key, amount, op_date FROM incoming WHERE source = 'photo' AND op_date >= ?`).bind(since),
  ]);
  const at = now();
  const result = { saved: [], review: [], repeated: 0, mismatch: false };
  const rows = [];
  const inSheet = new Set();
  read.rows.forEach((r, index) => {
    const date = r.date ?? read.act_date;
    const row = {
      external_id: `photo:${photoId}:${index}`, source: 'photo', amount: r.amount ?? 0, op_date: date ?? today,
      payer: r.name, payer_key: journalKey(r.name, r.teacher), purpose: r.teacher ? `Преподаватель: ${r.teacher}` : '', photo_id: photoId, user_id: userId, signed: r.signed, at,
    };
    const { student, reason } = decideRow(r, date, active, rules, from);
    const paidSame = (p) => student && p.student_id === student.id && p.amount === r.amount;
    if (date && paid.results.some((p) => paidSame(p) && p.op_date === date)) { result.repeated += 1; return; }
    if (r.amount && date && waiting.results.some((w) => w.payer_key === row.payer_key && w.amount === r.amount && w.op_date === date)) { result.repeated += 1; return; }
    const line = `${student?.id}|${r.amount}|${row.op_date}`;
    row.reason = reason
      || (!date && paid.results.some(paidSame) ? 'Дата не видна. Возможно, эта оплата уже записана' : '')
      || (inSheet.has(line) ? 'В ведомости две одинаковые строки' : '');
    inSheet.add(line);
    row.hint_id = student?.id ?? null;
    row.student_id = row.reason ? null : student.id;
    rows.push(row);
    if (row.student_id) result.saved.push({ name: student.name, amount: r.amount, teacher: r.teacher });
    else result.review.push({ name: r.name || 'Имя не читается', amount: r.amount, reason: row.reason });
  });
  result.mismatch = Boolean(read.total && read.rows.every((r) => r.amount) && read.total !== read.rows.reduce((n, r) => n + r.amount, 0));
  if (rows.length) await save(db, rows);
  return result;
}

function decideRow(r, date, students, { teachers, memory }, from) {
  const { student, reason: who } = matchJournal(r, students, teachers, memory);
  const reason =
    !r.amount ? 'Сумма не читается'
    : r.uncertain ? r.note || 'Прочиталось неуверенно'
    : who ? who
    : date && date < from ? 'Старая дата, возможно, уже учтено'
    : student.price && r.amount > student.price * 20 ? 'Необычно большая сумма'
    : '';
  return { student, reason };
}

// ---------- «Разобрать» ----------

const ASSIGNED = "COALESCE((SELECT SUM(o.amount) FROM operations o WHERE o.incoming_id = i.id AND o.kind = 'payment' AND o.voided_at IS NULL), 0)";
// Платёж из банка можно разделить между детьми, строка ведомости закрывается одной оплатой.
const OPEN = `(i.closed_at IS NULL AND CASE i.source WHEN 'bank' THEN i.amount > ${ASSIGNED} ELSE ${ASSIGNED} = 0 END)`;
// Чужие поступления на счёт видит только владелец.
const visible = (user) => (user.role === 'owner' ? '1' : `(i.source = 'photo' AND i.user_id = ${Number(user.id)})`);

export async function inboxCount(ctx) {
  const row = await ctx.db.prepare(`SELECT (SELECT COUNT(*) FROM incoming i WHERE ${OPEN} AND ${visible(ctx.user)})
    + (SELECT COUNT(*) FROM sheets WHERE (flagged_at IS NOT NULL OR status = 'failed') AND checked_at IS NULL AND ${ctx.user.role === 'owner' ? '1' : `user_id = ${Number(ctx.user.id)}`}) AS n`).first();
  return row.n;
}

export async function listIncoming(ctx) {
  const columns = `i.id, i.source, i.amount, i.amount - ${ASSIGNED} AS left, i.op_date, i.payer, i.purpose, i.reason, i.photo_id, i.hint_id, i.closed_at, i.close_reason, u.name AS sender`;
  const sql = (where, order) => `SELECT ${columns} FROM incoming i JOIN users u ON u.id = i.user_id WHERE ${where} AND ${visible(ctx.user)} ORDER BY ${order}`;
  const [open, closed, sheets] = await ctx.db.batch([
    ctx.db.prepare(sql(OPEN, 'i.op_date DESC, i.id LIMIT 300')),
    ctx.db.prepare(sql('i.closed_at IS NOT NULL', 'i.closed_at DESC LIMIT 20')),
    ctx.db.prepare(`SELECT s.update_id AS id, s.photo_id, s.status, s.flagged_at, s.created_at, u.name AS sender FROM sheets s JOIN users u ON u.id = s.user_id
                    WHERE (s.flagged_at IS NOT NULL OR s.status = 'failed') AND s.checked_at IS NULL AND (? = 'owner' OR s.user_id = ?) ORDER BY s.created_at DESC`).bind(ctx.user.role, ctx.user.id),
  ]);
  const { results: ops } = await ctx.db.prepare(`SELECT o.id, o.photo_id, o.amount, s.name AS student FROM operations o JOIN students s ON s.id = o.student_id
    WHERE o.voided_at IS NULL AND o.photo_id IN (SELECT value FROM json_each(?)) ORDER BY o.id`).bind(JSON.stringify(sheets.results.map((s) => s.photo_id).filter(Boolean))).all();
  return json({ open: open.results, closed: closed.results, sheets: sheets.results.map((s) => ({ ...s, operations: ops.filter((o) => o.photo_id === s.photo_id) })) });
}

async function findIncoming(ctx, id) {
  return (await ctx.db.prepare(`SELECT i.*, ${ASSIGNED} AS assigned, ${OPEN} AS open FROM incoming i WHERE i.id = ? AND ${visible(ctx.user)}`).bind(id).first()) ?? fail('Запись не найдена', 404);
}

export async function assignIncoming(ctx, id) {
  const data = await body(ctx);
  const row = await findIncoming(ctx, id);
  const { amount } = data;
  if (typeof data.client_id !== 'string' || !/^[\w-]{8,64}$/.test(data.client_id)) fail('Неверный запрос');
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) fail('Укажите сумму больше нуля');
  const student = Number.isInteger(data.student_id) && (await ctx.db.prepare('SELECT id, name FROM students WHERE id = ?').bind(data.student_id).first());
  if (!student) fail('Выберите ученика');
  const repeat = await ctx.db.prepare('SELECT id FROM operations WHERE client_id = ? AND incoming_id = ?').bind(data.client_id, id).first();
  if (repeat) return json({ id: repeat.id });
  const bank = row.source === 'bank';
  const result = await ctx.db
    .prepare(`INSERT INTO operations (client_id, kind, method, amount, holder_id, student_id, op_date, paper_signed, photo_id, incoming_id, created_at)
              SELECT ?, 'payment', ?, ?, i.user_id, ?, i.op_date, i.signed, i.photo_id, i.id, ? FROM incoming i
              WHERE i.id = ? AND ${OPEN} AND ${bank ? `i.amount - ${ASSIGNED} >= ?` : '? > 0'} ON CONFLICT(client_id) DO NOTHING`)
    .bind(data.client_id, bank ? 'bank' : 'cash', amount, student.id, now(), id, amount)
    .run();
  if (!result.meta.changes) fail(bank && row.open ? 'Сумма больше, чем осталось в этом платеже' : 'Эту запись уже разобрали, обновите страницу', 409);
  return json({ id: result.meta.last_row_id }, 201);
}

export async function closeIncoming(ctx, id) {
  const reason = text((await body(ctx)).reason, 300);
  if (reason.length < 3) fail('Напишите, что это за деньги');
  await findIncoming(ctx, id);
  const result = await ctx.db.prepare('UPDATE incoming SET closed_at = ?, closed_by = ?, close_reason = ? WHERE id = ? AND closed_at IS NULL').bind(now(), ctx.user.id, reason, id).run();
  if (!result.meta.changes) fail('Эту запись уже разобрали, обновите страницу', 409);
  return json({ ok: true });
}

export async function reopenIncoming(ctx, id) {
  await findIncoming(ctx, id);
  await ctx.db.prepare("UPDATE incoming SET closed_at = NULL, closed_by = NULL, close_reason = '' WHERE id = ?").bind(id).run();
  return json({ ok: true });
}

export async function checkSheet(ctx, id) {
  const result = await ctx.db.prepare("UPDATE sheets SET checked_at = ? WHERE update_id = ? AND checked_at IS NULL AND (? = 'owner' OR user_id = ?)").bind(now(), id, ctx.user.role, ctx.user.id).run();
  if (!result.meta.changes) fail('Это фото уже проверено', 409);
  return json({ ok: true });
}

export async function syncNow(ctx) {
  const { from } = await body(ctx);
  if (from && (!/^20\d{2}-\d{2}-\d{2}$/.test(from) || from > ctx.today || from < shiftDay(ctx.today, -366))) fail('Выберите дату за последний год');
  return json(await syncBank(ctx, from || undefined));
}
