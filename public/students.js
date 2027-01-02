import { $, $$, amount, api, blobUrl, capital, closeSheet, dateFull, dateName, dateShort, html, icon, money, onSubmit, openSheet,
  METHODS, parseMoney, plural, searchKey, signaturePad, toast, today, uid } from './lib.js';
import { app, go, render, student } from './app.js';
import { parseSchool, readXlsx } from './schoolfile.js';
import { inboxNotice } from './inbox.js';
import { debtorsNotice } from './reports.js';
import { oneLessonSheet } from './lessons.js';
import { receiptView, sendReceipt } from './receipt.js';

const lessonsCount = (n) => plural(n, 'занятие', 'занятия', 'занятий');
const debtFor = (owed) => (owed ? `за ${lessonsCount(owed)}` : 'за прошлое время');
/** Коротко о счёте: «долг 600 ₴», «оплачено ещё 3 занятия». */
export const balanceText = (s) => (s.debt ? html`<span class="debt">долг ${money(s.debt)}</span>` : s.ahead ? `оплачено ещё ${lessonsCount(s.ahead)}` : s.advance ? `аванс ${money(s.advance)}` : 'оплаченных занятий нет');

// ---------- список ----------
let filter = null;
let query = '';

export async function studentsScreen(main, id) {
  const all = app.state.students;
  if (!all.length) {
    main.innerHTML = html`<div class="narrow empty"><h1>Добавьте учеников</h1>
      <p>Скопируйте список из Excel или введите по одному. Дальше программа сама посчитает, кто сколько должен.</p>
      <div class="stack"><button class="btn primary big" type="button" id="import">Вставить список</button>
      <button class="btn big" type="button" id="add">Добавить одного</button></div>${settingsLink()}</div>`;
    $('#import').onclick = importSheet;
    $('#add').onclick = () => newStudentSheet('');
    return;
  }
  main.classList.toggle('with-detail', Boolean(id));
  const debtors = all.filter((s) => s.debt > 0);
  const total = debtors.reduce((n, s) => n + s.debt, 0);
  filter ??= debtors.length ? 'debt' : 'all';
  main.innerHTML = html`
    <section class="list-pane" aria-label="Список учеников">
      <header class="list-head band">
        <div><p class="school">${app.state.settings.school}</p>
        <h1>${debtors.length ? html`Нам должны<br><span class="total">${money(total)}</span>` : 'Все оплатили'}</h1></div>
        ${settingsLink()}
        <label class="search">${icon('search')}<input type="search" placeholder="Найти ученика" aria-label="Найти ученика" value="${query}" autocomplete="off"></label>
      </header>
      ${inboxNotice()}${debtorsNotice()}
      <div class="segment" role="group" aria-label="Кого показать">
        <button type="button" data-filter="debt">Должны: ${debtors.length}</button>
        <button type="button" data-filter="all">Все: ${all.filter((s) => s.active).length}</button>
      </div>
      <div class="rows" id="rows"></div>
      <button class="btn add" type="button" id="add">${icon('plus')}Новый ученик</button>
    </section>
    <section class="detail-pane" id="detail" aria-label="Карточка ученика"></section>`;

  const draw = () => {
    const q = searchKey(query);
    const list = q
      ? all.filter((s) => searchKey(`${s.name} ${s.grp}`).includes(q))
      : filter === 'debt' ? debtors.toSorted((a, b) => b.debt - a.debt) : all.filter((s) => s.active || s.debt > 0);
    $$('[data-filter]', main).forEach((b) => b.setAttribute('aria-pressed', String(!q && b.dataset.filter === filter)));
    $('#rows').innerHTML = list.length
      ? html`${list.map((s) => row(s, Number(id)))}`
      : html`<p class="nothing">${q ? `«${query}» не найден. Проверьте имя или добавьте нового ученика.` : 'Долгов нет. Все оплатили.'}</p>`;
  };
  draw();
  $('input[type=search]', main).oninput = (e) => { query = e.target.value; draw(); };
  $$('[data-filter]', main).forEach((b) => { b.onclick = () => { filter = b.dataset.filter; query = ''; $('input[type=search]', main).value = ''; draw(); }; });
  $('#add').onclick = () => newStudentSheet(query);
  if (id) await detail($('#detail'), id);
  else $('#detail').innerHTML = html`<p class="pick-hint">Выберите ученика, чтобы увидеть его оплаты.</p>`;
}

const settingsLink = () => html`<a class="icon-btn" href="#more" aria-label="Настройки">${icon('gear')}</a>`;

