// 「近くの人と共有」のシート。PC の共有の口（:8791）で、同じ Wi-Fi・テザリングの人に URL と QR を見せる。
// 開いた人は「お客」: 持ち主のデータ・センサー・外の機能には触れず、皆で同じ値（room）だけを使う。
import { h } from '../ui/dom.js';
import { button, spinner } from '../ui/kit.js';
import { openSheet, showToast } from '../ui/overlays.js';

const hm = (iso) => { const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function openShareSheet(overlay, app) {
  const body = h('div', { class: 'share' }, h('div', { class: 'share-wait' }, spinner(22)));
  const sheet = openSheet(overlay, { title: '近くの人と共有', titleCenter: true, content: body, detents: ['high'], detent: 'high' });
  sheet.el.dataset.accent = 'honey';
  fetch('/api/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: app.id, minutes: 120 }) })
    .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error || '共有できません'); return d; })
    .then((d) => {
      const qr = h('div', { class: 'share-qr', 'aria-label': 'QR コード' });
      if (d.qr) qr.innerHTML = d.qr;
      const url = d.url || d.local;
      body.replaceChildren(
        h('p', { class: 'share-lead' }, `同じ Wi-Fi か、この iPhone のテザリングにつないだ人が、カメラで読むと「${app.name}」を開けます。`),
        d.qr ? qr : h('p', { class: 'share-none' }, 'この PC は LAN につながっていません。PC の中からだけ開けます。'),
        h('button', { class: 'share-url', 'aria-label': 'URL を写す' }, url),
        h('ul', { class: 'share-notes' },
          h('li', {}, `${hm(d.expires_at)}まで。止めるといつでも閉じます。`),
          h('li', {}, '開いた人は、あなたの記録・センサー・外の機能には触れません。'),
          h('li', {}, '皆で使う値（買う物の一覧など）だけが同じになります。')),
        h('div', { class: 'share-foot' }, button({ label: '共有を止める', variant: 'secondary', block: true, onTap: async () => {
          await fetch('/api/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: app.id, stop: true }) });
          sheet.close(); showToast(overlay, { text: '共有を止めました', iconName: 'wifi-off' });
        } })));
      body.querySelector('.share-url').addEventListener('click', () => { navigator.clipboard?.writeText(url).catch(() => {}); showToast(overlay, { text: 'URL を写しました', iconName: 'copy' }); });
    })
    .catch((e) => body.replaceChildren(h('p', { class: 'share-none' }, e.message)));
  return sheet;
}
