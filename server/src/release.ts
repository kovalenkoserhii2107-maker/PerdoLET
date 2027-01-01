import type { Env } from './db';

/** Written by tools/release.sh. The phone compares versionCode and shows the notes in its own language. */
interface Release { versionCode: number; versionName: string; sha256: string; size: number; publishedAt: number; notes: Record<string, string[]> }

const latest = (env: Env) => env.FILES.get<Release>('app:latest', 'json');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const TEXT = {
  ru: { get: 'Скачать', v: 'Версия', new: 'Что нового', none: 'Версий для загрузки пока нет.', how: 'Откройте скачанный файл. Если телефон спросит, разрешите установку из браузера. Следующие версии приложение предложит само.' },
  uk: { get: 'Завантажити', v: 'Версія', new: 'Що нового', none: 'Версій для завантаження поки немає.', how: 'Відкрийте завантажений файл. Якщо телефон запитає, дозвольте встановлення з браузера. Наступні версії застосунок запропонує сам.' },
  en: { get: 'Download', v: 'Version', new: 'What’s new', none: 'There is nothing to download yet.', how: 'Open the downloaded file. If the phone asks, allow installs from your browser. After that the app offers new versions by itself.' },
};

export async function handleRelease(req: Request, env: Env, path: string): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const r = await latest(env);
  if (path === '/v1/app') {
    return r ? Response.json({ ...r, url: `${env.PUBLIC_ORIGIN}/download/PerdoLET-${r.versionName}.apk` }, { headers: { 'Cache-Control': 'no-store' } })
      : Response.json({ error: 'not_found' }, { status: 404 });
  }
  const file = /^\/download\/PerdoLET-(\d+\.\d+\.\d+)\.apk$/.exec(path);
  if (file) {
    const apk = await env.FILES.get(`app:apk:${file[1]}`, 'stream');
    return apk ? new Response(apk, { headers: {
      'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': `attachment; filename="PerdoLET-${file[1]}.apk"`, 'Cache-Control': 'public, max-age=86400',
    } }) : new Response('Not found', { status: 404 });
  }
  if (path !== '/download') return new Response('Not found', { status: 404 });
  const pref = (req.headers.get('Accept-Language') ?? '').toLowerCase();
  const l = pref.startsWith('ru') ? 'ru' : pref.startsWith('uk') ? 'uk' : 'en';
  const t = TEXT[l];
  const notes: string[] = r?.notes[l] ?? r?.notes.en ?? [];
  const body = r ? `<p>${t.v} ${esc(r.versionName)}, ${(r.size / 1e6).toFixed(1)} MB</p><a href="/download/PerdoLET-${esc(r.versionName)}.apk">${t.get}</a><p>${t.how}</p>
${notes.length ? `<h2>${t.new}</h2><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}` : `<p>${t.none}</p>`;
  return new Response(`<!doctype html><html lang="${l}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PerdoLET</title>
<style>:root{color-scheme:light dark;--bg:#eef0f3;--ink:#14171c;--dim:#5b626d;--go:#0a66d8}@media(prefers-color-scheme:dark){:root{--bg:#000;--ink:#f3f5f8;--dim:#9aa1ad;--go:#2f80ed}}
body{margin:0 auto;max-width:440px;padding:64px 24px;background:var(--bg);color:var(--ink);font:17px/1.5 -apple-system,system-ui,sans-serif}h1{font-size:40px;line-height:1.1;letter-spacing:-.03em;margin:0 0 4px}h2{font-size:20px;margin:32px 0 8px}p{color:var(--dim);margin:0 0 20px}ul{margin:0;padding-left:20px}
a{display:block;text-align:center;padding:16px;margin-bottom:20px;border-radius:14px;background:var(--go);color:#fff;font-weight:600;text-decoration:none}a:focus-visible{outline:3px solid var(--ink);outline-offset:2px}</style>
<h1>PerdoLET</h1>${body}</html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'Cache-Control': 'no-store' } });
}
