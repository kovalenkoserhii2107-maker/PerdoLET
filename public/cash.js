import { $, $$, api, capital, dateFull, dateName, html, icon, METHODS, money, monthFull, onSubmit, openSheet, closeSheet, plural, shiftDate, signatureSvg, thisMonth, toast, today, uid } from './lib.js';
import { app, go, logout, render } from './app.js';
import { inboxNotice, syncBank, bankStatus } from './inbox.js';
import { debtorsNotice } from './reports.js';
import { importSheet, schoolFileSheet, moneyInput, proof, readMoney } from './students.js';

let span = 'day';
const SPANS = { day: 'Сегодня', week: '7 дней', month: 'Месяц' };
const bounds = () => [{ day: today.date, week: shiftDate(today.date, -6), month: `${thisMonth()}-01` }[span], today.date];

export async function cashScreen(main) {
  const { cash, users, user, incoming, outgoing, attention, changes } = app.state;
  const owner = user.role === 'owner';
  const [from, to] = bounds();
  const [{ operations }, report] = await Promise.all([api('GET', `/api/operations?from=${from}&to=${to}`), owner && api('GET', `/api/month?m=${thisMonth()}`)]);
  const others = users.filter((u) => u.active && u.id !== user.id && u.role !== 'teacher');
  const holders = owner ? users.filter((u) => u.id !== user.id && u.role !== 'teacher' && (u.active || u.balance)) : [];
  const sum = (kind, method) => (report?.totals ?? []).filter((t) => t.kind === kind && (!method || t.method === method)).reduce((n, t) => n + t.sum, 0);
  const taken = (method) => operations.filter((o) => !o.voided_at && o.kind === 'payment' && o.method === method).reduce((n, o) => n + o.amount, 0);

  main.innerHTML = html`<div class="wide">
    <section class="box-now band"><p>${owner && holders.length ? 'Наличные у вас' : 'Наличные в кассе'}</p><h1 class="${cash.balance < 0 ? 'debt' : ''}">${money(cash.balance)}</h1>
      ${outgoing.map((o) => html`<p class="muted">${money(o.amount)} ждут подтверждения: ${o.recipient}. <a class="link" href="#act-${o.id}">Открыть</a></p>`)}
      <div class="actions"><button class="btn" type="button" id="expense">Записать расход</button>
      ${others.length > 0 && html`<button class="btn" type="button" id="handover">Сдать деньги</button>`}
      <button class="btn" type="button" id="count">Пересчитать кассу</button></div></section>

    ${inboxNotice()}${debtorsNotice()}
    ${incoming.map((o) => html`<section class="incoming"><div><b>${o.holder} передаёт вам ${money(o.amount)}</b><small>Пересчитайте деньги и подтвердите</small></div>
      <div class="actions"><button class="btn primary" type="button" data-confirm="${o.id}">Получил</button><button class="btn" type="button" data-reject="${o.id}">Не получил</button></div></section>`)}

    ${holders.length > 0 && html`<h2>Наличные у сотрудников</h2><div class="rows">${holders.map((u) => html`<div class="row"><span class="row-main"><b>${u.name}</b></span><span class="row-sum ${u.balance < 0 ? 'debt' : ''}">${money(u.balance)}</span>${u.balance > 0 && html`<button class="link" type="button" data-collect="${u.id}">Забрать</button>`}</div>`)}</div>`}

    ${owner && html`<h2>${capital(monthFull(thisMonth()))}</h2><dl class="facts month-facts"><div><dt>Принято наличными</dt><dd>${money(sum('payment', 'cash'))}</dd></div><div><dt>Поступило на счёт</dt><dd>${money(sum('payment', 'bank'))}</dd></div><div><dt>Принято картой</dt><dd>${money(sum('payment', 'card'))}</dd></div>
      <div><dt>Проведено занятий: ${report.lessons.n}</dt><dd>${money(report.lessons.sum)}</dd></div>
      <div><dt>Расходы</dt><dd>${money(sum('expense'))}</dd></div><div><dt>Возвраты</dt><dd>${money(sum('refund'))}</dd></div></dl>`}

    <div class="rows reports"><a class="row" href="#table"><span class="row-main"><b>Оплаты по группам</b><small>Кто заплатил в этом месяце, когда и сколько</small></span></a>
      <a class="row" href="#debtors"><span class="row-main"><b>Должники</b><small>У кого не оплачены занятия на конец месяца</small></span></a>
      ${owner && html`<a class="row" href="#salary"><span class="row-main"><b>Зарплата преподавателей</b><small>Процент по числу детей в группе</small></span></a>`}</div>

    ${attention.length + changes.length > 0 && html`<details class="history attention"><summary>Стоит проверить: ${attention.length + changes.length}</summary><ul>
      ${attention.map((o) => html`<li><a href="#act-${o.id}">${o.voided_at ? `Отменено: ${o.student ?? o.comment}, ${money(Math.abs(o.amount))}` : o.kind === 'count' ? `${o.amount > 0 ? 'Излишек' : 'Недостача'} ${money(Math.abs(o.amount))}` : `Без подписи: ${o.student}, ${money(o.amount)}`}</a><small>${o.voided_at ? `${o.voided_by}: ${o.void_reason}` : `${o.holder}, ${dateName(o.op_date)}${o.comment && `. ${o.comment}`}`}</small></li>`)}
      ${changes.map((c) => html`<li><a href="#s-${c.student_id}">${c.student}: ${changeText(c)}</a><small>${c.author}, ${dateName(c.created_at.slice(0, 10))}${c.note && `. ${c.note}`}</small></li>`)}</ul></details>`}

    <div class="journal-head"><h2>Движение денег</h2><div class="segment" role="group" aria-label="За какое время">${Object.entries(SPANS).map(([k, v]) => html`<button type="button" data-span="${k}" aria-pressed="${k === span}">${v}</button>`)}</div></div>
    ${operations.length ? html`<p class="muted">Принято наличными ${money(taken('cash'))}${taken('card') ? `, картой ${money(taken('card'))}` : ''}${taken('bank') ? `, на счёт ${money(taken('bank'))}` : ''}</p><div class="rows">${operations.map((o) => journalRow(o, user.id))}</div>
      <p class="quiet"><a class="link" href="#print-${from}-${to}">Общий акт для печати</a> <a class="link" href="/api/export.csv?from=${from}&to=${to}" id="csv">Скачать для Excel</a></p>`
      : html`<p class="nothing">${span === 'day' ? 'Сегодня движения денег ещё не было.' : 'За это время записей нет.'}</p>`}
  </div>`;

  $$('[data-span]', main).forEach((b) => { b.onclick = () => { span = b.dataset.span; render(); }; });
  $$('[data-confirm]', main).forEach((b) => { b.onclick = async () => { b.disabled = true; try { await api('POST', `/api/operations/${b.dataset.confirm}/confirm`, {}); toast('Деньги приняты'); } catch (e) { toast(e.message); } render(); }; });
  $$('[data-reject]', main).forEach((b) => { b.onclick = () => openSheet('Деньги не получены', html`<form class="form"><p>Передача отменится, деньги останутся за тем, кто их отдавал.</p><label>Что случилось<input name="reason" required maxlength="300"></label><p class="error" role="alert"></p><button class="btn primary big">Отменить передачу</button></form>`, (d) =>
    onSubmit($('form', d), async (data) => { await api('POST', `/api/operations/${b.dataset.reject}/void`, data); toast('Передача отменена'); render(); })); });
  const form = (title, fields, send, button) => {
    const clientId = uid();
    openSheet(title, html`<form class="form">${fields}<p class="error" role="alert"></p><button class="btn primary big">${button}</button></form>`, (d) => {
      onSubmit($('form', d), async (data) => { await api('POST', '/api/operations', { client_id: clientId, ...send(data) }); closeSheet(); toast('Записано'); render(); });
    });
  };
  const free = cash.balance - cash.pending;
  $('#expense').onclick = () => form('Записать расход', html`<label>Сумма${moneyInput('amount', 0)}</label><label>На что потратили<input name="comment" required maxlength="300" placeholder="Бумага для принтера"></label>`,
    (d) => ({ kind: 'expense', amount: readMoney(d.amount), comment: d.comment }), 'Записать расход');
  if ($('#handover')) $('#handover').onclick = () => form('Сдать деньги', html`<label>Сколько отдаёте${moneyInput('amount', Math.max(0, free))}</label>
    <label>Кому<select name="to_id">${others.toSorted((a, b) => (b.role === 'owner') - (a.role === 'owner')).map((u) => html`<option value="${u.id}">${u.name}</option>`)}</select></label><p class="muted">Деньги уйдут из вашей кассы, когда получатель нажмёт «Получил».</p>`,
    (d) => ({ kind: 'handover', amount: readMoney(d.amount), to_id: Number(d.to_id) }), 'Сдать деньги');
  $$('[data-collect]', main).forEach((b) => { b.onclick = () => {
    const u = users.find((x) => x.id === Number(b.dataset.collect));
    form(`Забрать деньги: ${u.name}`, html`<label>Сколько забираете${moneyInput('amount', u.balance)}</label><p class="muted">Пересчитайте деньги. Они перейдут в вашу кассу${u.telegram ? ', а сотруднику придёт сообщение в Telegram' : ''}.</p>`,
      (d) => ({ kind: 'collect', from_id: u.id, amount: readMoney(d.amount) }), 'Деньги у меня');
  }; });
  $('#count').onclick = () => {
    form('Пересчитать кассу', html`<p>По записям должно быть ${money(cash.balance)}.</p><label>Сколько насчитали${moneyInput('counted', 0)}</label><label>Если не сходится, почему<input name="comment" maxlength="300" placeholder="Не было сдачи"></label>`,
      (d) => ({ kind: 'count', counted: readMoney(d.counted || 'пусто', { zero: true }), expected: cash.balance, comment: d.comment }), 'Сохранить пересчёт');
  };
}

