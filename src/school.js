// Группы школы: загрузка из файла Excel, цена для группы и таблица оплат за месяц.
import { monthOf } from './reports.js';
import { body, codeHash, fail, json, MAX_AMOUNT, nameKey, newCode, now, text } from './util.js';

/** Добавляет преподавателей, группы и учеников. То, что уже есть, не меняет. */
export async function importSchool(ctx) {
  const data = await body(ctx);
  if (!Array.isArray(data.groups) || !data.groups.length || data.groups.length > 100) fail('В файле не нашлось групп с учениками');
  const groups = data.groups.map((g) => ({
    grp: text(g?.grp, 60) || fail('У группы нет названия'),
    teacher: text(g.teacher, 80),
    price: Number.isSafeInteger(g.price) && g.price > 0 && g.price <= MAX_AMOUNT ? g.price : null,
    students: (Array.isArray(g.students) ? g.students : []).map((s) => ({ name: text(s?.name, 100), phone: text(s?.phone, 30) })).filter((s) => s.name.length > 1),
  }));
  const total = groups.reduce((n, g) => n + g.students.length, 0);
  if (!total || total > 1000) fail('В файле не нашлось учеников');
  const at = now();
  const [known, users] = await ctx.db.batch([ctx.db.prepare('SELECT name_key FROM students'), ctx.db.prepare("SELECT name FROM users WHERE role = 'teacher'")]);
  const have = new Set(known.results.map((s) => s.name_key));
  const teachers = new Set(users.results.map((u) => nameKey(u.name)));
  const statements = [];
  const added = { teachers: 0, students: 0, skipped: 0 };
  for (const name of new Set(groups.map((g) => g.teacher).filter(Boolean))) {
    if (teachers.has(nameKey(name))) continue;
    added.teachers += 1;
    // Код входа никто не видел: владелец выдаст новый, когда преподаватель начнёт пользоваться программой.
    statements.push(ctx.db.prepare("INSERT INTO users (name, role, code_hash, created_at) VALUES (?, 'teacher', ?, ?)").bind(name, await codeHash(newCode()), at));
  }
  for (const g of groups) {
    if (g.teacher) statements.push(ctx.db.prepare("INSERT INTO group_teachers SELECT ?, id FROM users WHERE role = 'teacher' AND name = ? LIMIT 1 ON CONFLICT(grp) DO NOTHING").bind(g.grp, g.teacher));
    for (const s of g.students) {
      const key = nameKey(s.name);
      if (have.has(key)) { added.skipped += 1; continue; }
      have.add(key);
      added.students += 1;
      statements.push(ctx.db.prepare('INSERT INTO students (name, name_key, grp, phone, created_at) VALUES (?, ?, ?, ?, ?)').bind(s.name, key, g.grp, s.phone, at));
      if (g.price) statements.push(ctx.db.prepare("INSERT INTO charges (student_id, kind, amount, created_by, created_at) SELECT id, 'price', ?, ?, ? FROM students WHERE name_key = ?").bind(g.price, ctx.user.id, at, key));
    }
  }
  if (statements.length) await ctx.db.batch(statements);
  return json(added, 201);
}

/** Цена занятия всем в группе, у кого её ещё нет. Личные цены и скидки не трогает. */
export async function priceGroup(ctx) {
  const data = await body(ctx);
  if (!Number.isSafeInteger(data.amount) || data.amount <= 0 || data.amount > MAX_AMOUNT) fail('Укажите цену больше нуля');
  const result = await ctx.db.prepare(`INSERT INTO charges (student_id, kind, amount, created_by, created_at)
    SELECT id, 'price', ?, ?, ? FROM students WHERE grp = ? AND active = 1 AND NOT EXISTS (SELECT 1 FROM charges c WHERE c.student_id = students.id AND c.kind = 'price')`)
    .bind(data.amount, ctx.user.id, now(), String(data.grp ?? '')).run();
  return json({ changed: result.meta.changes });
}

/** Кто, когда, сколько и как заплатил за месяц. */
export async function table(ctx) {
  const m = monthOf(ctx.url.searchParams.get('m'));
  const { results } = await ctx.db.prepare(`SELECT id, student_id, kind, method, amount, op_date FROM operations
    WHERE kind IN ('payment', 'refund') AND voided_at IS NULL AND op_date BETWEEN ? AND ? ORDER BY op_date, id`).bind(`${m}-01`, `${m}-31`).all();
  return json({ month: m, payments: results });
}
