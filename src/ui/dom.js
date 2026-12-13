// DOM の小道具。h() で要素を作り、icon() で意味アイコン名から SVG を作る。
import { ICONS } from './icons-data.js';
import { ICON_MAP, ICON_PREFIX } from './icon-map.js';

const SVGNS = 'http://www.w3.org/2000/svg';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const c of children.flat()) if (c) el.append(c);
  return el;
}

export function lucideName(name) {
  if (!name) return 'circle';
  if (ICONS[name]) return name;
  if (ICON_MAP[name] && ICONS[ICON_MAP[name]]) return ICON_MAP[name];
  if (/\.fill$/.test(name)) return lucideName(name.replace(/\.fill$/, ''));
  const p = String(name).split('.')[0];
  if (ICON_PREFIX[p]) return ICON_PREFIX[p];
  return 'circle';
}

/** 意味アイコン名（SF Symbols の名前）→ SVG。size は CSS で決める（既定 1em） */
export function icon(name, { cls = '', label = null, stroke = 2 } = {}) {
  const ln = lucideName(name);
  const el = svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': stroke, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: `icon ${cls}`.trim(), 'aria-hidden': label ? null : 'true', role: label ? 'img' : null, 'aria-label': label });
  for (const [tag, attrs] of ICONS[ln] || []) el.append(svg(tag, attrs));
  el.dataset.icon = name;
  return el;
}

export function clear(el) { while (el.firstChild) el.firstChild.remove(); return el; }

/** 押した時の反応（100ms 以内に縮む・暗くなる）を付ける。押したまま外へずらして離すと取り消し */
export function pressable(el, onTap, { longPress = null, longMs = 500 } = {}) {
  el.classList.add('pressable');
  let timer = null, fired = false, down = false, sx = 0, sy = 0;
  const start = (e) => {
    if (e.button != null && e.button !== 0) return;
    down = true; fired = false; sx = e.clientX; sy = e.clientY;
    el.classList.add('is-pressed');
    if (longPress) timer = setTimeout(() => { fired = true; el.classList.remove('is-pressed'); longPress(e); }, longMs);
  };
  const cancel = () => { down = false; clearTimeout(timer); el.classList.remove('is-pressed'); };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointermove', (e) => { if (down && Math.hypot(e.clientX - sx, e.clientY - sy) > 12) cancel(); });
  el.addEventListener('pointerleave', cancel);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointerup', (e) => {
    if (!down) return;
    const was = fired; cancel();
    if (!was && onTap && !el.hasAttribute('aria-disabled')) onTap(e);
  });
  el.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && onTap) { e.preventDefault(); onTap(e); } });
  if (!el.hasAttribute('tabindex')) el.tabIndex = 0;
  return el;
}

/** 数字の書式（等幅・桁区切り）*/
export function fmtNumber(v, format = 'int') {
  if (v == null || v === '' || Number.isNaN(v)) return '—';
  const n = Number(v);
  switch (format) {
    case 'num1': return n.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    case 'km': return n.toLocaleString('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'percent': return `${Math.round(n * (n <= 1 ? 100 : 1))}`;
    case 'hms': { const s = Math.round(n); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
    case 'ms': { const s = Math.max(0, Math.round(n)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
    case 'pace': { const s = Math.round(n); return `${Math.floor(s / 60)}'${String(s % 60).padStart(2, '0')}"`; }
    default: return Number.isFinite(n) ? Math.round(n).toLocaleString('ja-JP') : String(v);
  }
}

/** 相対の日付（「今日」「昨日」「3日前」「12月8日」）*/
export function relDay(ms, now) {
  if (!ms) return '';
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const d1 = new Date(ms); d1.setHours(0, 0, 0, 0);
  const days = Math.round((d0 - d1) / 86400000);
  if (days <= 0) return '今日';
  if (days === 1) return '昨日';
  if (days < 7) return `${days}日前`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
export function jpDate(ms, withWeek = true) {
  const d = new Date(ms);
  const w = '日月火水木金土'[d.getDay()];
  return `${d.getMonth() + 1}月${d.getDate()}日${withWeek ? `（${w}）` : ''}`;
}
export function hm(ms) { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; }
