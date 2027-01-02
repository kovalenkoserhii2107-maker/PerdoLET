import { ledger } from './ledger.js';

export const PAID = `SELECT student_id, SUM(CASE kind WHEN 'payment' THEN amount ELSE -amount END) AS paid,
  MAX(CASE kind WHEN 'payment' THEN op_date END) AS last_payment
  FROM operations WHERE kind IN ('payment', 'refund') AND voided_at IS NULL`;

export const settled = (charges) => ({
  opening: charges.findLast((c) => c.kind === 'opening')?.amount ?? 0,
  price: charges.findLast((c) => c.kind === 'price')?.amount ?? null,
});

/** Ученики со счетами: долг, аванс и чем закрыто каждое занятие (lines). */
export async function accounts(ctx) {
  const [students, charges, lessons, paid] = await ctx.db.batch([
    ctx.db.prepare('SELECT id, name, grp, phone, active FROM students ORDER BY name_key'),
    ctx.db.prepare('SELECT student_id, kind, amount FROM charges ORDER BY id'),
    ctx.db.prepare('SELECT id, student_id, lesson_date, amount FROM lessons WHERE voided_at IS NULL ORDER BY student_id, lesson_date, id'),
    ctx.db.prepare(`${PAID} GROUP BY student_id`),
  ]);
  const chargesOf = Map.groupBy(charges.results, (c) => c.student_id);
  const lessonsOf = Map.groupBy(lessons.results, (l) => l.student_id);
  const money = new Map(paid.results.map((p) => [p.student_id, p]));
  return students.results.map((s) => {
    const p = money.get(s.id);
    const own = lessonsOf.get(s.id) ?? [];
    const { opening, price } = settled(chargesOf.get(s.id) ?? []);
    const { lines, debt, owed, advance, ahead } = ledger(opening, own, p?.paid ?? 0, price);
    return { ...s, price, lines, debt, owed, advance, ahead, last_payment: p?.last_payment ?? null, last_lesson: own.at(-1)?.lesson_date ?? null };
  });
}
