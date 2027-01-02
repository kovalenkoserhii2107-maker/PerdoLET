import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { sendDebtors } from '../src/reports.js';

// Минимальный интерфейс D1 поверх SQLite: день месяца здесь можно задать любой.
function d1(db) {
  const make = (sql, args = []) => {
    const run = () => {
      const st = db.prepare(sql);
      if (/^\s*(SELECT|WITH)/i.test(sql)) return { results: st.all(...args), meta: {} };
      return { results: [], meta: { changes: Number(st.run(...args).changes) } };
    };
    return { bind: (...a) => make(sql, a), all: async () => run(), run: async () => run(), first: async () => run().results[0] ?? null, sync: run };
  };
  return { prepare: (sql) => make(sql), batch: async (list) => list.map((s) => s.sync()) };
}

test('29-го числа список должников приходит в Telegram один раз', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  db.exec(`INSERT INTO users (id, name, role, code_hash, created_at, telegram_id) VALUES (1, 'В', 'owner', 'a', '', 11), (2, 'А', 'staff', 'b', '', 22), (3, 'П', 'teacher', 'c', '', 33), (4, 'Б', 'staff', 'd', '', NULL);
    INSERT INTO students (id, name, name_key, created_at) VALUES (1, 'Бойко Андрей', 'б', ''), (2, 'Ткач Иван', 'т', '');
    INSERT INTO charges (student_id, kind, amount, created_by, created_at) VALUES (1, 'price', 30000, 1, ''), (2, 'price', 30000, 1, '');
    INSERT INTO lessons (client_id, student_id, lesson_date, amount, created_by, created_at) VALUES ('1', 1, '2027-01-05', 30000, 1, ''), ('2', 2, '2027-01-05', 30000, 1, '');
    INSERT INTO operations (client_id, kind, method, amount, holder_id, student_id, op_date, created_at) VALUES ('c', 'payment', 'cash', 30000, 1, 2, '2027-01-05', '');`);
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); return Response.json({ ok: true, result: true }); };
  const at = (today, hourUtc = 9) => {
    const settings = { tz: 'Europe/Kyiv', currency: '₴', ...Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value])) };
    return sendDebtors({ db: d1(db), env: { TELEGRAM_BOT_TOKEN: 'x' }, settings, today }, new Date(`${today}T${String(hourUtc).padStart(2, '0')}:00:00Z`));
  };
  try {
    await at('2027-01-28');
    await at('2027-01-29', 5);
    assert.equal(sent.length, 0, 'до 29-го и до 10 утра молчит');
    await at('2027-01-29');
    assert.deepEqual(sent.map((m) => m.chat_id), [11, 22], 'преподавателю суммы не отправляются');
    assert.match(sent[0].text, /январь\. Не оплатили 1 ученик, всего 300/);
    assert.match(sent[0].text, /Бойко Андрей: 300/);
    assert.ok(!sent[0].text.includes('Ткач'));
    await at('2027-01-30');
    assert.equal(sent.length, 2, 'второй раз за месяц не приходит');
    await at('2027-02-28');
    assert.equal(sent.length, 4, 'в феврале 28-го');
  } finally { globalThis.fetch = real; }
});
