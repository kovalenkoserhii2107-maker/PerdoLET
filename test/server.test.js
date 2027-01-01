import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as uid } from 'node:crypto';
import { startServer, SETUP_CODE } from './helpers.js';

let server, owner, admin, adminId;
const acts = [];
const message = (content, stop_reason = 'end_turn') => ({ body: { id: 'msg', type: 'message', role: 'assistant', model: 'claude', content, stop_reason, usage: { input_tokens: 1, output_tokens: 1 } } });
const K = 100;
const sign = [[10, 10, 50, 60, 90, 20, 200, 90]];
const state = async (who = admin) => (await who('GET', '/api/state')).data;
const find = async (name) => (await state()).students.find((s) => s.name === name);
const pay = (rows, extra = {}, who = admin) =>
  who('POST', '/api/payments', { rows: rows.map((r) => ({ client_id: uid(), method: 'cash', signature: sign, ...r })), ...extra });
const op = (data, who = admin) => who('POST', '/api/operations', { client_id: uid(), ...data });
const jpeg = (seed) => Uint8Array.from([0xff, 0xd8, 0xff, ...Array.from({ length: 300 }, (_, i) => (i * seed) % 251)]);
const lesson = (student_ids, data = {}) => admin('POST', '/api/lessons', { client_id: uid(), student_ids, ...data });

before(async () => {
  server = await startServer({ claudeReply: (n) => acts[n - 1] });
  owner = server.client();
  assert.equal((await owner('POST', '/api/setup', { setup_code: 'wrong', name: 'X' })).status, 403);
  const setup = await owner('POST', '/api/setup', { setup_code: SETUP_CODE, name: 'Владелец', school: 'Тест' });
  assert.match(setup.data.code, /^[2-9A-Z]{4}(-[2-9A-Z]{4}){2}$/);
  const { data } = await owner('POST', '/api/users', { name: 'Марина' });
  admin = server.client();
  assert.equal((await admin('POST', '/api/login', { code: data.code.toLowerCase().replaceAll('-', ' ') })).status, 200);
  adminId = (await state()).user.id;
});
after(() => server?.stop());

test('без входа и без служебного заголовка данные недоступны', async () => {
  const guest = server.client();
  assert.equal((await guest('GET', '/api/state')).status, 401);
  assert.equal((await guest('POST', '/api/login', { code: 'AAAA-AAAA-AAAA' })).status, 403);
  assert.equal((await admin('POST', '/api/students', { students: [{ name: 'Кто-то' }] }, { 'x-kassa': '' })).status, 403);
  assert.equal((await admin('POST', '/api/users', { name: 'Ещё' })).status, 403);
  assert.equal((await admin('GET', '/api/month?m=2027-01')).status, 403);
});

test('долг ученика: занятия, частичная оплата, аванс, отмена', async () => {
  const { today } = await state();
  await admin('POST', '/api/students', { students: [{ name: 'Иваненко Мария', grp: 'A2', price: 300 * K, opening: 100 * K }] });
  let s = await find('Иваненко Мария');
  assert.deepEqual([s.debt, s.last_payment], [100 * K, null]);
  const day = (n) => new Date(Date.parse(today) - n * 86400_000).toISOString().slice(0, 10);
  for (const n of [3, 2, 1]) assert.equal((await lesson([s.id], { date: day(n) })).status, 201);
  s = await find('Иваненко Мария');
  assert.deepEqual([s.debt, s.owed, s.last_lesson], [1000 * K, 3, day(1)]);

  const first = await pay([{ student_id: s.id, amount: 500 * K }]);
  assert.equal(first.status, 201);
  s = await find('Иваненко Мария');
  assert.deepEqual([s.debt, s.owed, s.last_payment], [500 * K, 2, today]);

  const second = await pay([{ student_id: s.id, amount: 1100 * K, method: 'card' }]);
  s = await find('Иваненко Мария');
  assert.deepEqual([s.debt, s.advance, s.ahead], [0, 600 * K, 2]);
  assert.equal((await state()).cash.balance, 500 * K, 'оплата картой не попадает в наличные');

  assert.equal((await admin('POST', `/api/operations/${second.data.ids[0]}/void`, { reason: 'Ошибка' })).status, 200);
  assert.equal((await find('Иваненко Мария')).debt, 500 * K);
  const card = (await admin('GET', `/api/students/${s.id}`)).data;
  assert.equal(card.operations.length, 2);
  assert.deepEqual(card.account.lines.map((l) => l.left / K), [0, 0, 200, 300]);
});

