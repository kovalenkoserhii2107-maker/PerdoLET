import { $, $$, amount, api, blobUrl, capital, closeSheet, dateFull, dateName, forMonths, html, icon, money, monthFull, monthName, monthShort,
  onSubmit, openSheet, parseMoney, plural, searchKey, shiftMonth, signaturePad, signatureSvg, thisMonth, toast, today, uid } from './lib.js';
import { app, go, render, student } from './app.js';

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
    <span class="row-main"><b>${s.name}</b><small>${capital(s.debt ? `${forMonths(s.unpaid)}, ${paid}` : paid)}${s.active ? '' : '. Больше не ходит'}</small></span>
    ${s.debt ? html`<span class="row-sum debt">${money(s.debt)}</span>`
      : s.advance ? html`<span class="row-sum ok">Аванс ${money(s.advance)}</span>`
      : !s.fee && s.active ? html`<span class="row-sum muted">Нет цены</span>`
      : html`<span class="row-sum ok">${icon('check')}<span class="sr">Оплачено</span></span>`}
  </a>`;
}

// ---------- карточка ученика ----------
async function detail(box, id) {
  box.innerHTML = html`<p class="loading">Открываю…</p>`;
  const { student: s, account, charges, operations } = await api('GET', `/api/students/${id}`);
  const payable = account.lines.filter((l) => !l.future && l.left > 0);
  const noFee = !charges.length;
  const paidTo = account.lines.filter((l) => l.month && l.charge && !l.left).at(-1)?.month;
  // Страница журнала на 12 клеток: прошлые месяцы и пустые клетки до конца года.
  const old = account.lines.slice(0, -12).some((l) => l.left);
  const shownLines = old ? [...account.lines] : account.lines.slice(-12);
  while (account.lines.length && shownLines.length % 12) {
    const last = shownLines.at(-1).month ?? shiftMonth(thisMonth(), -1);
    shownLines.push({ month: shiftMonth(last, 1), charge: account.fee, paid: 0, left: account.fee, note: '', future: true, blank: true });
  }

  box.innerHTML = html`
    <header class="detail-head">
      <a class="icon-btn only-narrow" href="#students" aria-label="К списку">${icon('back')}</a>
      <div><h1>${s.name}</h1><p class="muted">${[s.grp, s.phone].filter(Boolean).join(', ') || 'Группа не указана'}${s.active ? '' : '. Больше не ходит'}</p></div>
      <button class="link" type="button" id="edit">Изменить</button>
    </header>

    <div class="status ${account.debt ? 'is-debt' : noFee ? 'is-none' : 'is-ok'}">
      ${noFee ? html`<p class="status-main">Стоимость не указана</p><p>Укажите, сколько стоит месяц, и программа начнёт считать долг.</p>`
        : account.debt ? html`<p class="status-main">Долг ${money(account.debt)}</p><p>${capital(forMonths(payable))}</p>`
        : html`<p class="status-main">Долга нет</p><p>${account.advance ? `Аванс ${money(account.advance)}` : paidTo ? `Оплачено по ${monthFull(paidTo)}` : 'Начислений пока нет'}</p>`}
    </div>
    <div class="actions">
      ${noFee ? html`<button class="btn primary" type="button" id="fee">Указать стоимость</button><a class="btn" href="#pay-${s.id}">Принять оплату</a>`
        : html`<a class="btn primary" href="#pay-${s.id}">Принять оплату</a>${account.debt > 0 && html`<button class="btn" type="button" id="remind">Напомнить</button>`}`}
    </div>

    ${shownLines.length > 0 && html`<h2>По месяцам</h2>
      <div class="months">${shownLines.map(monthCell)}</div>
      <p class="muted">${account.fee ? html`Месяц стоит ${money(account.fee)}. ` : ''}<button class="link" type="button" id="fee">Изменить стоимость</button></p>`}

    <h2>Оплаты</h2>
    ${operations.length ? html`<div class="rows">${operations.map(paymentRow)}</div>` : html`<p class="nothing">Оплат ещё не было.</p>`}
    ${charges.length > 0 && html`<details class="history"><summary>История изменений стоимости</summary><ul>${charges.map((c) => html`<li>${chargeText(c)}<small>${c.author}, ${dateName(c.created_at.slice(0, 10))}${c.note && `. ${capital(c.note)}`}</small></li>`)}</ul></details>`}`;

  $('#edit').onclick = () => editStudentSheet(s);
  $('#fee').onclick = () => feeSheet(s, account);
  if ($('#remind')) $('#remind').onclick = () => remind(s, account, payable);
  $$('.month', box).forEach((b, i) => { b.onclick = () => monthSheet(s, shownLines[i]); });
}

function monthCell(l) {
  const state = !l.charge ? 'free' : !l.left ? 'paid' : l.future ? 'later' : l.paid ? 'part' : 'owed';
  const label = l.month ? monthShort(l.month) : 'Раньше';
  const words = { free: 'без оплаты', paid: 'оплачено', later: 'ещё не наступил', part: `осталось ${money(l.left)}`, owed: `долг ${money(l.left)}` }[state];
  return html`<button class="month ${state}" type="button" style="--part:${l.charge ? Math.round((l.paid / l.charge) * 100) : 0}%" aria-label="${l.month ? monthFull(l.month) : 'Долг до начала учёта'}: ${words}">
    <span>${label}</span><b>${state === 'paid' ? icon('check') : l.blank ? '' : state === 'free' ? '–' : amount(l.left)}</b></button>`;
}

export const proof = (o) => (o.has_signature ? 'есть подпись' : o.paper_signed ? 'подпись на бумаге' : o.photo_id ? 'есть фото' : 'без подписи');

function paymentRow(o) {
  const refund = o.kind === 'refund';
  return html`<a class="row ${o.voided_at ? 'voided' : ''}" href="#act-${o.id}">
    <span class="row-main"><b>${capital(dateName(o.op_date))}</b><small>${refund ? 'Возврат' : o.method === 'cash' ? 'Наличные' : 'Карта'}${o.voided_at ? ', отменено' : refund ? `, ${o.comment}` : o.method === 'cash' ? `, ${proof(o)}` : ''}</small></span>
    <span class="row-sum">${refund ? '−' : ''}${money(o.amount)}</span></a>`;
}

function chargeText(c) {
  if (c.kind === 'opening') return `Долг до начала учёта: ${money(c.amount)}`;
  if (c.kind === 'month') return `${capital(monthFull(c.month))}: ${money(c.amount)}`;
  return c.amount ? `С месяца «${monthFull(c.month)}»: ${money(c.amount)} в месяц` : `С месяца «${monthFull(c.month)}»: без оплаты`;
}

async function remind(s, account, payable) {
  const message = `Здравствуйте! Напоминаем об оплате занятий английским. ${s.name}: к оплате ${money(account.debt)} ${forMonths(payable)}. ${app.state.settings.school}`;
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

const monthOptions = (from, count, selected) =>
  Array.from({ length: count }, (_, i) => shiftMonth(from, i)).map((m) => html`<option value="${m}" ${m === selected && html`selected`}>${capital(monthName(m))} ${m.slice(0, 4)}</option>`);

function monthSheet(s, l) {
  const title = l.month ? capital(monthFull(l.month)) : 'Долг до начала учёта';
  openSheet(title, html`
    <dl class="facts"><div><dt>Начислено</dt><dd>${money(l.charge)}</dd></div><div><dt>Оплачено</dt><dd>${money(l.paid)}</dd></div>
    <div><dt>Осталось</dt><dd class="${l.left && !l.future ? 'debt' : ''}">${money(l.left)}</dd></div></dl>
    ${l.note && l.month && html`<p class="muted">${capital(l.note)}</p>`}
    <form class="form"><label>${l.month ? 'Другая сумма за этот месяц' : 'Сумма долга'}${moneyInput('amount', l.charge)}</label>
    <label>Причина<input name="note" maxlength="300" placeholder="${l.month ? 'Болел две недели, скидка' : 'Уточнили долг'}"></label>
    <p class="error" role="alert"></p><button class="btn primary big">Сохранить сумму</button></form>`, (d) => {
    onSubmit($('form', d), async (data) => {
      await api('POST', `/api/students/${s.id}/charges`, { kind: l.month ? 'month' : 'opening', month: l.month, amount: readMoney(data.amount, { zero: true }), note: data.note });
      toast('Сумма изменена'); render();
    });
  });
}

function feeSheet(s, account) {
  const now = thisMonth();
  openSheet('Стоимость занятий', html`<form class="form">
    <label>Сколько стоит месяц${moneyInput('amount', account.fee)}</label>
    <label>С какого месяца<select name="month">${monthOptions(shiftMonth(now, -11), 15, now)}</select></label>
    <label>Причина, если стало меньше<input name="note" maxlength="300" placeholder="Скидка за второго ребёнка"></label>
    <p class="error" role="alert"></p><button class="btn primary big">Сохранить стоимость</button></form>`, (d) => {
    onSubmit($('form', d), async (data) => {
      await api('POST', `/api/students/${s.id}/charges`, { kind: 'fee', month: data.month, amount: readMoney(data.amount, { zero: true }), note: data.note });
      toast('Стоимость сохранена'); render();
    });
  });
}

function editStudentSheet(s) {
  openSheet('Данные ученика', html`<form class="form" id="data">
    <label>Фамилия и имя<input name="name" required maxlength="100" value="${s.name}"></label>
    <label>Группа<input name="grp" maxlength="60" value="${s.grp}"></label>
    <label>Телефон<input name="phone" type="tel" maxlength="30" value="${s.phone}"></label>
    <p class="error" role="alert"></p><button class="btn primary big">Сохранить</button></form>
    ${s.active ? html`<hr><form class="form" id="leave"><label>Ученик больше не ходит с месяца<select name="month">${monthOptions(shiftMonth(thisMonth(), -2), 5, shiftMonth(thisMonth(), 1))}</select></label>
      <p class="muted">Новый долг начисляться перестанет. Старый долг и все оплаты останутся.</p>
      <p class="error" role="alert"></p><button class="btn">Остановить начисления</button></form>`
    : html`<p class="muted">Ученик не ходит. Чтобы вернуть его, укажите стоимость занятий.</p>`}`, (d) => {
    onSubmit($('#data', d), async (data) => { await api('PATCH', `/api/students/${s.id}`, data); toast('Данные сохранены'); render(); });
    if ($('#leave', d)) onSubmit($('#leave', d), async (data) => { await api('POST', `/api/students/${s.id}/charges`, { kind: 'leave', month: data.month }); toast('Начисления остановлены'); render(); });
  });
}

export function newStudentSheet(name, onAdded) {
  const now = thisMonth();
  const usual = commonFee();
  openSheet('Новый ученик', html`<form class="form">
    <label>Фамилия и имя<input name="name" required maxlength="100" value="${name}" autocomplete="off"></label>
    <label>Сколько стоит месяц${moneyInput('fee', usual)}</label>
    <label>Ходит с месяца<select name="from">${monthOptions(shiftMonth(now, -11), 13, now)}</select></label>
    <details><summary>Группа, телефон, старый долг</summary>
      <label>Группа<input name="grp" maxlength="60"></label>
      <label>Телефон<input name="phone" type="tel" maxlength="30"></label>
      <label>Долг за прошлое время${moneyInput('opening', 0)}</label></details>
    <p class="error" role="alert"></p><button class="btn primary big">Добавить ученика</button></form>`, (d) => {
    onSubmit($('form', d), async (data) => {
      await api('POST', '/api/students', { students: [{ ...data, fee: readMoney(data.fee, { zero: true }), opening: readMoney(data.opening, { zero: true }) }] });
      const key = searchKey(data.name.replace(/\s+/g, ' '));
      closeSheet(); toast('Ученик добавлен');
      if (onAdded) return onAdded(key);
      query = ''; filter = 'all'; go('#students');
    });
  });
}
function commonFee() {
  const count = new Map();
  for (const s of app.state.students) if (s.fee) count.set(s.fee, (count.get(s.fee) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** Строка списка: «Имя; группа; стоимость; долг». Из Excel приходит через табуляцию. */
export function parseList(textValue) {
  const students = [];
  const bad = [];
  textValue.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const [name, grp = '', fee = '', opening = ''] = line.split(/\t|;/).map((c) => c.trim());
    const f = fee ? parseMoney(fee) : 0;
    const o = opening ? parseMoney(opening) : 0;
    if (name.length < 2 || f === null || o === null) bad.push(i + 1);
    else students.push({ name, grp, fee: f, opening: o });
  });
  return { students, bad };
}

export function importSheet() {
  openSheet('Список учеников', html`<form class="form">
    <p>Скопируйте столбцы из Excel или введите через точку с запятой: имя, группа, стоимость месяца, старый долг.</p>
    <label>Каждый ученик с новой строки<textarea name="list" rows="8" required placeholder="Иваненко Мария; A2 вечер; 2000; 0&#10;Петренко Олег; B1; 2400; 1200"></textarea></label>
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
  const suggested = s.debt || s.fee;
  const choices = [[s.debt, 'Долг'], [s.fee, 'Месяц']].filter(([v]) => v > 0);
  return html`<form class="form pay-form">
    <div class="payer"><div><b>${s.name}</b><small class="${s.debt ? 'debt' : 'muted'}">${s.debt ? `Долг ${money(s.debt)} ${forMonths(s.unpaid)}` : s.advance ? `Аванс ${money(s.advance)}` : 'Долга нет'}</small></div><a class="link" href="#pay">Другой ученик</a></div>
    <div class="field"><label for="sum">Сумма</label>
      <span class="money huge"><input id="sum" name="amount" inputmode="decimal" autocomplete="off" value="${suggested ? amount(suggested) : ''}" placeholder="0"><span>${app.state.settings.currency}</span></span>
      ${choices.length === 2 && choices[0][0] !== choices[1][0] && html`<div class="chips">${choices.map(([v, label]) => html`<button type="button" data-sum="${v}">${label} ${money(v)}</button>`)}</div>`}
      <p class="after" id="after" aria-live="polite"></p></div>
    <div class="segment" role="radiogroup" aria-label="Как платят">
      <label><input type="radio" name="method" value="cash" checked><span>Наличные</span></label><label><input type="radio" name="method" value="card"><span>Карта</span></label></div>
    <div class="field" id="sign"><div class="field-head"><span>Подпись плательщика</span><button class="link" type="button" id="clear" hidden>Стереть</button></div>
      <div class="pad"><canvas aria-label="Поле для подписи"></canvas><span>Распишитесь здесь пальцем</span></div></div>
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
    $('#after').textContent = !s.fee && !s.debt ? '' : left > 0 ? `Останется долг ${money(left)}` : left === 0 ? 'Долга не останется' : `${s.debt ? 'Долг закроется, ещё ' : ''}${money(-left)} ${s.debt ? 'пойдёт в аванс' : 'пойдёт в счёт следующих месяцев'}`;
  };
  sum.oninput = update;
  sum.onfocus = () => sum.select();
  $$('[data-sum]', form).forEach((b) => { b.onclick = () => { sum.value = amount(Number(b.dataset.sum)); update(); }; });
  form.addEventListener('change', () => { $('#sign').hidden = form.method.value === 'card'; });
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
      throw new Error(`Такая же оплата за этот день уже записана: акт №\u00a0${e.data.duplicates[0].id}. Если это вторая оплата, нажмите «Записать» ещё раз.`);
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
  const KIND = { payment: 'Оплата занятий', refund: 'Возврат денег', expense: 'Расход из кассы', handover: 'Передача денег', count: 'Пересчёт кассы' };
  const facts = [
    o.student && ['Ученик', o.student], ['Дата', dateFull(o.op_date)],
    (o.kind === 'payment' || o.kind === 'refund') && ['Способ', o.method === 'cash' ? 'Наличные' : 'Карта'],
    o.kind === 'count' && ['Насчитали', money(o.counted)],
    [{ payment: 'Принял', refund: 'Вернул', expense: 'Касса', handover: 'Отдал', count: 'Касса' }[o.kind], o.holder],
    o.recipient && ['Получил', `${o.recipient}${o.confirmed_at ? '' : ', ещё не подтвердил'}`],
    o.comment && ['Комментарий', o.comment],
    refunded > 0 && ['Из них возвращено', money(refunded)],
  ].filter(Boolean);
  main.innerHTML = html`<div class="narrow">
    <header class="page-head no-print"><a class="icon-btn" href="${s ? `#s-${s.id}` : '#cash'}" aria-label="Назад">${icon('back')}</a><h1>${fresh ? 'Оплата записана' : `Акт № ${o.id}`}</h1></header>
    ${fresh && s && html`<p class="done ${s.debt ? '' : 'ok'}">${s.name}: ${s.debt ? `остался долг ${money(s.debt)}` : s.advance ? `долга нет, аванс ${money(s.advance)}` : 'долга нет'}</p>`}
    <article class="act ${o.voided_at ? 'voided-act' : ''}">
      <header><p>${app.state.settings.school}</p><p>Акт № ${o.id}</p></header>
      <p class="act-kind">${KIND[o.kind]}</p><p class="act-sum">${o.kind === 'count' ? (o.amount ? `${o.amount > 0 ? 'Излишек' : 'Недостача'} ${money(Math.abs(o.amount))}` : 'Всё сошлось') : money(o.amount)}</p>
      <dl class="facts">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
      ${o.signature ? html`<div class="act-sign">${signatureSvg(o.signature)}<small>Подпись</small></div>` : o.kind === 'payment' && o.method === 'cash' && html`<p class="muted">${capital(proof(o))}</p>`}
      ${o.photo_id && html`<div class="act-photo no-print" id="photo"></div>`}
      ${o.voided_at && html`<p class="void-note"><b>Отменено</b> ${o.voided_by}, ${dateName(o.voided_at.slice(0, 10))}: ${o.void_reason}</p>`}
    </article>
    <div class="actions no-print">
      ${fresh && html`<a class="btn primary" href="#pay">Следующая оплата</a>`}
      <button class="btn" type="button" id="print">${icon('print')}Распечатать</button>
    </div>
    <p class="quiet no-print">
      ${o.kind === 'payment' && !o.voided_at && refunded < o.amount && html`<button class="link" type="button" id="refund">Вернуть деньги</button>`}
      ${can_void && html`<button class="link danger" type="button" id="void">Отменить запись</button>`}</p>
  </div>`;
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
