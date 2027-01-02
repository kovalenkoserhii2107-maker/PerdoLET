// Должники на конец месяца и зарплата преподавателей.
import { accounts } from './accounts.js';
import { body, fail, json, money, now, plural, text } from './util.js';
import { notify } from './telegram.js';

export const monthOf = (v) => (typeof v === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v) ? v : fail('Укажите месяц'));
const lastDay = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

/** У кого сейчас не оплачены занятия до конца месяца m включительно. */
export function debtorsOf(list, m) {
  return list.flatMap((s) => {
    const open = s.lines.filter((l) => l.left > 0 && (!l.date || l.date.slice(0, 7) <= m));
    const month = open.filter((l) => l.date?.startsWith(m));
    const sum = (lines) => lines.reduce((n, l) => n + l.left, 0);
    return open.length ? [{ id: s.id, name: s.name, grp: s.grp, phone: s.phone, lessons: month.length, month: sum(month), debt: sum(open) }] : [];
  }).sort((a, b) => b.debt - a.debt);
}

export async function debtors(ctx) {
  const m = monthOf(ctx.url.searchParams.get('m'));
  return json({ month: m, debtors: debtorsOf(await accounts(ctx), m) });
}

/** 29-го числа (в коротком феврале 28-го) с 10 утра присылает список владельцу и администраторам, один раз в месяц. */
export async function sendDebtors(ctx, clock = new Date()) {
  const { db, settings, today } = ctx;
  const m = today.slice(0, 7);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: settings.tz, hour: '2-digit', hourCycle: 'h23' }).format(clock));
  if (Number(today.slice(8)) < Math.min(29, lastDay(m)) || hour < 10 || settings.debtors_sent === m) return;
  const { results } = await db.prepare("SELECT id FROM users WHERE telegram_id IS NOT NULL AND active = 1 AND role IN ('owner', 'staff')").all();
  if (!results.length) return;
  const claimed = await db.prepare("INSERT INTO settings VALUES ('debtors_sent', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value <> excluded.value").bind(m).run();
  if (!claimed.meta.changes) return;
  const message = debtorsMessage(debtorsOf(await accounts(ctx), m), m, settings.currency);
  for (const u of results) await notify(ctx, u.id, message);
}

export function debtorsMessage(list, m, currency) {
  const name = MONTHS[Number(m.slice(5)) - 1];
  if (!list.length) return `Конец месяца, ${name}. Все занятия оплачены, должников нет.`;
  const shown = list.slice(0, 60);
  return `Конец месяца, ${name}. Не оплатили ${plural(list.length, 'ученик', 'ученика', 'учеников')}, всего ${money(list.reduce((n, d) => n + d.debt, 0), currency)}:\n\n`
    + shown.map((d) => `${d.name}: ${money(d.debt, currency)}`).join('\n')
    + (list.length > shown.length ? `\nи ещё ${list.length - shown.length}` : '');
}

// ---------- зарплата ----------

/** Процент по шкале [{from, percent}]: действует последняя ступень, до которой группа дотягивает. */
export const percentFor = (rates, children) => rates?.findLast((r) => children >= r.from)?.percent ?? null;

/**
 * lessons: действующие занятия месяца {student_id, grp, teacher_id, lesson_date, amount}.
 * Детей в группе считаем по тем, кто ходил в неё в этом месяце. Процент берётся от стоимости занятий.
 */
export function salaryOf(lessons, teachers) {
  const groups = Map.groupBy(lessons, (l) => l.grp);
  const size = new Map([...groups].map(([g, list]) => [g, new Set(list.map((l) => l.student_id)).size]));
  const part = (list, rates) => [...Map.groupBy(list, (l) => l.grp)].map(([grp, own]) => {
    const base = own.reduce((n, l) => n + l.amount, 0);
    const children = size.get(grp);
    const percent = percentFor(rates, children);
    return { grp, children, days: new Set(own.map((l) => l.lesson_date)).size, base, percent, salary: percent === null ? 0 : Math.round((base * percent) / 100) };
  }).sort((a, b) => a.grp.localeCompare(b.grp, 'ru'));
  const byTeacher = Map.groupBy(lessons, (l) => l.teacher_id);
  return {
    teachers: teachers.filter((t) => t.active || byTeacher.has(t.id)).map((t) => {
      const own = part(byTeacher.get(t.id) ?? [], t.rates);
      return { ...t, groups: own, salary: own.reduce((n, g) => n + g.salary, 0) };
    }),
    nobody: part(byTeacher.get(null) ?? [], null),
  };
}

