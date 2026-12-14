// 一時の層: 下シート（3 段のデテント・ドラッグ）、確認ダイアログ、メニュー、トースト。
import { h, icon, pressable } from './dom.js';
import { button } from './kit.js';

/**
 * 下シート（§4.14.3）。detents: ['low','mid','high'] から使う段。modal なら裏に暗幕。
 * footer: シートの下端に固定する要素の列（主ボタンなど）。中身（body）だけがスクロールし、footer は段に関係なく常に見える。
 * cancel: 真なら右上の × の代わりに左上に「キャンセル」（入力して保存するシート。閉じるボタンは 1 つだけ）。
 * 返り値: { el, setDetent(name), close(), body, foot }
 */
export function openSheet(host, { title, titleCenter = false, content, detents = ['mid', 'high'], detent = 'mid', modal = true, onClose, closeButton = true, headExtra = null, footer = null, cancel = false } = {}) {
  const H = host.clientHeight;
  const pos = { low: H - 150, mid: Math.round(H * 0.52), high: 52 };
  const scrim = modal ? h('div', { class: 'sheet-scrim' }) : null;
  const body = h('div', { class: 'sheet-body' });
  if (content) body.append(content);
  const foot = h('div', { class: 'sheet-foot' });
  for (const f of [footer].flat()) if (f) foot.append(f);
  const closeEl = !closeButton ? null : cancel
    ? pressable(h('button', { class: 'nav-btn text', 'aria-label': 'キャンセル' }, 'キャンセル'), () => close())
    : pressable(h('button', { class: 'close-x glass', 'aria-label': '閉じる' }, icon('xmark')), () => close());
  const titleEl = title ? h('div', { class: `sheet-title ${titleCenter ? 'center' : ''}` }, title) : h('span', { style: { flex: '1' } });
  const head = cancel && closeEl
    ? h('div', { class: 'sheet-head' }, closeEl, titleEl, headExtra || h('span', { style: { width: '88px' } }))
    : h('div', { class: 'sheet-head' }, titleEl, headExtra, closeEl);
  const el = h('div', { class: `sheet ${foot.childElementCount ? 'has-foot' : ''}`, role: 'dialog', 'aria-modal': modal ? 'true' : 'false', 'aria-label': title || 'シート' }, h('div', { class: 'grabber', 'aria-hidden': 'true' }, h('i')), head, body, foot);
  if (scrim) { host.append(scrim); pressable(scrim, () => close()); scrim.classList.remove('pressable'); }
  host.append(el);
  // 見えている高さ（画面の下端まで）。浮いている段は下に 8pt の隙間
  const setVis = (top, floating) => {
    el.style.setProperty('--vis', `${Math.max(0, H - top - (floating ? 8 : 0))}px`);
    el.style.setProperty('--head-h', `${head.offsetHeight || 52}px`);
    el.style.setProperty('--foot-h', `${foot.childElementCount && [...foot.children].some((c) => c.style.display !== 'none') ? foot.offsetHeight : 0}px`);
  };
  // 下端の中身が when で出入りしたら高さを測り直す
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => setVis(lastTop, el.classList.contains('floating'))) : null;
  ro?.observe(foot); ro?.observe(head);
  let cur = detent, lastTop = pos[detent];
  const place = (name, anim = true) => {
    cur = name;
    el.classList.toggle('animating', anim);
    el.classList.toggle('floating', name !== 'high');
    const top = pos[name];
    lastTop = top;
    el.style.transform = `translateY(${top - 52}px)`;
    setVis(top, name !== 'high');
    if (scrim) scrim.style.opacity = name === 'low' ? '0.3' : '';
  };
  setVis(pos[cur], cur !== 'high');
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
    lastTop = Math.max(pos.high, top);
    setVis(lastTop, top > pos.high + 40);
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
    ro?.disconnect();
    setTimeout(() => { el.remove(); scrim?.remove(); }, 360);
    onClose?.();
  }
  return { el, body, foot, setDetent: (n) => place(n), close, get detent() { return cur; } };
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
export function openMenu(host, { x, y, items = [], head = null, align = 'left', lift = null, onClose } = {}) {
  // lift: 長押しした要素。暗くした背景の上に、その要素の写しを持ち上げて見せる（§6.3。隣のアイコンを覆わない）
  const scrim = h('div', { class: `menu-scrim ${lift ? 'dim' : ''}`, style: { position: 'absolute', inset: '0', zIndex: '770' } });
  const m = h('div', { class: 'menu glass', role: 'menu' });
  if (head) m.append(h('div', { class: 'm-head' }, head));
  for (const it of items) {
    if (it === 'sep') { m.append(h('div', { class: 'm-sep', role: 'separator' })); continue; }
    const b = h('button', { class: `m-item ${it.destructive ? 'destructive' : ''}`, role: 'menuitem' }, h('span', {}, it.label), it.icon ? icon(it.icon) : null);
    pressable(b, () => { close(); it.onTap?.(); });
    m.append(b);
  }
  host.append(scrim);
  let liftEl = null, liftBox = null;
  if (lift) {
    const pr = host.getBoundingClientRect(), k = pr.width / host.clientWidth || 1, r = lift.getBoundingClientRect();
    liftBox = { left: (r.left - pr.left) / k, top: (r.top - pr.top) / k, width: r.width / k, height: r.height / k };
    liftEl = lift.cloneNode(true);
    liftEl.classList.add('menu-lift');
    Object.assign(liftEl.style, { position: 'absolute', zIndex: '775', left: `${liftBox.left}px`, top: `${liftBox.top}px`, width: `${liftBox.width}px`, margin: '0', pointerEvents: 'none' });
    host.append(liftEl);
  }
  host.append(m);
  const W = host.clientWidth, H = host.clientHeight;
  const mw = 250, mh = m.offsetHeight || 300;
  const left = Math.max(12, Math.min(W - mw - 12, align === 'right' ? x - mw : x));
  // 下に入らなければ、持ち上げた要素の上に出す
  let top = y;
  if (liftBox && y + mh > H - 40) top = liftBox.top - mh - 10;
  top = Math.max(60, Math.min(H - mh - 40, top));
  Object.assign(m.style, { left: `${left}px`, top: `${top}px`, width: `${mw}px` });
  m.style.setProperty('--mx', `${x - left}px`); m.style.setProperty('--my', `${y - top}px`);
  requestAnimationFrame(() => { m.classList.add('show'); scrim.classList.add('show'); liftEl?.classList.add('show'); });
  pressable(scrim, () => close()); scrim.classList.remove('pressable');
  function close() { m.classList.remove('show'); scrim.classList.remove('show'); liftEl?.classList.remove('show'); setTimeout(() => { m.remove(); scrim.remove(); liftEl?.remove(); }, 180); onClose?.(); }
  return { close, el: m };
}