function changeText(c) {
  if (c.lesson_date) return `занятие ${dateName(c.lesson_date)}, ${money(c.previous)}, ${c.amount === null ? 'убрано' : `стало ${money(c.amount)}`}`;
  if (c.kind === 'price') return `цена занятия ${money(c.previous)}, стала ${money(c.amount)}`;
  return c.amount < 0 ? `аванс на начало учёта ${money(-c.amount)}` : `долг на начало ${money(c.previous)}, стал ${money(c.amount)}`;
}

function journalRow(o, me) {
  const received = o.kind === 'handover' && o.to_id === me;
  const title = { payment: o.student, refund: `Возврат: ${o.student}`, expense: o.comment, handover: received ? `Получено: ${o.holder}` : `Сдано: ${o.recipient}`, count: 'Пересчёт кассы' }[o.kind];
  const note = o.voided_at ? 'отменено' : { payment: o.method === 'cash' ? `наличные, ${proof(o)}` : METHODS[o.method].toLowerCase(), refund: o.comment, expense: 'расход', handover: o.confirmed_at ? 'подтверждено' : 'ждёт подтверждения', count: o.amount === 0 ? 'всё сошлось' : o.amount > 0 ? 'излишек' : 'недостача' }[o.kind];
  const plus = o.kind === 'payment' || received || (o.kind === 'count' && o.amount > 0);
  const value = o.kind === 'count' && !o.amount ? money(o.counted) : `${plus ? '+' : '−'}${money(Math.abs(o.amount))}`;
  return html`<a class="row ${o.voided_at ? 'voided' : ''}" href="#act-${o.id}"><span class="row-main"><b>${title}</b><small>${capital(span === 'day' ? note : `${dateName(o.op_date)}, ${note}`)}</small></span><span class="row-sum ${plus && !o.voided_at ? 'ok' : ''}">${value}</span></a>`;
}

