import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID as uid } from 'node:crypto';
import { startServer, SETUP_CODE } from './helpers.js';

const K = 100;
const shift = (d, n) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);
const jpeg = (seed) => Buffer.from([0xff, 0xd8, 0xff, ...Array.from({ length: 300 }, (_, i) => (i * seed) % 251)]);
const secret = createHash('sha256').update('webhook:bot-token').digest('hex');
const GRANNY = 501, BOSS = 502;
let server, owner, today, ids, grannyId;
const sent = [];
const hooks = [];
let pages = [];
let bankDown = false;
const bankCalls = [];
let sheets = [];
let update = 1000;

function outside(req, raw) {
  if (req.url.startsWith('/tg/file/')) return { bytes: jpeg(Number(/(\d+)\.jpg/.exec(req.url)[1])) };
  if (req.url.startsWith('/tg/')) {
    const method = req.url.split('/').at(-1);
    const data = JSON.parse(raw);
    if (method === 'sendMessage') sent.push(data);
    if (method === 'setWebhook') hooks.push(data);
    return { body: { ok: true, result: method === 'getMe' ? { username: 'school_bot' } : method === 'getFile' ? { file_path: `photos/${data.file_id}.jpg` } : true } };
  }
  if (req.url.startsWith('/bank/')) {
    const q = new URL(req.url, 'http://x').searchParams;
    bankCalls.push({ token: req.headers.token, ...Object.fromEntries(q) });
    if (bankDown) return { status: 503, body: {} };
    const n = Number(q.get('followId') ?? 0);
    return { body: { status: 'SUCCESS', type: 'transactions', exist_next_page: n + 1 < pages.length, next_page_id: String(n + 1), transactions: pages[n] ?? [] } };
  }
  return null;
}
const claudeReply = () => {
  const rows = sheets.shift();
  if (!rows) return { status: 500, body: {} };
  return { body: { id: 'm', type: 'message', role: 'assistant', model: 'claude', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(rows) }] } };
};
const row = (name, amount, extra = {}) => ({ date: today, name, student_id: ids[name] ?? null, amount, signed: true, uncertain: false, note: null, ...extra });
const sheet = (rows, extra = {}) => ({ act_date: today, total: null, rows, ...extra });
const tell = (data, headers = { 'x-telegram-bot-api-secret-token': secret }, id = ++update) => server.client()('POST', '/api/telegram', { update_id: id, ...data }, headers);
const from = (id, data) => ({ message: { message_id: 1, from: { id }, chat: { id, type: 'private' }, ...data } });
const photo = (n, who = GRANNY) => from(who, { photo: [{ file_id: '1', width: 90, height: 90 }, { file_id: String(n), width: 900, height: 1200, file_size: 303 }] });
const last = (chat = GRANNY) => sent.filter((m) => m.chat_id === chat).at(-1)?.text;
const state = async (who = owner) => (await who('GET', '/api/state')).data;
const find = async (name) => (await state()).students.find((s) => s.name === name);
const inbox = async () => (await owner('GET', '/api/incoming')).data;
const tx = (ref, sum, purpose, payer = '', extra = {}) => ({ TRANTYPE: 'C', PR_PR: 'r', FL_REAL: 'r', CCY: 'UAH', DAT_OD: today.split('-').reverse().join('.'), SUM: sum, REF: ref, REFN: '1', OSND: purpose, AUT_CNTR_NAM: payer, ...extra });
const cron = () => fetch(`${server.base}/cdn-cgi/handler/scheduled`).then((r) => r.text());

before(async () => {
  server = await startServer({ claudeReply, outside });
  owner = server.client();
  await owner('POST', '/api/setup', { setup_code: SETUP_CODE, name: 'Ирина', school: 'Тест' });
  await owner('POST', '/api/users', { name: 'Мария Петровна' });
  ({ today } = await state());
  const names = ['Мельник Артём', 'Бойко Андрей', 'Бойко София', 'Кравец Денис', 'Лысенко Вера'];
  await owner('POST', '/api/students', { students: names.map((name) => ({ name, grp: 'A1', price: 300 * K, opening: 1000 * K })) });
  ids = Object.fromEntries((await state()).students.map((s) => [s.name, s.id]));
  grannyId = (await state()).users.find((u) => u.name === 'Мария Петровна').id;
});
after(() => server?.stop());

