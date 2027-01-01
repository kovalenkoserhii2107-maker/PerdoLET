import './flag.js';
import initSqlJs from 'sql.js/dist/sql-asm.js';
import schema from '../migrations/0001_init.sql';
import sampleAct from './sample-act.jpg';
import worker from '../src/index.js';
import { closeSheet, html, openSheet, setTransport, toast } from '../public/lib.js';
import { start } from '../public/app.js';
import { seed } from './seed.js';

// Минимум Buffer, который нужен серверному коду в браузере.
globalThis.Buffer = {
  from(v, enc) {
    const bytes = enc === 'base64' ? Uint8Array.from(atob(v), (c) => c.charCodeAt(0)) : new Uint8Array(v);
    bytes.toString = (to) => (to === 'hex' ? [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('') : btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')));
    return bytes;
  },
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
const env = { DB: d1(db), ANTHROPIC_API_KEY: 'demo' };
let role = 'staff';

setTransport(async (path, init = {}) => {
  await new Promise((ok) => setTimeout(ok, 60));
  const headers = new Headers(init.headers);
  headers.set('cookie', `kassa=${tokens[role]}`);
  const url = new URL(path, 'https://demo.local');
  if (url.pathname === '/api/logout') throw new Error('demo');
  return worker.fetch({ method: init.method ?? 'GET', url: url.href, headers, json: async () => JSON.parse(init.body), arrayBuffer: async () => init.body.arrayBuffer() }, env);
});

globalThis.KASSA_DEMO.samplePhoto = async () => {
  globalThis.KASSA_DEMO.sample = true;
  const bytes = Uint8Array.from(atob(sampleAct.split(',')[1]), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: 'image/jpeg' });
};
window.print = () => toast('В демо печать отключена');
document.addEventListener('click', (e) => {
  if (e.target.closest('#csv')) { e.preventDefault(); toast('В демо выгрузка отключена'); }
  if (e.target.closest('#download')) { e.preventDefault(); toast('В демо сохранение отключено'); }
  if (e.target.closest('#exit')) { e.stopPropagation(); toast('В демо выход отключён'); }
}, true);

const bar = document.createElement('div');
bar.className = 'demo-bar no-print';
bar.innerHTML = '<button type="button" id="tour">Что посмотреть</button><div><button type="button" data-role="staff" aria-pressed="true">Администратор</button><button type="button" data-role="owner" aria-pressed="false">Владелец</button></div>';
const setRole = (next) => {
  role = next;
  for (const x of bar.querySelectorAll('[data-role]')) x.setAttribute('aria-pressed', String(x.dataset.role === next));
};

// Список возможностей: каждая строка открывает нужный экран от нужного человека.
const receipt = db.exec("SELECT MAX(id) FROM operations WHERE kind = 'payment' AND signature IS NOT NULL AND voided_at IS NULL")[0].values[0][0];
const TOUR = [
  ['staff', '#students', 'Кто сколько должен', 'Список долгов и поиск по имени'],
  ['staff', '#s-9', 'Карточка ученика', 'Занятия, оплаты с датами и долг'],
  ['staff', '#lesson-0', 'Отметить занятие', 'Вся группа сразу, одной кнопкой'],
  ['staff', '#pay-9', 'Принять наличные', 'Сумма и подпись пальцем на экране'],
  ['staff', `#act-${receipt}`, 'Чек', 'Можно распечатать или отправить родителям'],
  ['staff', '#photo', 'Фото бумажного акта', 'Имена и суммы читаются со снимка'],
  ['owner', '#cash', 'Касса глазами владельца', 'Сколько наличных, у кого и что проверить'],
];
const tour = () => openSheet('Что посмотреть', html`<p>Это демо: ученики и суммы вымышлены. Нажимайте всё подряд, после перезагрузки страницы данные вернутся.</p>
  <div class="rows">${TOUR.map(([, , title, hint], i) => html`<button class="row" type="button" data-tour="${i}"><span class="row-main"><b>${title}</b><small>${hint}</small></span></button>`)}</div>`, (d) => {
  for (const b of d.querySelectorAll('[data-tour]')) b.onclick = () => {
    const [who, hash] = TOUR[b.dataset.tour];
    closeSheet();
    setRole(who);
    history.replaceState(null, '', hash);
    start();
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
