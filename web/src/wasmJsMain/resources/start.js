// The page before the app itself: how to put it on the Home Screen, loading, and what to do when it can't start.
(() => {
  const TEXT = {
    ru: {
      add: 'Добавьте приложение на экран «Домой». Оно откроется на весь экран и запомнит ваши данные.',
      steps: ['Нажмите «Поделиться». В новых версиях Safari эта кнопка в меню «•••»', 'Выберите «На экран „Домой“» и нажмите «Добавить»', 'Откройте PerdoLET новой иконкой и введите код уже там'],
      here: 'Продолжить в браузере', old: 'Для приложения нужна более новая система. Обновите iPhone до iOS 18.2 или новее: Настройки, Основные, Обновление ПО.', fail: 'Не удалось загрузить приложение. Проверьте интернет и попробуйте снова.', retry: 'Попробовать снова', draw: 'Приложение загрузилось, но телефон не показал картинку. Сделайте снимок этого экрана и пришлите его.',
    },
    uk: {
      add: 'Додайте застосунок на початковий екран. Він відкриється на весь екран і запам’ятає ваші дані.',
      steps: ['Натисніть «Поширити». У нових версіях Safari ця кнопка в меню «•••»', 'Виберіть «На початковий екран» і натисніть «Додати»', 'Відкрийте PerdoLET новою іконкою та введіть код уже там'],
      here: 'Продовжити в браузері', old: 'Для застосунку потрібна новіша система. Оновіть iPhone до iOS 18.2 або новішої: Параметри, Загальні, Оновлення ПЗ.', fail: 'Не вдалося завантажити застосунок. Перевірте інтернет і спробуйте ще раз.', retry: 'Спробувати ще раз', draw: 'Застосунок завантажився, але телефон не показав картинку. Зробіть знімок цього екрана та надішліть його.',
    },
    en: {
      add: 'Add the app to your Home Screen. It opens full screen and remembers your data.',
      steps: ['Tap Share. In newer Safari it is inside the “•••” menu', 'Choose “Add to Home Screen”, then tap “Add”', 'Open PerdoLET with the new icon and enter your code there'],
      here: 'Continue in the browser', old: 'This app needs a newer system. Update your iPhone to iOS 18.2 or later: Settings, General, Software Update.', fail: 'The app could not be loaded. Check the internet connection and try again.', retry: 'Try again', draw: 'The app loaded, but the phone did not show the picture. Take a screenshot of this screen and send it.',
    },
  };
  const ICONS = [
    '<path d="M14 17V4M9.5 8 14 3.5 18.5 8M9 12H6v12h16V12h-3"/>',
    '<rect x="5" y="5" width="18" height="18" rx="5"/><path d="M14 10v8M10 14h8"/>',
    '<path d="M6 14.5 11.5 20 22 8.5"/>',
  ];
  const lang = (navigator.languages ?? [navigator.language]).map((l) => l.slice(0, 2).toLowerCase()).find((l) => l in TEXT) ?? 'en';
  const t = TEXT[lang];
  document.documentElement.lang = lang;
  const say = document.getElementById('say');
  const el = (tag, text, more) => Object.assign(document.createElement(tag), { textContent: text ?? '', ...more });

  // The smallest module with a garbage-collected struct: older browsers reject it.
  const modern = typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 95, 1, 120, 0]));
  const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

  // A page opened just as a new version comes out may miss a file; opening it again gets everything from one version.
  const again = () => {
    const last = Number(sessionStorage.getItem('reloadedAt'));
    if (!navigator.onLine || Date.now() - last < 60_000) return false;
    sessionStorage.setItem('reloadedAt', String(Date.now())); setTimeout(() => location.reload(), 1500);
    return true;
  };
  let failed = false;
  const fail = (e) => {
    if (failed || !document.getElementById('splash')) return;
    failed = true;
    if (again()) return;
    const why = e?.reason ?? e?.error ?? e;
    say.replaceChildren(el('p', t.fail), el('pre', String(why?.stack ?? why?.message ?? why?.type ?? why).slice(0, 600)), el('button', t.retry, { onclick: () => location.reload() }));
  };
  globalThis.cannotDraw = (facts) => {
    say.replaceChildren(el('p', t.draw), el('pre', facts), el('button', t.retry, { onclick: () => location.reload() }));
  };
  const build = document.currentScript.src.split('?')[1] ?? ''; // every file of this page comes from the same version
  const script = (src) => new Promise((ok, no) => { document.head.append(el('script', '', { src, onload: ok, onerror: no })); });
  const start = async () => {
    say.replaceChildren(el('div', '', { className: 'wait' }));
    addEventListener('unhandledrejection', fail);
    addEventListener('error', fail);
    navigator.storage?.persist?.();
    try { await script(`bridge.js?${build}`); await bridge.ready; await script(`perdolet.js?${build}`); } catch (e) { fail(e); }
  };

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  if (!modern) { say.replaceChildren(el('p', t.old)); return; }
  if (iPhone && !installed && !localStorage.getItem('inBrowser')) {
    const list = el('ol');
    t.steps.forEach((s, i) => { const li = el('li'); li.innerHTML = `<svg viewBox="0 0 28 28" aria-hidden="true">${ICONS[i]}</svg>`; li.append(el('span', s)); list.append(li); });
    // Safari and the Home Screen app keep separate data, so the code must be entered in the second one.
    say.replaceChildren(el('p', t.add), list, el('button', t.here, { className: 'quiet', onclick: () => { localStorage.setItem('inBrowser', '1'); start(); } }));
    return;
  }
  start();
})();
