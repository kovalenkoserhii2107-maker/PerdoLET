import test from 'node:test';
import assert from 'node:assert/strict';
import { ledger } from '../src/ledger.js';

const lessons = (...amounts) => amounts.map((amount, i) => ({ id: i + 1, lesson_date: `2027-01-0${i + 1}`, amount }));
const left = (l) => l.lines.map((x) => x.left);

test('оплата закрывает сначала старые занятия', () => {
  const l = ledger(0, lessons(300, 300, 300), 450, 300);
  assert.deepEqual(left(l), [0, 150, 300]);
  assert.deepEqual([l.debt, l.owed, l.advance, l.ahead], [450, 2, 0, 0]);
});

test('оплата вперёд пересчитывается в занятия', () => {
  const l = ledger(0, lessons(300), 1400, 300);
  assert.deepEqual([l.debt, l.advance, l.ahead], [0, 1100, 3]);
});

test('остаток на начало: долг закрывается первым, аванс идёт на занятия', () => {
  const debt = ledger(500, lessons(300), 600, 300);
  assert.deepEqual([left(debt), debt.debt, debt.owed], [[0, 200], 200, 1]);
  const advance = ledger(-900, lessons(300, 300), 0, 300);
  assert.deepEqual([advance.debt, advance.ahead], [0, 1]);
});

test('ученик без цены и возврат больше оплат', () => {
  assert.deepEqual([ledger(0, [], 500, null).advance, ledger(0, [], 500, null).ahead], [500, 0]);
  assert.equal(ledger(0, lessons(300), -100, 300).debt, 400);
});
