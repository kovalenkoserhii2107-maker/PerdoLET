import { $, $$, amount, api, dateName, html, icon, money, onSubmit, parseMoney, plural, searchKey, shrinkPhoto, today, toast, uid } from './lib.js';
import { app, go, student } from './app.js';
import { picker } from './students.js';

export async function photoScreen(main) {
  main.innerHTML = html`<div class="narrow">
    <header class="page-head"><a class="icon-btn" href="#pay" aria-label="Назад">${icon('back')}</a><h1>Фото акта</h1></header>
    <div id="step"><p>Положите акт ровно, чтобы были видны все строки и подписи.</p>
      <div class="stack"><label class="btn primary big">${icon('camera')}Сфотографировать<input class="sr" type="file" accept="image/*" capture="environment"></label>
      <label class="btn big">Выбрать готовое фото<input class="sr" type="file" accept="image/*"></label>
      ${globalThis.KASSA_DEMO && html`<button class="btn big" type="button" id="sample">Попробовать на примере акта</button>`}</div><p class="error" role="alert"></p></div></div>`;
  $$('input[type=file]', main).forEach((i) => { i.onchange = () => i.files[0] && take(main, i.files[0]); });
  if ($('#sample')) $('#sample').onclick = async () => take(main, await globalThis.KASSA_DEMO.samplePhoto());
}

async function take(main, file) {
  const step = $('#step', main);
  const url = URL.createObjectURL(file);
  const busy = (message) => { step.innerHTML = html`<div class="scan"><img src="${url}" alt="Фото акта"><p role="status">${message}</p></div>`; };
  busy('Сохраняю фото…');
  let photo;
  try {
    photo = await api('POST', '/api/photos', await shrinkPhoto(file));
  } catch (e) {
    await photoScreen(main);
    $('.error', main).textContent = e.message;
    return;
  }
  let read = { act_date: null, total: null, rows: [] };
  let warning = '';
  if (app.state.recognition) {
    busy('Читаю имена и суммы. Это займёт до минуты…');
    try { read = await api('POST', `/api/photos/${photo.id}/recognize`, {}); if (!read.rows.length) warning = 'На фото не нашлось строк с оплатами. Введите их вручную или переснимите акт.'; } catch (e) { warning = e.message; }
  } else warning = 'Автоматическое чтение не подключено. Введите строки с фото, само фото сохранится вместе с ними.';
  if (!step.isConnected) return;
  if (photo.used) warning = `По этому фото уже записано: ${plural(photo.used, 'оплата', 'оплаты', 'оплат')}. ${warning}`;
  review(step, url, photo.id, read, warning);
}

