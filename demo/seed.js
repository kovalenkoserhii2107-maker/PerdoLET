// Вымышленная школа: 14 учеников, пять месяцев оплат, две кассы.
const STUDENTS = [
  // имя, группа, месяц стоит, сколько месяцев ходит, сколько оплачено месяцев, доплата сверху
  ['Бойко Андрей', 'A2, вт и чт', 2000, 5, 4],
  ['Бондаренко София', 'Kids, суббота', 1800, 5, 5],
  ['Василенко Илья', 'B1, пн и ср', 2400, 5, 3, 1000],
  ['Гончар Алина', 'B1, пн и ср', 2400, 4, 3],
  ['Гриценко Марк', 'Kids, суббота', 1800, 3, 3],
  ['Дорошенко Ева', 'A2, вт и чт', 2000, 5, 7],
  ['Кравец Денис', 'B2, вечер', 2800, 5, 4],
  ['Лысенко Вера', 'B1, пн и ср', 2400, 5, 4],
  ['Мельник Артём', 'A2, вт и чт', 2000, 5, 2],
  ['Онищенко Дарья', 'Индивидуально', 4500, 2, 2],
  ['Романюк Павел', 'B2, вечер', 2800, 5, 5],
  ['Савченко Злата', 'Kids, суббота', 1800, 4, 4],
  ['Ткаченко Никита', 'A2, вт и чт', 2000, 5, 4, 500],
  ['Шевчук Полина', 'B2, вечер', 2800, 5, 5],
];

function scribble(n) {
  const rnd = (i) => ((Math.sin(n * 97.3 + i * 41.7) * 10000) % 1 + 1) % 1;
  const s = [];
  const loops = 4 + Math.floor(rnd(1) * 3);
  for (let i = 0; i <= loops * 14; i++) {
    const t = i / 14;
    const size = (t < 1 ? 120 : 45 + 40 * rnd(Math.floor(t))) * (1 - t / (loops * 1.6));
    s.push(Math.round(190 + t * (520 / loops) + Math.sin(t * 6.283) * size * 0.8), Math.round(215 - t * 9 - Math.cos(t * 6.283) * size));
  }
  const y = 285 + Math.round(rnd(9) * 30);
  return JSON.stringify([s, [230, y, 480, y - 22, 790, y - 50]]);
}

export async function seed(db) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());
  const shiftMonth = (n) => { const [y, m] = today.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
  const shiftDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
  const run = (sql, args) => db.run(sql, args);
  const tokens = {};
  const people = [['Ирина Олеговна', 'owner'], ['Марина', 'staff']];
  for (const [i, [name, role]] of people.entries()) {
    run('INSERT INTO users VALUES (?, ?, ?, ?, 1, ?)', [i + 1, name, role, `demo-${i}`, '']);
    const token = String(i + 1).repeat(64);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, '0')).join('');
    run('INSERT INTO sessions VALUES (?, ?, ?)', [hash, i + 1, Date.now() + 1e10]);
    tokens[role] = token;
  }
  run("INSERT INTO settings VALUES ('school', 'English Yard')");

  const ops = [];
  STUDENTS.forEach(([name, grp, fee, months, paid, extra], i) => {
    const id = i + 1;
    const from = shiftMonth(1 - months);
    run('INSERT INTO students VALUES (?, ?, ?, ?, ?, 1, ?)', [id, name, name.toLowerCase().replace(/ё/g, 'е'), grp, `050 000 00 ${String(id).padStart(2, '0')}`, `${from}-01`]);
    run('INSERT INTO charges (student_id, kind, month, amount, created_by, created_at) VALUES (?, ?, ?, ?, 2, ?)', [id, 'fee', from, fee * 100, `${from}-01`]);
    const payments = [...Array(Math.min(paid, months)).fill(fee), ...(paid > months ? [fee * (paid - months)] : []), ...(extra ? [extra] : [])];
    payments.forEach((sum, k) => {
      const month = shiftMonth(1 - months + Math.min(k, months - 1));
      let date = `${month}-${String(2 + ((i * 5 + k * 3) % 20)).padStart(2, '0')}`;
      if (date >= today) date = shiftDay(today, -(1 + ((i * 2 + k) % 9)));
      ops.push({ kind: 'payment', date, sum, student: id, method: (i + k) % 6 === 5 ? 'card' : 'cash' });
    });
  });
  // Сегодняшние оплаты видны в кассе сразу.
  ops.filter((o) => [2, 11, 14].includes(o.student)).slice(-1).concat(ops.findLast((o) => o.student === 2), ops.findLast((o) => o.student === 11)).forEach((o) => { o.date = today; o.method = 'cash'; });
  ops.findLast((o) => o.student === 13 && o.method === 'cash' && o.date !== today).unsigned = true;
  ops.push({ kind: 'expense', date: shiftDay(today, -2), sum: 350, comment: 'Бумага и маркеры' });
  ops.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  let cash = 0;
  let n = 0;
  const add = (o) => {
    n += 1;
    const at = `${o.date}T${String(9 + (n % 8)).padStart(2, '0')}:20:00.000Z`;
    run(`INSERT INTO operations (client_id, kind, method, amount, holder_id, to_id, student_id, op_date, comment, signature, created_at, confirmed_at)
         VALUES (?, ?, ?, ?, 2, ?, ?, ?, ?, ?, ?, ?)`,
      [`demo-${n}-seed`, o.kind, o.method ?? 'cash', o.sum * 100, o.to ?? null, o.student ?? null, o.date, o.comment ?? '', o.student && o.method === 'cash' && !o.unsigned ? scribble(o.student) : null, at, o.to ? at : null]);
  };
  ops.forEach((o, i) => {
    add(o);
    if (o.method === 'cash' || o.kind === 'expense') cash += o.kind === 'payment' ? o.sum : -o.sum;
    const last = ops[i + 1]?.date.slice(0, 7) !== o.date.slice(0, 7);
    if (last && o.date.slice(0, 7) < today.slice(0, 7) && ops[i + 1] && cash > 6000) {
      const sum = Math.floor(cash / 1000) * 1000 - 3000;
      add({ kind: 'handover', date: o.date, sum, to: 1 });
      cash -= sum;
    }
  });
  run("INSERT INTO charges (student_id, kind, month, amount, previous, note, created_by, created_at) VALUES (6, 'month', ?, 150000, 200000, 'Болела неделю', 2, ?)", [shiftMonth(-1), new Date(Date.now() - 2 * 86400_000).toISOString()]);
  return tokens;
}
