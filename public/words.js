// ---------- сумма прописью ----------
const ONES = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
const form = (n, [one, few, many]) => (n % 100 > 10 && n % 100 < 20 ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many);
function triple(n, feminine) {
  const rest = n % 100;
  const one = rest < 20 ? rest : rest % 10;
  const word = feminine && one === 1 ? 'одна' : feminine && one === 2 ? 'две' : ONES[one];
  return [HUNDREDS[Math.floor(n / 100)], rest < 20 ? '' : TENS[Math.floor(rest / 10)], word].filter(Boolean);
}
/** «Шестьсот гривен 00 копеек». Для других валют возвращает пустую строку. */
export function sumInWords(kop, currency) {
  if (!/^(₴|грн\.?)$/i.test(currency)) return '';
  const n = Math.floor(kop / 100);
  const mln = Math.floor(n / 1e6) % 1000, th = Math.floor(n / 1000) % 1000, rest = n % 1000;
  const words = [
    ...(mln ? [...triple(mln), form(mln, ['миллион', 'миллиона', 'миллионов'])] : []),
    ...(th ? [...triple(th, true), form(th, ['тысяча', 'тысячи', 'тысяч'])] : []),
    ...(rest ? triple(rest, true) : []),
  ];
  if (!n) words.push('ноль');
  const k = kop % 100;
  const s = `${words.join(' ')} ${form(n, ['гривна', 'гривны', 'гривен'])} ${String(k).padStart(2, '0')} ${form(k, ['копейка', 'копейки', 'копеек'])}`;
  return s[0].toUpperCase() + s.slice(1);
}