function row(s, selected) {
  const paid = s.last_payment ? `оплата ${dateName(s.last_payment)}` : 'оплат не было';
  return html`<a class="row" href="#s-${s.id}" ${s.id === selected && html`aria-current="true"`}>
    <span class="row-main"><b>${s.name}</b><small>${capital(s.debt ? `${debtFor(s.owed)}, ${paid}` : paid)}${s.active ? '' : '. Больше не ходит'}</small></span>
    ${s.debt ? html`<span class="row-sum debt">${money(s.debt)}</span>`
      : s.price === null && s.active ? html`<span class="row-sum muted">Нет цены</span>`
      : s.ahead ? html`<span class="row-sum ok">Ещё ${lessonsCount(s.ahead)}</span>`
      : s.advance ? html`<span class="row-sum ok">Аванс ${money(s.advance)}</span>`
      : html`<span class="row-sum ok">Долга нет</span>`}
  </a>`;
}

// ---------- карточка ученика ----------
async function detail(box, id, all = false) {
  box.innerHTML = html`<p class="loading">Открываю…</p>`;
  const { student: s, account, charges, operations, removed } = await api('GET', `/api/students/${id}`);
  const noPrice = s.price === null;
  // Абонемент: прошедшие занятия, затем клетки, которые уже оплачены вперёд.
  const ahead = Math.min(account.ahead, 6);
  const shownLines = all ? account.lines : account.lines.slice(-(12 - ahead));
  const hidden = account.lines.length - shownLines.length;
  const hiddenDebt = account.lines.slice(0, hidden).reduce((n, l) => n + l.left, 0);
  const blanks = (12 - ((shownLines.length + ahead) % 12)) % 12;

  box.innerHTML = html`
    <header class="detail-head">
      <a class="icon-btn only-narrow" href="#students" aria-label="К списку">${icon('back')}</a>
      <div><h1>${s.name}</h1><p class="muted">${[s.grp, s.phone].filter(Boolean).join(', ') || 'Группа не указана'}${s.active ? '' : '. Больше не ходит'}</p></div>
      <button class="link" type="button" id="edit">Изменить</button>
    </header>

    <div class="status ${account.debt ? 'is-debt' : noPrice ? 'is-none' : 'is-ok'}">
      ${account.debt ? html`<p class="status-main">Долг ${money(account.debt)}</p><p>${capital(debtFor(account.owed))}</p>`
        : noPrice ? html`<p class="status-main">Нет цены занятия</p><p>Укажите её, и программа начнёт считать долг.</p>`
        : account.ahead ? html`<p class="status-main">Ещё ${lessonsCount(account.ahead)}</p><p>Оплачено вперёд: ${money(account.advance)}</p>`
        : html`<p class="status-main">Долга нет</p><p>${account.advance ? `Аванс ${money(account.advance)}, меньше одного занятия` : 'Следующее занятие ещё не оплачено'}</p>`}
    </div>
    <div class="actions">
      ${noPrice ? html`<button class="btn primary" type="button" id="price">Указать цену</button><a class="btn" href="#pay-${s.id}">Принять оплату</a>`
        : html`<a class="btn primary" href="#pay-${s.id}">Принять оплату</a>${s.active === 1 && html`<button class="btn" type="button" id="lesson">Отметить занятие</button>`}`}
    </div>

    ${!noPrice && html`<h2>Занятия</h2>
      <div class="months">${shownLines.map(lessonCell)}${Array.from({ length: ahead }, () => html`<div class="month ahead"><span>Вперёд</span><b>${icon('check')}</b></div>`)}${Array.from({ length: blanks }, () => html`<div class="month"></div>`)}</div>
      ${hidden > 0 && html`<p><button class="link" type="button" id="all">Показать все занятия: ${account.lines.length}</button>${hiddenDebt > 0 && html` <span class="debt">Среди них долг ${money(hiddenDebt)}</span>`}</p>`}
      <p class="muted">Занятие стоит ${money(s.price)}. <button class="link" type="button" id="price">Изменить цену</button></p>`}
    ${account.debt > 0 && html`<p><button class="link" type="button" id="remind">Написать напоминание об оплате</button></p>`}

    <h2>Оплаты</h2>
    ${operations.length ? html`<div class="rows">${operations.map(paymentRow)}</div>` : html`<p class="nothing">Оплат ещё не было.</p>`}
    <details class="history"><summary>История изменений</summary>
      ${charges.length + removed.length > 0 ? html`<ul>${removed.map((l) => html`<li>Занятие ${dateName(l.lesson_date)}, ${money(l.amount)}: отметка изменена<small>${l.voided_name}, ${dateName(l.voided_at.slice(0, 10))}. ${capital(l.void_reason)}</small></li>`)}${charges.map((c) => html`<li>${chargeText(c)}<small>${c.author}, ${dateName(c.created_at.slice(0, 10))}${c.note && `. ${capital(c.note)}`}</small></li>`)}</ul>` : html`<p class="nothing">Изменений не было.</p>`}
      <button class="link" type="button" id="opening">Изменить остаток на начало учёта</button></details>`;

  $('#edit').onclick = () => editStudentSheet(s);
  $('#price').onclick = () => priceSheet(s);
  $('#opening').onclick = () => openingSheet(s);
  if ($('#lesson')) $('#lesson').onclick = () => oneLessonSheet(s);
  if ($('#all')) $('#all').onclick = () => detail(box, id, true);
  if ($('#remind')) $('#remind').onclick = () => remind(s, account);
  $$('button.month', box).forEach((b, i) => { b.onclick = () => (shownLines[i].id ? lessonSheet(shownLines[i]) : openingSheet(s)); });
}

