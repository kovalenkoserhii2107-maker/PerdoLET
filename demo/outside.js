// Telegram и ПриватБанк внутри демо: настоящий серверный код разговаривает с этими ответами.
export const GRANNY = 501;
export const chat = [];
let onMessage = () => {};
export const listen = (fn) => { onMessage = fn; };
export const say = (m) => { chat.push(m); onMessage(); };

const dayBefore = (n) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10).split('-').reverse().join('.');
const credit = (n, daysAgo, sum, payer, purpose) => ({ TRANTYPE: 'C', PR_PR: 'r', FL_REAL: 'r', CCY: 'UAH', DAT_OD: dayBefore(daysAgo), SUM: String(sum), REF: `DEMO${n}`, REFN: '1', OSND: purpose, AUT_CNTR_NAM: payer });
const STATEMENT = [
  credit(1, 2, 1200, 'Дорошенко Інна Вікторівна', 'За навчання Дорошенко Єви, англійська мова'),
  credit(2, 3, 1600, 'Транзитний рахунок', 'Від: Романюк Ольга Петрівна. Оплата за Романюка Павла'),
  credit(3, 2, 1200, 'Ткаченко Оксана Ігорівна', 'Оплата за англійську'),
  credit(4, 1, 1900, 'Мороз Віктор Павлович', 'За Бойко Андрія та Бондаренко Софію'),
  credit(5, 1, 480, 'ТОВ Папір і Ко', 'Повернення коштів за рахунком 118'),
];

export function connect(sampleBytes) {
  const real = globalThis.fetch?.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const url = String(input?.url ?? input);
    if (url.startsWith('https://acp.privatbank.ua/')) return Response.json({ status: 'SUCCESS', type: 'transactions', exist_next_page: false, transactions: STATEMENT });
    if (!url.startsWith('https://api.telegram.org/')) return real(input, init);
    if (url.includes('/file/')) return new Response(sampleBytes());
    const method = url.split('/').at(-1);
    const data = JSON.parse(init.body);
    if (method === 'sendMessage' && data.chat_id === GRANNY) say({ text: data.text, buttons: data.reply_markup?.inline_keyboard.flat() });
    return Response.json({ ok: true, result: method === 'getFile' ? { file_path: 'photos/act.jpg' } : method === 'getMe' ? { username: 'english_yard_bot' } : true });
  };
}
