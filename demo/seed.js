// Вымышленная школа: пять групп и пять преподавателей, два месяца занятий.
import { GRANNY } from './outside.js';

const GROUPS = {
  'A1, вт и пт': { price: 280, days: [2, 5] },
  'A2, вт и чт': { price: 300, days: [2, 4] },
  'B1, пн и ср': { price: 350, days: [1, 3] },
  'B2, пн и пт': { price: 400, days: [1, 5] },
  'Kids, суббота': { price: 250, days: [6] },
};
// Имя, группа, сколько занятий оплачено сверх прошедших (минус значит долг).
const STUDENTS = [
  ['Бойко Андрей', 'A2, вт и чт', -3],
  ['Бондаренко София', 'Kids, суббота', 2],
  ['Василенко Илья', 'B1, пн и ср', -4.5],
  ['Гончар Алина', 'B1, пн и ср', -2],
  ['Гриценко Марк', 'Kids, суббота', 0],
  ['Дорошенко Ева', 'A2, вт и чт', 5],
  ['Кравец Денис', 'B2, пн и пт', -2],
  ['Лысенко Вера', 'B1, пн и ср', -1],
  ['Мельник Артём', 'A2, вт и чт', -6],
  ['Онищенко Дарья', 'B2, пн и пт', 3],
  ['Романюк Павел', 'B2, пн и пт', 4],
  ['Савченко Злата', 'Kids, суббота', 1],
  ['Ткаченко Никита', 'A2, вт и чт', 0],
  ['Шевчук Полина', 'B2, пн и пт', 6],
  ['Клименко Роман', 'A1, вт и пт', -2],
  ['Павленко Кира', 'A1, вт и пт', 2],
  ['Яценко Тимур', 'A1, вт и пт', 0],
];

// Преподаватель, его группа и шкала: от скольких детей какой процент.
const TEACHERS = [
  ['Ольга Сергеевна', 'A2, вт и чт', [[1, 30], [4, 35], [6, 40]]],
  ['Анна Игоревна', 'A1, вт и пт', [[1, 30], [4, 35]]],
  ['Виктория Павловна', 'B1, пн и ср', [[1, 35], [4, 40]]],
  ['Дмитрий Юрьевич', 'B2, пн и пт', [[1, 35], [4, 42], [8, 50]]],
  ['Юлия Андреевна', 'Kids, суббота', [[1, 25], [3, 30], [6, 40]]],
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
  const shiftDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
  const run = (sql, args) => db.run(sql, args);
  const tokens = {};
  const people = [['Ирина Олеговна', 'owner'], ['Мария Петровна', 'staff'], ...TEACHERS.map(([name]) => [name, 'teacher'])];
  for (const [i, [name, role]] of people.entries()) {
    run('INSERT INTO users (id, name, role, code_hash, created_at, telegram_id) VALUES (?, ?, ?, ?, ?, ?)', [i + 1, name, role, `demo-${i}`, '', role === 'staff' ? GRANNY : null]);
    const token = String(i + 1).repeat(64);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, '0')).join('');
    run('INSERT INTO sessions VALUES (?, ?, ?)', [hash, i + 1, Date.now() + 1e10]);
    tokens[role] ??= token;
  }
  TEACHERS.forEach(([, grp, rates], i) => {
    run('INSERT INTO group_teachers VALUES (?, ?)', [grp, i + 3]);
    run("INSERT INTO teacher_rates (teacher_id, month, rates, created_by, created_at) VALUES (?, '2020-01', ?, 1, '')", [i + 3, JSON.stringify(rates.map(([from, percent]) => ({ from, percent })))]);
  });
  for (const row of [['school', 'English Yard'], ['address', 'Одесса, ул. Примерная, 12'], ['phone', '050 000 00 00'], ['bot', 'english_yard_bot']]) run('INSERT INTO settings VALUES (?, ?)', row);

  const ops = [];
  const start = shiftDay(today, -56);
  STUDENTS.forEach(([name, grp, balance], i) => {
    const id = i + 1;
    const { price, days } = GROUPS[grp];
    const teacher = TEACHERS.findIndex((t) => t[1] === grp) + 3;
    run('INSERT INTO students VALUES (?, ?, ?, ?, ?, 1, ?)', [id, name, name.toLowerCase().replace(/ё/g, 'е'), grp, `050 000 00 ${String(id).padStart(2, '0')}`, start]);
    run("INSERT INTO charges (student_id, kind, amount, created_by, created_at) VALUES (?, 'price', ?, 2, ?)", [id, price * 100, `${start}T09:00:00Z`]);
    let held = 0;
    for (let d = start; d < today; d = shiftDay(d, 1)) {
      if (!days.includes(new Date(`${d}T00:00:00Z`).getUTCDay()) || (id * 7 + Number(d.slice(8))) % 11 === 0) continue;
      held += 1;
      run('INSERT INTO lessons (client_id, student_id, grp, lesson_date, amount, teacher_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [`demo-${id}-${d}`, id, grp, d, price * 100, teacher, teacher, `${d}T17:00:00Z`]);
    }
    // Платят обычно за 4 занятия вперёд, последний платёж на остаток.
    const total = Math.max(0, held + balance) * price;
    const pack = price * 4;
    const sums = [...Array(Math.floor(total / pack)).fill(pack), ...(total % pack ? [total % pack] : [])];
    sums.forEach((sum, k) => {
      const date = shiftDay(start, Math.min(55, 1 + (i % 6) + Math.floor((k * 50) / Math.max(1, sums.length))));
      ops.push({ kind: 'payment', date, sum, student: id, method: (i + k) % 5 === 4 ? 'card' : 'cash' });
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
  // Администратор убрал одно занятие: владелец увидит это в «Стоит проверить».
  db.run(`UPDATE lessons SET voided_at = ?, voided_by = 2, void_reason = 'Болела, предупредила заранее'
          WHERE id = (SELECT MAX(id) FROM lessons WHERE student_id = 6)`, [new Date(Date.now() - 86400_000).toISOString()]);
  return tokens;
}
