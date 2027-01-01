/**
 * Лицевой счёт ученика: оплаты закрывают занятия от старых к новым.
 * opening: остаток на начало учёта, плюс это долг, минус это аванс.
 * lessons: действующие занятия по порядку дат.
 * paid: всего оплачено минус возвраты. Все суммы в копейках.
 */
export function ledger(opening, lessons, paid, price) {
  let money = paid + Math.max(0, -opening);
  const lines = [
    ...(opening > 0 ? [{ id: null, date: null, charge: opening }] : []),
    ...lessons.map((l) => ({ id: l.id, date: l.lesson_date, charge: l.amount, note: l.note })),
  ];
  let debt = 0;
  let owed = 0;
  for (const line of lines) {
    line.paid = Math.max(0, Math.min(money, line.charge));
    line.left = line.charge - line.paid;
    money -= line.paid;
    debt += line.left;
    if (line.id && line.left) owed += 1;
  }
  const advance = Math.max(0, money);
  // Возвратов может быть больше, чем осталось оплат: тогда минус переходит в долг.
  if (money < 0) debt -= money;
  return { lines, debt, owed, advance, ahead: price ? Math.floor(advance / price) : 0 };
}
