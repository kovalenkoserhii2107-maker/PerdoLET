import { $, api, html, icon, onSubmit, setCurrency, toast, today } from './lib.js';
import { studentsScreen, payScreen, actScreen } from './students.js';
import { cashScreen, printScreen, blankScreen, moreScreen } from './cash.js';
import { photoScreen } from './photo.js';
import { inboxScreen } from './inbox.js';
import { debtorsScreen, salaryScreen, tableScreen } from './reports.js';
import { lessonScreen, lessonsScreen } from './lessons.js';

export const app = { state: null };
const root = $('#app');

export async function refresh() {
  app.state = await api('GET', '/api/state');
  today.date = app.state.today;
  setCurrency(app.state.settings.currency);
  document.title = app.state.settings.school;
  return app.state;
}
export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
export const student = (id) => app.state.students.find((s) => s.id === Number(id));

const ROUTES = [
  [/^#students$/, studentsScreen, 'students'],
  [/^#s-(\d+)$/, studentsScreen, 'students'],
  [/^#pay(?:-(\d+))?$/, payScreen, 'pay'],
  [/^#act-(\d+)$/, actScreen, 'act'],
  [/^#photo$/, photoScreen, 'pay'],
  [/^#lessons$/, lessonsScreen, 'lessons'],
  [/^#lesson-(\d+)$/, lessonScreen, 'lesson'],
  [/^#cash$/, cashScreen, 'cash'],
  [/^#inbox$/, inboxScreen, 'inbox'],
  [/^#debtors(?:-(\d{4}-\d\d))?$/, debtorsScreen, 'report'],
  [/^#table(?:-(\d{4}-\d\d))?$/, tableScreen, 'report'],
  [/^#salary(?:-(\d{4}-\d\d))?$/, salaryScreen, 'report'],
  [/^#more$/, moreScreen, 'more'],
  [/^#print-(\d{4}-\d\d-\d\d)-(\d{4}-\d\d-\d\d)$/, printScreen, 'print'],
  [/^#blank$/, blankScreen, 'print'],
];

function shell(place) {
  // Преподаватель только отмечает занятия, разделы с деньгами ему не показываем.
  if (app.state.user.role === 'teacher') return html`<main id="main" class="place-${place} solo" tabindex="-1"></main>`;
  const at = (p) => (place === p ? html`aria-current="page"` : '');
  return html`
    <nav class="nav" aria-label="Разделы">
      <a class="nav-link" href="#students" ${at('students')}>${icon('people')}<span>Ученики</span></a>
      <a class="nav-link" href="#lessons" ${at('lessons')}>${icon('lesson')}<span>Занятия</span></a>
      <a class="nav-link" href="#cash" ${at('cash')}>${icon('cash')}<span>Касса</span></a>
      <a class="nav-pay" href="#pay" ${at('pay')}>${icon('plus')}<span><span class="wide-only">Принять оплату</span><span class="narrow-only">Оплата</span></span></a>
    </nav>
    <main id="main" class="place-${place}" tabindex="-1"></main>`;
}

let turn = 0;
let shown = null;
export async function render() {
  const mine = ++turn;
  $('#sheet').close();
  try {
    await refresh();
  } catch (e) {
    if (e.status === 401) return loginScreen();
    root.innerHTML = html`<main class="narrow"><h1>Не удалось открыть</h1><p>${e.message}</p><button class="btn primary" type="button" id="again">Повторить</button></main>`;
    $('#again').onclick = render;
    return;
  }
  if (mine !== turn) return;
  const hash = location.hash;
  const teacher = app.state.user.role === 'teacher';
  const routes = teacher ? ROUTES.filter(([, , p]) => ['lessons', 'lesson', 'more'].includes(p)) : ROUTES;
  const [pattern, screen, place] = routes.find(([p]) => p.test(hash)) ?? routes[0];
  root.innerHTML = shell(place);
  const main = $('#main');
  const params = (hash.match(pattern) ?? []).slice(1);
  try {
    await screen(main, ...params);
  } catch (e) {
    if (mine !== turn) return;
    console.error(e);
    main.innerHTML = html`<div class="narrow"><h1>Не удалось открыть</h1><p>${e.message}</p><p><a class="btn" href="#students">На главную</a></p></div>`;
  }
  if (shown !== hash) { if (shown !== null) scrollTo(0, 0); shown = hash; }
}

async function loginScreen() {
  const status = await api('GET', '/api/status').catch(() => ({ ready: true, school: '' }));
  const first = !status.ready;
  const setupForm = (recover) => html`
    <form class="form">
      <label>Код первого запуска<input name="setup_code" required autocomplete="off"></label>
      ${!recover && html`<label>Название школы<input name="school" required maxlength="80"></label>
      <label>Ваше имя<input name="name" required maxlength="80" autocomplete="name"></label>`}
      <p class="error" role="alert"></p>
      <button class="btn primary big">${recover ? 'Получить новый код' : 'Создать учёт'}</button>
    </form>`;
  const wireSetup = () => onSubmit($('form', root), async (data) => {
    const { code } = await api('POST', '/api/setup', data);
    root.innerHTML = html`<main class="narrow login"><h1>Ваш код входа</h1><p class="code">${code}</p>
      <p>Запишите его. Он понадобится, чтобы войти с другого телефона или компьютера. Никому его не давайте: для сотрудников есть отдельные коды.</p>
      <button class="btn primary big" type="button">Я записал код</button></main>`;
    $('button', root).onclick = () => go('#students');
  });
  if (first) {
    root.innerHTML = html`<main class="narrow login"><h1>Учёт оплат школы</h1><p>Создайте учёт. Вы будете владельцем и сможете добавить администратора.</p>${setupForm(false)}</main>`;
    return wireSetup();
  }
  root.innerHTML = html`<main class="narrow login"><h1>${status.school || 'Вход'}</h1>
    <form class="form">
      <label>Ваш код входа<input class="code-input" name="code" required autocomplete="current-password" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX"></label>
      <p class="error" role="alert"></p>
      <button class="btn primary big">Войти</button>
    </form>
    <p class="muted">Нет кода? Его выдаёт владелец школы. <button class="link" type="button" id="lost">Я владелец и потерял код</button></p></main>`;
  onSubmit($('form', root), async (data) => { await api('POST', '/api/login', data); render(); });
  $('#lost').onclick = () => {
    root.innerHTML = html`<main class="narrow login"><h1>Новый код владельца</h1><p>Введите код первого запуска, который задали при установке. Старый код перестанет работать.</p>${setupForm(true)}</main>`;
    wireSetup();
  };
}

export async function logout() {
  await api('POST', '/api/logout').catch((e) => toast(e.message));
  render();
}

addEventListener('hashchange', render);
// Вернулись в приложение на следующий день: обновить дату и долги, если ничего не вводится.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && app.state && /^$|^#(students|s-\d+|cash|lessons|inbox)$/.test(location.hash) && !$('#sheet').open) render();
});
export const start = render;
if (!globalThis.KASSA_DEMO) render();
