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
    total: 960000,
    rows: [row('Бойко Андрей', 2000), row('Гончар Алина', 2400), row('Кравец Денис', 2800, { uncertain: true, note: 'Вторая цифра может быть 3 или 8' }), row('Лысенко Вера', 2400)],
  };
}
