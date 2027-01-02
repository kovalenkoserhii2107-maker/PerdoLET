import { $, $$, api, capital, closeSheet, dateName, html, icon, METHODS, money, monthFull, onSubmit, openSheet, plural, thisMonth, toast, today } from './lib.js';
import { app, go, render } from './app.js';

const shiftMonth = (m, n) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7);
const monthSelect = (m, place) => html`<label class="month-pick">Месяц<select id="month" data-place="${place}">${Array.from({ length: 12 }, (_, i) => shiftMonth(thisMonth(), -i)).map((x) => html`<option value="${x}" ${x === m && html`selected`}>${capital(monthFull(x))}</option>`)}</select></label>`;
const wireMonth = () => { $('#month').onchange = (e) => go(`#${e.target.dataset.place}-${e.target.value}`); };

/** С 29-го числа и до 5-го следующего месяца напоминаем о должниках. */
export function closingMonth() {
  const m = thisMonth(), day = Number(today.date.slice(8));
  const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
  return day >= Math.min(29, last) ? m : day <= 5 ? shiftMonth(m, -1) : null;
}
export function debtorsNotice() {
  const m = closingMonth();
  const n = app.state.students.filter((s) => s.debt > 0).length;
  return m && n > 0 && html`<a class="notice" href="#debtors-${m}"><b>${capital(monthFull(m))}: кто не оплатил занятия</b><span>Открыть список должников на конец месяца</span></a>`;
}

const lessons = (n) => plural(n, 'занятие', 'занятия', 'занятий');

export async function debtorsScreen(main, m = closingMonth() ?? thisMonth()) {
  const { debtors } = await api('GET', `/api/debtors?m=${m}`);
  const total = debtors.reduce((n, d) => n + d.debt, 0);
  const name = monthFull(m);
  const detail = (d) => [d.lessons > 0 && `${name}: ${lessons(d.lessons)}, ${money(d.month)}`, d.debt > d.month && `раньше: ${money(d.debt - d.month)}`].filter(Boolean).join('. ');
  main.innerHTML = html`<div class="narrow paper-list">
    <header class="page-head"><a class="icon-btn no-print" href="#students" aria-label="Назад">${icon('back')}</a><h1>Должники</h1></header>
    <div class="no-print">${monthSelect(m, 'debtors')}</div>
    <p class="print-only">${app.state.settings.school}. ${capital(name)}</p>
    ${debtors.length ? html`<p class="lead">Не оплатили ${plural(debtors.length, 'ученик', 'ученика', 'учеников')}, всего <b class="debt">${money(total)}</b></p>
      <div class="rows">${debtors.map((d) => html`<a class="row" href="#s-${d.id}"><span class="row-main"><b>${d.name}</b><small>${[d.grp, capital(detail(d))].filter(Boolean).join('. ')}</small></span><span class="row-sum debt">${money(d.debt)}</span></a>`)}</div>
      <div class="actions no-print"><button class="btn" type="button" id="print">${icon('print')}Распечатать</button><button class="btn" type="button" id="copy">Скопировать список</button></div>`
      : html`<p class="nothing">За этот месяц должников нет.</p>`}</div>`;
  wireMonth();
  if (!debtors.length) return;
  $('#print').onclick = () => window.print();
  $('#copy').onclick = async () => {
    const list = `${capital(name)}, не оплатили:\n${debtors.map((d) => `${d.name}: ${money(d.debt)}`).join('\n')}\nВсего: ${money(total)}`;
    try { await navigator.clipboard.writeText(list); toast('Список скопирован'); } catch { toast('Телефон не дал скопировать. Распечатайте список.'); }
  };
}

