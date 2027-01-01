import test from 'node:test';
import assert from 'node:assert/strict';
import { ledger } from '../src/ledger.js';

const fee = (month, amount) => ({ kind: 'fee', month, amount, note: '' });
const only = (month, amount, note = '') => ({ kind: 'month', month, amount, note });
const left = (l) => l.lines.map((x) => [x.month, x.left]);

test('оплата закрывает сначала старые месяцы', () => {
  const l = ledger([fee('2026-11', 2000)], 2500, '2027-01');
  assert.deepEqual(left(l), [['2026-11', 0], ['2026-12', 1500], ['2027-01', 2000]]);
  assert.equal(l.debt, 3500);
  assert.equal(l.advance, 0);
});

test('аванс показывается на следующих месяцах, но не становится долгом', () => {
  const l = ledger([fee('2027-01', 2000)], 5000, '2027-01');
  assert.deepEqual(left(l), [['2027-01', 0], ['2027-02', 0], ['2027-03', 1000]]);
  assert.equal(l.debt, 0);
  assert.equal(l.advance, 3000);
});

test('старый долг, скидка за месяц и новая цена', () => {
  const l = ledger([{ kind: 'opening', month: null, amount: 500 }, fee('2026-11', 2000), only('2026-12', 1000, 'болел'), fee('2027-01', 2400)], 0, '2027-01');
  assert.equal(l.debt, 500 + 2000 + 1000 + 2400);
  assert.equal(l.fee, 2400);
});

test('действует последняя запись за один и тот же месяц', () => {
  assert.equal(ledger([fee('2027-01', 2000), only('2027-01', 0), only('2027-01', 1500)], 0, '2027-01').debt, 1500);
});

test('после ухода долг не растёт, но остаётся', () => {
  const l = ledger([fee('2026-10', 2000), fee('2026-12', 0)], 2000, '2027-01');
  assert.equal(l.debt, 2000);
});

test('ученик без стоимости: оплата целиком в авансе', () => {
  const l = ledger([], 2000, '2027-01');
  assert.deepEqual([l.debt, l.advance, l.lines.length], [0, 2000, 0]);
});

test('будущая цена не начисляется раньше времени, аванс не зацикливается', () => {
  assert.equal(ledger([fee('2027-03', 2000)], 0, '2027-01').debt, 0);
  assert.equal(ledger([fee('2027-01', 2000), fee('2027-02', 0)], 9000, '2027-01').advance, 7000);
  assert.ok(ledger([fee('2027-01', 1)], 1e8, '2027-01').lines.length <= 600);
});