test('отметка группы: без цены нельзя, повтор не задваивает, второе занятие за день только с подтверждением', async () => {
  await admin('POST', '/api/students', { students: [{ name: 'Безцены Ян', grp: 'A2' }, { name: 'Группов Лев', grp: 'A2', price: 250 * K }] });
  const ids = [(await find('Группов Лев')).id, (await find('Иваненко Мария')).id];
  const noPrice = await lesson([...ids, (await find('Безцены Ян')).id]);
  assert.equal(noPrice.status, 400);
  assert.match(noPrice.data.error, /Безцены Ян/);
  const client_id = uid();
  const both = await Promise.all([lesson(ids, { client_id }), lesson(ids, { client_id })]);
  assert.ok(both.every((r) => r.status < 300), JSON.stringify(both));
  assert.equal((await find('Группов Лев')).debt, 250 * K);
  const again = await lesson(ids);
  assert.deepEqual([again.status, again.data.already.length], [409, 2]);
  assert.equal((await lesson([ids[0]], { allow_duplicates: true })).status, 201);
  assert.equal((await find('Группов Лев')).owed, 2);
  assert.equal((await lesson(ids, { date: '2099-01-01' })).status, 400);
  const { today } = await state();
  assert.equal((await admin('GET', `/api/lessons?from=${today}&to=${today}`)).data.lessons.length, 3);
});

test('убрать занятие или снизить цену можно только с причиной, владелец это видит', async () => {
  const s = await find('Группов Лев');
  const [a, b] = (await admin('GET', `/api/students/${s.id}`)).data.account.lines;
  const change = (id, data) => admin('POST', `/api/lessons/${id}/change`, data);
  assert.equal((await change(a.id, { reason: '' })).status, 400);
  assert.equal((await change(a.id, { reason: 'Не пришёл' })).status, 200);
  assert.equal((await change(a.id, { amount: 1, reason: 'Ещё раз' })).status, 409);
  assert.equal((await change(b.id, { amount: 100 * K, reason: 'Полчаса' })).status, 200);
  assert.deepEqual([(await find('Группов Лев')).debt, (await find('Группов Лев')).owed], [100 * K, 1]);
  const price = (note) => admin('POST', `/api/students/${s.id}/charges`, { kind: 'price', amount: 200 * K, note });
  assert.equal((await price('')).status, 400);
  assert.equal((await price('Скидка')).status, 200);
  assert.equal((await find('Группов Лев')).debt, 100 * K, 'новая цена не меняет прошлые занятия');
  const seen = (await state(owner)).changes.filter((c) => c.student === 'Группов Лев');
  assert.deepEqual(seen.map((c) => [c.previous / K, c.amount && c.amount / K]).sort(), [[250, 100], [250, 200], [250, null]].sort());
  assert.ok(seen.every((c) => c.author === 'Марина'));
  assert.equal((await state()).changes.length, 0);
});

test('ушедшего ученика нельзя отметить, долг остаётся', async () => {
  await admin('POST', '/api/students', { students: [{ name: 'Ушедший Олег', price: 1000 * K, opening: 3000 * K }] });
  const s = await find('Ушедший Олег');
  await admin('PATCH', `/api/students/${s.id}`, { ...s, active: false });
  assert.equal((await lesson([s.id])).status, 409);
  assert.deepEqual([(await find('Ушедший Олег')).active, (await find('Ушедший Олег')).debt], [0, 3000 * K]);
});

test('повтор запроса не задваивает оплату, похожая оплата требует подтверждения', async () => {
  const s = await find('Ушедший Олег');
  const row = { student_id: s.id, amount: 300 * K, client_id: uid() };
  const [a, b] = await Promise.all([pay([row]), pay([row])]);
  const retry = await pay([row]);
  assert.ok(a.status < 300 && b.status < 300);
  const id = a.data.ids[0];
  assert.deepEqual(retry.data.ids, [id]);
  const same = await pay([{ student_id: s.id, amount: 300 * K }]);
  assert.equal(same.status, 409);
  assert.equal(same.data.duplicates[0].id, id);
  assert.equal((await pay([{ student_id: s.id, amount: 300 * K }], { allow_duplicates: true })).status, 201);
});

test('касса: расход, пересчёт, сдача денег владельцу', async () => {
  const start = (await state()).cash.balance;
  assert.equal((await op({ kind: 'expense', amount: start + 1, comment: 'много' })).status, 409);
  assert.equal((await op({ kind: 'expense', amount: 100 * K, comment: 'Бумага' })).status, 201);
  const now = start - 100 * K;

  assert.equal((await op({ kind: 'count', counted: now - 50 * K, expected: now })).status, 400, 'недостача без причины');
  assert.equal((await op({ kind: 'count', counted: now, expected: now + 1, comment: 'x' })).status, 409, 'касса изменилась');
  assert.equal((await op({ kind: 'count', counted: now - 50 * K, expected: now, comment: 'Не было сдачи' })).status, 201);
  const balance = now - 50 * K;
  assert.equal((await state()).cash.balance, balance);

  const ownerId = (await state(owner)).user.id;
  const sent = await Promise.all([1, 2].map(() => op({ kind: 'handover', amount: balance, to_id: ownerId })));
  assert.deepEqual(sent.map((r) => r.status).sort(), [201, 409], 'одни деньги нельзя сдать дважды');
  const id = sent.find((r) => r.status === 201).data.id;
  assert.equal((await state()).cash.balance, balance, 'до подтверждения деньги за администратором');
  assert.equal((await op({ kind: 'expense', amount: 1, comment: 'мелочь' })).status, 409);
  assert.equal((await admin('POST', `/api/operations/${id}/confirm`, {})).status, 409);
  assert.equal((await owner('PATCH', `/api/users/${adminId}`, { active: false })).status, 409);
  assert.equal((await owner('POST', `/api/operations/${id}/confirm`, {})).status, 200);
  assert.equal((await state()).cash.balance, 0);
  assert.equal((await state(owner)).cash.balance, balance);
  assert.equal((await admin('POST', `/api/operations/${id}/void`, { reason: 'хочу назад' })).status, 403);
});

