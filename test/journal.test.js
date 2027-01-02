import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { matchJournal, journalKey } from '../src/match.js';
import { parseSchool, readXlsx } from '../public/schoolfile.js';

// Все имена вымышлены.
const students = [['Соколова Ева', 'Бережная А. А.'], ['Соколов Марк', 'Лисовская Б. Б.'], ['Ткач Лиза', 'Бережная А. А.'], ['Ткач Женя', 'Бережная А. А.'], ['Имбрис Ольга', 'Бережная А. А.'], ['Кравцив Роман', 'Лисовская Б. Б.']]
  .map(([name, teacher], i) => ({ id: i + 1, name, teacher, active: 1 }));
const teachers = ['Бережная А. А.', 'Лисовская Б. Б.'];
const find = (name, teacher, extra = {}, memory) => {
  const r = matchJournal({ name, teacher, student_id: null, ...extra }, students, teachers, memory);
  return [r.student?.name ?? null, r.reason];
};

test('в журнале только фамилия: однофамильцев различает преподаватель', () => {
  assert.deepEqual(find('Соколова', 'Бер.'), ['Соколова Ева', '']);
  assert.deepEqual(find('Соколов', 'Лис'), ['Соколов Марк', '']);
  assert.deepEqual(find('Кравців', 'Лисов.'), ['Кравцив Роман', '']);
  assert.match(find('Соколов', '')[1], /несколько/);
  assert.match(find('Ткач', 'Бер.')[1], /несколько: Ткач Лиза, Ткач Женя/);
  assert.deepEqual(find('Ткач Женя', 'Бер.'), ['Ткач Женя', '']);
});

test('незнакомый преподаватель, чужая группа и другое написание ждут человека', () => {
  assert.deepEqual(find('Соколова', 'Мар.'), [null, 'Преподавателя «Мар.» нет в списке']);
  assert.match(find('Кравців', 'Бер.')[1], /другого преподавателя/);
  const near = find('Имбрес', 'Бер.');
  assert.equal(near[0], 'Имбрис Ольга');
  assert.match(near[1], /Похоже на/);
  assert.deepEqual(find('Кравченко', 'Бер.'), [null, 'Такого ученика нет в списке']);
  const memory = new Map([[journalKey('Имбрес', 'Бер.'), 5]]);
  assert.deepEqual(find('Имбрес', 'Бережн.', {}, memory), ['Имбрис Ольга', ''], 'однажды выбранный ученик запоминается');
  assert.match(find('Соколова', 'Бер.', { student_id: 3 })[1], /другого ученика/);
});

// Минимальный xlsx: обычный zip с тремя файлами.
function xlsx(files) {
  const parts = [], central = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(text), body = deflateRawSync(raw);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt16LE(n.length, 26);
    const head = Buffer.alloc(46); head.writeUInt32LE(0x02014b50); head.writeUInt16LE(8, 10); head.writeUInt32LE(body.length, 20); head.writeUInt32LE(raw.length, 24); head.writeUInt16LE(n.length, 28); head.writeUInt32LE(at, 42);
    parts.push(local, n, body); central.push(head, n); at += 30 + n.length + body.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, ...central, end])).buffer;
}

test('таблица Excel с блоками групп превращается в список', async () => {
  const block = (group, when, pay, list) => [['Преподаватель:', null, null, 'Бережная А. А.'], ['Группа:', null, null, group], ['Расписание:', null, null, when], ['Оплата:', null, null, pay], ['№', 'Ф.И.О.', 'Телефон'], ...list.map((s, i) => [i + 1, ...s]), ['9'], ['Итого учеников:']];
  const rows = [...block('WB2', 'Вторник, четверг, 9:00–10:00', '400/1 занятие (1600)', [['Ткач &amp; Лиза', '050 1'], ['Дубль Яна', '-']]), ...block('WB2', 'Среда, 17:20–18:30', '1650', [['Дубль Яна', '050 2'], ['Перец Ян'], ['Гай Юля']]), ...block('Пустая', '', '', [])];
  const shared = ['Преподаватель:'];
  const cell = (v, r, c) => (v === null || v === undefined ? '' : v === shared[0] ? `<c r="${c}${r}" t="s"><v>0</v></c>` : typeof v === 'number' ? `<c r="${c}${r}"><v>${v}</v></c>` : `<c r="${c}${r}" s="1" t="inlineStr"><is><t>${v}</t></is></c>`);
  const sheet = `<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, k) => cell(v, i + 1, 'ABCD'[k])).join('')}<c r="Z${i + 1}" s="2"/></row>`).join('')}</sheetData></worksheet>`;
  const file = xlsx({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Бережная" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="x" Target="/xl/worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst><si><t>${shared[0]}</t></si></sst>`, 'xl/worksheets/sheet1.xml': sheet,
  });
  const { groups, twice } = parseSchool(await readXlsx(file));
  assert.deepEqual(groups.map((g) => [g.grp, g.teacher, g.price, g.students.map((s) => s.name)]), [
    ['Бережная, WB2, вт чт 9:00', 'Бережная А. А.', 40000, ['Ткач & Лиза']],
    ['Бережная, WB2, ср 17:20', 'Бережная А. А.', null, ['Дубль Яна', 'Перец Ян', 'Гай Юля']],
  ]);
  assert.deepEqual(twice, [{ name: 'Дубль Яна', grp: 'Бережная, WB2, ср 17:20', also: 'Бережная, WB2, вт чт 9:00' }]);
  await assert.rejects(readXlsx(new ArrayBuffer(50)), /не файл Excel/);
});
