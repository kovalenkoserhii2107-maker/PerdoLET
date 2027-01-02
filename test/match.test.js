import test from 'node:test';
import assert from 'node:assert/strict';
import { findStudents, payerKey, personIn } from '../src/match.js';
import { normalize } from '../src/privat.js';
import { decideBank } from '../src/incoming.js';
import { debtorsMessage, debtorsOf, percentFor, salaryOf } from '../src/reports.js';
import { summary } from '../src/telegram.js';

const list = ['Мельник Артём', 'Бойко Андрей', 'Бойко София', 'Ткач Иван', 'Кравец Денис', 'Онищенко Дарья', 'Савченко Сергей', 'Ковальчук Елена', 'Лысенко Вера', 'Иваненко Дмитрий', 'Мороз Ева', 'Григорьев Илья']
  .map((name, i) => ({ id: i + 1, name, active: 1, price: 30000 }));
const strong = (s) => findStudents(s, list).strong.map((x) => x.name);

test('ученик находится в украинском назначении платежа и в любом падеже', () => {
  for (const [purpose, name] of [
    ['Оплата за навчання Мельник Артем', 'Мельник Артём'], ['за Мельника Артема, англійська', 'Мельник Артём'], ['за навчання Артема Мельника', 'Мельник Артём'],
    ['Оплата занять, Кравця Дениса', 'Кравец Денис'], ["Онищенко Дар'я", 'Онищенко Дарья'], ['за Онищенко Дарʼю', 'Онищенко Дарья'], ['Савченко Сергій січень', 'Савченко Сергей'],
    ['Ковальчук Олена', 'Ковальчук Елена'], ['ЛИСЕНКО ВІРИ', 'Лысенко Вера'], ['Іваненко Дмитро, оплата', 'Иваненко Дмитрий'], ['за Мороз Єву', 'Мороз Ева'], ["Григор'єв Ілля", 'Григорьев Илья'], ['Бoйкo Андpій (лат. буквы)', 'Бойко Андрей'],
  ]) assert.deepEqual(strong(purpose), [name], purpose);
});

test('похожие фамилии и чужие имена не считаются совпадением', () => {
  for (const p of ['Ткачук Іван', 'Ткаченко Иван', 'Мельниченко Артем', 'Мельник Олена Іванівна', 'Бойко, Мельник, Артур', 'Оплата послуг', '']) assert.deepEqual(strong(p), [], p);
  assert.deepEqual(strong('Бойко Андрій та Бойко Софія'), ['Бойко Андрей', 'Бойко София']);
});

test('плательщик узнаётся по ФИО с отчеством, служебные названия не подходят', () => {
  assert.equal(personIn('Транзитний рахунок', 'Від: Мельник Олена Іванівна. За англійську'), 'Мельник Олена Іванівна');
  assert.equal(personIn('ТОВ Ромашка плюс', 'Розрахунки з фізичними особами'), '');
  assert.equal(payerKey('Мельник Олена Іванівна'), payerKey('МЕЛЬНИК ОЛЕНА ІВАНІВНА'));
});

test('платёж записывается сам, только если ученик определён однозначно', () => {
  const tx = (purpose, payer = '') => ({ amount: 120000, op_date: '2027-01-10', purpose, payer });
  assert.equal(decideBank(tx('за Мельник Артем'), list, []).student_id, 1);
  assert.equal(decideBank(tx('за англійську', 'Мельник Олена Іванівна'), list, [1]).student_id, 1, 'плательщик уже известен');
  const first = decideBank(tx('за англійську', 'Мельник Олена Іванівна'), list, []);
  assert.deepEqual([first.student_id, first.hint_id], [null, 1], 'по одной фамилии только подсказка');
  assert.equal(decideBank(tx('за дітей'), list, [2, 3]).student_id, null);
  assert.equal(decideBank(tx('Бойко Андрій, Бойко Софія'), list, [2]).student_id, null);
  const card = [{ id: 7, student_id: 1, amount: 120000, op_date: '2027-01-08' }];
  assert.match(decideBank(tx('за Мельник Артем'), list, [], card).reason, /чек № 7/);
});

test('из выписки берутся только проведённые поступления в гривне', () => {
  const t = { TRANTYPE: 'C', PR_PR: 'r', FL_REAL: 'r', CCY: 'UAH', DAT_OD: '08.01.2027', SUM: '1200.5', REF: 'ABC', REFN: '1', OSND: 'за навчання', AUT_CNTR_NAM: 'Х' };
  const n = normalize('UA1', t);
  assert.deepEqual([n.amount, n.op_date, n.external_id], [120050, '2027-01-08', 'privat:UA1:ABC|1']);
  for (const bad of [{ TRANTYPE: 'D' }, { PR_PR: 'p' }, { PR_PR: 't' }, { FL_REAL: 'i' }, { CCY: 'USD' }, { SUM: '-5' }, { DAT_OD: '' }]) assert.equal(normalize('UA1', { ...t, ...bad }), null, JSON.stringify(bad));
});

test('зарплата: процент зависит от числа детей, замена оплачивается тому, кто провёл', () => {
  const rates = [{ from: 1, percent: 30 }, { from: 3, percent: 40 }];
  assert.deepEqual([percentFor(rates, 2), percentFor(rates, 3), percentFor(rates, 9), percentFor(null, 3)], [30, 40, 40, null]);
  const l = (student_id, grp, teacher_id, day) => ({ student_id, grp, teacher_id, lesson_date: `2027-01-${day}`, amount: 30000 });
  const lessons = [l(1, 'A', 10, '05'), l(2, 'A', 10, '05'), l(3, 'A', 10, '07'), l(1, 'A', 11, '09'), l(4, 'B', 10, '05'), l(5, 'C', null, '05')];
  const r = salaryOf(lessons, [{ id: 10, name: 'О', active: 1, rates }, { id: 11, name: 'П', active: 1, rates: [{ from: 1, percent: 50 }] }, { id: 12, name: 'Р', active: 1, rates: null }]);
  assert.deepEqual(r.teachers.map((t) => t.salary), [36000 + 9000, 15000, 0]);
  assert.deepEqual(r.teachers[0].groups[0], { grp: 'A', children: 3, days: 2, base: 90000, percent: 40, salary: 36000 });
  assert.equal(r.nobody[0].base, 30000);
});

test('должники за месяц: прошлые долги видны, будущие занятия нет', () => {
  const line = (date, left) => ({ date, left });
  const s = (id, lines) => ({ id, name: `У${id}`, lines });
  const d = debtorsOf([s(1, [line(null, 100), line('2026-12-20', 300), line('2027-01-05', 300)]), s(2, [line('2026-12-20', 0)]), s(3, [line('2027-01-05', 500)])], '2026-12');
  assert.deepEqual(d.map((x) => [x.id, x.lessons, x.month, x.debt]), [[1, 1, 300, 400]]);
  assert.match(debtorsMessage(d, '2026-12', '₴'), /декабрь\. Не оплатили 1 ученик/);
  assert.match(debtorsMessage([], '2026-12', '₴'), /должников нет/);
});

test('ответ бота говорит, что записано и что проверят', () => {
  const t = summary({ saved: [{ name: 'Бойко Андрей', amount: 90000 }], review: [{ name: 'Кравец', amount: null, reason: 'Сумма не читается' }], repeated: 2, mismatch: false }, '₴');
  assert.match(t, /Записал 1 оплату, всего 900/);
  assert.match(t, /Кравец\. Сумма не читается/);
  assert.match(summary({ saved: [], review: [], repeated: 3 }, '₴'), /уже записаны/);
});
