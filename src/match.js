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

/** ФИО плательщика с отчеством. «Транзитный счёт» и названия фирм не подходят. */
export function personIn(...sources) {
  for (const s of sources) {
    const m = String(s ?? '').match(/([\p{L}ʼ’'`-]{2,})\s+([\p{L}ʼ’'`-]{2,})\s+([\p{L}ʼ’'`-]*(?:вна|вич|ьич|ична))(?![\p{L}])/iu);
    if (m) return `${m[1]} ${m[2]} ${m[3]}`;
  }
  return '';
}
export const payerKey = (name) => words(name).join(' ');