function lessonCell(l) {
  const state = !l.charge ? 'free' : !l.left ? 'paid' : l.paid ? 'part' : 'owed';
  const words = { free: 'бесплатно', paid: 'оплачено', part: `осталось ${money(l.left)}`, owed: `долг ${money(l.left)}` }[state];
  return html`<button class="month ${state}" type="button" style="--part:${l.charge ? Math.round((l.paid / l.charge) * 100) : 0}%" aria-label="${l.date ? `Занятие ${dateFull(l.date)}` : 'Долг до начала учёта'}: ${words}">
    <span>${l.date ? dateShort(l.date) : 'Раньше'}</span><b>${state === 'paid' ? icon('check') : amount(l.left)}</b></button>`;
}

export const proof = (o) => (o.has_signature ? 'есть подпись' : o.paper_signed ? 'подпись на бумаге' : o.photo_id ? 'есть фото' : 'без подписи');

function paymentRow(o) {
  const refund = o.kind === 'refund';
  return html`<a class="row ${o.voided_at ? 'voided' : ''}" href="#act-${o.id}">
    <span class="row-main"><b>${capital(dateName(o.op_date))}</b><small>${refund ? 'Возврат' : METHODS[o.method]}${o.voided_at ? ', отменено' : refund ? `, ${o.comment}` : o.method === 'cash' ? `, ${proof(o)}` : ''}</small></span>
    <span class="row-sum">${refund ? '−' : ''}${money(o.amount)}</span></a>`;
}

function chargeText(c) {
  if (c.kind === 'price') return `Цена занятия: ${money(c.amount)}`;
  return c.amount < 0 ? `Аванс на начало учёта: ${money(-c.amount)}` : `Долг на начало учёта: ${money(c.amount)}`;
}

async function remind(s, account) {
  const message = `Здравствуйте! Напоминаем об оплате занятий английским. ${s.name}: к оплате ${money(account.debt)} ${debtFor(account.owed)}. ${app.state.settings.school}`;
  openSheet('Напоминание об оплате', html`<form class="form"><label>Текст для Viber, Telegram или SMS<textarea name="text" rows="5">${message}</textarea></label>
    <p class="error" role="alert"></p><button class="btn primary big">Скопировать</button></form>`, (d) => {
    onSubmit($('form', d), async ({ text }) => {
      try { await navigator.clipboard.writeText(text); } catch { $('textarea', d).select(); throw new Error('Телефон не дал скопировать. Текст выделен, скопируйте его вручную.'); }
      closeSheet(); toast('Текст скопирован');
    });
  });
}

const moneyInput = (name, value, extra = '') => html`<span class="money"><input name="${name}" inputmode="decimal" autocomplete="off" value="${value ? amount(value) : ''}" placeholder="0" ${extra}><span>${app.state.settings.currency}</span></span>`;
export { moneyInput };
function readMoney(v, { zero = false } = {}) {
  const k = String(v).trim() === '' && zero ? 0 : parseMoney(v);
  if (k === null || (!zero && k === 0)) throw new Error('Введите сумму цифрами, например 2000');
  return k;
}
export { readMoney };

function lessonSheet(l) {
  openSheet(`Занятие ${dateName(l.date)}`, html`
    <dl class="facts"><div><dt>Стоит</dt><dd>${money(l.charge)}</dd></div><div><dt>Оплачено</dt><dd>${money(l.paid)}</dd></div>
    <div><dt>Осталось</dt><dd class="${l.left ? 'debt' : ''}">${money(l.left)}</dd></div></dl>
    ${l.note && html`<p class="muted">${capital(l.note)}</p>`}
    <form class="form"><label>Сумма за это занятие${moneyInput('amount', l.charge)}</label>
    <label>Причина изменения<input name="reason" maxlength="300" placeholder="Не был на занятии"></label>
    <p class="error" role="alert"></p><button class="btn primary big" name="act" value="save">Сохранить сумму</button><button class="btn big" name="act" value="remove">Убрать занятие</button></form>`, (d) => {
    onSubmit($('form', d), async (data, button) => {
      if (data.reason.trim().length < 3) throw new Error('Напишите причину, она останется в истории.');
      const remove = button?.value === 'remove';
      await api('POST', `/api/lessons/${l.id}/change`, { amount: remove ? null : readMoney(data.amount, { zero: true }), reason: data.reason });
      toast(remove ? 'Занятие убрано' : 'Сумма изменена'); render();
    });
  });
}

