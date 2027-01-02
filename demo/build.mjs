// Собирает демо в один файл dist/demo.html: npm run demo
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { outputFiles } = await build({
  entryPoints: [`${root}demo/main.js`], bundle: true, write: false, format: 'esm', target: 'es2023', charset: 'utf8', legalComments: 'none', minify: true,
  loader: { '.sql': 'text', '.jpg': 'dataurl' }, external: ['node:fs', 'node:crypto', 'fs', 'path', 'crypto'],
  plugins: [{ name: 'demo', setup: (b) => b.onResolve({ filter: /^\.\/recognize\.js$/ }, () => ({ path: `${root}demo/recognize.js` })) }],
});
const css = readFileSync(`${root}public/styles.css`, 'utf8').replace(/url\(\/fonts\/([\w-]+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync(`${root}public/fonts/${f}`).toString('base64')})`);
const bar = `
.demo-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 16px; padding: calc(6px + env(safe-area-inset-top)) 16px 6px; background: var(--ink); color: #fff; font-size: 15px; }
.demo-bar button { min-height: 40px; padding: 4px 12px; border: 0; border-radius: 8px; background: none; color: #c6d1e6; font-weight: 550; }
.demo-bar button[aria-pressed=true] { background: #fff; color: var(--ink); }

.chat { display: grid; justify-items: start; gap: 8px; margin: 12px 0 16px; padding: 14px; border-radius: 12px; background: var(--fill); }
.bubble { max-width: 88%; padding: 10px 14px; border-radius: 14px 14px 14px 4px; background: var(--paper); white-space: pre-line; overflow-wrap: anywhere; }
.bubble.me { justify-self: end; border-radius: 14px 14px 4px 14px; padding: 6px; background: var(--pen-wash); }
.bubble img { display: block; max-width: 180px; border-radius: 9px; }

.demo-bar #tour { margin-left: -12px; color: #fff; text-decoration: underline; text-underline-offset: 4px; }
@media (max-width: 400px) { .demo-bar { padding-inline: 10px; font-size: 14px; } .demo-bar button { padding-inline: 8px; } .demo-bar #tour { margin-left: -8px; } }
@media (max-width: 899px) { #main { padding-top: 18px; } .band { margin-top: -18px; padding-top: 18px; } }`;
const js = outputFiles[0].text.replaceAll('</script', '<\\/script');
mkdirSync(`${root}dist`, { recursive: true });
writeFileSync(`${root}dist/demo.html`, `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Учёт оплат школы</title>
<meta name="claude:search" content="Кликабельное демо приложения для учёта оплат в школе английского. Ведомости через Telegram, платежи из ПриватБанка, должники на конец месяца, зарплата преподавателей. Список учеников с долгами, отметка занятий по группам, карточка ученика с абонементом, приём наличных с подписью на экране, чеки, чтение бумажного акта по фото и касса. Данные вымышлены, изменения живут до перезагрузки страницы.">
<style>${css}${bar}</style>
</head>
<body>
<div id="app"></div>
<dialog id="sheet"></dialog>
<div id="toast" role="status" aria-live="polite"></div>
<script type="module">${js}</script>
</body>
</html>
`);
