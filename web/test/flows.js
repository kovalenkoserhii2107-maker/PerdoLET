// Compose draws on a canvas but mirrors every element for screen readers; the test finds buttons there.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function open(browser, before) {
  const context = await browser.newContext({ ...(before && { serviceWorkers: 'block' }), viewport: { width: 393, height: 852 }, locale: 'ru-UA', timezoneId: 'Europe/Kyiv', hasTouch: true });
  const p = await context.newPage();
  if (!before) p.on('pageerror', (e) => { console.error(e); process.exitCode = 1; });
  const ready = () => p.waitForSelector('#splash', { state: 'detached', timeout: 30_000 });
  await before?.(p); await p.goto(process.env.SITE); await ready();
  const see = async (t, timeout = 10_000) => { const l = p.getByText(t, { exact: true }).or(p.getByLabel(t, { exact: true })); await l.first().waitFor({ state: 'attached', timeout }); return l; };
  const tap = async (t, n = 0) => {
    const l = await see(t); await p.waitForTimeout(400); // the mirror follows the picture with a small delay
    let r = await l.nth(n).boundingBox();
    if (r.y + r.height > 760 && r.y < 2000 && !(await p.getByText('Обзор', { exact: true }).count())) { // below the edge: scroll there first
      await p.mouse.move(196, 400); await p.mouse.wheel(0, r.y - 500); await p.waitForTimeout(700); r = await l.nth(n).boundingBox();
    }
    await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); await p.waitForTimeout(400);
  };
  const type = async (field, text, n = 0) => { await tap(field, n); await p.keyboard.type(text, { delay: 20 }); };
  return { context, p, ready, see, tap, type };
}

async function firstStart(b) {
  const { context, p, ready, see, tap, type } = await open(b);
  await tap('Продолжить без облака'); await see('Коричневый кварц'); await type('Пробег сейчас, км', '150000'); await tap('Дальше');
  await tap('Моторное масло'); await type('Месяцев назад', '5'); await type('На пробеге, км', '144000'); await tap('Дальше');
  await tap('Ошибка датчика омывателя'); await tap('Начать'); await see(/Осталось 9.000 км или 7 мес/);
  await tap('Проверить машину'); await see('Проверка идёт через телефон с Android'); await p.goBack();
  await p.waitForTimeout(800); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1000);
  await context.setOffline(true); await p.reload(); await ready(); await see('Ошибка датчика омывателя');
}

async function demo(b) {
  const { p, see, tap } = await open(b);
  await tap('Посмотреть демо'); if (process.env.SHOT) { await p.waitForTimeout(1500); await p.screenshot({ path: process.env.SHOT.replace('.png', '-home.png') }); } await tap('Проверить машину'); await see('Ошибки', 25_000);
  // The battery map: bring it into view, tap the weak cell (61: seventh row, first column) and a good one.
  const map = p.getByLabel(/^Отстаёт одна ячейка\./).last(); await map.waitFor({ state: 'attached' });
  await p.mouse.move(196, 500); await p.mouse.wheel(0, (await map.boundingBox()).y - 200); await p.waitForTimeout(1000);
  const cell = async (row, column) => { const r = await map.boundingBox(); await p.touchscreen.tap(r.x + r.width * (column - 0.5) / 10, r.y + r.height * (row - 0.5) / 8); };
  await cell(7, 1); await see(/^Ячейка 61: 3,938\sВ, −19\sмВ$/);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await cell(1, 2); await see(/^Ячейка 2: /);
  await p.goBack(); await see('Проверить машину');
}

async function twoPhones(b) {
  const first = await open(b), second = await open(b);
  const join = async (x, code) => { await x.tap('У меня есть код'); await x.type('Код из 8 знаков', code); await x.tap('Подключить'); };
  // Setup cut short after the code: the next start carries on instead of asking for the spent code.
  await join(second, 'ABCD2346'); await second.see('Пробег сейчас, км'); await second.p.reload(); await second.ready(); await second.see('Пробег сейчас, км');
  await join(first, 'ABCD2345'); await first.type('Пробег сейчас, км', '150000'); await first.tap('Дальше'); await first.tap('Пропустить'); await first.tap('Начать');
  await first.tap('Сервис'); await first.tap('Расходы'); await first.tap('Добавить расход', 1); await first.type('Сумма', '1234,5'); await first.tap('Сохранить');
  await first.p.waitForResponse((r) => r.url().endsWith('/v1/sync') && r.ok());
  // One link for every assistant: made, copied with a request in words, and it opens without signing in.
  await first.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await first.tap('Настройки'); await first.tap(/^Ассистенты/); await first.tap('Создать ссылку'); await first.tap('Скопировать сообщение'); await first.see('Скопировано, вставьте в чат');
  if (process.env.SHOT) await first.p.screenshot({ path: process.env.SHOT.replace('.png', '-assistants.png') });
  const message = await first.p.evaluate(() => navigator.clipboard.readText()), page = message.match(/\/a\/\w+$/)?.[0];
  assert.ok(message.startsWith('Это данные моего Mitsubishi') && page); const html = await (await fetch(new URL(page, process.env.SITE))).text();
  assert.match(html, /How to analyse/); assert.match(html, /1234\.5/);
  await first.p.goBack();
  // It was connected before there was a car, so after a restart it finds the car and asks for nothing.
  await second.p.reload(); await second.ready(); await second.tap('Сервис'); await second.tap('Расходы'); await second.see(/1.234,5/);
}

/** A file is missing once, as when a new version comes out mid-load: the page must recover without being asked. */
async function lostFile(b) {
  let lost = 0;
  const { see } = await open(b, (p) => p.route(/\.wasm$/, (r) => (lost++ ? r.continue() : r.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }))));
  await see('Посмотреть демо'); assert(lost > 1);
}

(async () => {
  const b = await chromium.launch();
  const results = await Promise.allSettled([firstStart(b), demo(b), lostFile(b), ...(process.env.LIVE ? [] : [twoPhones(b)])]);
  await b.close();
  results.forEach((r, i) => console.log(['first start and offline', 'demo', 'lost file', 'two phones'][i], r.status === 'fulfilled' ? 'ok' : r.reason));
  assert(results.every((r) => r.status === 'fulfilled'));
})();