function priceSheet(s) {
  openSheet('Цена занятия', html`<form class="form">
    <label>Сколько стоит одно занятие${moneyInput('amount', s.price ?? commonPrice())}</label>
    ${s.price !== null && html`<label>Причина, если стало дешевле<input name="note" maxlength="300" placeholder="Скидка за второго ребёнка"></label>
    <p class="muted">Новая цена подействует на следующие занятия. Прошлые не изменятся.</p>`}
    <p class="error" role="alert"></p><button class="btn primary big">Сохранить цену</button></form>`, (d) => {
    onSubmit($('form', d), async (data) => {
      await api('POST', `/api/students/${s.id}/charges`, { kind: 'price', amount: readMoney(data.amount, { zero: s.price !== null }), note: data.note });
      toast('Цена сохранена'); render();
    });
  });
}

const openingFields = (value) => html`<label>Остаток на начало учёта<select name="side"><option value="debt">Есть долг</option><option value="advance" ${value < 0 && html`selected`}>Оплачено вперёд</option></select></label>
  <label>Сумма остатка${moneyInput('opening', Math.abs(value))}</label>`;
const readOpening = (data) => { const v = readMoney(data.opening, { zero: true }); return data.side === 'advance' ? 0 - v : v; };

function openingSheet(s) {
  openSheet('Остаток на начало', html`<form class="form"><p>Сколько ученик был должен или оплатил вперёд до того, как вы начали вести учёт здесь.</p>${openingFields(s.opening)}
    <label>Причина изменения<input name="note" maxlength="300" placeholder="Сверили с тетрадью"></label><p class="error" role="alert"></p><button class="btn primary big">Сохранить остаток</button></form>`, (d) => {
    onSubmit($('form', d), async (data) => { await api('POST', `/api/students/${s.id}/charges`, { kind: 'opening', amount: readOpening(data), note: data.note }); toast('Остаток сохранён'); render(); });
  });
}

function editStudentSheet(s) {
  openSheet('Данные ученика', html`<form class="form" id="data">
    <label>Фамилия и имя<input name="name" required maxlength="100" value="${s.name}"></label>
    ${groupInput(s.grp)}
    <label>Телефон<input name="phone" type="tel" maxlength="30" value="${s.phone}"></label>
    <p class="error" role="alert"></p><button class="btn primary big">Сохранить</button></form>
    <hr><form class="form" id="leave"><p class="muted">${s.active ? 'Если ученик ушёл, он пропадёт из групп. Долг и все оплаты останутся.' : 'Ученик больше не ходит.'}</p>
      <p class="error" role="alert"></p><button class="btn">${s.active ? 'Ученик больше не ходит' : 'Вернуть ученика в группу'}</button></form>`, (d) => {
    onSubmit($('#data', d), async (data) => { await api('PATCH', `/api/students/${s.id}`, { ...data, active: Boolean(s.active) }); toast('Данные сохранены'); render(); });
    onSubmit($('#leave', d), async () => { await api('PATCH', `/api/students/${s.id}`, { ...s, active: !s.active }); toast(s.active ? 'Ученик убран из группы' : 'Ученик вернулся'); render(); });
  });
}
function groupInput(value = '') {
  const names = [...new Set(app.state.students.filter((s) => s.grp).map((s) => s.grp))].sort();
  return html`<label>Группа<input name="grp" maxlength="60" value="${value}" list="groups" autocomplete="off" placeholder="A2, вт и чт"></label><datalist id="groups">${names.map((n) => html`<option value="${n}"></option>`)}</datalist>`;
}

