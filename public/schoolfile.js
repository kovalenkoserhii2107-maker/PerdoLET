// Чтение файла Excel, в котором школа ведёт группы: на листе несколько блоков
// «Преподаватель / Группа / Расписание / Оплата» и под каждым список учеников.

const decode = (s) => s.replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const inner = (xml) => decode([...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));

/** Файлы внутри xlsx (это zip-архив). */
async function unzip(buffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('Это не файл Excel. Нужен файл с расширением .xlsx.');
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const [method, packed, full, nameLength, extra, comment] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint32(at + 24, true), view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true)];
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength));
    if (full > 30_000_000) throw new Error('Файл слишком большой.');
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files.set(name, async () => {
      const body = new Blob([new Uint8Array(buffer, start, packed)]).stream();
      return new Response(method === 0 ? body : body.pipeThrough(new DecompressionStream('deflate-raw'))).text();
    });
    at += 46 + nameLength + extra + comment;
  }
  return files;
}

/** Листы в виде строк: [{ name, rows: [Map(столбец → текст)] }]. */
export async function readXlsx(buffer) {
  const files = await unzip(buffer);
  const text = async (name) => (files.has(name) ? files.get(name)() : '');
  const book = await text('xl/workbook.xml');
  if (!book) throw new Error('Это не файл Excel. Нужен файл с расширением .xlsx.');
  const shared = [...(await text('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => inner(m[1]));
  const attr = (tag, name) => decode(tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '');
  const targets = new Map([...(await text('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s[^>]*>/g)].map(([t]) => [attr(t, 'Id'), attr(t, 'Target').replace(/^\/?(xl\/)?/, 'xl/')]));
  const sheets = [];
  for (const [tag] of book.matchAll(/<sheet\s[^>]*>/g)) {
    const xml = await text(targets.get(attr(tag, 'r:id')));
    const rows = [...xml.matchAll(/<row\s[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, cells = '']) => {
      const row = new Map();
      for (const [, attrs, content = ''] of cells.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const type = attr(` ${attrs}`, 't');
        const raw = content.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
        const value = type === 's' ? shared[Number(raw)] ?? '' : type === 'inlineStr' ? inner(content) : decode(raw);
        if (value.trim()) row.set(attr(` ${attrs}`, 'r').replace(/\d+/, ''), value.trim().replace(/\s+/g, ' '));
      }
      return row;
    });
    sheets.push({ name: attr(tag, 'name'), rows });
  }
  return sheets;
}

const DAYS = [['понедельник', 'пн'], ['вторник', 'вт'], ['среда', 'ср'], ['четверг', 'чт'], ['пятница', 'пт'], ['суббота', 'сб'], ['воскресенье', 'вс']];
function shortSchedule(text) {
  const main = text.split('(')[0].toLowerCase();
  const days = DAYS.filter(([d]) => main.includes(d)).sort((a, b) => main.indexOf(a[0]) - main.indexOf(b[0])).map(([, d]) => d);
  return [days.join(' '), main.match(/\d{1,2}:\d{2}/)?.[0]].filter(Boolean).join(' ');
}

/** Блоки файла превращает в группы: { groups: [{ grp, teacher, price, students }], twice, payments }. */
export function parseSchool(sheets) {
  const blocks = [];
  let payments = false;
  for (const { rows } of sheets) {
    let block = null;
    for (const row of rows) {
      const label = (row.get('A') ?? '').toLowerCase();
      const value = row.get('D') ?? '';
      if (label.startsWith('преподаватель')) blocks.push(block = { teacher: value, group: '', when: '', price: null, students: [] });
      else if (!block) continue;
      else if (label.startsWith('группа')) block.group = value;
      else if (label.startsWith('расписание')) block.when = value;
      // «400/1 занятие (1600)»: это цена одного занятия. Просто «1650» не берём, это может быть сумма за месяц.
      else if (label.startsWith('оплата')) block.price = Number(value.match(/(\d+)\s*\/\s*1\s*зан/i)?.[1] ?? 0) * 100 || null;
      else if (/^\d+$/.test(label) && (row.get('B') ?? '').length > 1) {
        block.students.push({ name: row.get('B'), phone: /\d/.test(row.get('C') ?? '') ? row.get('C') : '' });
        if (['F', 'I', 'L', 'O', 'R', 'U', 'X', 'AA', 'AD', 'AG'].some((c) => row.has(c))) payments = true;
      }
    }
  }
  const filled = blocks.filter((b) => b.students.length);
  const base = (b) => [b.teacher.split(' ')[0], b.group].filter(Boolean).join(', ');
  const used = new Set();
  for (const b of filled) {
    const same = filled.filter((x) => base(x) === base(b)).length > 1;
    let grp = (same ? [base(b), shortSchedule(b.when)].filter(Boolean).join(', ') : base(b)).slice(0, 56) || 'Без названия';
    for (let n = 2; used.has(grp); n++) grp = `${grp.replace(/ \/\d+$/, '')} /${n}`;
    used.add(grp);
    b.grp = grp;
  }
  // Ученик в двух группах числится в большей из них.
  const home = new Map();
  const twice = [];
  for (const b of filled.toSorted((x, y) => y.students.length - x.students.length)) {
    b.students = b.students.filter((s) => {
      const key = s.name.toLocaleLowerCase('uk').replace(/ё/g, 'е');
      const first = home.get(key);
      if (!first) { home.set(key, { s, b }); return true; }
      first.s.phone ||= s.phone;
      twice.push({ name: s.name, grp: first.b.grp, also: b.grp });
      return false;
    });
  }
  return { groups: filled.map(({ teacher, grp, price, students }) => ({ teacher, grp, price, students })), twice, payments };
}
