// Замена src/recognize.js: в демо нет ключа Claude API, поэтому читается только пример акта.
export class RecognizeError extends Error {}

export async function recognizeAct(_env, _image, students, today) {
  await new Promise((ok) => setTimeout(ok, 1400));
  if (!globalThis.KASSA_DEMO.sample) throw new RecognizeError('В демо автоматически читается только пример акта. Строки со своего фото введите вручную.');
  globalThis.KASSA_DEMO.sample = false;
  const id = (name) => students.find((s) => s.name === name)?.id ?? null;
  const row = (name, amount, extra = {}) => ({ name, student_id: id(name), amount: amount * 100, signed: true, uncertain: false, note: '', ...extra });
  return {
    act_date: today,
    total: 460000,
    rows: [row('Бойко Андрей', 900), row('Гончар Алина', 1400), row('Кравец Денис', 1600, { uncertain: true, note: 'Вторая цифра может быть 6 или 0' }), row('Лысенко Вера', 700)],
  };
}
