import { type Env, now, randomCode } from './db';
import { GUIDE, RULES } from './guide';
import { handleMcp } from './mcp';
import { reader } from './reader';

/**
 * One secret link for every assistant. Pasted into a chat it is a page with the guide and the data of the car; added to the
 * assistant's settings it is an MCP server that can also add records. Whoever has the link can do this, so the app can switch it off.
 */
interface Link { token: string; garage_id: string; used_at: number | null }

const TOKEN = /^\/a\/([2-9A-Z]{26})(\/[\w:./-]*)?$/;
const urlOf = (env: Env, token: string) => `${env.PUBLIC_ORIGIN}/a/${token}`;

export async function getLink(env: Env, garageId: string) {
  const l = await env.DB.prepare('SELECT token, used_at FROM links WHERE garage_id = ?1').bind(garageId).first<Link>();
  return l && { url: urlOf(env, l.token), usedAt: l.used_at };
}
/** Both phones get the same link. */
export async function makeLink(env: Env, garageId: string) {
  await env.DB.prepare('INSERT INTO links (garage_id, token, created_at) VALUES (?1, ?2, ?3) ON CONFLICT (garage_id) DO NOTHING').bind(garageId, randomCode(26), now()).run();
  return getLink(env, garageId);
}
export const dropLink = (env: Env, garageId: string) => env.DB.prepare('DELETE FROM links WHERE garage_id = ?1').bind(garageId).run();

const who = (agent: string) => /claude|anthropic/i.test(agent) ? 'Claude' : /openai|chatgpt/i.test(agent) ? 'ChatGPT' : /gemini|google/i.test(agent) ? 'Gemini' : 'AI';
const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const links = (s: string) => esc(s).replace(/https:\/\/[^\s)]+/g, (u) => `<a href="${u}">${u}</a>`);

/** The small part of Markdown the guide uses. */
const text = (md: string) => md.split('\n').map((l) =>
  l.startsWith('# ') ? `<h2>${esc(l.slice(2))}</h2>` : l.startsWith('- ') ? `<li>${links(l.slice(2))}</li>` : `<p>${links(l)}</p>`).join('\n');
/** One line per entry: short enough to read whole, and still exact. */
const rows = (list: unknown[]) => `<pre>${list.map((x) => esc(JSON.stringify(x))).join('\n') || 'nothing yet'}</pre>`;
const block = (o: object) => `<pre>${Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) =>
  Array.isArray(v) && typeof v[0] === 'object' ? `${esc(k)}:\n${v.map((x) => `  ${esc(JSON.stringify(x))}`).join('\n')}` : `${esc(k)}: ${esc(typeof v === 'string' ? v : JSON.stringify(v))}`).join('\n')}</pre>`;
const page = (title: string, body: string, status = 200) => new Response(
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}</style></head><body>
<h1>${esc(title)}</h1>
${body}
</body></html>`, { status, headers: HEADERS });

export async function handleLink(req: Request, env: Env, path: string): Promise<Response> {
  const m = TOKEN.exec(path);
  const link = m && await env.DB.prepare('SELECT token, garage_id, used_at FROM links WHERE token = ?1').bind(m[1]).first<Link>();
  if (!link) return page('PerdoLET', '<p>This link does not work any more. The owner can copy a new one in the app: Settings, Assistants.</p><p>Ссылка больше не работает. Новую можно скопировать в приложении: Настройки, Ассистенты.</p>', 404);
  if (now() - (link.used_at ?? 0) > 60_000) await env.DB.prepare('UPDATE links SET used_at = ?2 WHERE token = ?1').bind(link.token, now()).run();
  const rest = (m![2] ?? '').replace(/^\/|\/$/g, '');
  const asksMcp = req.method === 'POST' || req.method === 'DELETE' || (req.headers.get('Accept') ?? '').includes('text/event-stream');
  if (!rest && asksMcp) return handleMcp(req, env, { garageId: link.garage_id, clientName: who(req.headers.get('User-Agent') ?? '') }, true);
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });

  const base = urlOf(env, link.token), r = reader(env, link.garage_id, true);
  const to = (p: string) => `<a href="${base}/${esc(p)}">${base}/${esc(p)}</a>`;
  const [kind, id] = rest.split('/');
  try {
    if (kind === 'check' && id) return page('One check in full', block(await r.check(id, new URL(req.url).searchParams.has('raw'))));
    if (kind === 'trip' && id) return page('One drive', `<p>Samples are rows under the named columns, t is seconds from the start.</p>${block(await r.trip(id, 10))}`);
    const car = /^car\/([\w:-]+)$/.exec(rest)?.[1];
    if (rest && !car) return page('Not found', `<p>${to('')}</p>`, 404);
    const cars = (await r.vehicles()).filter((v) => !v.data.isDemo);
    if (!cars.length) return page('PerdoLET', '<p>There is no car here yet. The owner adds it in the app, then this same link shows it.</p><p>Машины здесь пока нет. Добавьте её в приложении, и эта же ссылка её покажет.</p>');
    return await carPage(car ?? cars[0]!.id, cars.map((c) => ({ id: c.id, name: c.data.name })));
  } catch (e) {
    return page('Not found', `<p>${esc(e instanceof Error ? e.message : String(e))}</p>`, 404);
  }

  async function carPage(car: string, all: { id: string; name: string }[]) {
    const [o, checks, trips, service, money, faults, soh, spread] = await Promise.all([
      r.overview(car), r.checks(car, 15), r.trips(car, 10), r.serviceRecords(car, 40), r.expenses(car), r.faults(car), r.readingHistory(car, 'hv_soh'), r.readingHistory(car, 'cell_spread_mv'),
    ]);
    const last = checks[0] && await r.check(checks[0].id);
    const { readings: _, ...head } = (last ?? {}) as Record<string, unknown>;
    const { vehicle, odometer, today, open_faults, service: plan, open_advice } = o;
    return page(`${vehicle.name}: car data for an assistant`, `
