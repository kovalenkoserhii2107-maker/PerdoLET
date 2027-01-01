import { AuthorizationError, CimdFetchError } from '@cloudflare/workers-oauth-provider';
import { type Env, isCodeValid, recordFailure, spendCode, tooManyFailures } from './db';

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const TEXT = {
  ru: {
    title: 'Подключить к PerdoLET', lead: (n: string) => `<b>${n}</b> просит доступ к вашему гаражу.`,
    can: ['Читать проверки, поездки, сервис и расходы', 'Добавлять записи и советы'], cannot: 'Менять и удалять ваши записи ассистент не сможет.',
    code: 'Код из приложения', hint: 'В приложении: Настройки, затем «Подключить ассистента».', allow: 'Разрешить', deny: 'Отмена',
    to: 'Доступ получит', local: 'Это программа на вашем компьютере. Продолжайте, только если сами её запустили.',
    bad: 'Код не подошёл или истёк. Получите новый в приложении.', many: 'Слишком много попыток. Попробуйте через час.', stale: 'Страница устарела. Начните подключение заново.',
  },
  uk: {
    title: 'Підключити до PerdoLET', lead: (n: string) => `<b>${n}</b> просить доступ до вашого гаража.`,
    can: ['Читати перевірки, поїздки, сервіс і витрати', 'Додавати записи та поради'], cannot: 'Змінювати й видаляти ваші записи асистент не зможе.',
    code: 'Код із застосунку', hint: 'У застосунку: Налаштування, потім «Підключити асистента».', allow: 'Дозволити', deny: 'Скасувати',
    to: 'Доступ отримає', local: 'Це програма на вашому комп’ютері. Продовжуйте, лише якщо самі її запустили.',
    bad: 'Код не підійшов або минув його термін. Отримайте новий у застосунку.', many: 'Забагато спроб. Спробуйте за годину.', stale: 'Сторінка застаріла. Почніть підключення знову.',
  },
  en: {
    title: 'Connect to PerdoLET', lead: (n: string) => `<b>${n}</b> wants access to your garage.`,
    can: ['Read checks, drives, service and expenses', 'Add records and advice'], cannot: 'It cannot change or delete your records.',
    code: 'Code from the app', hint: 'In the app: Settings, then “Connect an assistant”.', allow: 'Allow', deny: 'Cancel',
    to: 'Access goes to', local: 'This is a program on your computer. Continue only if you started it yourself.',
    bad: 'That code is wrong or has expired. Get a new one in the app.', many: 'Too many attempts. Try again in an hour.', stale: 'This page has expired. Start connecting again.',
  },
};

function lang(req: Request): keyof typeof TEXT {
  for (const part of (req.headers.get('Accept-Language') ?? '').toLowerCase().split(',')) {
    const l = part.trim().slice(0, 2);
    if (l === 'ru' || l === 'uk' || l === 'en') return l;
  }
  return 'ru';
}

function shell(l: string, title: string, body: string): string {
  return `<!doctype html><html lang="${l}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>:root{color-scheme:light dark;--bg:#eef0f3;--card:#fff;--ink:#14171c;--dim:#646b76;--line:#d9dde3;--accent:#0a66d8;--bad:#c62f21}
@media(prefers-color-scheme:dark){:root{--bg:#000;--card:#1b1d21;--ink:#f3f5f8;--dim:#9aa1ad;--line:#33373e;--accent:#4c9bff;--bad:#ff7a6b}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--ink);font:17px/1.45 -apple-system,system-ui,sans-serif}
main{width:100%;max-width:400px;background:var(--card);border-radius:22px;padding:28px 24px}h1{font-size:24px;line-height:1.2;margin:0 0 12px}p{margin:0 0 14px}ul{margin:0 0 14px;padding-left:20px}
small{color:var(--dim);font-size:14px;display:block;margin:6px 0 18px}label{font-weight:600;display:block;margin-bottom:6px}
input[name=code]{width:100%;font:600 24px/1 ui-monospace,monospace;letter-spacing:.18em;text-align:center;text-transform:uppercase;padding:14px;border:1px solid var(--line);border-radius:12px;background:transparent;color:inherit}
button{width:100%;padding:14px;border:0;border-radius:12px;font:600 17px/1.2 inherit;font-family:inherit;cursor:pointer}button+button{margin-top:8px}.go{background:var(--accent);color:#fff}.no{background:transparent;color:var(--accent)}
.bad{color:var(--bad);font-weight:600}:focus-visible{outline:3px solid var(--accent);outline-offset:2px}</style><main>${body}</main></html>`;
}

