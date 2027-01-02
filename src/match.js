// Поиск ученика в назначении платежа. Банк пишет по-украински и в любом падеже
// («за Мельника Артема»), а в списке школы может стоять «Мельник Артём».

const LATIN = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', i: 'и', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' };
const ENDINGS = new Set(['', 'а', 'у', 'ю', 'я', 'е', 'и', 'о', 'ом', 'ем', 'ым', 'им', 'ои', 'ою', 'ею', 'ей', 'ови', 'еви', 'ого', 'его', 'ому', 'ему', 'ая', 'яя', 'ия', 'ию', 'ием']);

/** Приводит украинское и русское написание слова к одному виду. */
export function fold(word) {
  let w = word.toLowerCase();
  if (/[а-яіїєґё]/.test(w)) w = w.replace(/[abcehikmoptxy]/g, (c) => LATIN[c]);
  return w
    .replace(/[ʼ’`]/g, "'")
    .replace(/[іїыйі]/g, 'и').replace(/[єёэ]/g, 'е').replace(/ґ/g, 'г')
    .replace(/[ь'](?=[яюие])/g, 'и').replace(/[ьъ']/g, '')
    .replace(/(.)\1+/g, '$1')
    .replace(/еи$/, 'и')
    .replace(/^олек/, 'алек').replace(/^олен/, 'елен').replace(/^микит/, 'никит').replace(/^(микол|никол)а?и?/, 'никол')
    .replace(/^екатерин/, 'катерин').replace(/^ган(?=[аиуео]$)/, 'ан').replace(/^(тетян|татиан)/, 'татян')
    .replace(/^вир(?=[аиуео]$)/, 'вер').replace(/^павел/, 'павл').replace(/^федир/, 'федор').replace(/^илия/, 'иля');
}

function stems(word) {
  const s = word.replace(/[аеиоуюя]$/, '');
  return /ец$/.test(word) ? [s, word.replace(/ец$/, 'ц')] : [s];
}
const same = (inText, word) => stems(word).some((s) => s.length > 1 && inText.startsWith(s) && ENDINGS.has(inText.slice(s.length)));

const words = (s) => String(s).split(/[^\p{L}ʼ’'`-]+/u).filter((w) => w.length > 1).map(fold);

/**
 * strong: фамилия и имя стоят рядом. weak: нашлась только фамилия.
 */
export function findStudents(source, students) {
  const list = words(source);
  const strong = [];
  const weak = [];
  for (const s of students) {
    const [a, b] = words(s.name);
    if (!a) continue;
    const at = list.flatMap((w, i) => (same(w, a) ? [i] : []));
    if (b && at.some((i) => [list[i - 1], list[i + 1]].some((w) => w && same(w, b)))) strong.push(s);
    else if (at.length && a.length > 3) weak.push(s);
  }
  return { strong, weak };
}

const abbr = (t) => fold(String(t ?? '').replace(/[^\p{L}ʼ’'`]/gu, ''));
/** Сколько букв отличается. */
function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = next;
  }
  return prev[b.length];
}
/** Самая похожая фамилия: почерк и список часто расходятся на букву-другую. Только подсказка. */
function similar(list, students) {
  const scored = students.flatMap((s) => {
    const [a = ''] = words(s.name);
    const d = Math.min(...list.map((w) => distance(w, a)));
    return d <= Math.max(1, Math.round(a.length * 0.34)) ? [{ s, d }] : [];
  }).sort((x, y) => x.d - y.d);
  return scored.length && scored[0].d < (scored[1]?.d ?? Infinity) ? scored[0].s : null;
}

/** Как запись журнала называется в памяти: фамилия и преподаватель, «иванов@пет». */
export const journalKey = (name, teacher) => `${payerKey(name)}@${abbr(teacher).slice(0, 3)}`;

/**
 * Строка журнала: часто только фамилия и сокращение преподавателя («Пет.»).
 * students: действующие ученики с полем teacher. memory: journalKey → id ученика, которого уже выбирал человек.
 * Возвращает ученика и причину, если записывать без проверки нельзя.
 */
export function matchJournal(row, students, teachers, memory = new Map()) {
  const active = students.filter((s) => s.active);
  const chosen = active.find((s) => s.id === row.student_id) ?? null;
  const short = abbr(row.teacher);
  const leads = (name) => Boolean(name) && fold(name.split(/[\s.]/)[0]).startsWith(short);
  const known = memory.get(journalKey(row.name, row.teacher));
  const remembered = known && active.find((s) => s.id === known);
  if (remembered) return { student: remembered, reason: '' };

  const list = words(row.name);
  const exact = active.filter((s) => { const [a] = words(s.name); return a && list.some((w) => same(w, a)); });
  const { strong } = findStudents(row.name, active);
  if (short && teachers.length && !teachers.some(leads)) return { student: null, reason: `Преподавателя «${row.teacher}» нет в списке` };
  const pool = strong.length ? strong : exact;
  const own = short && teachers.length ? pool.filter((s) => leads(s.teacher)) : pool;
  if (own.length === 1) {
    const [s] = own;
    const sure = strong.length || short || list.some((w) => w === words(s.name)[0]);
    if (chosen && chosen !== s) return { student: s, reason: 'Имя похоже на другого ученика' };
    return { student: s, reason: sure ? '' : `В списке записан как ${s.name}` };
  }
  if (own.length > 1) {
    const s = own.includes(chosen) ? chosen : null;
    return { student: s, reason: `Подходят несколько: ${own.map((x) => x.name).join(', ')}` };
  }
  if (pool.length) return { student: pool.length === 1 ? pool[0] : null, reason: `Есть у другого преподавателя: ${pool.map((s) => `${s.name}${s.teacher ? ` (${s.teacher})` : ''}`).join(', ')}` };
  const near = chosen ?? similar(list, short && teachers.length ? active.filter((s) => leads(s.teacher)) : active);
  return near ? { student: near, reason: `В списке такой фамилии нет. Похоже на: ${near.name}` } : { student: null, reason: 'Такого ученика нет в списке' };
}

/** ФИО плательщика с отчеством. «Транзитный счёт» и названия фирм не подходят. */
export function personIn(...sources) {
  for (const s of sources) {
    const m = String(s ?? '').match(/([\p{L}ʼ’'`-]{2,})\s+([\p{L}ʼ’'`-]{2,})\s+([\p{L}ʼ’'`-]*(?:вна|вич|ьич|ична))(?![\p{L}])/iu);
    if (m) return `${m[1]} ${m[2]} ${m[3]}`;
  }
  return '';
}
export const payerKey = (name) => words(name).join(' ');
