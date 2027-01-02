import { $, closeSheet, dateFull, html, icon, METHODS, money, openSheet, signatureSvg, toast, today } from './lib.js';
import { app } from './app.js';
import { sumInWords } from './words.js';

// ---------- содержание чека: одно для экрана, печати и картинки ----------
export function receiptData(o) {
  const s = app.state.settings;
  const at = new Date(o.created_at);
  const sameDay = new Intl.DateTimeFormat('en-CA', { timeZone: s.tz }).format(at) === o.op_date;
  const time = sameDay ? `, ${new Intl.DateTimeFormat('ru', { timeZone: s.tz, hour: '2-digit', minute: '2-digit' }).format(at)}` : '';
  return {
    school: s.school,
    seller: [s.seller, s.tax_id && `Код ${s.tax_id}`, s.address, s.phone].filter(Boolean),
    title: `${o.kind === 'refund' ? 'Возвратный чек' : 'Чек'} № ${o.id}`,
    date: `${dateFull(o.op_date)}${time}`,
    subject: o.kind === 'refund' ? `Возврат по чеку № ${o.parent_id}` : 'Занятия английским языком',
    sum: money(o.amount),
    words: sumInWords(o.amount, s.currency),
    facts: [['Ученик', o.student], ['Оплата', o.method === 'bank' ? 'На счёт в банке' : METHODS[o.method]], ...(o.method === 'bank' ? [] : [[o.kind === 'refund' ? 'Вернул' : 'Принял', o.holder]]), ...(o.comment ? [['Комментарий', o.comment]] : [])],
    signature: o.signature,
    paper: !o.signature && Boolean(o.paper_signed),
    voided: Boolean(o.voided_at),
    footer: 'Не является фискальным чеком',
  };
}

export function receiptView(o) {
  const r = receiptData(o);
  return html`<div class="receipt-desk"><article class="receipt ${r.voided ? 'voided-act' : ''}">
    <header><b>${r.school}</b>${r.seller.map((l) => html`<span>${l}</span>`)}</header>
    <div class="receipt-title"><b>${r.title}</b><span>${r.date}</span></div>
    <p>${r.subject}</p><p class="act-sum">${r.sum}</p>${r.words && html`<p class="words">${r.words}</p>`}
    <dl class="facts">${r.facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
    ${r.signature ? html`<div class="act-sign">${signatureSvg(r.signature)}<small>Подпись</small></div>` : r.paper && html`<p class="muted">Подпись на бумажном акте</p>`}
    ${r.voided && html`<p class="void-note"><b>Отменён</b></p>`}
    <footer>${r.footer}</footer>
  </article></div>`;
}

/** Рисует тот же чек картинкой, чтобы отправить родителям. */
async function receiptImage(o) {
  const r = receiptData(o);
  const W = 720, P = 48, inner = W - P * 2;
  const font = (size, weight = 400) => `${weight} ${size}px Golos, system-ui, sans-serif`;
  await Promise.all([document.fonts.load(font(28), 'Чек A1'), document.fonts.load(font(28, 700), 'Чек A1')]);
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const paint = (real) => {
    let y = P;
    const wrap = (s, width) => {
      const out = [];
      let line = '';
      for (const word of String(s).split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (line && g.measureText(next).width > width) { out.push(line); line = word; } else line = next;
      }
      return [...out, line];
    };
    const put = (s, { size = 28, weight = 400, color = '#16233d', align = 'left', gap = 0, width = inner } = {}) => {
      g.font = font(size, weight); g.fillStyle = color; g.textAlign = align; g.textBaseline = 'top';
      for (const l of wrap(s, width)) { if (real) g.fillText(l, align === 'center' ? W / 2 : align === 'right' ? W - P : P, y, width); y += size * 1.35; }
      y += gap;
    };
    const rule = (dash) => {
      if (real) { g.strokeStyle = dash ? '#8494ab' : '#dde3ee'; g.lineWidth = 2; g.setLineDash(dash ? [10, 8] : []); g.beginPath(); g.moveTo(P, y); g.lineTo(W - P, y); g.stroke(); g.setLineDash([]); }
      y += 20;
    };
    put(r.school, { size: 36, weight: 700, align: 'center', gap: 4 });
    for (const l of r.seller) put(l, { size: 24, color: '#56617a', align: 'center' });
    y += 18; rule(true);
    put(r.title, { size: 32, weight: 700 });
    put(r.date, { size: 26, color: '#56617a', gap: 20 });
    put(r.subject);
    put(r.sum, { size: 64, weight: 700 });
    if (r.words) put(r.words, { size: 24, color: '#56617a' });
    y += 22;
    for (const [k, v] of r.facts) {
      rule();
      const top = y;
      put(k, { size: 26, color: '#56617a' });
      const after = y; y = top;
      put(v, { size: 26, weight: 600, align: 'right', width: inner - 190 });
      y = Math.max(y, after) + 12;
    }
    if (r.signature) {
      const w = 340, h = 136, x = W - P - w;
      if (real) {
        g.strokeStyle = '#2246c7'; g.lineWidth = 3; g.lineCap = g.lineJoin = 'round';
        for (const s of JSON.parse(r.signature)) {
          g.beginPath();
          for (let i = 0; i < s.length; i += 2) g[i ? 'lineTo' : 'moveTo'](x + (s[i] / 1000) * w, y + (s[i + 1] / 400) * h);
          g.stroke();
        }
      }
      y += h + 8;
      put('Подпись', { size: 22, color: '#56617a', align: 'right' });
    } else if (r.paper) put('Подпись на бумажном акте', { size: 24, color: '#56617a' });
    if (r.voided) put('ОТМЕНЁН', { size: 36, weight: 700, color: '#bb2d26', align: 'center', gap: 10 });
    y += 10; rule(true);
    put(r.footer, { size: 22, color: '#56617a', align: 'center' });
    return y + P - 20;
  };
  c.width = W;
  c.height = Math.ceil(paint(false));
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  paint(true);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}

export async function sendReceipt(o) {
  const blob = await receiptImage(o);
  const file = new File([blob], `chek-${o.id}.png`, { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const canShare = Boolean(navigator.canShare?.({ files: [file] })) && !globalThis.KASSA_DEMO;
  openSheet('Отправить чек', html`<img class="receipt-image" src="${url}" alt="Чек № ${o.id}">
    <div class="stack">${canShare ? html`<button class="btn primary big" type="button" id="share">Отправить в мессенджер</button>` : html`<p class="muted">Нажмите на картинку и удерживайте, чтобы сохранить или скопировать её.</p>`}
    <a class="btn big" href="${url}" download="${file.name}" id="download">Сохранить картинку</a></div>`, (d) => {
    if (canShare) $('#share', d).onclick = async () => {
      try { await navigator.share({ files: [file] }); closeSheet(); } catch (e) { if (e.name !== 'AbortError') toast('Не получилось отправить. Сохраните картинку и отправьте её вручную.'); }
    };
    d.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url), 1000), { once: true });
  });
}