const plain = (req: Request, text: string, status = 400) => {
  const l = lang(req);
  return new Response(shell(l, 'PerdoLET', `<h1>PerdoLET</h1><p>${esc(text)}</p>`), {
    status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" },
  });
};

interface PageFacts { name: string; host: string; local: boolean }

function page(req: Request, f: PageFacts, handle: string, error?: string): string {
  const t = TEXT[lang(req)];
  const hidden = (k: string, v: string) => `<input type="hidden" name="${k}" value="${esc(v)}">`;
  return shell(lang(req), t.title, `<h1>${t.title}</h1><p>${t.lead(esc(f.name))}</p>
<ul>${t.can.map((c) => `<li>${c}</li>`).join('')}</ul><p>${t.cannot}</p>
<small>${t.to}: <b>${esc(f.host)}</b>${f.local ? `<br>${t.local}` : ''}</small>
<form method="post">${hidden('handle', handle)}${hidden('n', f.name)}${hidden('h', f.host)}${hidden('l', f.local ? '1' : '')}
${error ? `<p class="bad" role="alert">${error}</p>` : ''}
<label for="code">${t.code}</label><input id="code" name="code" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" autofocus>
<small>${t.hint}</small>
<button class="go" name="decision" value="approve">${t.allow}</button><button class="no" name="decision" value="deny">${t.deny}</button></form>`);
}

export async function handleAuthorize(req: Request, env: Env): Promise<Response> {
  const t = TEXT[lang(req)];
  const oauth = env.OAUTH_PROVIDER;
  try {
    if (req.method === 'GET') {
      const request = await oauth.parseAuthRequest(req);
      const d = await oauth.describeConsent(request);
      const consent = await oauth.beginConsent(request);
      consent.headers.set('Content-Type', 'text/html; charset=utf-8');
      const name = d.clientName || d.clientDomain || d.redirectHost;
      return new Response(page(req, { name, host: d.clientDomain ?? d.redirectHost, local: d.redirectIsLoopback }, consent.handle), { headers: consent.headers });
    }
    if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const form = await req.formData();
    const handle = String(form.get('handle') ?? '');
    if (form.get('decision') !== 'approve') {
      const denied = await oauth.denyConsent(req, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
    if (await tooManyFailures(env, ip)) return plain(req, t.many, 429);
    const code = String(form.get('code') ?? '');
    if (!(await isCodeValid(env, code, 'mcp'))) {
      await recordFailure(env, ip);
      // The consent handle is still unspent, so the same page can be tried again.
      const facts = { name: String(form.get('n') ?? ''), host: String(form.get('h') ?? ''), local: form.get('l') === '1' };
      return new Response(page(req, facts, handle, t.bad), {
        status: 400,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" },
      });
    }
    const approved = await oauth.approveConsent(req, handle, { scope: ['garage'] });
    const garageId = await spendCode(env, code, 'mcp');
    if (!garageId) return plain(req, t.bad);
    const details = await oauth.describeConsent(approved.request);
    const clientName = (details.clientName || details.clientDomain || 'AI').slice(0, 60);
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request, userId: garageId, scope: approved.request.scope,
      metadata: { clientName }, props: { garageId, clientName },
    });
    approved.headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
    if (e instanceof AuthorizationError || e instanceof CimdFetchError) return plain(req, t.stale);
    throw e;
  }
}