export function newStudentSheet(name, onAdded) {
  openSheet('Новый ученик', html`<form class="form">
    <label>Фамилия и имя<input name="name" required maxlength="100" value="${name}" autocomplete="off"></label>
    ${groupInput()}
    <label>Сколько стоит занятие${moneyInput('price', commonPrice())}</label>
    <details><summary>Телефон и остаток на начало</summary>
      <label>Телефон<input name="phone" type="tel" maxlength="30"></label>${openingFields(0)}</details>
    <p class="error" role="alert"></p><button class="btn primary big">Добавить ученика</button></form>`, (d) => {
    onSubmit($('form', d), async (data) => {
      await api('POST', '/api/students', { students: [{ ...data, price: data.price.trim() ? readMoney(data.price, { zero: true }) : null, opening: readOpening(data) }] });
      const key = searchKey(data.name.replace(/\s+/g, ' '));
      closeSheet(); toast('Ученик добавлен');
      if (onAdded) return onAdded(key);
      query = ''; filter = 'all'; go('#students');
    });
  });
}
function commonPrice() {
  const count = new Map();
  for (const s of app.state.students) if (s.price) count.set(s.price, (count.get(s.price) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** Строка списка: «Имя; группа; цена занятия; остаток». Из Excel приходит через табуляцию. Минус в остатке значит аванс. */
export function parseList(textValue) {
  const students = [];
  const bad = [];
  textValue.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const [name, grp = '', price = '', rest = ''] = line.split(/\t|;/).map((c) => c.trim());
    const p = price ? parseMoney(price) : null;
    const minus = /^[-−–]/.test(rest);
    const o = rest ? parseMoney(rest.replace(/^[-−–]\s*/, '')) : 0;
    if (name.length < 2 || (price && p === null) || o === null) bad.push(i + 1);
    else students.push({ name, grp, price: p, opening: minus ? 0 - o : o });
  });
  return { students, bad };
}

/** Загрузка файла, в котором школа ведёт группы. Сначала показываем, что в нём нашлось. */
export function schoolFileSheet() {
  openSheet('Загрузить группы из Excel', html`<form class="form"><p>Подойдёт таблица, где над каждым списком указаны «Преподаватель» и «Группа». Программа добавит преподавателей, группы, имена и телефоны.</p>
    <label class="btn big">Выбрать файл<input class="sr" type="file" accept=".xlsx"></label><div id="found"></div><p class="error" role="alert"></p><button class="btn primary big" id="load" hidden>Загрузить</button></form>`, (d) => {
    let found = null;
    $('input[type=file]', d).onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      found = null; $('.error', d).textContent = ''; $('#found', d).innerHTML = ''; $('#load', d).hidden = true;
      try {
        found = parseSchool(await readXlsx(await file.arrayBuffer()));
        if (!found.groups.length) throw new Error('В файле не нашлось групп. Над каждым списком должны быть строки «Преподаватель» и «Группа».');
      } catch (err) { $('.error', d).textContent = err.message; return; }
      const teachers = Map.groupBy(found.groups, (g) => g.teacher);
      const total = found.groups.reduce((n, g) => n + g.students.length, 0);
      $('#found', d).innerHTML = html`<div class="rows">${[...teachers].map(([t, gs]) => html`<div class="row"><span class="row-main"><b>${t || 'Преподаватель не указан'}</b><small>${plural(gs.length, 'группа', 'группы', 'групп')}, ${plural(gs.reduce((n, g) => n + g.students.length, 0), 'ученик', 'ученика', 'учеников')}</small></span></div>`)}</div>
        ${found.twice.length > 0 && html`<p class="note"><b>Записаны в двух группах:</b> ${found.twice.map((t) => t.name).join(', ')}. Каждый появится один раз, в большей группе. В другой группе его можно добавить при отметке занятия.</p>`}
        ${found.payments && html`<p class="note">Оплаты из файла не загружаются, только списки.</p>`}`;
      $('#load', d).textContent = `Загрузить: ${plural(total, 'ученик', 'ученика', 'учеников')}`;
      $('#load', d).hidden = false;
    };
    onSubmit($('form', d), async () => {
      const r = await api('POST', '/api/school', { groups: found.groups });
      toast(`Добавлено: ${plural(r.students, 'ученик', 'ученика', 'учеников')}${r.skipped ? `. Уже были в списке: ${r.skipped}` : ''}`);
      filter = 'all'; query = ''; closeSheet(); go('#students');
    });
  });
}

export function importSheet() {
  openSheet('Список учеников', html`<form class="form">
    <p>Скопируйте столбцы из Excel или введите через точку с запятой: имя, группа, цена занятия, долг. Если оплачено вперёд, поставьте перед суммой минус.</p>
    <label>Каждый ученик с новой строки<textarea name="list" rows="8" required placeholder="Иваненко Мария; A2, вт и чт; 300; 0&#10;Петренко Олег; B1, пн и ср; 350; 700&#10;Сидоренко Яна; B1, пн и ср; 350; -1400"></textarea></label>
    <p class="muted" id="parsed"></p><p class="error" role="alert"></p><button class="btn primary big">Добавить всех</button></form>`, (d) => {
    const box = $('textarea', d);
    box.oninput = () => {
      const { students, bad } = parseList(box.value);
      $('#parsed', d).textContent = bad.length ? `Не понятны строки: ${bad.join(', ')}` : students.length ? `Будет добавлено: ${plural(students.length, 'ученик', 'ученика', 'учеников')}` : '';
    };
    onSubmit($('form', d), async ({ list }) => {
      const { students, bad } = parseList(list);
      if (bad.length) throw new Error(`Исправьте строки: ${bad.join(', ')}. Сумма должна быть числом.`);
      const r = await api('POST', '/api/students', { students });
      toast(`Добавлено: ${r.added}${r.skipped.length ? `. Уже были в списке: ${r.skipped.length}` : ''}`);
      filter = null; go('#students');
    });
  });
}

