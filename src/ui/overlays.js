// 一時の層: 下シート（3 段のデテント・ドラッグ）、確認ダイアログ、メニュー、トースト。
import { h, icon, pressable } from './dom.js';
import { button } from './kit.js';

/**
 * 下シート（§4.14.3）。detents: ['low','mid','high'] から使う段。modal なら裏に暗幕。
 * 返り値: { el, setDetent(name), close(), body }
 */
export function openSheet(host, { title, titleCenter = false, content, detents = ['mid', 'high'], detent = 'mid', modal = true, onClose, closeButton = true, headExtra = null } = {}) {
  const H = host.clientHeight;
  const pos = { low: H - 150, mid: Math.round(H * 0.52), high: 52 };
  const scrim = modal ? h('div', { class: 'sheet-scrim' }) : null;
  const body = h('div', { class: 'sheet-body' });
  if (content) body.append(content);
  const head = h('div', { class: 'sheet-head' }, title ? h('div', { class: `sheet-title ${titleCenter ? 'center' : ''}` }, title) : h('span'), headExtra,
    closeButton ? pressable(h('button', { class: 'close-x glass', 'aria-label': '閉じる' }, icon('xmark')), () => close()) : null);
  const el = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': modal ? 'true' : 'false', 'aria-label': title || 'シート' }, h('div', { class: 'grabber', 'aria-hidden': 'true' }, h('i')), head, body);
  if (scrim) { host.append(scrim); pressable(scrim, () => close()); scrim.classList.remove('pressable'); }
  host.append(el);
  let cur = detent;
  const place = (name, anim = true) => {
    cur = name;
    el.classList.toggle('animating', anim);
    el.classList.toggle('floating', name !== 'high');
    const top = pos[name];
    el.style.transform = `translateY(${top - 52}px)`;
    if (scrim) scrim.style.opacity = name === 'low' ? '0.3' : '';
  };
  requestAnimationFrame(() => { scrim?.classList.add('show'); place(cur); });

  // ドラッグ（つまみ・見出し）。離した位置と速さで最寄りの段へ。いちばん下より下で閉じる
  let drag = null;
  const startDrag = (e) => { if (e.target.closest('button')) return; drag = { y0: e.clientY, top0: pos[cur], t0: performance.now(), lastY: e.clientY, lastT: performance.now(), v: 0 }; el.classList.remove('animating'); el.setPointerCapture(e.pointerId); };
  const scale = () => (host.getBoundingClientRect().height / H) || 1;
  el.addEventListener('pointerdown', (e) => { if (e.target.closest('.grabber, .sheet-head')) startDrag(e); });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dy = (e.clientY - drag.y0) / scale();
    let top = drag.top0 + dy;
    if (top < pos.high) top = pos.high - Math.sqrt(pos.high - top) * 3; // 上の端はゴムのように
    el.style.transform = `translateY(${top - 52}px)`;
    const now = performance.now(); drag.v = (e.clientY - drag.lastY) / Math.max(1, now - drag.lastT); drag.lastY = e.clientY; drag.lastT = now;
    el.classList.toggle('floating', top > pos.high + 40);
  });
  el.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const top = drag.top0 + (e.clientY - drag.y0) / scale() + drag.v * 120;
    drag = null;
    const lowest = Math.max(...detents.map((d) => pos[d]));
    if (top > lowest + 90 && modal) { close(); return; }
    const best = detents.reduce((a, d) => (Math.abs(pos[d] - top) < Math.abs(pos[a] - top) ? d : a), detents[0]);
    place(best);
  });

  function close() {
    el.classList.add('animating'); el.style.transform = 'translateY(100%)';
    scrim?.classList.remove('show');
    setTimeout(() => { el.remove(); scrim?.remove(); }, 360);
    onClose?.();
  }
  return { el, body, setDetent: (n) => place(n), close, get detent() { return cur; } };
}

/** 確認ダイアログ（§5.7）。buttons: [{label, role:'cancel'|'destructive'|'primary', onTap}] */
export function openDialog(host, { title, message, buttons = [] } = {}) {
  const btns = buttons.map((b) => button({ label: b.label, variant: b.role === 'destructive' ? 'destructive' : b.role === 'primary' ? 'primary' : 'secondary', onTap: () => { close(); b.onTap?.(); } }));
  const dlg = h('div', { class: 'dialog glass', role: 'alertdialog', 'aria-label': title }, h('div', { class: 'd-title' }, title), message ? h('div', { class: 'd-msg' }, message) : null, h('div', { class: 'd-btns' }, btns));
  const scrim = h('div', { class: 'dialog-scrim' }, dlg);
  host.append(scrim);
  requestAnimationFrame(() => scrim.classList.add('show'));
  function close() { scrim.classList.remove('show'); setTimeout(() => scrim.remove(), 200); }
  return { close, el: scrim };
}

/** メニュー（§4.14.16）。items: [{label, icon, onTap, destructive} | 'sep' | {head}] */
export function openMenu(host, { x, y, items = [], head = null, align = 'left' } = {}) {
  const scrim = h('div', { style: { position: 'absolute', inset: '0', zIndex: '770' } });
  const m = h('div', { class: 'menu glass', role: 'menu' });
  if (head) m.append(h('div', { class: 'm-head' }, head));
  for (const it of items) {
    if (it === 'sep') { m.append(h('div', { class: 'm-sep', role: 'separator' })); continue; }
    const b = h('button', { class: `m-item ${it.destructive ? 'destructive' : ''}`, role: 'menuitem' }, h('span', {}, it.label), it.icon ? icon(it.icon) : null);
    pressable(b, () => { close(); it.onTap?.(); });
    m.append(b);
  }
  host.append(scrim, m);
  const W = host.clientWidth, H = host.clientHeight;
  const mw = 250, mh = m.offsetHeight || 300;
  const left = Math.max(12, Math.min(W - mw - 12, align === 'right' ? x - mw : x));
  const top = Math.max(60, Math.min(H - mh - 40, y));
  Object.assign(m.style, { left: `${left}px`, top: `${top}px`, width: `${mw}px` });
  m.style.setProperty('--mx', `${x - left}px`); m.style.setProperty('--my', `${y - top}px`);
  requestAnimationFrame(() => m.classList.add('show'));
  pressable(scrim, () => close()); scrim.classList.remove('pressable');
  function close() { m.classList.remove('show'); setTimeout(() => { m.remove(); scrim.remove(); }, 180); }
  return { close, el: m };
}

/** トースト（§4.14.6）。1 度に 1 つ。取り消しを含むなら 6 秒、それ以外は 4 秒 */
let currentToast = null;
export function showToast(host, { text, iconName = 'checkmark.circle', action = null, ms } = {}) {
  currentToast?.remove();
  const el = h('div', { class: 'toast glass', role: 'status' }, iconName ? icon(iconName) : null, h('span', {}, text),
    action ? pressable(h('button', { class: 't-act' }, action.label), () => { action.onTap?.(); hide(); }) : null);
  host.append(el);
  currentToast = el;
  requestAnimationFrame(() => el.classList.add('show'));
  const t = setTimeout(hide, ms ?? (action ? 6000 : 4000));
  function hide() { clearTimeout(t); el.classList.remove('show'); setTimeout(() => el.remove(), 400); if (currentToast === el) currentToast = null; }
  return { hide, el };
}
