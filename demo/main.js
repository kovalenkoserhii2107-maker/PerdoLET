import './flag.js';
import initSqlJs from 'sql.js/dist/sql-asm.js';
import schema from '../migrations/0001_init.sql';
import sampleAct from './sample-act.jpg';
import worker from '../src/index.js';
import { setTransport, toast } from '../public/lib.js';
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
bar.innerHTML = '<span>Демо<em>, данные вымышлены</em></span><div><button type="button" data-role="staff" aria-pressed="true">Администратор</button><button type="button" data-role="owner" aria-pressed="false">Владелец</button></div>';
bar.onclick = (e) => {
  const b = e.target.closest('[data-role]');
  if (!b) return;
  role = b.dataset.role;
  for (const x of bar.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
  start();
};
document.body.prepend(bar);
start();
