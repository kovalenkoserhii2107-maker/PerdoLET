// Лицевой счёт ученика: начисления по месяцам, которые оплаты закрывают от старых к новым.

export const nextMonth = (m) => {
  const [y, mm] = m.split('-').map(Number);
  return mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
};

/**
 * charges: записи журнала начислений ученика по возрастанию id, действует последняя:
 *   opening  долг на момент начала учёта
 *   fee      стоимость месяца, начиная с month
 *   month    особая сумма за один месяц (скидка, пропуски, 0 если не ходил)
 * paid: всего оплачено минус возвраты, в копейках.
 */
export function ledger(charges, paid, current) {
  let opening = 0;
  const fees = new Map();
  const special = new Map();
  for (const c of charges) {
    if (c.kind === 'opening') opening = c.amount;
    else if (c.kind === 'fee') fees.set(c.month, c.amount);
    else special.set(c.month, { amount: c.amount, note: c.note });
  }

  const lines = [];
  if (opening) lines.push({ month: null, charge: opening, note: 'Долг до начала учёта' });
  const starts = [...fees.keys(), ...special.keys()].sort();
  let fee = 0;
  // Будущие месяцы нужны, только если у них уже есть особая сумма или на них хватает аванса.
  const lastSpecial = [...special.keys()].sort().at(-1) ?? '';
  let charged = opening;
  for (let m = starts[0], i = 0; m && i < 600; m = nextMonth(m), i++) {
    if (fees.has(m)) fee = fees.get(m);
    const charge = special.get(m)?.amount ?? fee;
    if (m > current && charged >= paid && m > lastSpecial) break;
    if (m > current && !charge && ![...fees.keys()].some((k) => k > m) && m > lastSpecial) break;
    lines.push({ month: m, charge, note: special.get(m)?.note ?? '', special: special.has(m), future: m > current });
    charged += charge;
  }

  let money = paid;
  let debt = 0;
  for (const line of lines) {
    line.paid = Math.max(0, Math.min(money, line.charge));
    money -= line.paid;
    line.left = line.charge - line.paid;
    if (!line.future) debt += line.left;
  }
  // Аванс: всё, что внесено сверх начисленного по текущий месяц.
  const due = lines.reduce((n, l) => n + (l.future ? 0 : l.charge), 0);
  return { lines, debt, advance: Math.max(0, paid - due), paid, fee: feeAt(fees, current) };
}

function feeAt(fees, month) {
  const from = [...fees.keys()].filter((m) => m <= month).sort().at(-1) ?? [...fees.keys()].sort()[0];
  return from ? fees.get(from) : 0;
}