test('бот подключается по одноразовой ссылке, чужие ничего не могут', async () => {
  assert.equal((await owner('POST', '/api/bot', {})).data.bot, 'school_bot');
  assert.equal(hooks[0].secret_token, secret);
  assert.match(hooks[0].url, /\/api\/telegram$/);
  assert.equal((await tell(photo(3), {})).status, 404, 'без секрета Telegram');
  await tell(photo(3));
  assert.match(last(), /попросите у владельца ссылку/);
  const { url } = (await owner('POST', `/api/users/${grannyId}/telegram`, {})).data;
  const token = new URL(url).searchParams.get('start');
  await tell(from(GRANNY, { text: `/start ${token}` }));
  assert.match(last(), /Здравствуйте, Мария Петровна/);
  await tell(from(777, { text: `/start ${token}` }));
  assert.match(last(777), /уже не работает/);
  const mine = (await owner('POST', '/api/users/1/telegram', {})).data.url;
  await tell(from(BOSS, { text: `/start ${new URL(mine).searchParams.get('start')}` }));
  await tell(from(GRANNY, { text: 'добрый день' }));
  assert.match(last(), /Пришлите фотографию/);
});

test('фото ведомости: понятное записано, сомнительное ждёт, повтор не задваивает', async () => {
  sheets = [sheet([row('Мельник Артём', 1000), row('Бойко Андрей', 600), row('Кравец Денис', 1600, { uncertain: true, note: 'Цифра 6 или 0' }), row('Петренко Олег', 500), row('Лысенко Вера', null)], { total: 9999 })];
  const id = ++update;
  await tell(photo(5), undefined, id);
  assert.match(last(), /Записал 2 оплаты, всего 1\s600/);
  assert.match(last(), /Кравец Денис, 1\s600\s₴\. Цифра 6 или 0/);
  assert.match(last(BOSS), /3 строки требуют проверки/);
  assert.equal((await find('Мельник Артём')).debt, 0);
  assert.equal((await find('Кравец Денис')).debt, 1000 * K);
  const users = (await state()).users;
  assert.equal(users.find((u) => u.id === grannyId).balance, 1600 * K, 'деньги числятся за тем, кто прислал фото');
  const count = sent.length;
  await tell(photo(5), undefined, id);
  assert.equal(sent.length, count, 'Telegram повторил то же сообщение');

  // На следующий день сфотографировали ту же страницу с новой строкой.
  sheets = [sheet([row('Мельник Артём', 1000), row('Бойко Андрей', 600), row('Кравец Денис', 1600, { uncertain: true }), row('Бойко София', 400)])];
  await tell(photo(7));
  assert.match(last(), /Записал 1 оплату, всего 400/);
  assert.match(last(), /раньше: 3/);
  assert.equal((await inbox()).open.length, 3);
  await tell(photo(7));
  assert.match(last(), /уже записаны/);
});

test('одна страница двумя снимками сразу записывается один раз', async () => {
  const s = sheet([row('Лысенко Вера', 250)]);
  sheets = [s, s];
  await Promise.all([tell(photo(11)), tell(photo(13))]);
  assert.equal((await find('Лысенко Вера')).debt, 750 * K);
});

test('без даты и с прошлыми датами программа спрашивает, а не записывает', async () => {
  const before = (await inbox()).open.length;
  sheets = [sheet([row('Лысенко Вера', 250, { date: null }), row('Мельник Артём', 300, { date: shift(today, -40) }), row('Бойко Андрей', 90000)], { act_date: null })];
  await tell(photo(17));
  assert.match(last(), /Не записал/);
  const open = (await inbox()).open;
  assert.equal(open.length, before + 3);
  assert.ok(open.some((r) => /Дата не видна/.test(r.reason)) && open.some((r) => /Старая дата/.test(r.reason)) && open.some((r) => /большая сумма/.test(r.reason)));
});

