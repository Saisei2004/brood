// p08 の画面の共通: 通知の帯（端末の通知の見た目）、絵の受け口（T10 へ渡す）、地図の小窓。
import { h, icon, pressable } from '../../../../ui/dom.js';
import { registerT10Media } from '../../../../app/tpl/T10.js';
import { cityOf } from '../../../ui/ui.map.js';
import { coverArt } from './art.js';
import { toXY } from '../../../ext/p08/catalog.js';

const mounted = new WeakSet();

/** 通知（notify の効果）を、画面の上から降りてくる端末の通知の形で出す。押せる操作つき */
export function mountNotices(view) {
  if (mounted.has(view)) return;
  mounted.add(view);
  bridgeOffline(view);
  const off = view.rt.on('effect', (e) => { if (e.type === 'notify') showNotice(view, e); });
  view.offs?.push(off);
}
function showNotice(view, e) {
  const host = view.overlay;
  host.querySelector('.p08-notice')?.remove();
  host.querySelector('.p08-n-scrim')?.remove();
  // 後ろの画面の文字と重ならないよう、地は不透明。表示中は後ろを薄く暗くする（§5.8）
  const scrim = h('div', { class: 'p08-n-scrim', 'aria-hidden': 'true' });
  const acts = (e.actions || []).map((label, i) => {
    const b = h('button', { class: 'p08-n-act' }, label);
    pressable(b, () => { view.rt.exec(i === 1 ? 'call:notify.reject' : 'call:notify.ack', { event_id: e.event_id }); hide(); });
    return b;
  });
  const el = h('div', { class: `p08-notice ${e.interruption === 'time_sensitive' ? 'ts' : ''}`, role: 'alert', 'aria-label': `${e.title}、${e.text}` },
    h('div', { class: 'p08-n-head' }, h('span', { class: 'p08-n-app', 'data-accent': view.rt.def.meta.accent }, icon('waveform')), h('span', { class: 'p08-n-name' }, e.title || ''),
      e.interruption === 'time_sensitive' ? h('span', { class: 'p08-n-ts' }, '時間指定') : null, h('span', { class: 'p08-n-time' }, 'いま')),
    h('div', { class: 'p08-n-text' }, e.text),
    e.label === 'smoke_alarm' ? h('div', { class: 'p08-n-sub' }, '本体の警報が鳴ったら、必ずそちらに従ってください') : null,
    e.silent ? h('div', { class: 'p08-n-sub' }, '夜の時間帯なので、音なし・振動だけで知らせました') : null,
    acts.length ? h('div', { class: 'p08-n-acts' }, acts) : null);
  host.append(scrim, el);
  requestAnimationFrame(() => { el.classList.add('show'); scrim.classList.add('show'); });
  const t = setTimeout(hide, 7000);
  function hide() { clearTimeout(t); el.classList.remove('show'); scrim.classList.remove('show'); setTimeout(() => { el.remove(); scrim.remove(); }, 400); }
}

/** 舞台のオフラインの帯（view.offline）を、部品から読める rt.ui.p08_offline に写す（土台は部品へ電波の状態を渡さないため） */
function bridgeOffline(view) {
  const rt = view.rt;
  rt.ui.p08_offline = !!view.offline;
  const orig = view.setOffline?.bind(view);
  if (!orig || view._p08Offline) return;
  view._p08Offline = true;
  view.setOffline = (time) => { orig(time); rt.ui.p08_offline = !!time; };
}

/** 照合待ち・見つからなかった行の小さな絵（ジャケットの代わり。音の特徴だけの印） */
export function pendingArt(r, size) {
  const el = h('span', { class: `p08-pend-art ${r.status === 'no_match' ? 'none' : ''}`, style: { width: `${size}px`, height: `${size}px` }, 'aria-hidden': 'true' }, icon(r.status === 'no_match' ? 'questionmark' : 'clock'));
  return el;
}

/** 行の地図上の座標（自宅に丸めた行は、登録地の位置） */
export function rowXY(rt, r) {
  if (r.lat != null && r.lon != null) return toXY(r.lat, r.lon);
  if (r.precision === 'masked' && rt.db.has('places')) {
    const p = rt.db.all('SELECT * FROM "places" WHERE name = ?', [r.place], 'places')[0];
    if (p) return toXY(p.lat, p.lon);
  }
  return null;
}

/** 小さな地図（1 点）。手続きの街（src/render/map.js、種 7） */
export function miniMap(view, r, { height = 150 } = {}) {
  const p = rowXY(view.rt, r);
  if (!p) return null;
  const city = cityOf(7);
  const el = h('div', { class: 'p08-minimap', role: 'img', 'aria-label': `地図。${r.place || ''}` });
  el.innerHTML = city.renderSVG({ width: 370, height, center: p, zoom: 1.3, theme: view.theme === 'dark' ? 'dark' : 'light', pins: [{ x: p.x, y: p.y, id: r.id, label: r.place }], padding: 30 });
  return el;
}

registerT10Media('sound_id', {
  media: (r, size) => (r.status === 'pending' || r.status === 'no_match' ? pendingArt(r, size) : coverArt(r.art ?? 1, size, { label: size > 100 ? `${r.title} のジャケット（抽象の図柄）` : null })),
  map: (r, view) => miniMap(view, r),
  mount: (view) => mountNotices(view),
});
