// iPhone 17 Pro 相当の枠（402×874pt）: 状態バー・Dynamic Island・ホームインジケーター・層。
import { h, svg } from '../ui/dom.js';

export function createPhone({ theme = 'light' } = {}) {
  const time = h('span', { class: 'sb-time' }, '9:41');
  const right = h('span', { class: 'sb-right' }, signalIcon(), wifiIcon(), batteryIcon(0.82));
  const rec = h('span', { class: 'sb-rec' }, '録画中');
  const statusbar = h('div', { class: 'statusbar', 'aria-hidden': 'true' }, time, rec, right);
  const diL = h('span', { class: 'di-left' }), diR = h('span', { class: 'di-right' });
  const island = h('div', { class: 'dynamic-island', 'aria-hidden': 'true' }, diL, diR);
  const home = h('div', { class: 'home-indicator', 'aria-hidden': 'true' });
  const layers = {
    launcher: h('div', { class: 'phone-layer launcher-layer' }),
    app: h('div', { class: 'phone-layer app-layer' }),
    overlay: h('div', { class: 'phone-layer overlay-layer' }),
    mode: h('div', { class: 'phone-layer mode-layer' }),
    finger: h('div', { class: 'phone-layer finger-layer' }),
  };
  const phone = h('div', { class: 'phone', 'data-theme': theme, role: 'application', 'aria-label': '模擬のiPhone' }, layers.launcher, layers.app, layers.overlay, layers.mode, statusbar, island, home, layers.finger);
  // 端の処理（iOS 26 のスクロールの縁）: 画面の中身が上へ流れたら、状態バーの裏を地の色で隠す（.screen.edge-on::after）。
  // どの型・部品の画面でも効くよう、端末の上でまとめて見る（地図・カメラなど .scroll で流れない画面には付かない）
  phone.addEventListener('scroll', (e) => {
    const sc = e.target;
    if (!(sc instanceof Element)) return;
    // シートの中身: 見出しの段の下で切れる行を、縁のぼかしで見せる（CRITIQUE-r2 V-35）
    if (sc.classList.contains('sheet-body')) { sc.classList.toggle('edge-on', sc.scrollTop > 2); return; }
    if (!sc.classList.contains('scroll')) return;
    sc.closest('.screen')?.classList.toggle('edge-on', sc.scrollTop > 2);
  }, { capture: true, passive: true });
  const device = h('div', { class: 'device' },
    h('i', { class: 'device-btn action' }), h('i', { class: 'device-btn vol-up' }), h('i', { class: 'device-btn vol-down' }), h('i', { class: 'device-btn power' }), h('i', { class: 'device-btn camera-ctl' }),
    phone);
  return {
    device, phone, layers, statusbar, island,
    setTime(ms) { const d = new Date(ms); const s = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; if (time.textContent !== s) time.textContent = s; },
    /** 写真・カメラの上では白い文字 */
    setOnMedia(on) { statusbar.classList.toggle('on-media', on); home.classList.toggle('on-media', on); },
    setTheme(t) { phone.dataset.theme = t; },
    /** Dynamic Island に小さく出す（記録中の時間など）。null で畳む */
    island(left, rightText) {
      island.classList.toggle('expanded', !!left);
      diL.replaceChildren(left || ''); diR.textContent = rightText || '';
    },
    recBadge(text) { rec.style.display = text ? 'flex' : 'none'; rec.textContent = text || ''; time.style.visibility = text ? 'hidden' : ''; },
    haptic() { device.classList.remove('haptic'); void device.offsetWidth; device.classList.add('haptic'); },
  };
}

function signalIcon() {
  const s = svg('svg', { width: 19, height: 12, viewBox: '0 0 19 12' });
  [[0, 8, 3], [5, 6, 5], [10, 3, 8], [15, 0, 11]].forEach(([x, y, hgt]) => s.append(svg('rect', { x, y, width: 3.2, height: hgt + 1, rx: 1, fill: 'currentColor' })));
  return s;
}
function wifiIcon() {
  const s = svg('svg', { width: 17, height: 12, viewBox: '0 0 17 12' });
  s.append(svg('path', { d: 'M8.5 2.3c2.4 0 4.6.9 6.3 2.5l1.2-1.2C14 1.7 11.4.6 8.5.6S3 1.7 1 3.6l1.2 1.2C3.9 3.2 6.1 2.3 8.5 2.3Z', fill: 'currentColor' }));
  s.append(svg('path', { d: 'M8.5 5.7c1.5 0 2.8.5 3.9 1.5l1.2-1.2c-1.4-1.3-3.1-2-5.1-2s-3.7.7-5.1 2l1.2 1.2c1.1-1 2.4-1.5 3.9-1.5Z', fill: 'currentColor' }));
  s.append(svg('path', { d: 'M8.5 9.1c.6 0 1.1.2 1.5.6l-1.5 1.6L7 9.7c.4-.4.9-.6 1.5-.6Z', fill: 'currentColor' }));
  return s;
}
function batteryIcon(level) {
  const s = svg('svg', { width: 27, height: 13, viewBox: '0 0 27 13' });
  s.append(svg('rect', { x: 0.5, y: 0.5, width: 23, height: 12, rx: 3.8, fill: 'none', stroke: 'currentColor', 'stroke-opacity': 0.4 }));
  s.append(svg('rect', { x: 2, y: 2, width: 20 * level, height: 9, rx: 2.4, fill: 'currentColor' }));
  s.append(svg('path', { d: 'M25 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2Z', fill: 'currentColor', 'fill-opacity': 0.45 }));
  return s;
}