// ---------- выбор ученика ----------
export function picker(input, list, { onPick, onNew }) {
  const close = () => { list.hidden = true; list.innerHTML = ''; };
  const draw = () => {
    const q = searchKey(input.value);
    const found = app.state.students.filter((s) => searchKey(s.name).split(' ').some((w) => w.startsWith(q)) || searchKey(s.name).includes(q))
      .toSorted((a, b) => b.active - a.active || (q ? 0 : b.debt - a.debt)).slice(0, 7);
    const exact = found.some((s) => searchKey(s.name) === q);
    list.innerHTML = html`${found.map((s) => html`<button type="button" data-id="${s.id}"><b>${s.name}</b><small>${s.debt ? html`<span class="debt">долг ${money(s.debt)}</span>` : s.grp || 'долга нет'}</small></button>`)}
      ${q.length > 1 && !exact && html`<button type="button" data-new>${icon('plus')}<b>Новый ученик «${input.value.trim()}»</b></button>`}`;
    list.hidden = !list.children.length;
  };
  input.addEventListener('input', draw);
  input.addEventListener('focus', draw);
  input.addEventListener('blur', () => setTimeout(() => { if (!list.contains(document.activeElement)) close(); }, 150));
  list.addEventListener('pointerdown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    close();
    if (b.dataset.id) onPick(student(b.dataset.id)); else onNew(input.value.trim());
  });
  return { draw, close };
}

// ---------- приём оплаты ----------
export async function payScreen(main, id) {
  const chosen = id && student(id);
  main.innerHTML = html`<div class="narrow pay">
    <header class="page-head"><a class="icon-btn" href="${chosen ? `#s-${chosen.id}` : '#students'}" aria-label="Назад">${icon('back')}</a><h1>Принять оплату</h1></header>
    ${chosen ? payForm(chosen) : html`
      <div class="picker"><label class="search big">${icon('search')}<input id="who" placeholder="Кто платит?" aria-label="Кто платит?" autocomplete="off"></label><div class="picker-list" id="found" hidden></div></div>
      <a class="photo-link" href="#photo">${icon('camera')}<span><b>Сфотографировать бумажный акт</b><small>Запишет сразу всех, кто в нём расписался</small></span></a>`}
  </div>`;
  if (chosen) return wirePay(main, chosen);
  const input = $('#who');
  const p = picker(input, $('#found'), {
    onPick: (s) => go(`#pay-${s.id}`),
    onNew: (name) => newStudentSheet(name, async (key) => {
      const { students } = await api('GET', '/api/state');
      const added = students.find((s) => searchKey(s.name) === key);
      go(added ? `#pay-${added.id}` : '#pay');
    }),
  });
  input.focus();
  p.draw();
}

function payForm(s) {
  const suggested = s.debt || (s.price ?? 0) * 4;
  const choices = [[s.debt, 'Долг'], ...(s.debt ? [4, 8] : [1, 4, 8]).map((n) => [(s.price ?? 0) * n, lessonsCount(n)])].filter(([v]) => v > 0);
  return html`<form class="form pay-form">
    <div class="payer"><div><b>${s.name}</b><small class="${s.debt ? 'debt' : 'muted'}">${s.debt ? `Долг ${money(s.debt)} ${debtFor(s.owed)}` : capital(balanceText(s))}</small></div><a class="link" href="#pay">Другой ученик</a></div>
    <div class="field"><label for="sum">Сумма</label>
      <span class="money huge"><input id="sum" name="amount" inputmode="decimal" autocomplete="off" value="${suggested ? amount(suggested) : ''}" placeholder="0"><span>${app.state.settings.currency}</span></span>
      ${choices.length > 0 && html`<div class="chips">${choices.map(([v, label]) => html`<button type="button" data-sum="${v}">${label}${label === 'Долг' ? ` ${money(v)}` : ''}</button>`)}</div>`}
      <p class="after" id="after" aria-live="polite"></p></div>
    <div class="segment" role="radiogroup" aria-label="Как платят">
      <label><input type="radio" name="method" value="cash" checked><span>Наличные</span></label><label><input type="radio" name="method" value="card"><span>Карта</span></label></div>
    <div class="field" id="sign"><div class="field-head"><span>Подпись плательщика</span><button class="link" type="button" id="clear" hidden>Стереть</button></div>
      <div class="pad"><canvas aria-label="Поле для подписи"></canvas><span>Распишитесь здесь пальцем</span></div></div>
    ${app.state.bank && html`<p class="muted" id="cardhint" hidden>Переводы на счёт школы программа запишет сама. Здесь отмечайте только оплату картой через терминал.</p>`}
    <details><summary>Другая дата или комментарий</summary>
      <label>Дата оплаты<input type="date" name="op_date" max="${today.date}" value="${today.date}"></label>
      <label>Комментарий<input name="comment" maxlength="300"></label></details>
    <p class="error" role="alert"></p>
    <div class="submit"><button class="btn primary big" type="submit" id="save"></button><button class="link" type="button" id="unsigned" hidden>Записать без подписи</button></div>
  </form>`;
}

