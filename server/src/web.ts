import type { Env } from './db';

/**
 * The web version lives in KV: tools/publish-web.sh writes `web:<build>:<path>` and then points `web:live` at the build.
 * The offline worker asks for its own build with ?v=, so a page never mixes files of two versions.
 */
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', wasm: 'application/wasm', json: 'application/json',
  webmanifest: 'application/manifest+json', png: 'image/png', ttf: 'font/ttf', tsv: 'text/tab-separated-values; charset=utf-8',
};
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export async function handleWeb(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  if (url.pathname === '/app') return Response.redirect(`${url.origin}/app/`, 308);
  const path = url.pathname.slice('/app/'.length) || 'index.html';
  const type = /^[\w-]+(\/[\w-]+)*\.(\w+)$/.test(path) ? TYPES[path.slice(path.lastIndexOf('.') + 1)] : undefined;
  const asked = url.searchParams.get('v');
  const pinned = asked && /^[0-9a-f]{12}$/.test(asked) ? asked : null;
  const build = pinned ?? (await env.FILES.get('web:live', { cacheTtl: 60 }));
  if (!type || !build) return new Response('Not found', { status: 404 });
  const headers = {
    'Content-Type': type, ETag: `W/"${build}"`, 'Cache-Control': pinned ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  };
  if (req.headers.get('If-None-Match')?.includes(build)) return new Response(null, { status: 304, headers });
  const key = `web:${build}:${path}`;
  // KV also remembers that a key was missing, so a fresh build is asked for again with the shortest memory.
  const file = (await env.FILES.get(key, { type: 'stream', cacheTtl: 3600 })) ?? (await env.FILES.get(key, { type: 'stream', cacheTtl: 30 }));
  return file ? new Response(file, { headers }) : new Response('Not found', { status: 404 });
}