function review(step, url, photoId, read, warning) {
  const rows = (read.rows.length ? read.rows : [{}]).map(toRow);
  let duplicates = false;
  step.innerHTML = html`
    <a class="act-photo" href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="Фото акта. Нажмите, чтобы увеличить"></a>
    <p class="${warning ? 'note' : 'muted'}">${warning || 'Сверьте имена и суммы с фото. Жёлтым отмечено то, что прочиталось неуверенно.'}</p>
    <form class="form"><div id="lines"></div>
      <button class="btn add" type="button" id="more">${icon('plus')}Добавить строку</button>
      <label>${rows.some((r) => r.date) ? 'Дата для строк, где её нет' : 'Дата акта'}<input type="date" name="op_date" max="${today.date}" value="${read.act_date ?? today.date}"></label>
      <p class="note" id="total" hidden></p><p class="error" role="alert"></p><button class="btn primary big" type="submit" id="save"></button></form>`;
  const form = $('form', step);
  const lines = $('#lines', step);

  const update = () => {
    const sum = rows.reduce((n, r) => n + (r.amount ?? 0), 0);
    $('#save', step).textContent = `Записать ${plural(rows.length, 'оплату', 'оплаты', 'оплат')}, ${money(sum)}`;
    $('#save', step).disabled = !rows.length;
    const total = $('#total', step);
    total.hidden = !read.total || read.total === sum;
    total.textContent = read.total ? `В акте итог ${money(read.total)}, а по строкам ${money(sum)}. Проверьте суммы.` : '';
  };
  const add = (r) => {
    const el = document.createElement('div');
    el.className = 'line';
    lines.append(el);
    const draw = () => {
      el.classList.toggle('doubt', Boolean(r.uncertain));
      el.innerHTML = html`<div class="line-top"><div class="picker"><input aria-label="Ученик" placeholder="Ученик" value="${r.name}" autocomplete="off"><div class="picker-list" hidden></div></div>
        <input class="line-sum" aria-label="Сумма" inputmode="decimal" placeholder="Сумма" value="${r.amount ? amount(r.amount) : ''}">
        <button class="icon-btn" type="button" aria-label="Убрать строку">${icon('close')}</button></div>
        <div class="line-foot"><label class="check"><input type="checkbox" ${r.signed && html`checked`}><span>Есть подпись</span></label><small class="who"></small></div>${r.uncertain && html`<p class="line-note">${r.note || 'Сверьте эту строку с фото'}</p>`}`;
      const name = $('.picker input', el);
      const who = () => {
        const s = r.student_id && student(r.student_id);
        $('.who', el).textContent = [r.date && dateName(r.date), r.teacher, s ? (s.debt ? `долг ${money(s.debt)}` : 'долга нет') : r.name && 'новый ученик'].filter(Boolean).join(', ');
        $('.who', el).classList.toggle('debt', Boolean(s?.debt));
      };
      picker(name, $('.picker-list', el), {
        onPick: (s) => { r.student_id = s.id; r.name = s.name; name.value = s.name; r.uncertain = false; draw(); update(); },
        onNew: (v) => { r.student_id = null; r.name = v; r.uncertain = false; draw(); },
      });
      name.addEventListener('input', () => { r.name = name.value.trim(); r.student_id = app.state.students.find((s) => searchKey(s.name) === searchKey(r.name))?.id ?? null; who(); });
      $('.line-sum', el).oninput = (e) => { r.amount = parseMoney(e.target.value); update(); };
      $('input[type=checkbox]', el).onchange = (e) => { r.signed = e.target.checked; };
      $('.icon-btn', el).onclick = () => { rows.splice(rows.indexOf(r), 1); el.remove(); update(); };
      who();
    };
    draw();
  };
  rows.forEach(add);
  $('#more', step).onclick = () => { const r = toRow({}); rows.push(r); add(r); update(); lines.lastChild.querySelector('input').focus(); };
  update();

  onSubmit(form, async ({ op_date }) => {
    const bad = rows.findIndex((r) => !r.amount || r.name.length < 2);
    if (bad >= 0) { lines.children[bad].querySelector(rows[bad].name.length < 2 ? 'input' : '.line-sum').focus(); throw new Error(`Строка ${bad + 1}: укажите ученика и сумму.`); }
    try {
      const { ids } = await api('POST', '/api/payments', {
        photo_id: photoId, allow_duplicates: duplicates,
        rows: rows.map((r) => ({ client_id: r.client_id, student_id: r.student_id, new_name: r.name, amount: r.amount, method: 'cash', op_date: r.date ?? op_date, paper_signed: r.signed })),
      });
      toast(`Записано: ${plural(ids.length, 'оплата', 'оплаты', 'оплат')}`);
      go('#cash');
    } catch (e) {
      if (!e.data?.duplicates) throw e;
      duplicates = true;
      throw new Error(`Уже записаны за этот день: ${e.data.duplicates.map((d) => `${d.student}, ${money(d.amount)}`).join('; ')}. Уберите эти строки. Если это новые оплаты, нажмите «Записать» ещё раз.`);
    }
  });
}

function toRow(r) {
  const s = r.student_id && student(r.student_id);
  const same = s || app.state.students.find((x) => searchKey(x.name) === searchKey(r.name ?? ''));
  return { client_id: uid(), student_id: same?.id ?? null, name: same?.name ?? r.name ?? '', amount: r.amount ?? null, signed: r.signed ?? false, uncertain: r.uncertain ?? false, note: r.note ?? '', date: r.date ?? null, teacher: r.teacher ?? '' };
}