/** Таблица, к которой привыкли в школе: преподаватель, группа, ученик, дата, сумма, способ. */
export async function tableScreen(main, m = closingMonth() ?? thisMonth()) {
  const { payments } = await api('GET', `/api/table?m=${m}`);
  const paid = Map.groupBy(payments, (p) => p.student_id);
  const sum = (list) => list.reduce((n, p) => n + (p.kind === 'payment' ? p.amount : -p.amount), 0);
  const of = (s) => paid.get(s.id) ?? [];
  const lead = new Map(app.state.groups.map((g) => [g.grp, g.teacher_id]));
  const names = new Map((app.state.users ?? []).map((u) => [u.id, u.name]));
  const students = app.state.students.filter((s) => s.active || paid.has(s.id));
  const groups = [...Map.groupBy(students, (s) => s.grp)].map(([grp, list]) => ({ grp, list, teacher: names.get(lead.get(grp)) ?? '' }))
    .sort((a, b) => (!a.teacher - !b.teacher) || a.teacher.localeCompare(b.teacher, 'ru') || a.grp.localeCompare(b.grp, 'ru', { numeric: true }));
  const line = (s) => html`<a class="row" href="#s-${s.id}"><span class="row-main"><b>${s.name}</b><small>${of(s).length ? of(s).map((p) => `${p.kind === 'refund' ? 'возврат ' : ''}${dateName(p.op_date)}, ${METHODS[p.method].toLowerCase()}`).join('; ') : 'нет оплаты'}</small></span><span class="row-sum">${of(s).length > 0 && money(sum(of(s)))}</span></a>`;
  main.innerHTML = html`<div class="narrow paper-list">
    <header class="page-head"><a class="icon-btn no-print" href="#cash" aria-label="Назад">${icon('back')}</a><h1>Оплаты по группам</h1></header>
    <div class="no-print">${monthSelect(m, 'table')}</div><p class="print-only">${app.state.settings.school}. ${capital(monthFull(m))}</p>
    <p class="lead">Заплатили ${students.filter((s) => of(s).length).length} из ${students.length}, всего <b>${money(sum(payments))}</b></p>
    ${[...Map.groupBy(groups, (g) => g.teacher)].map(([teacher, list]) => html`<section class="teacher"><h2>${teacher || 'Преподаватель не указан'}</h2>
      ${list.map((g) => html`<details class="group"><summary><span class="row-main"><b>${g.grp || 'Без группы'}</b><small>Заплатили ${g.list.filter((s) => of(s).length).length} из ${g.list.length}</small></span><span class="row-sum">${money(sum(g.list.flatMap(of)))}</span></summary><div class="rows">${g.list.map(line)}</div></details>`)}</section>`)}
    <div class="actions no-print"><button class="btn" type="button" id="print">${icon('print')}Распечатать</button></div></div>`;
  wireMonth();
  $('#print').onclick = () => { $$('details', main).forEach((d) => { d.open = true; }); window.print(); };
}

const percent = (p) => `${String(p).replace('.', ',')}%`;
export async function salaryScreen(main, m = closingMonth() ?? thisMonth()) {
  const { teachers, nobody } = await api('GET', `/api/salary?m=${m}`);
  const line = (g) => html`<div class="row"><span class="row-main"><b>${g.grp || 'Без группы'}</b><small>${plural(g.children, 'ребёнок', 'ребёнка', 'детей')}, ${lessons(g.days)}. ${g.percent === null ? `Стоимость занятий ${money(g.base)}` : `${money(g.base)} × ${percent(g.percent)}`}</small></span><span class="row-sum">${g.percent === null ? 'Нет процента' : money(g.salary)}</span></div>`;
  main.innerHTML = html`<div class="narrow paper-list">
    <header class="page-head"><a class="icon-btn no-print" href="#cash" aria-label="Назад">${icon('back')}</a><h1>Зарплата</h1></header>
    <div class="no-print">${monthSelect(m, 'salary')}</div><p class="print-only">${app.state.settings.school}. ${capital(monthFull(m))}</p>
    ${teachers.length ? html`<p class="lead">Всего преподавателям <b>${money(teachers.reduce((n, t) => n + t.salary, 0))}</b></p>` : html`<p>Добавьте преподавателей в настройках, затем укажите их группы и проценты.</p><p><a class="btn primary" href="#more">Открыть настройки</a></p>`}
    ${nobody.length > 0 && html`<section class="note"><b>У этих групп не указан преподаватель:</b> ${nobody.map((g) => g.grp || 'без группы').join('; ')}. Отметьте группу у преподавателя, и занятия попадут в его зарплату.</section>`}
    ${teachers.map((t) => html`<section class="teacher"><div class="teacher-head"><h2>${t.name}</h2><b>${money(t.salary)}</b></div>
      ${t.groups.length ? html`<div class="rows">${t.groups.map(line)}</div>` : html`<p class="nothing">В этом месяце занятий не было.</p>`}
      <p class="no-print"><button class="link" type="button" data-teacher="${t.id}">${t.rates ? 'Группы и проценты' : 'Указать группы и проценты'}</button></p></section>`)}
    ${teachers.length > 0 && html`<p class="muted">Процент берётся от стоимости проведённых занятий. Он зависит от того, сколько детей ходило в группу в этом месяце.</p>
      <div class="actions no-print"><button class="btn" type="button" id="print">${icon('print')}Распечатать</button></div>`}</div>`;
  wireMonth();
  if ($('#print')) $('#print').onclick = () => window.print();
  $$('[data-teacher]', main).forEach((b) => { b.onclick = () => teacherSheet(teachers.find((t) => t.id === Number(b.dataset.teacher)), m); });
}

