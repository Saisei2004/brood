// p08 ジャケットの絵: 種（数）から決まる抽象の図柄。実在の作品の絵は使わない。
// 紙と墨の落ち着いた 4 色の組から 1 つを選び、7 種類の構図（同心の弧・重なる円・帯と日・点の格子・斜めの分割・積み重ねた板・波）を描く。
import { svg } from '../../../../ui/dom.js';
import { rng } from '../../../ext/p08/catalog.js';

const PALETTES = [
  ['#E9E2D3', '#1F3A5F', '#D9643A', '#F2C14E'],
  ['#1D2B2A', '#E8D8C4', '#C8553D', '#6B9080'],
  ['#F4EFE6', '#2E2E2E', '#4C7A9E', '#E3A33B'],
  ['#2B2D42', '#EDF2F4', '#EF8354', '#8D99AE'],
  ['#D8E2DC', '#3D405B', '#E07A5F', '#81B29A'],
  ['#0F1A2B', '#F1E3C8', '#5B8E7D', '#BC4B51'],
  ['#EDE7DD', '#7A2E3A', '#2F4858', '#D7B377'],
];

export function coverArt(seed, size = 120, { label = null } = {}) {
  const r = rng(Number(seed) * 7919 + 13);
  const [bg, a, b, c] = PALETTES[Math.floor(r() * PALETTES.length)];
  const s = svg('svg', { viewBox: '0 0 100 100', width: size, height: size, class: 'p08-art', role: label ? 'img' : null, 'aria-label': label, 'aria-hidden': label ? null : 'true' });
  const add = (tag, attrs) => s.appendChild(svg(tag, attrs));
  add('rect', { x: 0, y: 0, width: 100, height: 100, fill: bg });
  const kind = Math.floor(r() * 7);
  const R = (lo, hi) => lo + r() * (hi - lo);
  if (kind === 0) { // 同心の弧
    const cx = R(20, 80), cy = R(55, 95);
    for (let i = 7; i >= 1; i--) add('circle', { cx, cy, r: i * R(9, 12), fill: 'none', stroke: [a, b, c][i % 3], 'stroke-width': R(3, 6) });
  } else if (kind === 1) { // 重なる円
    add('circle', { cx: R(30, 45), cy: R(35, 60), r: R(24, 32), fill: a });
    add('circle', { cx: R(55, 72), cy: R(40, 65), r: R(18, 28), fill: b, 'fill-opacity': 0.9 });
    add('circle', { cx: R(40, 70), cy: R(70, 85), r: R(6, 10), fill: c });
  } else if (kind === 2) { // 帯と日
    const n = 5 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) add('rect', { x: 0, y: 100 - (i + 1) * (40 / n) - 4, width: 100, height: 40 / n - 1.5, fill: i % 2 ? a : b, 'fill-opacity': 1 - i * 0.08 });
    add('circle', { cx: R(25, 75), cy: R(30, 45), r: R(12, 18), fill: c });
  } else if (kind === 3) { // 点の格子と 1 つの印
    const k = Math.floor(r() * 25);
    for (let i = 0; i < 25; i++) add('circle', { cx: 14 + (i % 5) * 18, cy: 14 + Math.floor(i / 5) * 18, r: i === k ? 7 : 3.2, fill: i === k ? b : a });
  } else if (kind === 4) { // 斜めの分割
    add('path', { d: `M0 ${R(30, 70)} L100 ${R(10, 50)} L100 100 L0 100 Z`, fill: a });
    add('circle', { cx: R(25, 75), cy: R(25, 45), r: R(10, 16), fill: b });
    add('rect', { x: R(10, 60), y: R(70, 82), width: R(20, 30), height: 3, fill: c });
  } else if (kind === 5) { // 積み重ねた板
    for (let i = 0; i < 4; i++) add('rect', { x: 14 + i * R(3, 6), y: 18 + i * 17, width: R(40, 70), height: 13, rx: 2, fill: [a, b, c, a][i] });
  } else { // 波
    for (let i = 0; i < 6; i++) {
      const y = 22 + i * 12, amp = R(3, 8), ph = R(0, 6);
      let d = `M0 ${y}`;
      for (let x = 0; x <= 100; x += 5) d += ` L${x} ${(y + Math.sin(x / 9 + ph) * amp).toFixed(1)}`;
      add('path', { d, fill: 'none', stroke: [a, b, c][i % 3], 'stroke-width': 3.2, 'stroke-linecap': 'round' });
    }
  }
  return s;
}