function wirePay(main, s) {
  const form = $('form', main);
  const sum = $('#sum');
  const button = $('#save');
  const clientId = uid();
  let unsigned = false;
  let duplicates = false;
  const pad = signaturePad($('canvas', form), (on) => {
    $('.pad', form).classList.toggle('signed', on);
    $('#clear').hidden = !on;
    if (on) { $('#unsigned').hidden = true; $('.error', form).textContent = ''; }
  });
  $('#clear').onclick = () => pad.clear();
  const update = () => {
    const v = parseMoney(sum.value);
    button.textContent = v ? `Записать ${money(v)}` : 'Записать оплату';
    if (!v) { $('#after').textContent = ''; return; }
    const left = s.debt - v;
    const over = s.advance - left;
    const n = s.price ? Math.floor(over / s.price) : 0;
    $('#after').textContent = left > 0 ? `Останется долг ${money(left)}` : left === 0 && s.debt ? 'Долга не останется' : `${s.debt ? 'Долг закроется, ' : ''}${n ? `${s.debt ? 'вперёд' : 'Вперёд'} будет оплачено ${lessonsCount(n)}` : `${s.debt ? 'в авансе' : 'В авансе'} будет ${money(over)}`}`;
  };
  sum.oninput = update;
  sum.onfocus = () => sum.select();
  $$('[data-sum]', form).forEach((b) => { b.onclick = () => { sum.value = amount(Number(b.dataset.sum)); update(); }; });
  form.addEventListener('change', () => { $('#sign').hidden = form.method.value === 'card'; if ($('#cardhint')) $('#cardhint').hidden = form.method.value !== 'card'; });
  update();

  const save = async (data) => {
    const value = readMoney(data.amount);
    const signature = data.method === 'cash' ? pad.value() : null;
    if (data.method === 'cash' && !signature && !unsigned) {
      $('#unsigned').hidden = false;
      $('#sign').scrollIntoView({ block: 'center', behavior: 'smooth' });
      throw new Error('Попросите расписаться в поле выше. Без подписи запись попадёт владельцу на проверку.');
    }
    try {
      const { ids } = await api('POST', '/api/payments', {
        allow_duplicates: duplicates,
        rows: [{ client_id: clientId, student_id: s.id, amount: value, method: data.method, op_date: data.op_date, comment: data.comment, signature }],
      });
      justSaved = ids[0];
      go(`#act-${ids[0]}`);
    } catch (e) {
      if (!e.data?.duplicates) throw e;
      duplicates = true;
      throw new Error(`Такая же оплата за этот день уже записана: чек №\u00a0${e.data.duplicates[0].id}. Если это вторая оплата, нажмите «Записать» ещё раз.`);
    }
  };
  onSubmit(form, save);
  $('#unsigned').onclick = () => { unsigned = true; form.requestSubmit(button); };
}

