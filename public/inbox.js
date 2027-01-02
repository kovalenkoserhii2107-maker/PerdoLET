import { $, $$, api, blobUrl, capital, closeSheet, dateName, html, icon, money, onSubmit, openSheet, plural, toast, uid } from './lib.js';
import { app, render, student } from './app.js';
import { moneyInput, newStudentSheet, picker, readMoney } from './students.js';

/** Всё, что программа не смогла записать сама: платежи из банка и строки ведомостей. */
export async function inboxScreen(main) {
  const { open, closed, sheets } = await api('GET', '/api/incoming');
  const owner = app.state.user.role === 'owner';
  main.innerHTML = html`<div class="narrow">
    <header class="page-head"><a class="icon-btn" href="#students" aria-label="Назад">${icon('back')}</a><h1>Разобрать</h1></header>
    <p class="muted lead">${open.length + sheets.length ? 'Здесь то, что программа не записала сама, чтобы не ошибиться. Выберите, за кого заплатили.' : 'Всё разобрано. Новые платежи, с которыми понадобится помощь, появятся здесь.'}</p>
    ${sheets.map(sheetCard)}${open.map(card)}
    ${owner && app.state.bank && html`<p class="quiet"><span class="muted">${bankStatus()}</span> <button class="link" type="button" id="sync">Проверить банк сейчас</button></p>`}
    ${closed.length > 0 && html`<details class="history"><summary>Не оплаты учеников</summary><ul>${closed.map((r) => html`<li>${money(r.amount)}, ${r.payer || 'без имени'}<small>${capital(dateName(r.op_date))}. ${r.close_reason}. <button class="link" type="button" data-reopen="${r.id}">Вернуть</button></small></li>`)}</ul></details>`}
  </div>`;
  const row = (b) => open.find((r) => r.id === Number(b.closest('[data-row]').dataset.row));
  const act = (sel, fn) => $$(sel, main).forEach((b) => { b.onclick = () => fn(b); });
  act('[data-hint]', async (b) => {
    const r = row(b);
    b.disabled = true;
    try { await api('POST', `/api/incoming/${r.id}/assign`, { client_id: uid(), student_id: r.hint_id, amount: r.left }); toast('Оплата записана'); } catch (e) { toast(e.message); }
    render();
  });
  act('[data-pick]', (b) => assignSheet(row(b)));
  act('[data-close-row]', (b) => dismissSheet(row(b)));
  act('[data-photo]', (b) => showPhoto(Number(b.dataset.photo)));
  act('[data-reopen]', async (b) => { await api('POST', `/api/incoming/${b.dataset.reopen}/reopen`, {}).catch((e) => toast(e.message)); render(); });
  act('[data-checked]', async (b) => { await api('POST', `/api/sheets/${b.dataset.checked}/check`, {}).catch((e) => toast(e.message)); render(); });
  if ($('#sync')) $('#sync').onclick = (e) => syncBank(e.target);
}

export function bankStatus() {
  const s = app.state.settings;
  if (s.bank_error) return s.bank_error;
  if (!s.bank_synced_at) return 'Платежи из банка ещё не загружались.';
  const at = new Date(s.bank_synced_at);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: s.tz }).format(at);
  return `Банк проверен ${dateName(day)} в ${new Intl.DateTimeFormat('ru', { timeZone: s.tz, hour: '2-digit', minute: '2-digit' }).format(at)}.`;
}
export async function syncBank(button, from) {
  button.disabled = true;
  try {
    const { added, review } = await api('POST', '/api/bank/sync', from ? { from } : {});
    toast(added + review ? `Записано: ${added}, нужно разобрать: ${review}` : 'Новых платежей нет');
  } catch (e) { toast(e.message); }
  render();
}

function card(r) {
  const hint = r.hint_id && student(r.hint_id);
  const bank = r.source === 'bank';
  return html`<section class="in-card" data-row="${r.id}">
    <div class="in-top"><b class="in-sum">${r.left ? money(r.left) : 'Сумма не читается'}</b><span class="muted">${bank ? 'На счёт' : 'Наличные'}, ${dateName(r.op_date)}</span></div>
    ${bank && r.left < r.amount && html`<p class="muted">Осталось от платежа на ${money(r.amount)}</p>`}
    <p><b>${r.payer || 'Плательщик не указан'}</b>${r.purpose && html`<br>${r.purpose}`}</p>
    <p class="in-why">${r.reason || (bank ? 'Нужно выбрать ученика' : 'Возможно, эта оплата уже записана')}</p>
    <div class="actions">${hint && r.left > 0 && html`<button class="btn primary" type="button" data-hint>Записать: ${hint.name}</button>`}
      <button class="btn ${hint && r.left ? '' : 'primary'}" type="button" data-pick>${hint && r.left ? 'Изменить' : 'Выбрать ученика'}</button></div>
    <p class="quiet">${r.photo_id && html`<button class="link" type="button" data-photo="${r.photo_id}">Открыть фото</button>`}
      <button class="link" type="button" data-close-row>${bank ? 'Это не оплата ученика' : 'Не записывать'}</button></p></section>`;
}