test('«Разобрать»: записать, закрыть, вернуть; жалоба доходит до владельца', async () => {
  const { open } = await inbox();
  const kravets = open.find((r) => r.payer === 'Кравец Денис');
  const body = { student_id: ids['Кравец Денис'], amount: 1000 * K, client_id: uid() };
  const a = await owner('POST', `/api/incoming/${kravets.id}/assign`, body);
  assert.equal(a.status, 201, JSON.stringify(a.data));
  assert.equal((await owner('POST', `/api/incoming/${kravets.id}/assign`, body)).data.id, a.data.id, 'повтор запроса');
  assert.equal((await owner('POST', `/api/incoming/${kravets.id}/assign`, { ...body, client_id: uid() })).status, 409);
  const op = (await owner('GET', `/api/operations/${a.data.id}`)).data.operation;
  assert.deepEqual([op.holder_id, op.method, op.paper_signed, Boolean(op.photo_id)], [grannyId, 'cash', 1, true]);
  await owner('POST', `/api/operations/${a.data.id}/void`, { reason: 'не тот ученик' });
  assert.ok((await inbox()).open.some((r) => r.id === kravets.id), 'отменённая запись снова ждёт разбора');
  assert.equal((await owner('POST', `/api/incoming/${kravets.id}/close`, { reason: 'x' })).status, 400);
  assert.equal((await owner('POST', `/api/incoming/${kravets.id}/close`, { reason: 'уже учтено' })).status, 200);
  assert.ok(!(await inbox()).open.some((r) => r.id === kravets.id));
  assert.equal((await owner('POST', `/api/incoming/${kravets.id}/reopen`, {})).status, 200);

  await tell({ callback_query: { id: 'q', from: { id: GRANNY }, data: 'bad:1002' } });
  const flagged = (await inbox()).sheets;
  assert.equal(flagged.length, 0, 'чужой номер ведомости ничего не меняет');
  const real = Number(sent.find((m) => m.reply_markup)?.reply_markup.inline_keyboard[0][0].callback_data.slice(4));
  await tell({ callback_query: { id: 'q', from: { id: GRANNY }, data: `bad:${real}` } });
  assert.match(last(BOSS), /сообщили об ошибке/);
  assert.equal((await inbox()).sheets[0].id, real);
  assert.equal((await owner('POST', `/api/sheets/${real}/check`, {})).status, 200);
});

test('сбой чтения: фото не теряется, после трёх попыток видно владельцу', async () => {
  sheets = [];
  await tell(photo(19));
  assert.match(last(), /попробую ещё раз/);
  assert.equal((await inbox()).sheets.length, 0);
});

test('владелец забирает наличные, бабушка получает сообщение', async () => {
  const take = (amount) => owner('POST', '/api/operations', { client_id: uid(), kind: 'collect', from_id: grannyId, amount });
  const { balance } = (await state()).users.find((u) => u.id === grannyId);
  assert.equal((await take(balance + 1)).status, 409);
  assert.equal((await take(balance - 100 * K)).status, 201);
  assert.equal((await state()).cash.balance, balance - 100 * K);
  assert.match(last(), /осталось 100/);
});

