import { $, $$, api, capital, closeSheet, dateName, html, icon, money, onSubmit, openSheet, plural, shiftDate, toast, today, uid } from './lib.js';
import { app, go, render } from './app.js';
import { balanceText } from './students.js';

const groups = () => [...Map.groupBy(app.state.students.filter((s) => s.active), (s) => s.grp)]
  .map(([name, students]) => ({ name, students })).sort((a, b) => (!a.name - !b.name) || a.name.localeCompare(b.name, 'ru'));
const title = (name) => name || 'Без группы';
let date = null;

export async function lessonsScreen(main) {
  const list = groups();
  if (!list.length) {
    main.innerHTML = html`<div class="narrow empty"><h1>Сначала добавьте учеников</h1><p>Когда у учеников указаны группы, занятие отмечается сразу для всей группы.</p><a class="btn primary big" href="#students">К ученикам</a></div>`;
    return;
  }
  const { lessons } = await api('GET', `/api/lessons?from=${shiftDate(today.date, -14)}&to=${today.date}`);
  const held = [...Map.groupBy(lessons, (l) => `${l.lesson_date}|${l.grp}`).values()];
  const doneToday = new Set(lessons.filter((l) => l.lesson_date === today.date).map((l) => l.grp));
  main.innerHTML = html`<div class="wide">
    <h1>Отметить занятие</h1><p class="muted lead">Выберите группу, у которой было занятие.</p>
    <div class="rows">${list.map((g, i) => html`<a class="row" href="#lesson-${i}"><span class="row-main"><b>${title(g.name)}</b><small>${plural(g.students.length, 'ученик', 'ученика', 'учеников')}</small></span>
      <span class="row-sum ${doneToday.has(g.name) ? 'ok' : 'go'}">${doneToday.has(g.name) ? 'Отмечено сегодня' : 'Отметить'}</span></a>`)}</div>
    <h2>Прошедшие занятия</h2>
    ${held.length ? html`<div class="rows">${held.map((l, i) => html`<button class="row" type="button" data-held="${i}"><span class="row-main"><b>${capital(dateName(l[0].lesson_date))}</b><small>${title(l[0].grp)}, ${plural(l.length, 'ученик', 'ученика', 'учеников')}</small></span><span class="row-sum">${money(l.reduce((n, x) => n + x.amount, 0))}</span></button>`)}</div>`
      : html`<p class="nothing">За последние две недели занятий не отмечали.</p>`}</div>`;
  $$('[data-held]', main).forEach((b) => { b.onclick = () => {
    const l = held[b.dataset.held];
    openSheet(`${capital(dateName(l[0].lesson_date))}, ${title(l[0].grp)}`, html`<div class="rows">${l.map((x) => html`<a class="row" href="#s-${x.student_id}"><span class="row-main"><b>${x.student}</b></span><span class="row-sum">${money(x.amount)}</span></a>`)}</div><p class="muted">Чтобы убрать ошибочную отметку, откройте ученика и нажмите на занятие.</p>`);
  }; });
}

export async function lessonScreen(main, index) {
  const group = groups()[Number(index)];
  if (!group) return go('#lessons');
  if (!date || date > today.date) date = today.date;
  const clientId = uid();
  let duplicates = false;
  main.innerHTML = html`<div class="narrow">
    <header class="page-head"><a class="icon-btn" href="#lessons" aria-label="Назад">${icon('back')}</a><h1>${title(group.name)}</h1></header>
    <form class="form">
      <div class="field"><label for="day">Когда было занятие</label><input id="day" type="date" name="date" required max="${today.date}" value="${date}"></div>
      <fieldset><legend>Кто был</legend><p class="muted">Снимите отметку, если за занятие не нужно платить.</p>
        <div class="rows">${group.students.map((s) => html`<label class="row tick ${s.price === null ? 'off' : ''}"><input type="checkbox" name="who" value="${s.id}" ${s.price !== null && html`checked`} ${s.price === null && html`disabled`}>
          <span class="row-main"><b>${s.name}</b><small>${s.price === null ? html`<a class="link" href="#s-${s.id}">Укажите цену занятия</a>` : balanceText(s)}</small></span><span class="row-sum muted">${s.price === null ? '' : money(s.price)}</span></label>`)}</div></fieldset>
      <p class="error" role="alert"></p><button class="btn primary big" type="submit" id="save"></button>
    </form></div>`;
  const form = $('form', main);
  const checked = () => $$('[name=who]:checked', form).map((i) => Number(i.value));
  const update = () => { const n = checked().length; $('#save').textContent = n ? `Отметить занятие, ${plural(n, 'ученик', 'ученика', 'учеников')}` : 'Никто не отмечен'; $('#save').disabled = !n; };
  form.addEventListener('change', () => { date = form.date.value || today.date; duplicates = false; update(); });
  update();
  onSubmit(form, async (data) => {
    try {
      const { added } = await api('POST', '/api/lessons', { client_id: clientId, date: data.date, student_ids: checked(), allow_duplicates: duplicates });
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