function sheetCard(s) {
  return html`<section class="in-card"><p><b>${s.status === 'failed' ? 'Фото не прочиталось' : 'Сообщили об ошибке'}</b><br>Ведомость, ${s.sender}, ${dateName(s.created_at.slice(0, 10))}</p>
    ${s.status === 'failed' ? html`<p class="muted">Бот попросил сфотографировать страницу ещё раз.</p>` : html`<p class="muted">Сверьте записи с фото. Неверную запись откройте и отмените.</p>
      <div class="rows">${s.operations.map((o) => html`<a class="row" href="#act-${o.id}"><span class="row-main"><b>${o.student}</b></span><span class="row-sum">${money(o.amount)}</span></a>`)}</div>`}
    <div class="actions">${s.photo_id && html`<button class="btn" type="button" data-photo="${s.photo_id}">Открыть фото</button>`}<button class="btn primary" type="button" data-checked="${s.id}">Проверено</button></div></section>`;
}

const photoBox = html`<div class="act-photo tall" id="inphoto"><p class="muted">Открываю фото…</p></div>`;
const loadPhoto = (id) => blobUrl(`/api/photos/${id}`)
  .then((u) => { if ($('#inphoto')) $('#inphoto').innerHTML = html`<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="Фото ведомости. Нажмите, чтобы увеличить"></a>`; })
  .catch((e) => { if ($('#inphoto')) $('#inphoto').textContent = e.message; });
const showPhoto = (id) => { openSheet('Фото ведомости', photoBox); loadPhoto(id); };

function assignSheet(r, chosen = r.hint_id ? student(r.hint_id) : null) {
  const clientId = uid();
  let picked = chosen;
  openSheet('За кого заплатили', html`${r.photo_id && photoBox}<form class="form">
    <div class="field"><label for="inwho">Ученик</label><div class="picker"><input id="inwho" autocomplete="off" placeholder="Начните вводить фамилию" value="${chosen?.name ?? ''}"><div class="picker-list" hidden></div></div></div>
    <label>Сумма${moneyInput('amount', r.left)}</label>
    ${r.source === 'bank' && html`<p class="muted">Если платёж за двоих, уменьшите сумму. Остаток можно будет записать другому ученику.</p>`}
    <p class="error" role="alert"></p><button class="btn primary big">Записать оплату</button></form>`, (d) => {
    const input = $('#inwho', d);
    picker(input, $('.picker-list', d), {
      onPick: (s) => { picked = s; input.value = s.name; },
      onNew: (name) => newStudentSheet(name, async (key) => { await render(); assignSheet(r, app.state.students.find((s) => s.name.toLocaleLowerCase('uk').replace(/ё/g, 'е') === key) ?? null); }),
    });
    input.addEventListener('input', () => { picked = null; });
    onSubmit($('form', d), async (data) => {
      if (!picked) throw new Error('Выберите ученика из списка.');
      await api('POST', `/api/incoming/${r.id}/assign`, { client_id: clientId, student_id: picked.id, amount: readMoney(data.amount) });
      toast('Оплата записана'); render();
    });
  });
  if (r.photo_id) loadPhoto(r.photo_id);
}

function dismissSheet(r) {
  const bank = r.source === 'bank';
  openSheet(bank ? 'Не оплата ученика' : 'Не записывать строку', html`<form class="form"><p>${money(r.left)}, ${r.payer || 'без имени'}. Запись уйдёт из списка, её можно будет вернуть.</p>
    <label>${bank ? 'Что это за деньги' : 'Почему не записываем'}<input name="reason" required maxlength="300" placeholder="${bank ? 'Возврат от поставщика' : 'Уже записано раньше'}"></label><p class="error" role="alert"></p><button class="btn primary big">Убрать из списка</button></form>`, (d) =>
    onSubmit($('form', d), async (data) => { await api('POST', `/api/incoming/${r.id}/close`, data); closeSheet(); toast('Убрано из списка'); render(); }));
}

export const inboxNotice = () => app.state.inbox > 0 && html`<a class="notice" href="#inbox"><b>Нужно разобрать: ${plural(app.state.inbox, 'запись', 'записи', 'записей')}</b><span>Программа не уверена, за кого заплатили</span></a>`;