// ---------- печать ----------
const printHead = (back) => html`<header class="page-head no-print"><a class="icon-btn" href="${back}" aria-label="Назад">${icon('back')}</a><button class="btn primary" type="button" id="print">${icon('print')}Распечатать</button></header>`;

export async function printScreen(main, from, to) {
  const { operations } = await api('GET', `/api/operations?from=${from}&to=${to}&full=1`);
  const rows = operations.filter((o) => o.kind === 'payment' && o.method === 'cash' && !o.voided_at).reverse();
  main.innerHTML = html`<div class="paper">${printHead('#cash')}
    <h1>Акт приёма наличных</h1><p>${app.state.settings.school}. ${from === to ? dateFull(from) : `С ${dateFull(from)} по ${dateFull(to)}`}</p>
    ${rows.length ? html`<table><thead><tr><th>№</th><th>Дата</th><th>Ученик</th><th class="num">Сумма</th><th>Подпись</th><th>Принял</th></tr></thead>
    <tbody>${rows.map((o) => html`<tr><td>${o.id}</td><td>${o.op_date.split('-').reverse().join('.')}</td><td>${o.student}</td><td class="num">${money(o.amount)}</td><td>${o.signature ? signatureSvg(o.signature) : o.paper_signed ? 'На бумаге' : ''}</td><td>${o.holder}</td></tr>`)}</tbody>
    <tfoot><tr><td colspan="3">Итого: ${plural(rows.length, 'оплата', 'оплаты', 'оплат')}</td><td class="num">${money(rows.reduce((n, o) => n + o.amount, 0))}</td><td></td><td></td></tr></tfoot></table>` : html`<p>Оплат наличными за это время не было.</p>`}</div>`;
  $('#print').onclick = () => window.print();
}

