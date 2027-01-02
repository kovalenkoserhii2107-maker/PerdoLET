import { $, $$, api, capital, closeSheet, dateName, html, icon, money, onSubmit, openSheet, plural, shiftDate, toast, today, uid } from './lib.js';
import { app, go, render } from './app.js';
import { balanceText, moneyInput, picker, readMoney } from './students.js';

// Группа видна, даже если все её ученики числятся в другой.
const groups = () => [...new Map([...app.state.groups.map((g) => [g.grp, []]), ...Map.groupBy(app.state.students.filter((s) => s.active), (s) => s.grp)])]
  .map(([name, students]) => ({ name, students })).sort((a, b) => (!a.name - !b.name) || a.name.localeCompare(b.name, 'ru'));
const teaching = () => app.state.user.role === 'teacher';
const teachers = () => (app.state.users ?? []).filter((u) => u.role === 'teacher' && u.active);
const own = (grp) => app.state.groups.find((g) => g.grp === grp)?.teacher_id;
const title = (name) => name || 'Без группы';
let date = null;

export async function lessonsScreen(main) {
  const list = groups();
  if (!list.length) {
    if (teaching()) { main.innerHTML = html`<div class="narrow empty"><h1>Учеников пока нет</h1><p>Их добавит администратор. После этого здесь появятся группы.</p></div>`; return; }
    main.innerHTML = html`<div class="narrow empty"><h1>Сначала добавьте учеников</h1><p>Когда у учеников указаны группы, занятие отмечается сразу для всей группы.</p><a class="btn primary big" href="#students">К ученикам</a></div>`;
    return;
  }
  const { lessons } = await api('GET', `/api/lessons?from=${shiftDate(today.date, -14)}&to=${today.date}`);
  const held = [...Map.groupBy(lessons, (l) => `${l.lesson_date}|${l.grp}`).values()]
    .filter((l) => !teaching() || own(l[0].grp) || l.some((x) => x.created_by === app.state.user.id));
  // Преподавателю сначала его группы, остальные нужны только для замены.
  const mine = teaching() ? list.filter((g) => own(g.name)) : [];
  const line = (g) => html`<a class="row" href="#lesson-${list.indexOf(g)}"><span class="row-main"><b>${title(g.name)}</b><small>${plural(g.students.length, 'ученик', 'ученика', 'учеников')}</small></span>
      <span class="row-sum ${doneToday.has(g.name) ? 'ok' : 'go'}">${doneToday.has(g.name) ? 'Отмечено сегодня' : 'Отметить'}</span></a>`;
  const doneToday = new Set(lessons.filter((l) => l.lesson_date === today.date).map((l) => l.grp));
  main.innerHTML = html`<div class="wide">
    ${teaching() && html`<a class="icon-btn corner" href="#more" aria-label="Настройки">${icon('gear')}</a>`}<h1>Отметить занятие</h1><p class="muted lead">Выберите группу, у которой было занятие.</p>
    ${mine.length ? html`<div class="rows">${mine.map(line)}</div>${mine.length < list.length && html`<details class="history"><summary>Другие группы, если вы на замене</summary><div class="rows">${list.filter((g) => !mine.includes(g)).map(line)}</div></details>`}` : html`<div class="rows">${list.map(line)}</div>`}
    <h2>Прошедшие занятия</h2>
    ${held.length ? html`<div class="rows">${held.map((l, i) => html`<button class="row" type="button" data-held="${i}"><span class="row-main"><b>${capital(dateName(l[0].lesson_date))}</b><small>${[title(l[0].grp), plural(l.length, 'ученик', 'ученика', 'учеников'), !teaching() && l[0].teacher].filter(Boolean).join(', ')}</small></span>${!teaching() && html`<span class="row-sum">${money(l.reduce((n, x) => n + x.amount, 0))}</span>`}</button>`)}</div>`
      : html`<p class="nothing">За последние две недели занятий не отмечали.</p>`}</div>`;
  $$('[data-held]', main).forEach((b) => { b.onclick = () => {
    const l = held[b.dataset.held];
    if (teaching()) return ownLessonSheet(l);
    const owner = app.state.user.role === 'owner' && teachers().length > 0;
    openSheet(`${capital(dateName(l[0].lesson_date))}, ${title(l[0].grp)}`, html`<div class="rows">${l.map((x) => html`<a class="row" href="#s-${x.student_id}"><span class="row-main"><b>${x.student}</b></span><span class="row-sum">${money(x.amount)}</span></a>`)}</div><p class="muted">Чтобы убрать ошибочную отметку, откройте ученика и нажмите на занятие.</p>
      ${owner && html`<form class="form"><label>Кто провёл занятие<select name="teacher_id">${!l[0].teacher_id && html`<option value="">Не указан</option>`}${teachers().map((t) => html`<option value="${t.id}" ${t.id === l[0].teacher_id && html`selected`}>${t.name}</option>`)}</select></label><p class="error" role="alert"></p><button class="btn">Сохранить преподавателя</button></form>`}`, (d) => {
      if (owner) onSubmit($('form', d), async ({ teacher_id }) => { await api('POST', '/api/lessons/teacher', { date: l[0].lesson_date, grp: l[0].grp, teacher_id: Number(teacher_id) }); toast('Преподаватель сохранён'); render(); });
    });
  }; });
}