// ---------- акт ----------
let justSaved = null;
export async function actScreen(main, id) {
  const { operation: o, refunded, can_void } = await api('GET', `/api/operations/${id}`);
  const fresh = justSaved === o.id;
  justSaved = null;
  const s = o.student_id && student(o.student_id);
  const receipt = o.kind === 'payment' || o.kind === 'refund';
  const KIND = { expense: 'Расход из кассы', handover: 'Передача денег', count: 'Пересчёт кассы' };
  const facts = receipt ? [] : [
    ['Дата', dateFull(o.op_date)], o.kind === 'count' && ['Насчитали', money(o.counted)],
    [o.kind === 'handover' ? 'Отдал' : 'Касса', o.holder],
    o.recipient && ['Получил', `${o.recipient}${o.confirmed_at ? '' : ', ещё не подтвердил'}`],
    o.comment && ['Комментарий', o.comment],
  ].filter(Boolean);
  main.innerHTML = html`<div class="narrow">
    <header class="page-head no-print"><a class="icon-btn" href="${s ? `#s-${s.id}` : '#cash'}" aria-label="Назад">${icon('back')}</a><h1>${fresh ? 'Оплата записана' : o.kind === 'payment' ? 'Чек' : o.kind === 'refund' ? 'Возврат' : `Запись № ${o.id}`}</h1></header>
    ${fresh && s && html`<p class="done no-print ${s.debt ? '' : 'ok'}">${s.name}: ${s.debt ? `остался долг ${money(s.debt)}` : s.ahead ? `оплачено ещё ${lessonsCount(s.ahead)}` : 'долга нет'}</p>`}
    ${receipt ? receiptView(o) : html`<article class="act ${o.voided_at ? 'voided-act' : ''}">
      <p class="act-kind">${KIND[o.kind]}</p><p class="act-sum">${o.kind === 'count' ? (o.amount ? `${o.amount > 0 ? 'Излишек' : 'Недостача'} ${money(Math.abs(o.amount))}` : 'Всё сошлось') : money(o.amount)}</p>
      <dl class="facts">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl></article>`}
    <div class="no-print">
      ${refunded > 0 && html`<p class="note">По этому чеку возвращено ${money(refunded)}</p>`}
      ${o.kind === 'payment' && o.method === 'cash' && !o.signature && !o.paper_signed && html`<p class="note">${capital(proof(o))}</p>`}
      ${o.voided_at && html`<p class="void-note"><b>Отменено</b> ${o.voided_by}, ${dateName(o.voided_at.slice(0, 10))}: ${o.void_reason}</p>`}
      ${o.method === 'bank' && o.kind === 'payment' && html`<p class="muted from-bank">Платёж из банка. ${o.payer || 'Плательщик не указан'}${o.purpose && `: ${o.purpose}`}</p>`}
      ${o.photo_id && html`<div class="act-photo" id="photo"></div>`}</div>
    <div class="actions no-print">
      ${receipt && !o.voided_at && html`<button class="btn ${fresh ? 'primary' : ''}" type="button" id="send">Отправить чек</button>`}
      <button class="btn" type="button" id="print">${icon('print')}Распечатать</button>
      ${fresh && html`<a class="btn" href="#pay">Следующая оплата</a>`}
    </div>
    <p class="quiet no-print">
      ${o.kind === 'payment' && !o.voided_at && refunded < o.amount && html`<button class="link" type="button" id="refund">Вернуть деньги</button>`}
      ${can_void && html`<button class="link danger" type="button" id="void">Отменить запись</button>`}</p>
  </div>`;
  if ($('#send')) $('#send').onclick = () => sendReceipt(o).catch((e) => toast(e.message));
  $('#print').onclick = () => window.print();
  if (o.photo_id) blobUrl(`/api/photos/${o.photo_id}`).then((u) => { $('#photo').innerHTML = html`<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="Фото бумажного акта"></a>`; }).catch(() => $('#photo')?.remove());
  if ($('#void')) $('#void').onclick = () => openSheet('Отменить запись', html`<form class="form"><p>Запись останется в истории зачёркнутой, деньги из кассы и со счёта ученика уберутся.</p>
    <label>Почему отменяете<input name="reason" required maxlength="300" placeholder="Ошиблись в сумме"></label><p class="error" role="alert"></p><button class="btn danger big">Отменить запись</button></form>`, (d) =>
    onSubmit($('form', d), async (data) => { await api('POST', `/api/operations/${o.id}/void`, data); toast('Запись отменена'); render(); }));
  if ($('#refund')) $('#refund').onclick = () => {
    const clientId = uid();
    openSheet('Вернуть деньги', html`<form class="form"><label>Сумма возврата${moneyInput('amount', o.amount - refunded)}</label>
      <label>Причина<input name="comment" required maxlength="300" placeholder="Ученик прекратил занятия"></label>
      ${o.method === 'cash' && html`<div class="field"><div class="field-head"><span>Подпись получателя</span><button class="link" type="button" id="rclear" hidden>Стереть</button></div><div class="pad"><canvas aria-label="Поле для подписи"></canvas><span>Распишитесь здесь пальцем</span></div></div>`}
      <p class="error" role="alert"></p><button class="btn primary big">Записать возврат</button></form>`, (d) => {
      const pad = $('canvas', d) && signaturePad($('canvas', d), (on) => { $('.pad', d).classList.toggle('signed', on); $('#rclear', d).hidden = !on; });
      if (pad) $('#rclear', d).onclick = () => pad.clear();
      onSubmit($('form', d), async (data) => {
        const r = await api('POST', '/api/operations', { client_id: clientId, kind: 'refund', parent_id: o.id, amount: readMoney(data.amount), comment: data.comment, signature: pad?.value() ?? null });
        toast('Возврат записан'); go(`#act-${r.id}`);
      });
    });
  };
}
