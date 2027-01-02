import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

test('книгу операций, занятия, цены и фото нельзя изменить даже запросом в базу', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  db.exec(`INSERT INTO users (id, name, role, code_hash, created_at) VALUES (1, 'А', 'owner', 'x', '');
    INSERT INTO students (id, name, name_key, created_at) VALUES (1, 'У', 'у', '');
    INSERT INTO charges (student_id, kind, amount, created_by, created_at) VALUES (1, 'price', 100, 1, '');
    INSERT INTO lessons (client_id, student_id, lesson_date, amount, created_by, created_at) VALUES ('l', 1, '2027-01-01', 100, 1, '');
    INSERT INTO photos VALUES (1, 'h', 'd', 1, '');
    INSERT INTO incoming (external_id, source, amount, op_date, user_id, created_at) VALUES ('b', 'bank', 100, '2027-01-01', 1, '');
    INSERT INTO operations (client_id, kind, method, amount, holder_id, student_id, op_date, created_at) VALUES ('c', 'payment', 'cash', 100, 1, 1, '2027-01-01', '');`);
  for (const sql of ['DELETE FROM operations', 'UPDATE operations SET amount = 1', "UPDATE operations SET op_date = '2026-01-01'", "UPDATE operations SET method = 'card'",
    'DELETE FROM charges', 'UPDATE charges SET amount = 0', 'DELETE FROM lessons', 'UPDATE lessons SET amount = 0', 'DELETE FROM incoming', 'UPDATE incoming SET amount = 1', 'UPDATE operations SET incoming_id = 1', 'DELETE FROM photos', "UPDATE photos SET data = ''"]) {
    assert.throws(() => db.exec(sql), /append-only/, sql);
  }
  db.exec("UPDATE operations SET voided_at = 'now', voided_by = 1, void_reason = 'ошибка'");
  assert.throws(() => db.exec('UPDATE operations SET voided_at = NULL'), /append-only/, 'отмену нельзя снять');
});