test('возврат не больше оплаты и возвращает долг', async () => {
  await admin('POST', '/api/students', { students: [{ name: 'Возврат Анна', opening: 1000 * K }] });
  const s = await find('Возврат Анна');
  const id = (await pay([{ student_id: s.id, amount: 1000 * K }])).data.ids[0];
  assert.equal((await op({ kind: 'refund', parent_id: id, amount: 1001 * K, comment: 'уходит' })).status, 400);
  assert.equal((await op({ kind: 'refund', parent_id: id, amount: 400 * K, comment: 'уходит' })).status, 201);
  assert.equal((await op({ kind: 'refund', parent_id: id, amount: 700 * K, comment: 'уходит' })).status, 400);
  assert.equal((await find('Возврат Анна')).debt, 400 * K);
  assert.equal((await owner('POST', `/api/operations/${id}/void`, { reason: 'ошибка' })).status, 409);
});

test('фото акта: чтение, сверка, запись пачкой', async () => {
  const s = await find('Возврат Анна');
  const photo = (await admin('POST', '/api/photos', jpeg(7))).data;
  assert.equal(photo.used, 0);
  const reply = { act_date: '2026-12-30', total: 1700.5, rows: [
    { name: 'Возврат Анна', student_id: s.id, amount: 1200.5, signed: true, uncertain: false, note: null },
    { name: 'Новенький Пётр', student_id: 99999, amount: null, signed: false, uncertain: false, note: 'сумма смазана' }] };
  acts.push(message([], 'schema_enforcement_failed'), message([{ type: 'text', text: JSON.stringify(reply) }]));
  const read = await admin('POST', `/api/photos/${photo.id}/recognize`, {});
  assert.equal(read.status, 200, JSON.stringify(read.data));
  assert.deepEqual(read.data.rows.map((r) => [r.student_id, r.amount, r.uncertain]), [[s.id, 120050, false], [null, null, true]]);
  const sent = server.requests.at(-1);
  assert.equal(sent.messages[0].content[0].source.media_type, 'image/jpeg');
  assert.match(sent.messages[0].content[1].text, /Возврат Анна/);

  const rows = [{ student_id: s.id, amount: 120050, signature: null, paper_signed: true }, { new_name: 'Новенький Пётр', amount: 500 * K, signature: null }];
  assert.equal((await pay([rows[0], { ...rows[1], amount: 0 }], { photo_id: photo.id })).status, 400);
  const saved = await pay(rows, { photo_id: photo.id });
  assert.equal(saved.data.ids.length, 2);
  assert.equal((await find('Новенький Пётр')).advance, 500 * K);
  assert.equal((await admin('POST', '/api/photos', jpeg(7))).data.used, 2);
  assert.equal(Buffer.from((await admin('GET', `/api/photos/${photo.id}`)).data).length, 303);
  assert.equal((await admin('POST', '/api/photos', Uint8Array.from({ length: 200 }, () => 1))).status, 400);

  acts.push(message([], 'refusal'));
  assert.equal((await admin('POST', `/api/photos/${photo.id}/recognize`, {})).status, 502);
});

test('выгрузка защищена от формул, номера актов идут подряд', async () => {
  await admin('POST', '/api/students', { students: [{ name: '=HYPERLINK(1)' }] });
  const s = await find('=HYPERLINK(1)');
  await pay([{ student_id: s.id, amount: 1 * K }]);
  const { today } = await state();
  const csv = new TextDecoder().decode((await owner('GET', `/api/export.csv?from=2026-01-01&to=${today}`)).data);
  assert.match(csv, /"'=HYPERLINK\(1\)"/);
  const ids = (await owner('GET', `/api/operations?from=2026-01-01&to=${today}`)).data.operations.map((o) => o.id).sort((a, b) => a - b);
  assert.deepEqual(ids, ids.map((_, i) => i + 1));
});

test('новый код закрывает старые входы, потерянный код владельца восстанавливается', async () => {
  const { code } = (await owner('POST', `/api/users/${adminId}/code`, {})).data;
  assert.equal((await admin('GET', '/api/state')).status, 401);
  assert.equal((await admin('POST', '/api/login', { code })).status, 200);
  const other = server.client();
  assert.equal((await other('POST', '/api/setup', { setup_code: SETUP_CODE })).status, 200);
  assert.equal((await state(other)).user.role, 'owner');
  assert.equal((await owner('GET', '/api/state')).status, 401);
});