/** トースト（§4.14.6）。1 度に 1 つ。取り消しを含むなら 6 秒、それ以外は 4 秒（ms で変えられる。修正モードの「元に戻す」は 30 秒）。
 *  上端に出すが、今の画面のナビゲーションバーの左右のボタンは隠さない（間に収まらなければボタンの段の下に出す）。 */
let currentToast = null;
export function showToast(host, { text, iconName = 'checkmark.circle', action = null, ms } = {}) {
  currentToast?.hide();
  const el = h('div', { class: 'toast glass', role: 'status' }, iconName ? icon(iconName) : null, h('span', {}, text),
    action ? pressable(h('button', { class: 't-act' }, action.label), () => { action.onTap?.(); hide(); }) : null);
  placeToast(host, el);
  host.append(el);
  // 閉じかけのシート・消えかけの選択の帯がある時に測ると高すぎる／低すぎるので、動きが落ち着いた後にもう一度測る
  setTimeout(() => { if (el.isConnected) placeToast(host, el); }, 380);
  const api = { hide, el };
  currentToast = api;
  requestAnimationFrame(() => el.classList.add('show'));
  const t = setTimeout(hide, ms ?? (action ? 6000 : 4000));
  function hide() { clearTimeout(t); el.classList.remove('show'); setTimeout(() => el.remove(), 400); if (currentToast === api) currentToast = null; }
  return api;
}
/** 出ているトーストを消す（画面やタブが変わった時。前の画面の知らせを残さない） */
export function hideToast() { currentToast?.hide(); }

/** 上端に出す物（トースト・オフラインの帯）が、ナビの段（54〜106pt）で左右のボタンを避けて使える幅 */
export function topRoom(phone) {
  if (!phone) return 402;
  const pr = phone.getBoundingClientRect(), k = pr.width / 402 || 1, W = 402;
  let left = 0, right = 0;
  for (const e of phone.querySelectorAll('.app-layer .navbar .nav-side > *, .app-layer .icon-btn, .app-layer .nav-btn, .app-layer .t05-top > *, .app-layer .t02-floats:not(.hidden), .app-layer [data-toast-avoid]')) {
    if (e.closest('.push-under, .pop-leave')) continue;
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const y0 = (r.top - pr.top) / k, y1 = (r.bottom - pr.top) / k;
    if (y1 < 54 || y0 > 106) continue;
    const x0 = (r.left - pr.left) / k, x1 = (r.right - pr.left) / k;
    if (x1 <= W / 2) left = Math.max(left, x1); else if (x0 >= W / 2) right = Math.max(right, W - x0); else left = W;
  }
  return { center: W - (Math.max(left, right) + 8) * 2, left, right };
}
/** トーストの置き場所（CRITIQUE-r2 V-01・U-09）: 下端。取り消しを親指の届く所に出し、上のナビ・案内・検索欄を隠さない
 *  （iOS の写真・メールの「取り消す」と同じ）。下にある固定の操作（タブバー・下端のボタン・シャッター・浮くボタン・
 *  開いたシートの下端のボタン）の上に出す。スクロールする中身（一覧の行）の上には重なってよい。文は 2 行まで */
function placeToast(host, el) {
  const phone = host.closest('.phone');
  if (!phone) return;
  const W = 402, H = 874;
  const pr = phone.getBoundingClientRect(), k = pr.width / W || 1;
  let minTop = H - 30;   // ホームの印の上
  const fixed = phone.querySelectorAll('.app-layer button, .app-layer .btn, .app-layer [role="tab"], .app-layer [data-toast-above], .overlay-layer .sheet button, .overlay-layer .sheet .btn, .launcher-layer .l-dock button');
  for (const e of fixed) {
    if (e.closest('.scroll, .push-under, .pop-leave, .sheet-body, .toast, [aria-hidden="true"], .t02-sheet-body')) continue;
    const b = e.getBoundingClientRect(); if (!b.width || !b.height) continue;
    const y0 = (b.top - pr.top) / k;
    if (y0 > H * 0.55 && y0 < minTop) minTop = y0;
  }
  // 開いているシートの下端のボタン（保存など）の段
  for (const f of phone.querySelectorAll('.sheet .sheet-foot')) {
    const b = f.getBoundingClientRect(); if (!b.width || !b.height) continue;
    const y0 = (b.top - pr.top) / k; if (y0 > H * 0.4 && y0 < minTop) minTop = y0;
  }
  el.classList.add('at-bottom');
  el.style.setProperty('--toast-bottom', `${Math.round(H - minTop + 10)}px`);
  el.style.setProperty('--toast-max', '360px');
  el.style.left = '';
}