async function teachersWith(ctx, m) {
  const [users, rates, groups] = await ctx.db.batch([
    ctx.db.prepare("SELECT id, name, active FROM users WHERE role = 'teacher' ORDER BY name"),
    ctx.db.prepare('SELECT teacher_id, rates FROM teacher_rates WHERE month <= ? ORDER BY month, id').bind(m),
    ctx.db.prepare('SELECT grp, teacher_id FROM group_teachers ORDER BY grp'),
  ]);
  return users.results.map((u) => ({
    ...u,
    rates: JSON.parse(rates.results.findLast((r) => r.teacher_id === u.id)?.rates ?? 'null'),
    own: groups.results.filter((g) => g.teacher_id === u.id).map((g) => g.grp),
  }));
}

export async function salary(ctx) {
  const m = monthOf(ctx.url.searchParams.get('m'));
  const [teachers, lessons] = await Promise.all([teachersWith(ctx, m), ctx.db
    .prepare('SELECT student_id, grp, teacher_id, lesson_date, amount FROM lessons WHERE lesson_date BETWEEN ? AND ? AND voided_at IS NULL').bind(`${m}-01`, `${m}-31`).all()]);
  return json({ month: m, ...salaryOf(lessons.results, teachers) });
}

/** Группы преподавателя и его шкала. Новая шкала действует с указанного месяца, прошлые месяцы не меняются. */
export async function editTeacher(ctx, id) {
  const data = await body(ctx);
  const teacher = await ctx.db.prepare("SELECT id FROM users WHERE id = ? AND role = 'teacher'").bind(id).first();
  if (!teacher) fail('Преподаватель не найден', 404);
  const groups = Array.isArray(data.groups) ? [...new Set(data.groups.map((g) => text(g, 60)))] : [];
  const rates = Array.isArray(data.rates) ? data.rates.map((r) => ({ from: r?.from, percent: r?.percent })).sort((a, b) => a.from - b.from) : [];
  if (rates.length > 12 || rates.some((r) => !Number.isInteger(r.from) || r.from < 1 || r.from > 100)) fail('Укажите, от скольких детей действует процент');
  if (rates.some((r) => typeof r.percent !== 'number' || !(r.percent >= 0 && r.percent <= 100))) fail('Процент должен быть от 0 до 100');
  if (new Set(rates.map((r) => r.from)).size !== rates.length) fail('Одно и то же число детей указано дважды');
  if (rates.length && rates[0].from !== 1) fail('Первая строка должна начинаться с 1 ребёнка');
  const m = monthOf(data.month ?? ctx.today.slice(0, 7));
  const value = JSON.stringify(rates);
  const before = await ctx.db.prepare('SELECT rates FROM teacher_rates WHERE teacher_id = ? AND month <= ? ORDER BY month DESC, id DESC LIMIT 1').bind(id, m).first();
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM group_teachers WHERE teacher_id = ?').bind(id),
    ...groups.map((g) => ctx.db.prepare('INSERT INTO group_teachers VALUES (?, ?) ON CONFLICT(grp) DO UPDATE SET teacher_id = excluded.teacher_id').bind(g, id)),
    // Занятия, у которых преподаватель ещё не был указан, переходят ему.
    ...groups.map((g) => ctx.db.prepare('UPDATE lessons SET teacher_id = ? WHERE grp = ? AND teacher_id IS NULL').bind(id, g)),
    ...(rates.length && before?.rates !== value ? [ctx.db.prepare('INSERT INTO teacher_rates (teacher_id, month, rates, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, m, value, ctx.user.id, now())] : []),
  ]);
  return json({ ok: true });
}

/** Владелец исправляет, кто провёл занятие группы в этот день. */
export async function setLessonTeacher(ctx) {
  const data = await body(ctx);
  const teacher = await ctx.db.prepare("SELECT id FROM users WHERE id = ? AND role = 'teacher'").bind(Number(data.teacher_id) || 0).first();
  if (!teacher) fail('Выберите преподавателя');
  const result = await ctx.db.prepare('UPDATE lessons SET teacher_id = ? WHERE lesson_date = ? AND grp = ? AND voided_at IS NULL').bind(teacher.id, String(data.date), String(data.grp)).run();
  if (!result.meta.changes) fail('Занятие не найдено', 404);
  return json({ ok: true });
}