/** Группы преподавателя и шкала «от скольких детей какой процент». */
export function teacherSheet(t, m = thisMonth()) {
  const taken = new Map(app.state.groups.map((g) => [g.grp, g.teacher_id]));
  const names = new Map(app.state.users.map((u) => [u.id, u.name]));
  const groups = [...new Set([...app.state.students.filter((s) => s.active).map((s) => s.grp), ...t.own])].sort((a, b) => a.localeCompare(b, 'ru'));
  const rate = (r) => html`<div class="rate"><span>от</span><input name="from" inputmode="numeric" aria-label="От скольких детей" value="${r.from}"><span>детей</span><input name="percent" inputmode="decimal" aria-label="Процент" value="${String(r.percent).replace('.', ',')}"><span>%</span><button class="icon-btn" type="button" data-drop aria-label="Убрать строку">${icon('close')}</button></div>`;
  openSheet(t.name, html`<form class="form"><fieldset><legend>Группы</legend><div class="rows">${groups.map((g) => html`<label class="row tick"><input type="checkbox" name="grp" value="${g}" ${t.own.includes(g) && html`checked`}><span class="row-main"><b>${g || 'Без группы'}</b>${taken.has(g) && taken.get(g) !== t.id && html`<small>Сейчас ведёт ${names.get(taken.get(g))}</small>`}</span></label>`)}</div></fieldset>
    <fieldset><legend>Процент от стоимости занятий</legend><p class="muted">Укажите, от скольких детей какой процент. Например: от 1 ребёнка 30%, от 6 детей 40%.</p><div id="rates">${(t.rates?.length ? t.rates : [{ from: 1, percent: '' }]).map(rate)}</div>
      <button class="btn add" type="button" id="addrate">${icon('plus')}Добавить строку</button></fieldset>
    <p class="muted">Проценты действуют с месяца: ${monthFull(m)}. Более ранние месяцы не изменятся.</p>
    <p class="error" role="alert"></p><button class="btn primary big">Сохранить</button></form>`, (d) => {
    $('#addrate', d).onclick = () => { $('#rates', d).insertAdjacentHTML('beforeend', String(rate({ from: '', percent: '' }))); $('#rates', d).lastElementChild.querySelector('input').focus(); };
    $('#rates', d).onclick = (e) => { const b = e.target.closest('[data-drop]'); if (b) b.closest('.rate').remove(); };
    onSubmit($('form', d), async () => {
      const num = (v) => (/^\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.replace(',', '.')) : NaN);
      const rates = $$('.rate', d).map((r) => ({ from: num($('[name=from]', r).value), percent: num($('[name=percent]', r).value) }));
      if (rates.some((r) => Number.isNaN(r.from) || Number.isNaN(r.percent))) throw new Error('Заполните число детей и процент в каждой строке.');
      await api('POST', `/api/teachers/${t.id}`, { groups: $$('[name=grp]:checked', d).map((i) => i.value), rates, month: m });
      closeSheet(); toast('Сохранено'); render();
    });
  });
}
