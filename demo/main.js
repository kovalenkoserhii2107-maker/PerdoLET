import './flag.js';
import initSqlJs from 'sql.js/dist/sql-asm.js';
import schema from '../migrations/0001_init.sql';
import sampleAct from './sample-act.jpg';
import worker from '../src/index.js';
import { closeSheet, html, openSheet, setTransport, toast } from '../public/lib.js';
import { start } from '../public/app.js';
import { seed } from './seed.js';
import { chat, connect, GRANNY, listen, say } from './outside.js';

// Минимум Buffer, который нужен серверному коду в браузере.
globalThis.Buffer = {
  from(v, enc) {
    const bytes = enc === 'base64' ? Uint8Array.from(atob(v), (c) => c.charCodeAt(0)) : new Uint8Array(v);
    bytes.toString = (to) => (to === 'hex' ? [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('') : btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')));
    return bytes;
  },
};

// Есть не во всех телефонах, а серверный код на него рассчитывает.
Map.groupBy ??= (list, key) => {
  const out = new Map();
  for (const x of list) { const k = key(x); if (out.has(k)) out.get(k).push(x); else out.set(k, [x]); }
  return out;
};

// Тот же интерфейс, что у базы Cloudflare D1, поверх SQLite в памяти страницы.
function d1(db) {
  const run = (sql, args) => {
    const st = db.prepare(sql);
    st.bind(args);
    const results = [];
    while (st.step()) results.push(st.getAsObject());
    st.free();
    return { results, meta: { changes: db.getRowsModified(), last_row_id: db.exec('SELECT last_insert_rowid()')[0].values[0][0] } };
  };
  const statement = (sql, args = []) => ({
    sql, args,
    bind: (...a) => statement(sql, a),
    all: async () => run(sql, args),
    run: async () => run(sql, args),
    first: async () => run(sql, args).results[0] ?? null,
  });
  return {
    prepare: (sql) => statement(sql),
    async batch(list) {
      db.exec('BEGIN');
      try { const out = list.map((s) => run(s.sql, s.args)); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}

const SQL = await initSqlJs();
const db = new SQL.Database();
db.exec(schema);
const tokens = await seed(db);
const env = { DB: d1(db), ANTHROPIC_API_KEY: 'demo', TELEGRAM_BOT_TOKEN: 'demo', PRIVAT_TOKEN: 'demo', PRIVAT_ACCOUNTS: 'DEMO' };
let role = 'staff';

function request(path, init = {}, who = role) {
  const headers = new Headers(init.headers);
  headers.set('cookie', `kassa=${tokens[who]}`);
  const url = new URL(path, 'https://demo.local');
  return worker.fetch({ method: init.method ?? 'GET', url: url.href, headers, json: async () => JSON.parse(init.body), arrayBuffer: async () => init.body.arrayBuffer() }, env);
}
setTransport(async (path, init) => {
  await new Promise((ok) => setTimeout(ok, 60));
  if (path === '/api/logout') throw new Error('demo');
  return request(path, init);
});

const sampleBytes = () => {
  globalThis.KASSA_DEMO.sample = true;
  return Uint8Array.from(atob(sampleAct.split(',')[1]), (c) => c.charCodeAt(0));
};
globalThis.KASSA_DEMO.samplePhoto = async () => new Blob([sampleBytes()], { type: 'image/jpeg' });
connect(sampleBytes);
const post = (path, data, headers = {}, who) => request(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-kassa': '1', ...headers }, body: JSON.stringify(data) }, who);
await post('/api/bank/sync', { from: new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10) }, {}, 'owner');

// Чат с ботом: фото и нажатия уходят в тот же обработчик, что и сообщения настоящего Telegram.
let update = 0;
async function telegram(data) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`webhook:${env.TELEGRAM_BOT_TOKEN}`));
  await post('/api/telegram', { update_id: ++update, ...data }, { 'x-telegram-bot-api-secret-token': Buffer.from(digest).toString('hex') });
}
let sending = false;
function chatSheet() {
  openSheet('Чат с ботом', html`<p class="muted">Так это видит тот, кто принимает наличные. Нужно только сфотографировать страницу и отправить.</p>
    <div class="chat" id="chat" aria-live="polite"></div><div class="stack" id="chatact"></div>`, (d) => {
    const draw = () => {
      const box = d.querySelector('#chat');
      if (!box) return;
      box.innerHTML = html`<div class="bubble">Здравствуйте, Мария Петровна! Сфотографируйте страницу журнала с оплатами и отправьте сюда.</div>
        ${chat.map((m) => (m.photo ? html`<div class="bubble me"><img src="${sampleAct}" alt="Фото бумажной ведомости"></div>`
          : html`<div class="bubble">${m.text}</div>${(m.buttons ?? []).map((b) => html`<button class="btn" type="button" data-call="${b.callback_data}">${b.text}</button>`)}`))}`;
      d.querySelector('#chatact').innerHTML = html`<button class="btn primary big" type="button" id="send-sheet" ${sending && html`disabled`}>${sending ? 'Бот читает фото' : chat.length ? 'Отправить то же фото ещё раз' : 'Отправить фото ведомости'}</button>
        ${chat.length > 1 && !sending && html`<button class="btn big" type="button" id="see-owner">Что увидит владелец</button>`}`;
      d.querySelector('#send-sheet').onclick = async () => {
        sending = true;
        say({ photo: true });
        await telegram({ message: { message_id: update, from: { id: GRANNY }, chat: { id: GRANNY, type: 'private' }, photo: [{ file_id: 'act', width: 900, height: 1200 }] } });
        sending = false;
        draw();
      };
      if (d.querySelector('#see-owner')) d.querySelector('#see-owner').onclick = () => show('owner', '#inbox');
      for (const b of d.querySelectorAll('[data-call]')) b.onclick = () => { b.disabled = true; telegram({ callback_query: { id: 'demo', from: { id: GRANNY }, data: b.dataset.call } }); };
      if (chat.length) d.querySelector('#chatact').lastElementChild.scrollIntoView({ block: 'end' });
    };
    listen(draw);
    draw();
  });
}
window.print = () => toast('В демо печать отключена');
document.addEventListener('click', (e) => {
  if (e.target.closest('#csv')) { e.preventDefault(); toast('В демо выгрузка отключена'); }
  if (e.target.closest('#download')) { e.preventDefault(); toast('В демо сохранение отключено'); }
  if (e.target.closest('#exit')) { e.stopPropagation(); toast('В демо выход отключён'); }
}, true);

const bar = document.createElement('div');
bar.className = 'demo-bar no-print';
bar.innerHTML = '<button type="button" id="tour">Что посмотреть</button><div><button type="button" data-role="staff" aria-pressed="true">Администратор</button><button type="button" data-role="owner" aria-pressed="false">Владелец</button><button type="button" data-role="teacher" aria-pressed="false">Преподаватель</button></div>';
const setRole = (next) => {
  role = next;
  for (const x of bar.querySelectorAll('[data-role]')) x.setAttribute('aria-pressed', String(x.dataset.role === next));
};

const show = (who, hash) => {
  closeSheet();
  setRole(who);
  history.replaceState(null, '', hash);
  start();
};

// Список возможностей: каждая строка открывает нужный экран от нужного человека.
const receipt = db.exec("SELECT MAX(id) FROM operations WHERE kind = 'payment' AND signature IS NOT NULL AND voided_at IS NULL")[0].values[0][0];
const TOUR = [
  ['staff', '#students', 'Кто сколько должен', 'Список долгов и поиск по имени'],
  ['staff', 'chat', 'Ведомость через Telegram', 'Отправили боту фото журнала, оплаты записались сами'],
  ['owner', '#inbox', 'Платежи из ПриватБанка', 'Понятные записаны, неясные ждут в списке «Разобрать»'],
  ['owner', '#table', 'Оплаты по группам', 'Как в вашей таблице Excel: кто, когда и сколько'],
  ['owner', '#debtors', 'Должники на конец месяца', 'Список с суммами, можно распечатать'],
  ['owner', '#salary', 'Зарплата преподавателей', 'Процент зависит от числа детей в группе'],
  ['teacher', '#lessons', 'Кабинет преподавателя', 'Отмечает, кто был, и не видит денег'],
  ['staff', '#s-9', 'Карточка ученика', 'Занятия, оплаты с датами и долг'],
  ['staff', '#pay-9', 'Принять наличные', 'Сумма и подпись пальцем на экране'],
  ['staff', `#act-${receipt}`, 'Чек', 'Можно распечатать или отправить родителям'],
  ['owner', '#cash', 'Касса глазами владельца', 'Сколько наличных, у кого и что проверить'],
];
const tour = () => openSheet('Что посмотреть', html`<p>Это демо: ученики и суммы вымышлены. Нажимайте всё подряд, после перезагрузки страницы данные вернутся.</p>
  <div class="rows">${TOUR.map(([, , title, hint], i) => html`<button class="row" type="button" data-tour="${i}"><span class="row-main"><b>${title}</b><small>${hint}</small></span></button>`)}</div>`, (d) => {
  for (const b of d.querySelectorAll('[data-tour]')) b.onclick = () => {
    const [who, hash] = TOUR[b.dataset.tour];
    if (hash === 'chat') return chatSheet();
    show(who, hash);
  };
});

bar.onclick = (e) => {
  if (e.target.closest('#tour')) return tour();
  const b = e.target.closest('[data-role]');
  if (!b) return;
  setRole(b.dataset.role);
  start();
};
document.body.prepend(bar);
await start();
tour();
