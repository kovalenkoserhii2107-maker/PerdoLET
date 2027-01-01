// Everything the app needs from the browser. Kotlin side: Bridge.kt.
(() => {
  const texts = { origin: location.origin };
  const FILES = ['outlander-phev.json', 'trouble-codes-en.tsv'];
  const BINARY = ['fonts/inter_regular.ttf', 'fonts/inter_medium.ttf', 'fonts/inter_semibold.ttf', 'fonts/inter_bold.ttf', 'icons/icon-192.png'];

  const toBase64 = (blob) => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
  const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const load = async (name) => {
    const r = await fetch(name);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r;
  };

  // --- database: one store for records, one for receipt photos
  const open = new Promise((ok, no) => {
    const q = indexedDB.open('perdolet', 1);
    q.onupgradeneeded = () => { q.result.createObjectStore('records', { keyPath: 'id' }); q.result.createObjectStore('photos', { keyPath: 'id' }); };
    q.onsuccess = () => ok(q.result);
    q.onerror = () => no(q.error);
  });
  const run = async (store, mode, work) => {
    const db = await open;
    return new Promise((ok, no) => {
      const tx = db.transaction(store, mode);
      const q = work(tx.objectStore(store));
      tx.oncomplete = () => ok(q ? q.result : undefined);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  };

  const formats = new Map();
  const format = (key, make) => { let f = formats.get(key); if (!f) formats.set(key, f = make()); return f; };

  // --- photos: turned upright, at most 1600 px on the long side, JPEG
  const shrink = async (file) => {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('jpeg'))), 'image/jpeg', 0.82));
    } finally { URL.revokeObjectURL(url); }
  };
  const choose = (camera) => new Promise((ok) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'image/*';
    if (camera) i.capture = 'environment';
    i.style.display = 'none';
    i.onchange = () => { ok(i.files[0] ?? null); i.remove(); };
    i.oncancel = () => { ok(null); i.remove(); };
    document.body.append(i);
    i.click();
  });

  // --- back: one extra history entry exists while there is somewhere to go back to
  let wanted = false, armed = false, ours = 0, timer = 0, goBack = () => {};
  const settle = () => {
    if (wanted && !armed) { history.pushState({ inside: true }, ''); armed = true; }
    else if (!wanted && armed) { armed = false; ours++; history.back(); }
  };
  addEventListener('popstate', () => {
    if (ours > 0) { ours--; return; }
    if (!armed) return;
    armed = false;
    goBack();
    clearTimeout(timer);
    timer = setTimeout(settle, 60);
  });

  // --- the strip under the Home indicator, and the iPhone keyboard, which covers the page instead of resizing it
  const probe = Object.assign(document.createElement('div'), { ariaHidden: 'true' });
  probe.style.cssText = 'position:fixed;visibility:hidden;width:0;height:env(safe-area-inset-bottom)';
  document.body.append(probe);
  let tellInset = () => {};
  const fit = () => {
    const v = globalThis.visualViewport, style = document.documentElement.style;
    const keyboard = v && v.scale < 1.01 && innerHeight - v.height > 120;
    if (keyboard) { style.setProperty('--tall', `${v.height}px`); style.setProperty('--up', `${v.offsetTop}px`); } else { style.removeProperty('--tall'); style.removeProperty('--up'); }
    tellInset(keyboard ? 0 : probe.offsetHeight);
  };
  globalThis.visualViewport?.addEventListener('resize', fit);
  globalThis.visualViewport?.addEventListener('scroll', fit);
  addEventListener('resize', fit);

  let lock = null, awake = false;
  const keep = async () => { try { if (awake && !lock && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.onrelease = () => { lock = null; }; } } catch { /* not allowed on low battery */ } };
  document.addEventListener('visibilitychange', keep);

  globalThis.bridge = {
    ready: Promise.all([
      ...FILES.map(async (n) => { texts[n] = await (await load(n)).text(); }),
      ...BINARY.map(async (n) => { texts[n] = await toBase64(await (await load(n)).blob()); }),
    ]),
    now: () => Date.now(),
    text: (name) => { if (!(name in texts)) throw new Error(`missing ${name}`); return texts[name]; },
    language: () => { for (const l of navigator.languages ?? [navigator.language]) { const t = l.slice(0, 2).toLowerCase(); if (['ru', 'uk', 'en'].includes(t)) return t; } return 'en'; },
    device: () => { const a = navigator.userAgent; return /iPhone/.test(a) ? 'iPhone' : /iPad|Macintosh.*Mobile/.test(a) ? 'iPad' : /Android/.test(a) ? 'Android' : /Mac/.test(a) ? 'Mac' : /Windows/.test(a) ? 'Windows' : 'Browser'; },
    get: (k) => localStorage.getItem(k),
    set: (k, v) => (v === null || v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, v)),

    rows: async () => JSON.stringify(await run('records', 'readonly', (s) => s.getAll())),
    putRows: (json) => run('records', 'readwrite', (s) => { for (const r of JSON.parse(json)) s.put(r); }),
    removeRows: (json) => run('records', 'readwrite', (s) => { for (const id of JSON.parse(json)) s.delete(id); }),

    http: async (method, url, headers, text, base64) => {
      const body = text ?? (base64 ? fromBase64(base64) : undefined);
      const r = await fetch(url, { method, headers: JSON.parse(headers), body, cache: 'no-store', signal: AbortSignal.timeout(40_000) });
      const image = (r.headers.get('Content-Type') ?? '').startsWith('image/');
      return `${r.status} ${image ? 'B' + (await toBase64(await r.blob())) : 'T' + (await r.text())}`;
    },

    pickPhoto: async (camera) => {
      const file = await choose(camera);
      if (!file) return '';
      const id = crypto.randomUUID();
      const jpeg = await toBase64(await shrink(file));
      await run('photos', 'readwrite', (s) => { s.put({ id, jpeg, pending: true }); });
      return id;
    },
    photo: async (id) => (await run('photos', 'readonly', (s) => s.get(id)))?.jpeg ?? '',
    keepPhoto: (id, jpeg) => run('photos', 'readwrite', (s) => { s.put({ id, jpeg, pending: false }); }),
    pendingPhotos: async () => (await run('photos', 'readonly', (s) => s.getAll())).filter((p) => p.pending).map((p) => p.id).join(' '),
    photoSent: async (id) => { const p = await run('photos', 'readonly', (s) => s.get(id)); if (p) await run('photos', 'readwrite', (s) => { s.put({ ...p, pending: false }); }); },

    zoneOffset: (at) => -new Date(at).getTimezoneOffset() * 60_000,
    number: (tag, v, digits) => format(`n${tag}${digits}`, () => new Intl.NumberFormat(tag, { maximumFractionDigits: digits, useGrouping: 'always' })).format(v),
    date: (tag, at) => format(`d${tag}`, () => new Intl.DateTimeFormat(tag, { dateStyle: 'medium' })).format(at),
    time: (tag, at) => format(`t${tag}`, () => new Intl.DateTimeFormat(tag, { timeStyle: 'short' })).format(at),
    month: (tag, at) => format(`m${tag}`, () => new Intl.DateTimeFormat(tag, { month: 'short' })).format(at),

    backWanted: (on) => { wanted = on; clearTimeout(timer); timer = setTimeout(settle, 60); },
    onBack: (f) => { goBack = f; },
    onInset: (f) => { tellInset = f; fit(); },
    onVisible: (f) => document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') f(); }),
    awake: (on) => { awake = on; if (on) keep(); else lock?.release(); },
    search: (words) => { globalThis.open(`https://www.google.com/search?q=${encodeURIComponent(words)}`, "_blank", "noopener"); },
    copy: (text) => { navigator.clipboard?.writeText(text).catch(() => {}); },
    share: (name, text) => {
      const file = new File([text], name, { type: 'text/plain' });
      if (navigator.canShare?.({ files: [file] })) { navigator.share({ files: [file] }).catch(() => {}); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    },
    version: async () => (await (await fetch('version.json', { cache: 'no-store' })).text()),
    update: async () => {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) {
        await reg.update();
        const next = reg.installing ?? reg.waiting;
        if (next) {
          if (next.state === 'installing') await new Promise((ok, no) => next.addEventListener('statechange', () => (next.state === 'redundant' ? no(new Error('update')) : ok())));
          const taken = new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
          next.postMessage('take over');
          await Promise.race([taken, new Promise((ok) => setTimeout(ok, 5000))]);
        }
      }
      location.reload();
    },
    started: () => { document.getElementById('splash')?.remove(); },
    look: (dark, lang) => {
      document.documentElement.lang = lang;
      document.querySelectorAll('meta[name=theme-color]').forEach((m) => { m.content = dark ? '#000000' : '#edeff3'; });
    },
  };
})();
