// p05 の画面部品の小物: 記号・縮小の描画（GL を 1 つ共有）・目盛りのダイヤル。
import { h, svg, pressable } from '../../../../ui/dom.js';
import { P05_ICONS } from './icons.js';
import { createRenderer } from './gl.js';
import { getPhoto } from '../../../../render/ext/p05.js';
import { compose, TEXT_FONTS, TEXT_COLORS } from '../../../ext/p05/recipe.js';

/** lucide の記号（kit に無い物） */
export function pi(name, { size = 22, cls = '' } = {}) {
  const s = svg('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: `icon ${cls}`, 'aria-hidden': 'true' });
  s.innerHTML = P05_ICONS[name] || '';
  return s;
}
export function piButton(name, { a11y, onTap, cls = '', label } = {}) {
  const b = h('button', { class: `p05-ibtn ${cls}`, 'aria-label': a11y || label || name, type: 'button' }, pi(name), label ? h('span', {}, label) : null);
  pressable(b, (e) => { if (!b.hasAttribute('aria-disabled')) onTap?.(e); });
  return b;
}

// ---- 縮小（手順を効かせた小さな絵）。GL の文脈は 1 つだけ作って使い回す ----
let shared = null;
function sharedRenderer() {
  if (shared !== null) return shared;
  const cv = document.createElement('canvas');
  try { shared = { cv, r: createRenderer(cv) }; } catch { shared = { cv, r: null }; }
  return shared;
}
/** 手順（または描画の状態）を効かせた絵を 2D の canvas に写して返す。long は長辺の画素 */
export function renderThumb(photoId, stepsOrState, { long = 240, square = false, out = null } = {}) {
  const photo = getPhoto(photoId);
  const st = Array.isArray(stepsOrState) ? compose(stepsOrState) : stepsOrState || compose([]);
  const s = sharedRenderer();
  const dst = out || document.createElement('canvas');
  if (!s.r) { // GL が無い時は元の絵
    const ar = photo.w / photo.h; dst.width = ar >= 1 ? long : Math.round(long * ar); dst.height = ar >= 1 ? Math.round(long / ar) : long;
    dst.getContext('2d').drawImage(photo.image, 0, 0, dst.width, dst.height); return dst;
  }
  s.r.setPhoto(photo);
  const ar = s.r.outAspect(st);
  s.cv.width = ar >= 1 ? long : Math.round(long * ar); s.cv.height = ar >= 1 ? Math.round(long / ar) : long;
  s.r.draw(st);
  const W = s.cv.width, H = s.cv.height;
  if (square) {
    const n = Math.min(W, H);
    dst.width = n; dst.height = n;
    const g = dst.getContext('2d');
    g.drawImage(s.cv, (W - n) / 2, (H - n) / 2, n, n, 0, 0, n, n);
    drawTexts(g, st.texts, -(W - n) / 2, -(H - n) / 2, W, H);
  } else {
    dst.width = W; dst.height = H;
    const g = dst.getContext('2d');
    g.drawImage(s.cv, 0, 0);
    drawTexts(g, st.texts, 0, 0, W, H);
  }
  return dst;
}

// ---- 目盛りのダイヤル（横に送る。中央の線が今の値）----
// value の単位は step。0 を通る時に軽い振動。2 回たたくと 0 に戻す。
export function dial({ min = -100, max = 100, step = 1, value = 0, pxPerStep = 3.2, format = (v) => String(v), onInput, onCommit, onZero, a11y = '値' } = {}) {
  const ticks = h('div', { class: 'p05-dial-ticks' });
  const span = (max - min) / step;
  const major = Math.round(span / 20) || 1;
  for (let i = 0; i <= span; i++) {
    const v = min + i * step;
    const big = i % (major * 5) === 0, mid = i % major === 0;
    if (!mid) continue;
    ticks.append(h('i', { class: `${big ? 'big' : ''} ${Math.abs(v) < step / 2 ? 'zero' : ''}`, style: { left: `${(v - min) / step * pxPerStep}px` } }));
  }
  ticks.style.width = `${span * pxPerStep}px`;
  const num = h('div', { class: 'p05-dial-num num', 'aria-hidden': 'true' });
  const el = h('div', { class: 'p05-dial', role: 'slider', tabindex: 0, 'aria-label': a11y, 'aria-valuemin': min, 'aria-valuemax': max }, num, h('div', { class: 'p05-dial-track' }, ticks, h('i', { class: 'p05-dial-mark', 'aria-hidden': 'true' })));
  let cur = value;
  const place = () => {
    ticks.style.transform = `translateX(${-((cur - min) / step) * pxPerStep}px)`;
    num.textContent = format(cur);
    num.classList.toggle('zero', Math.abs(cur) < step / 2);
    el.setAttribute('aria-valuenow', cur);
    el.setAttribute('aria-valuetext', format(cur));
  };
  place();
  let down = null, lastTap = 0;
  el.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, v: cur, moved: false };
    try { el.setPointerCapture(e.pointerId); } catch { /* 合成の指 */ }
    el.classList.add('active');
  });
  el.addEventListener('pointermove', (e) => {
    if (!down) return;
    const k = el.getBoundingClientRect().width / el.offsetWidth || 1;
    const dx = (e.clientX - down.x) / k;
    if (Math.abs(dx) > 3) down.moved = true;
    let v = down.v - (dx / pxPerStep) * step;
    v = Math.max(min, Math.min(max, Math.round(v / step) * step));
    if (Math.abs(v) < step / 2) v = 0;
    if (v !== cur) {
      const crossed = (cur > 0 && v <= 0) || (cur < 0 && v >= 0);
      cur = +v.toFixed(4); place(); onInput?.(cur);
      if (crossed && cur === 0) onZero?.();
    }
  });
  const end = () => {
    if (!down) return;
    el.classList.remove('active');
    if (!down.moved) {
      const now = performance.now();
      if (now - lastTap < 350) { cur = 0; place(); onInput?.(0); onCommit?.(0); onZero?.(); lastTap = 0; down = null; return; }
      lastTap = now;
    } else onCommit?.(cur);
    down = null;
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
    if (!d) return; e.preventDefault();
    cur = Math.max(min, Math.min(max, +(cur + d).toFixed(4))); place(); onInput?.(cur); onCommit?.(cur);
  });
  el.set = (v) => { cur = v; place(); };
  return el;
}