test('банк: платежи находят учеников сами, повторная загрузка ничего не меняет', async () => {
  const paid = async (n) => { const s = await find(n); return s.debt - s.advance; };
  const before = await paid('Кравец Денис');
  const boyko = [await paid('Бойко Андрей'), await paid('Бойко София')];
  pages = [
    [tx('A1', '700.00', 'Оплата за Кравця Дениса', 'Кравець Ольга Петрівна'), tx('A2', '1000', 'за навчання', 'Бойко Ігор Іванович')],
    [tx('A3', '55.50', 'Повернення коштів', 'ТОВ Папір'), tx('A4', '10', 'x', '', { TRANTYPE: 'D' }), tx('A5', '900', 'Бойко Андрій', '', { PR_PR: 'p' })],
  ];
  const first = await owner('POST', '/api/bank/sync', {});
  assert.deepEqual(first.data, { added: 1, review: 2 });
  assert.deepEqual(bankCalls[0], { token: 'bank-token', acc: 'UA1', startDate: today.split('-').reverse().join('-'), endDate: today.split('-').reverse().join('-'), limit: '100' });
  assert.equal(bankCalls[1].followId, '1');
  assert.equal(before - (await paid('Кравец Денис')), 700 * K);
  assert.deepEqual((await owner('POST', '/api/bank/sync', {})).data, { added: 0, review: 0 });

  // Один платёж за двоих детей.
  const both = (await inbox()).open.find((r) => r.source === 'bank' && r.amount === 1000 * K);
  const assign = (name, amount) => owner('POST', `/api/incoming/${both.id}/assign`, { client_id: uid(), student_id: ids[name], amount });
  assert.equal((await assign('Бойко Андрей', 600 * K)).status, 201);
  assert.equal((await inbox()).open.find((r) => r.id === both.id).left, 400 * K);
  assert.equal((await assign('Бойко София', 500 * K)).status, 409, 'больше, чем пришло, записать нельзя');
  assert.equal((await assign('Бойко София', 400 * K)).status, 201);
  assert.deepEqual([boyko[0] - (await paid('Бойко Андрей')), boyko[1] - (await paid('Бойко София'))], [600 * K, 400 * K]);

  // В следующий раз мама Дениса не напишет, за кого платит.
  pages = [[tx('B1', '300', 'за англійську', 'КРАВЕЦЬ ОЛЬГА ПЕТРІВНА'), tx('B2', '300', 'за англійську', 'Бойко Ігор Іванович'), tx('A5', '900', 'Бойко Андрій')]];
  const mine = (await state()).cash.balance;
  const text = await cron();
  assert.equal(before - (await paid('Кравец Денис')), 1000 * K, `расписание: ${text}`);
  assert.equal((await state()).cash.balance, mine, 'деньги на счёте не попадают в наличные');
  assert.ok((await inbox()).open.some((r) => /за нескольких/.test(r.reason)));
  bankDown = true;
  assert.equal((await owner('POST', '/api/bank/sync', {})).status, 502);
  assert.match((await state()).settings.bank_error, /не отда/);
});

test('преподаватель отмечает занятия и не видит денег; зарплата считается по шкале', async () => {
  const { code } = (await owner('POST', '/api/users', { name: 'Ольга', role: 'teacher' })).data;
  const teacher = server.client();
  await teacher('POST', '/api/login', { code });
  const me = (await state(teacher)).user.id;
  assert.equal((await owner('POST', `/api/teachers/${me}`, { groups: ['A1'], rates: [{ from: 2, percent: 30 }] })).status, 400);
  assert.equal((await owner('POST', `/api/teachers/${me}`, { groups: ['A1'], rates: [{ from: 1, percent: 30 }, { from: 3, percent: 40 }] })).status, 200);
  const s = await state(teacher);
  assert.ok(!JSON.stringify(s).match(/debt|balance|phone|advance/), JSON.stringify(s).slice(0, 300));
  for (const path of ['/api/operations', '/api/incoming', `/api/students/${ids['Бойко София']}`, '/api/debtors?m=2027-01', '/api/salary?m=2027-01', '/api/photos/1', '/api/export.csv']) assert.equal((await teacher('GET', path)).status, 403, path);
  assert.equal((await teacher('POST', '/api/payments', { rows: [] })).status, 403);

  const mark = (who, names) => who('POST', '/api/lessons', { client_id: uid(), student_ids: names.map((n) => ids[n]), allow_duplicates: true });
  assert.equal((await mark(teacher, ['Бойко Андрей', 'Бойко София'])).status, 201);
  const m = today.slice(0, 7);
  const pay = async () => (await owner('GET', `/api/salary?m=${m}`)).data;
  assert.equal((await pay()).teachers[0].salary, 180 * K, '2 ученика: 30% от 600');
  await mark(owner, ['Кравец Денис']);
  assert.equal((await pay()).teachers[0].salary, 360 * K, '3 ученика: 40% от 900');

  const { lessons } = (await teacher('GET', `/api/lessons?from=${today}&to=${today}`)).data;
  assert.ok(lessons.every((l) => !('amount' in l)));
  const own = lessons.find((l) => l.created_by === me), alien = lessons.find((l) => l.created_by !== me);
  assert.equal((await teacher('POST', `/api/lessons/${alien.id}/change`, { reason: 'ошибка' })).status, 403);
  assert.equal((await teacher('POST', `/api/lessons/${own.id}/change`, { reason: 'ошибка', amount: 0 })).status, 403);
  assert.equal((await teacher('POST', `/api/lessons/${own.id}/change`, { reason: 'ошибка' })).status, 200);
  assert.equal((await pay()).teachers[0].salary, 180 * K);
  const debtors = (await owner('GET', `/api/debtors?m=${m}`)).data.debtors;
  assert.ok(debtors.length && debtors.every((d) => d.debt > 0));
});

