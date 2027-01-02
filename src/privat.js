// Выписка ПриватБанка, API «Автоклиент»: GET /statements/transactions.
// Только чтение: платежи этот код не создаёт.

const API = 'https://acp.privatbank.ua/api';
export class BankError extends Error {}

export const bankReady = (env) => Boolean(env.PRIVAT_TOKEN && env.PRIVAT_ACCOUNTS);

/** Поступления в гривне за период, от старых к новым. */
export async function fetchCredits(env, from, to) {
  const out = [];
  const day = (d) => d.split('-').reverse().join('-');
  for (const acc of env.PRIVAT_ACCOUNTS.split(/[\s,;]+/).filter(Boolean)) {
    const params = new URLSearchParams({ acc, startDate: day(from), endDate: day(to), limit: '100' });
    for (let page = 0; ; page++) {
      if (page > 200) throw new BankError('Банк отдаёт слишком длинную выписку. Выберите дату позже.');
      const data = await request(env, params);
      for (const t of data.transactions) {
        const credit = normalize(acc, t);
        if (credit) out.push(credit);
      }
      if (!data.exist_next_page || !data.next_page_id) break;
      params.set('followId', data.next_page_id);
    }
  }
  return out.sort((a, b) => (a.op_date < b.op_date ? -1 : a.op_date > b.op_date ? 1 : 0));
}

async function request(env, params) {
  let res;
  try {
    res = await fetch(`${env.PRIVAT_API || API}/statements/transactions?${params}`, {
      headers: { 'user-agent': 'school-kassa', token: env.PRIVAT_TOKEN, 'content-type': 'application/json;charset=utf8' },
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new BankError('ПриватБанк не отвечает. Проверю ещё раз позже.');
  }
  if (res.status === 401 || res.status === 403) throw new BankError('ПриватБанк не принял токен. Выпустите новый в Приват24 для бизнеса.');
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.status !== 'SUCCESS' || !Array.isArray(data.transactions)) {
    console.error('privat', res.status, data?.status);
    throw new BankError('ПриватБанк сейчас не отдаёт выписку. Проверю ещё раз позже.');
  }
  return data;
}

/** Берём только проведённые поступления: остальные придут снова, когда банк их проведёт. */
export function normalize(acc, t) {
  if (t?.TRANTYPE !== 'C' || t.PR_PR !== 'r' || t.FL_REAL !== 'r' || t.CCY !== 'UAH') return null;
  const date = String(t.DAT_OD ?? '').match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  const sum = String(t.SUM ?? '').match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
  const ref = t.REF ? `${t.REF}|${t.REFN ?? ''}` : t.ID;
  if (!date || !sum || !ref) {
    console.error('privat: непонятная операция', t.ID);
    return null;
  }
  return {
    external_id: `privat:${acc}:${ref}`,
    amount: Number(sum[1]) * 100 + Number((sum[2] ?? '').padEnd(2, '0')),
    op_date: `${date[3]}-${date[2]}-${date[1]}`,
    counterparty: String(t.AUT_CNTR_NAM ?? '').trim().slice(0, 200),
    purpose: String(t.OSND ?? '').trim().slice(0, 500),
  };
}