export async function blankScreen(main) {
  const list = app.state.students.filter((s) => s.active);
  main.innerHTML = html`<div class="paper">${printHead('#more')}<h1>Акт приёма наличных</h1><p>${app.state.settings.school}. Дата: ____________________</p>
    <table class="blank"><thead><tr><th>Ученик</th><th>К оплате</th><th>Оплачено</th><th>Подпись</th></tr></thead>
    <tbody>${list.map((s) => html`<tr><td>${s.name}</td><td>${s.debt ? money(s.debt) : ''}</td><td></td><td></td></tr>`)}${[1, 2, 3].map(() => html`<tr><td></td><td></td><td></td><td></td></tr>`)}</tbody></table></div>`;
  $('#print').onclick = () => window.print();
}

// ---------- настройки ----------
export async function moreScreen(main) {
  const { user, users, settings } = app.state;
  const owner = user.role === 'owner';
  const teacher = user.role === 'teacher';
  const ROLES = { owner: 'Владелец', staff: 'Администратор', teacher: 'Преподаватель' };
  main.innerHTML = html`<div class="narrow">
    <header class="page-head"><a class="icon-btn" href="#students" aria-label="Назад">${icon('back')}</a><h1>Настройки</h1></header>
    ${!teacher && html`<div class="rows">${owner && html`<button class="row" type="button" id="schoolfile"><span class="row-main"><b>Загрузить группы из Excel</b><small>Преподаватели, группы и ученики из вашей таблицы</small></span></button>`}<button class="row" type="button" id="import"><span class="row-main"><b>Вставить список учеников</b><small>Из Excel или текстом</small></span></button>
      <a class="row" href="#blank"><span class="row-main"><b>Распечатать бланк акта</b><small>С именами учеников, чтобы заполнять ручкой и фотографировать</small></span></a></div>`}
    ${owner && html`<h2>Сотрудники</h2><div class="rows">${users.map((u) => html`<div class="row"><span class="row-main"><b>${u.name}</b><small>${ROLES[u.role]}${u.telegram ? ', Telegram подключён' : ''}${u.active ? '' : ', вход закрыт'}</small></span><button class="link" type="button" data-user="${u.id}">Управлять</button></div>`)}</div>
      <div class="actions"><button class="btn" type="button" id="adduser">${icon('plus')}Добавить администратора</button><button class="btn" type="button" id="addteacher">${icon('plus')}Добавить преподавателя</button></div>
      <h2>Ведомости через Telegram</h2>
      ${!app.state.bot ? html`<p class="muted">Бот ещё не подключён. Его добавляют при установке приложения.</p>`
        : !settings.bot ? html`<p>Сотрудник отправляет боту фото журнала, а программа записывает оплаты.</p><button class="btn" type="button" id="bot">Включить бота</button>`
        : html`<p>Бот @${settings.bot} работает. Чтобы подключить сотрудника, нажмите «Управлять» рядом с его именем.</p>`}
      <form class="form" id="paper"><label>Записывать оплаты из журнала начиная с<input type="date" name="paper_from" max="${app.state.today}" value="${settings.paper_from ?? ''}"></label><p class="muted">Если дата не указана, записи старше месяца ждут вашей проверки. Укажите начало учебного года, чтобы загрузить старые страницы.</p><p class="error" role="alert"></p><button class="btn">Сохранить дату</button></form>
      <h2>ПриватБанк</h2>
      ${!app.state.bank ? html`<p class="muted">Банк ещё не подключён. Токен добавляют при установке приложения.</p>`
        : html`<p>${bankStatus()} Платежи загружаются сами каждые 10 минут.</p>
          <form class="form" id="bank"><label>Учитывать платежи начиная с<input type="date" name="from" required max="${app.state.today}" value="${settings.bank_from ?? app.state.today}"></label><p class="muted">Не выбирайте дату раньше начала учёта: старые платежи уже вошли в остатки учеников.</p><button class="btn">Загрузить платежи</button></form>`}
      <h2>Школа</h2><form class="form" id="school"><label>Название<input name="school" required maxlength="80" value="${settings.school}"></label><label>Валюта<input name="currency" required maxlength="5" value="${settings.currency}"></label>
      <h2>Данные для чека</h2><p class="muted">Заполненные строки появятся вверху каждого чека.</p>
      <label>Кто получает оплату<input name="seller" maxlength="120" value="${settings.seller}" placeholder="ФОП Иваненко И. И."></label><label>Налоговый код<input name="tax_id" maxlength="120" value="${settings.tax_id}"></label>
      <label>Адрес<input name="address" maxlength="120" value="${settings.address}"></label><label>Телефон<input name="phone" type="tel" maxlength="120" value="${settings.phone}"></label><p class="error" role="alert"></p><button class="btn">Сохранить</button></form>`}
    <p class="quiet">Вы вошли как ${user.name}. <button class="link" type="button" id="exit">Выйти</button></p></div>`;
  if (!teacher) $('#import').onclick = importSheet;
  $('#exit').onclick = logout;
  if (!owner) return;
  $('#schoolfile').onclick = schoolFileSheet;
  onSubmit($('#paper'), async ({ paper_from }) => { await api('PATCH', '/api/settings', { ...settings, paper_from }); toast('Сохранено'); render(); });
  if ($('#bot')) $('#bot').onclick = async (e) => { e.target.disabled = true; try { await api('POST', '/api/bot', {}); toast('Бот включён'); } catch (err) { toast(err.message); } render(); };
  if ($('#bank')) onSubmit($('#bank'), async ({ from }) => syncBank($('#bank .btn'), from));
  const showCode = (name, code) => openSheet(`Код входа: ${name}`, html`<p class="code">${code}</p><p>Передайте код лично. Его нужно ввести один раз на каждом телефоне или компьютере. После закрытия окна код больше не покажется, но можно выдать новый.</p>`, () => $('#sheet').addEventListener('close', render, { once: true }));
  $('#adduser').onclick = () => openSheet('Новый администратор', html`<form class="form"><label>Имя<input name="name" required maxlength="80"></label><p class="muted">Администратор принимает оплаты, ведёт учеников и видит свою кассу.</p><p class="error" role="alert"></p><button class="btn primary big">Создать код входа</button></form>`, (d) =>
    onSubmit($('form', d), async ({ name }) => { const { code } = await api('POST', '/api/users', { name, role: 'staff' }); showCode(name, code); }));
  $('#addteacher').onclick = () => openSheet('Новый преподаватель', html`<form class="form"><label>Имя<input name="name" required maxlength="80"></label><p class="muted">Преподаватель отмечает, кто был на занятии. Оплаты, долги и кассу он не видит.</p><p class="error" role="alert"></p><button class="btn primary big">Создать код входа</button></form>`, (d) =>
    onSubmit($('form', d), async ({ name }) => { const { code } = await api('POST', '/api/users', { name, role: 'teacher' }); showCode(name, code); }));
  onSubmit($('#school'), async (data) => { await api('PATCH', '/api/settings', { ...data, paper_from: settings.paper_from }); toast('Сохранено'); render(); });
  $$('[data-user]', main).forEach((b) => { b.onclick = () => {
    const u = users.find((x) => x.id === Number(b.dataset.user));
    const linkSheet = (url) => openSheet(`Telegram: ${u.name}`, html`<p>Откройте эту ссылку на телефоне сотрудника и нажмите «Старт». Ссылка работает один раз в течение 7 дней, никому другому её не отправляйте.</p><form class="form"><label>Ссылка<input name="url" readonly value="${url}"></label><p class="error" role="alert"></p><button class="btn primary big">Скопировать ссылку</button></form>`, (d) =>
      onSubmit($('form', d), async () => { try { await navigator.clipboard.writeText(url); } catch { $('input', d).select(); throw new Error('Скопируйте выделенную ссылку вручную.'); } toast('Ссылка скопирована'); }));
    openSheet(u.name, html`<div class="stack">${u.role === 'teacher' && html`<a class="btn big" href="#salary">Группы, проценты и зарплата</a>`}
      ${u.role !== 'teacher' && u.active === 1 && settings.bot && html`<form class="form" id="tg"><p class="error" role="alert"></p><button class="btn big">${u.telegram ? 'Отключить Telegram' : 'Подключить Telegram'}</button></form>`}<form class="form" id="newcode"><p>Если телефон потерян или код узнал кто-то ещё, выдайте новый. Старый перестанет работать.</p><p class="error" role="alert"></p><button class="btn big">Выдать новый код</button></form>
      ${u.id !== user.id && html`<form class="form" id="toggle"><p class="error" role="alert"></p><button class="btn big">${u.active ? 'Закрыть вход' : 'Вернуть доступ'}</button></form>`}</div>`, (d) => {
      if ($('#tg', d)) onSubmit($('#tg', d), async () => {
        const r = await api('POST', `/api/users/${u.id}/telegram${u.telegram ? '/off' : ''}`, {});
        if (r.url) linkSheet(r.url); else { toast('Telegram отключён'); render(); }
      });
      onSubmit($('#newcode', d), async () => { const { code } = await api('POST', `/api/users/${u.id}/code`, {}); showCode(u.name, code); });
      if ($('#toggle', d)) onSubmit($('#toggle', d), async () => { await api('PATCH', `/api/users/${u.id}`, { active: !u.active }); toast(u.active ? 'Вход закрыт' : 'Доступ возвращён'); render(); });
    });
  }; });
}