/** Преподаватель может убрать свою ошибочную отметку в тот же день. */
function ownLessonSheet(l) {
  const mine = (x) => x.created_by === app.state.user.id && new Date(x.created_at).toLocaleDateString('en-CA') === today.date;
  openSheet(`${capital(dateName(l[0].lesson_date))}, ${title(l[0].grp)}`, html`<div class="rows">${l.map((x) => html`<div class="row"><span class="row-main"><b>${x.student}</b></span>${mine(x) && html`<button class="link" type="button" data-off="${x.id}">Не было</button>`}</div>`)}</div>
    <p class="muted">${l.some(mine) ? 'Нажмите «Не было», если отметили ученика по ошибке.' : 'Исправить это занятие может администратор.'}</p>`, (d) => {
    $$('[data-off]', d).forEach((b) => { b.onclick = async () => { b.disabled = true; try { await api('POST', `/api/lessons/${b.dataset.off}/change`, { reason: 'Преподаватель отметил по ошибке' }); toast('Отметка убрана'); } catch (e) { toast(e.message); } render(); }; });
  });
}

export async function lessonScreen(main, index) {
  const group = groups()[Number(index)];
  if (!group) return go('#lessons');
  if (!date || date > today.date) date = today.date;
  const clientId = uid();
  let duplicates = false;
  const pupil = (s) => html`<label class="row tick ${s.price === null ? 'off' : ''}"><input type="checkbox" name="who" value="${s.id}" ${s.price !== null && html`checked`} ${s.price === null && html`disabled`}>
          <span class="row-main"><b>${s.name}</b><small>${s.price === null ? (teaching() ? 'Нет цены, скажите администратору' : html`<a class="link" href="#s-${s.id}">Укажите цену занятия</a>`) : !teaching() && balanceText(s)}</small></span>${!teaching() && html`<span class="row-sum muted">${s.price === null ? '' : money(s.price)}</span>`}</label>`;
  main.innerHTML = html`<div class="narrow">
    <header class="page-head"><a class="icon-btn" href="#lessons" aria-label="Назад">${icon('back')}</a><h1>${title(group.name)}</h1></header>
    <form class="form">
      <div class="field"><label for="day">Когда было занятие</label><input id="day" type="date" name="date" required max="${today.date}" value="${date}"></div>
      ${!teaching() && teachers().length > 0 && html`<label>Кто провёл<select name="teacher_id"><option value="">${own(group.name) ? 'Постоянный преподаватель' : 'Не указан'}</option>${teachers().map((t) => html`<option value="${t.id}" ${t.id === own(group.name) && html`selected`}>${t.name}</option>`)}</select></label>`}
      <fieldset><legend>Кто был</legend><p class="muted">${teaching() ? 'Снимите отметку с тех, кого не было.' : 'Снимите отметку, если за занятие не нужно платить.'}</p>
        <div class="rows">${group.students.map(pupil)}</div>
        ${!teaching() && group.students.some((s) => s.price === null) && html`<button class="btn" type="button" id="groupprice">Указать цену всей группе</button>`}
        <button class="btn add" type="button" id="guest">${icon('plus')}Добавить ученика из другой группы</button></fieldset>
      <p class="error" role="alert"></p><button class="btn primary big" type="submit" id="save"></button>
    </form></div>`;
  const form = $('form', main);
  const checked = () => $$('[name=who]:checked', form).map((i) => Number(i.value));
  const update = () => { const n = checked().length; $('#save').textContent = n ? `Отметить занятие, ${plural(n, 'ученик', 'ученика', 'учеников')}` : 'Никто не отмечен'; $('#save').disabled = !n; };
  form.addEventListener('change', () => { date = form.date.value || today.date; duplicates = false; update(); });
  update();
  $('#guest').onclick = () => openSheet('Ученик из другой группы', html`<form class="form"><div class="field"><label for="guestname">Кто пришёл</label><div class="picker"><input id="guestname" autocomplete="off" placeholder="Начните вводить фамилию"><div class="picker-list" hidden></div></div></div><p class="error" role="alert"></p></form>`, (d) => {
    picker($('#guestname', d), $('.picker-list', d), {
      onPick: (s) => {
        if (!form.querySelector(`[name=who][value="${s.id}"]`)) $('fieldset .rows', form).insertAdjacentHTML('beforeend', String(pupil(s)));
        $('#sheet').close(); update();
      },
      onNew: () => { $('.error', d).textContent = 'Такого ученика нет в списке. Сначала добавьте его в разделе «Ученики».'; },
    });
  });
  if ($('#groupprice')) $('#groupprice').onclick = () => openSheet('Цена занятия', html`<form class="form"><p>${title(group.name)}. Цену получат ученики, у которых её ещё нет. Скидку можно указать потом в карточке ученика.</p><label>Сколько стоит одно занятие${moneyInput('amount', 0)}</label><p class="error" role="alert"></p><button class="btn primary big">Сохранить цену</button></form>`, (d) =>
    onSubmit($('form', d), async (data) => { const { changed } = await api('POST', '/api/groups/price', { grp: group.name, amount: readMoney(data.amount) }); toast(`Цена указана: ${plural(changed, 'ученик', 'ученика', 'учеников')}`); render(); }));
  onSubmit(form, async (data) => {
    try {
      const { added } = await api('POST', '/api/lessons', { client_id: clientId, date: data.date, student_ids: checked(), grp: group.name, teacher_id: Number(data.teacher_id) || null, allow_duplicates: duplicates });
      toast(`Занятие отмечено: ${plural(added, 'ученик', 'ученика', 'учеников')}`);
      date = null;
      go('#lessons');
    } catch (e) {
      if (!e.data?.already) throw e;
      duplicates = true;
      throw new Error(`За этот день уже отмечены: ${e.data.already.join(', ')}. Если это второе занятие, нажмите «Отметить» ещё раз.`);
    }
  });
}

/** Одно занятие одного ученика, из его карточки. */
export function oneLessonSheet(s) {
  const clientId = uid();
  let duplicates = false;
  openSheet('Отметить занятие', html`<form class="form"><p>С ученика спишется ${money(s.price)}.</p><label>Когда было занятие<input type="date" name="date" required max="${today.date}" value="${today.date}"></label>
    <p class="error" role="alert"></p><button class="btn primary big">Отметить занятие</button></form>`, (d) => {
    $('form', d).addEventListener('change', () => { duplicates = false; });
    onSubmit($('form', d), async ({ date: day }) => {
      try {
        await api('POST', '/api/lessons', { client_id: clientId, date: day, student_ids: [s.id], allow_duplicates: duplicates });
      } catch (e) {
        if (!e.data?.already) throw e;
        duplicates = true;
        throw new Error('За этот день занятие уже отмечено. Если это второе занятие, нажмите ещё раз.');
      }
      closeSheet(); toast('Занятие отмечено'); render();
    });
  });
}
