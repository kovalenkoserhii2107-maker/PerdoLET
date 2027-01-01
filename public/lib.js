// ---------- HTML с автоматическим экранированием ----------
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const put = (v) =>
  v instanceof Safe ? v.s
  : Array.isArray(v) ? v.map(put).join('')
  : v === null || v === undefined || v === false ? ''
  : String(v).replace(/[&<>"']/g, (c) => ESC[c]);
export const html = (parts, ...values) => new Safe(parts.reduce((out, p, i) => out + put(values[i - 1]) + p));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- сервер ----------
export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data ?? {}; }
}
let transport = (path, init) => fetch(path, init);
export const setTransport = (fn) => { transport = fn; };

export async function api(method, path, body) {
  const raw = body instanceof Blob;
  let res;
  try {
    res = await transport(path, {
      method,
      headers: { 'x-kassa': '1', ...(body && { 'content-type': raw ? 'image/jpeg' : 'application/json' }) },
      body: raw ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Нет связи. Проверьте интернет и нажмите ещё раз, дважды оплата не запишется.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'Сервер не ответил, повторите', res.status, data);
  return data;
}
export async function blobUrl(path) {
  const res = await transport(path, { method: 'GET', headers: {} });
  if (!res.ok) throw new ApiError('Фото не загрузилось', res.status);
  return URL.createObjectURL(await res.blob());
}
export const uid = () => crypto.randomUUID();

// ---------- деньги, даты, слова ----------
let currency = '₴';
export const setCurrency = (c) => { currency = c; };
const NB = '\u00a0';
export function amount(kop) {
  const abs = Math.abs(kop);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+$)/g, NB);
  const rest = abs % 100 ? `,${String(abs % 100).padStart(2, '0')}` : '';
  return `${kop < 0 ? '−' : ''}${whole}${rest}`;
}
export const money = (kop) => `${amount(kop)}${NB}${currency}`;
export function parseMoney(s) {
  const clean = String(s).replace(/[\s\u00a0]/g, '').replace(',', '.');
  return /^\d{1,9}(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : null;
}
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const today = { date: '' };
export const thisMonth = () => today.date.slice(0, 7);
const year = (d) => (d.slice(0, 4) === today.date.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`);
export const monthName = (m) => (m ? MONTHS[Number(m.slice(5, 7)) - 1] : 'время до начала учёта');
export const monthFull = (m) => `${monthName(m)}${year(m)}`;
export const monthShort = (m) => { const s = MONTHS[Number(m.slice(5, 7)) - 1].slice(0, 3); return s[0].toUpperCase() + s.slice(1); };
export function dateName(d) {
  if (d === today.date) return 'сегодня';
  if (d === shiftDate(today.date, -1)) return 'вчера';
  return `${Number(d.slice(8, 10))}${NB}${MONTHS_OF[Number(d.slice(5, 7)) - 1]}${d < shiftDate(today.date, -300) ? ` ${d.slice(0, 4)}` : ''}`;
}
export const dateFull = (d) => `${Number(d.slice(8, 10))}${NB}${MONTHS_OF[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
export function shiftDate(d, days) {
  return new Date(Date.parse(`${d}T00:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);
}
export function shiftMonth(m, n) {
  const [y, mm] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mm - 1 + n, 1)).toISOString().slice(0, 7);
}
export const capital = (s) => s[0].toUpperCase() + s.slice(1);
export function plural(n, one, few, many) {
  const a = n % 100, b = n % 10;
  return `${n}${NB}${a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many}`;
}
/** «за декабрь и январь», «за октябрь, ноябрь и ещё 2 месяца» */
export function forMonths(list) {
  const named = list.filter((l) => l.month).map((l) => monthName(l.month));
  if (!named.length) return 'за прошлое время';
  if (named.length > 3) return `за ${plural(named.length, 'месяц', 'месяца', 'месяцев')}, с ${MONTHS_OF[Number(list.find((l) => l.month).month.slice(5, 7)) - 1]}`;
  return `за ${named.length > 1 ? `${named.slice(0, -1).join(', ')} и ${named.at(-1)}` : named[0]}`;
}
export const searchKey = (s) => s.toLocaleLowerCase('uk').replace(/ё/g, 'е').replace(/[ʼ’`]/g, "'").trim();

// ---------- значки ----------
const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  people: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.5-4 3-6 6.500-6s6 2 6.500 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2 .8 3.200 2.500 3.500 5.500"/>',
  cash: '<rect x="3" y="6" width="18" height="12" rx="1.500"/><circle cx="12" cy="12" r="2.800"/><path d="M6 9v.01M18 15v.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  print: '<path d="M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};
export const icon = (name) => new Safe(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`);

// ---------- всплывающие окна ----------
let toastTimer;
export function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 3500);
}
export function openSheet(title, content, onReady) {
  const d = $('#sheet');
  d.innerHTML = html`<div class="sheet-head"><h2>${title}</h2><button class="icon-btn" type="button" data-close aria-label="Закрыть">${icon('close')}</button></div>${content}`;
  d.onclick = (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); };
  if (!d.open) d.showModal();
  onReady?.(d);
  return d;
}
export const closeSheet = () => $('#sheet').close();

/** Отправка формы: кнопка блокируется, ошибка показывается рядом с ней. */
export function onSubmit(form, handler) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = e.submitter ?? $('button[type=submit]', form) ?? $('button:not([type=button])', form);
    const box = $('.error', form);
    if (button.disabled) return;
    if (box) box.textContent = '';
    button.disabled = true;
    try {
      await handler(Object.fromEntries(new FormData(form)), e.submitter);
    } catch (err) {
      if (!(err instanceof ApiError) && err.constructor !== Error) console.error(err);
      if (box) { box.textContent = err.message; box.scrollIntoView({ block: 'nearest' }); } else toast(err.message);
    } finally {
      button.disabled = false;
    }
  });
}

// ---------- подпись ----------
const W = 1000, H = 400;
export function signaturePad(canvas, onChange) {
  const strokes = [];
  const ctx = canvas.getContext('2d');
  let current = null;
  const draw = () => {
    const box = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 3);
    canvas.width = box.width * ratio;
    canvas.height = box.height * ratio;
    ctx.scale(canvas.width / W, canvas.height / H);
    ctx.lineWidth = 6; ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(canvas).color;
    for (const s of strokes) { ctx.beginPath(); trace(s, (x, y) => ctx.moveTo(x, y), (x, y) => ctx.lineTo(x, y)); ctx.stroke(); }
  };
  const point = (e) => {
    const b = canvas.getBoundingClientRect();
    const at = (v, max) => Math.max(0, Math.min(max, Math.round(v)));
    return [at(((e.clientX - b.left) / b.width) * W, W), at(((e.clientY - b.top) / b.height) * H, H)];
  };
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    current = point(e);
    strokes.push(current);
    draw(); onChange?.(true);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!current || strokes.reduce((n, s) => n + s.length, 0) > 7900) return;
    const [x, y] = point(e);
    if (Math.hypot(x - current.at(-2), y - current.at(-1)) < 5) return;
    current.push(x, y);
    draw();
  });
  const end = () => { current = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  const resize = new ResizeObserver(draw);
  resize.observe(canvas);
  return {
    // Случайное касание подписью не считается.
    value: () => (strokes.reduce((n, s) => n + s.length, 0) >= 12 ? strokes.slice(0, 200) : null),
    clear: () => { strokes.length = 0; draw(); onChange?.(false); },
  };
}
function trace(s, move, line) {
  move(s[0], s[1]);
  for (let i = 2; i < s.length; i += 2) line(s[i], s[i + 1]);
  if (s.length === 2) line(s[0], s[1]);
}
export function signatureSvg(json) {
  const d = [];
  for (const s of JSON.parse(json)) trace(s, (x, y) => d.push(`M${Number(x)} ${Number(y)}`), (x, y) => d.push(`L${Number(x)} ${Number(y)}`));
  return new Safe(`<svg class="signature" viewBox="0 0 ${W} ${H}" role="img" aria-label="Подпись"><path d="${d.join('')}"/></svg>`);
}

// ---------- фото ----------
/** Уменьшает снимок, чтобы почерк читался, а файл был не больше ~900 КБ. */
export async function shrinkPhoto(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ApiError('Этот файл не открывается как фото. Сфотографируйте акт камерой телефона.', 0);
  }
  for (const [side, quality] of [[2200, 0.8], [2000, 0.7], [1700, 0.65], [1400, 0.6]]) {
    const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bitmap.width * k);
    c.height = Math.round(bitmap.height * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bitmap, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', quality));
    if (blob && blob.size <= 900_000) return blob;
  }
  throw new ApiError('Фото слишком большое. Сфотографируйте акт ближе, без лишнего фона.', 0);
}