test('группы из файла: повтор не задваивает, цена ставится группе, можно отметить гостя', async () => {
  const groups = [{ grp: 'Лис, W1', teacher: 'Лисовская Б. Б.', price: null, students: [{ name: 'Перец Ян', phone: '050' }, { name: 'Гай Юля' }] }, { grp: 'Лис, W2', teacher: 'Лисовская Б. Б.', price: 400 * K, students: [{ name: 'Сыч Ян' }, { name: 'Бойко София' }] }];
  assert.deepEqual((await owner('POST', '/api/school', { groups })).data, { teachers: 1, students: 3, skipped: 1 });
  assert.deepEqual((await owner('POST', '/api/school', { groups })).data, { teachers: 0, students: 0, skipped: 4 });
  assert.equal((await find('Сыч Ян')).price, 400 * K);
  assert.equal((await owner('POST', '/api/groups/price', { grp: 'Лис, W1', amount: 250 * K })).data.changed, 2);
  assert.equal((await owner('POST', '/api/groups/price', { grp: 'Лис, W1', amount: 1 })).data.changed, 0, 'уже указанные цены не меняются');
  const guest = await find('Сыч Ян');
  assert.equal((await owner('POST', '/api/lessons', { client_id: uid(), student_ids: [guest.id], grp: 'Лис, W1' })).status, 201);
  const { lessons } = (await owner('GET', `/api/lessons?from=${today}&to=${today}`)).data;
  const held = lessons.find((l) => l.student_id === guest.id);
  assert.deepEqual([held.grp, held.teacher, held.amount], ['Лис, W1', 'Лисовская Б. Б.', 400 * K]);
});

test('страница журнала: фамилия и преподаватель, память о выборе человека, старые даты по разрешению', async () => {
  const line = (name, teacher, amount, date = today) => ({ date, name, teacher, student_id: null, amount, signed: true, uncertain: false, note: null });
  sheets = [sheet([line('Перець', 'Лис.', 1000), line('Гой', 'Лис.', 900), line('Сыч', 'Мар.', 800)])];
  await tell(photo(23));
  assert.match(last(), /Записал 1 оплату/);
  const open = (await inbox()).open;
  const guy = open.find((r) => r.payer === 'Гой');
  assert.match(guy.reason, /Похоже на: Гай Юля/);
  assert.match(open.find((r) => r.payer === 'Сыч').reason, /«Мар\.» нет в списке/);
  assert.equal((await owner('POST', `/api/incoming/${guy.id}/assign`, { client_id: uid(), student_id: guy.hint_id, amount: guy.amount })).status, 201);
  const old = shift(today, -60);
  sheets = [sheet([line('Гой', 'Лисов.', 900, shift(today, -3)), line('Перець', 'Лис.', 1000, old)])];
  await tell(photo(29));
  assert.match(last(), /Гай Юля: 900/);
  assert.match(last(), /Перець, 1\s000\s₴\. Старая дата/);
  const { settings } = await state();
  assert.equal((await owner('PATCH', '/api/settings', { ...settings, paper_from: shift(today, -90) })).status, 200);
  sheets = [sheet([line('Перець', 'Лис.', 1100, old)])];
  await tell(photo(31));
  assert.match(last(), /Перец Ян: 1\s100/);
  const { payments } = (await owner('GET', `/api/table?m=${old.slice(0, 7)}`)).data;
  assert.ok(payments.some((p) => p.amount === 1100 * K && p.op_date === old));
});