export const fmtSigned = (v) => (Math.round(v) === 0 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(Math.round(v))}`);
export const fmtDeg = (v) => (Math.abs(v) < 0.05 ? '0°' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}°`);

// ---- 文字（手順 text）の見た目。写真の上の DOM と縮小の 2D 描画で同じ値を使う ----
export const fontOf = (t) => TEXT_FONTS.find((f) => f.key === t.font) || TEXT_FONTS[0];
export const colorOf = (t) => TEXT_COLORS.find((c) => c.key === t.color) || TEXT_COLORS[0];
/** 地の色が明るい文字か（縁・影の色を決める） */
const isLight = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 140; };
/** 写真の上の文字の要素に効かせる style（px は文字の大きさ） */
export function textStyle(t, px) {
  const f = fontOf(t), col = colorOf(t).css, edge = isLight(col) ? 'rgba(0,0,0,0.78)' : 'rgba(255,255,255,0.9)';
  const st = { fontFamily: f.css, fontWeight: String(f.weight), fontSize: `${px}px`, color: col, textShadow: '', webkitTextStroke: '', background: '', padding: '' };
  if (t.style === 'outline') { st.webkitTextStroke = `${Math.max(1, px * 0.22)}px ${edge}`; st.paintOrder = 'stroke fill'; }
  if (t.style === 'shadow') st.textShadow = `0 ${px * 0.05}px ${px * 0.22}px rgba(0,0,0,0.6)`;
  if (t.style === 'band') { st.background = isLight(col) ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.78)'; st.padding = `${px * 0.12}px ${px * 0.35}px`; }
  return st;
}
/** 縮小の canvas に文字を描く（x0, y0 は出力の左上のずれ、W, H は出力の大きさ） */
export function drawTexts(g, texts, x0, y0, W, H) {
  if (!texts?.length) return;
  for (const t of texts) {
    const px = t.size * Math.min(W, H), f = fontOf(t), col = colorOf(t).css, light = isLight(col);
    const x = x0 + t.x * W, y = y0 + t.y * H;
    g.save();
    g.font = `${f.weight} ${px}px ${f.css}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (t.style === 'band') {
      const w = g.measureText(t.text).width + px * 0.7, hh = px * 1.24;
      g.fillStyle = light ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.78)'; g.fillRect(x - w / 2, y - hh / 2, w, hh);
    }
    if (t.style === 'shadow') { g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = px * 0.22; g.shadowOffsetY = px * 0.05; }
    if (t.style === 'outline') { g.lineJoin = 'round'; g.lineWidth = Math.max(1, px * 0.24); g.strokeStyle = light ? 'rgba(0,0,0,0.78)' : 'rgba(255,255,255,0.9)'; g.strokeText(t.text, x, y); }
    g.fillStyle = col; g.fillText(t.text, x, y);
    g.restore();
  }
}