<p>PerdoLET is an app that reads a Mitsubishi Outlander PHEV through a diagnostic adapter and keeps its service, faults and costs. The owner gave you this link so that you can help with the car. This page holds the guide and the current data, and it is rebuilt on every opening: open it again for fresh data.</p>
<p lang="ru">Эта страница для ассистента: вставьте её адрес в чат с Claude, ChatGPT или Gemini и задайте вопрос.</p>
<h2>How to answer</h2>
${text(RULES)}
<h2>Saving records</h2>
<p>This page is read-only. To add service work, costs, mileage, faults or advice to the app, and to read any drive or check in detail, the same address works as an MCP server over Streamable HTTP, no sign-in needed. If you already have PerdoLET tools, use them. If not, and the owner wants to save something, explain how to add a custom connector (custom MCP server) with this address in the settings of this assistant: in Claude it is Customize, Connectors, Add custom connector; in ChatGPT and Gemini look among the connected apps in the web version. Do not claim that something was saved unless a tool confirmed it.</p>
<p>MCP address: ${base}</p>
<h2>The car, ${today}</h2>
${block({ ...vehicle, odometer_km: odometer?.km, odometer_date: odometer?.as_of, vin: 'not shown here, ask the owner if a part has to be looked up' })}
${all.length > 1 ? `<p>Other cars in this garage:</p><ul>${all.filter((c) => c.id !== car).map((c) => `<li>${esc(c.name)}: ${to(`car/${c.id}`)}</li>`).join('')}</ul>` : ''}
<h2>Open faults</h2>
${rows(open_faults)}
<h2>Last check</h2>
${last ? block(head) + `<h3>Readings</h3>${rows(last.readings)}` : '<p>No checks yet.</p>'}
<h2>Service plan</h2>
${rows(plan)}
<h2>Advice saved and not done yet</h2>
${rows(open_advice)}
<h2>Trend: battery capacity left, %</h2>
${rows(soh.slice(-20).map((x) => [x.date, x.odometer_km, x.value]))}
<h2>Trend: gap between cells, mV</h2>
${rows(spread.slice(-20).map((x) => [x.date, x.odometer_km, x.value]))}
<h2>Earlier checks</h2>
${rows(checks)}
<p>${checks.slice(0, 15).map((c) => to(`check/${c.id}`)).join('<br>')}</p>
<h2>Drives</h2>
${rows(trips)}
<p>${trips.map((t) => to(`trip/${t.id}`)).join('<br>')}</p>
<h2>Service history</h2>
${rows(service)}
<h2>Costs: totals</h2>
${rows([money.totals])}
<h2>Costs: latest</h2>
${rows(money.expenses.slice(0, 40))}
<h2>All faults, also fixed ones</h2>
${rows(faults)}
${text(GUIDE)}`);
  }
}
