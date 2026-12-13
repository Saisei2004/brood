// グラフ（§4.6）。SVG で自作。棒・線・面・積み上げ・範囲・点・輪・スパークライン。円グラフは無い（禁止）。
// 規則: 軸の線は描かず目盛り線だけ（0.5pt 実線）。棒の角は上だけ radius.xs。棒の間は棒の幅の 40%。
//       最新（または選んだ）値だけ濃く、他はアクセントの 40%。目標は破線＋右端に「目標 N」。系列は色＋線の種類で区別。
import { h, svg, fmtNumber } from './dom.js';
import { progressRing, emptyState } from './kit.js';

const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)', 'var(--series-6)'];
const DASH = [null, '6 4', '2 3', '10 3 2 3'];

/**
 * @param o.kind bar|line|area|stacked_bar|range|point|ring|sparkline
 * @param o.data [{label, y} | {label, ys:[...]} | {label, lo, hi}]
 * @param o.series [{name}]（2 系列以上の時）
 */
export function chart(o) {
  const { kind = 'bar', data = [], series = null, goal = null, unit = '', title = null, summary = null, width = 370, height = 180, highlight = 'latest', format = 'int', yMin = null } = o;
  const wrap = h('figure', { class: 'chart', style: { margin: '0' } });
  if (title || summary) wrap.append(h('div', { class: 'c-head' }, title ? h('div', { class: 'c-title' }, title) : h('span'), summary ? h('div', { class: 'c-sum' }, summary.value, h('small', {}, summary.unit || '')) : null));
  if (kind === 'ring') { wrap.append(progressRing({ rings: data.map((d) => ({ value: d.y })), size: height, stroke: 14 })); return wrap; }
  // 値が全部 0（または無い）なら、目盛りと格子だけの空のグラフを描かない
  const anyVal = data.some((d) => (d.y != null && Number(d.y) !== 0) || (d.ys && d.ys.some((v) => v)) || (d.hi != null && d.hi !== 0));
  if (kind !== 'sparkline' && (data.filter((d) => d.y != null || d.ys || d.hi != null).length < 2 || !anyVal)) {
    // 空の状態は土台の 1 形（記号＋見出し）にそろえる（CRITIQUE-r2 V-12）
    const em = emptyState({ iconName: 'chart.bar', title: o.emptyText || '記録が2回分たまるとグラフが出ます' });
    em.classList.add('chart-empty');
    wrap.append(em);
    return wrap;
  }
  const spark = kind === 'sparkline';
  const padL = spark ? 0 : 4, padR = spark ? 0 : 34, padT = spark ? 2 : 10, padB = spark ? 2 : 22;
  const W = width, H = height, iw = W - padL - padR, ih = H - padT - padB;
  const vals = data.flatMap((d) => (d.ys ? (kind === 'stacked_bar' ? [d.ys.reduce((a, b) => a + (b || 0), 0)] : d.ys) : d.hi != null ? [d.lo, d.hi] : [d.y])).filter((v) => v != null);
  if (goal != null) vals.push(goal);
  let lo = yMin ?? (kind === 'line' || kind === 'point' || kind === 'range' ? Math.min(...vals) : 0), hi = Math.max(...vals);
  if (lo === hi) { hi = lo + 1; }
  // 整数の数え方（回数・件数）なら目盛りも整数だけ（0.25 刻みを丸めて 1,1,1,0,0 と重ならないように）
  const intAxis = (format === 'int' || format === 'kcal') && vals.every((v) => Number.isInteger(Number(v)));
  const nice = niceScale(lo, hi, 4, intAxis); lo = nice.min; hi = nice.max;
  const Y = (v) => padT + ih - ((v - lo) / (hi - lo)) * ih;
  const n = data.length;
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': o.a11y || describe(o, data, unit) });
  if (!spark) {
    const g = svg('g', { class: 'grid' });
    for (const t of nice.ticks) { g.append(svg('line', { x1: padL, x2: padL + iw, y1: Y(t), y2: Y(t) })); s.append(svg('text', { class: 'tick', x: W - padR + 6, y: Y(t) + 4 }, document.createTextNode(fmtNumber(t, format)))); }
    s.append(g);
  }
  const step = iw / n;
  const X = (i) => padL + step * i + step / 2;
  const hiIdx = highlight === 'latest' ? n - 1 : highlight === 'max' ? data.reduce((a, d, i) => ((d.y ?? -Infinity) > (data[a].y ?? -Infinity) ? i : a), 0) : -1;
  const accent = 'var(--accent)';
  if (kind === 'bar' || kind === 'stacked_bar') {
    const bw = step / 1.4;
    data.forEach((d, i) => {
      const parts = d.ys ? d.ys : [d.y];
      let base = 0;
      parts.forEach((v, k) => {
        if (v == null) return;
        const y0 = Y(base), y1 = Y(base + v);
        const top = k === parts.length - 1;
        const color = parts.length > 1 ? SERIES[k] : accent;
        const op = parts.length > 1 ? 1 : i === hiIdx || hiIdx < 0 ? 1 : 0.4;
        s.append(barPath(X(i) - bw / 2, y1, bw, Math.max(0, y0 - y1), top ? 4 : 0, color, op));
        base += v;
      });
    });
  } else if (kind === 'line' || kind === 'area' || kind === 'point' || spark) {
    const lines = series && data[0]?.ys ? series.map((_, k) => data.map((d) => d.ys[k])) : [data.map((d) => d.y)];
    lines.forEach((ys, k) => {
      const color = lines.length > 1 ? SERIES[k] : accent;
      // 欠けた所は線を切る（0 にしない）
      let dstr = '', pen = false;
      ys.forEach((v, i) => { if (v == null) { pen = false; return; } dstr += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; });
      if (kind === 'area' && lines.length === 1) {
        const first = ys.findIndex((v) => v != null), last = ys.length - 1 - [...ys].reverse().findIndex((v) => v != null);
        s.append(svg('path', { d: `${dstr}L${X(last)},${Y(lo)}L${X(first)},${Y(lo)}Z`, fill: color, 'fill-opacity': 0.16 }));
      }
      if (kind !== 'point') s.append(svg('path', { d: dstr, fill: 'none', stroke: color, 'stroke-width': spark ? 2 : 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': DASH[k] || null }));
      if (!spark) ys.forEach((v, i) => { if (v == null) return; const last = i === hiIdx; if (kind === 'point' || last || (hiIdx < 0 && ys.length <= 24)) s.append(marker(k, X(i), Y(v), color, last ? 5 : 3.5)); });
    });
  } else if (kind === 'range') {
    const bw = Math.min(10, step / 2);
    data.forEach((d, i) => { if (d.lo == null) return; s.append(svg('rect', { x: X(i) - bw / 2, y: Y(d.hi), width: bw, height: Math.max(2, Y(d.lo) - Y(d.hi)), rx: bw / 2, fill: accent, 'fill-opacity': i === hiIdx ? 1 : 0.4 })); });
  }
  if (goal != null && !spark) {
    s.append(svg('line', { class: 'goal', x1: padL, x2: padL + iw, y1: Y(goal), y2: Y(goal) }));
    s.append(svg('text', { class: 'goal-t', x: padL + iw, y: Y(goal) - 6, 'text-anchor': 'end' }, document.createTextNode(`目標${fmtNumber(goal, format)}`)));
  }
  if (!spark) {
    const every = Math.ceil(n / 7);
    data.forEach((d, i) => { if (i % every === 0 || i === n - 1) s.append(svg('text', { class: 'tick', x: X(i), y: H - 4, 'text-anchor': 'middle' }, document.createTextNode(String(d.label ?? '')))); });
  }
  wrap.append(s);
  if (series && series.length > 1) {
    wrap.append(h('div', { class: 'legend' }, series.map((se, k) => h('span', {}, legendKey(k, kind), se.name))));
  }
  // なぞると値の吹き出し
  if (!spark) attachScrub(s, wrap, { data, X, Y, W, H, unit, format, step, padT });
  return wrap;
}

function barPath(x, y, w, hgt, r, color, op) {
  r = Math.min(r, w / 2, hgt);
  const d = `M${x},${y + hgt}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hgt}Z`;
  return svg('path', { d, fill: color, 'fill-opacity': op });
}
function marker(k, x, y, color, r) {
  if (k % 3 === 1) return svg('rect', { x: x - r, y: y - r, width: r * 2, height: r * 2, fill: color, stroke: 'var(--bg-base)', 'stroke-width': 1.5 });
  if (k % 3 === 2) return svg('path', { d: `M${x},${y - r * 1.2}L${x + r * 1.1},${y + r * 0.8}L${x - r * 1.1},${y + r * 0.8}Z`, fill: color, stroke: 'var(--bg-base)', 'stroke-width': 1.5 });
  return svg('circle', { cx: x, cy: y, r, fill: color, stroke: 'var(--bg-base)', 'stroke-width': 1.5 });
}
function legendKey(k, kind) {
  const s = svg('svg', { viewBox: '0 0 18 10' });
  if (kind === 'bar' || kind === 'stacked_bar') s.append(svg('rect', { x: 4, y: 1, width: 10, height: 8, rx: 2, fill: SERIES[k] }));
  else { s.append(svg('line', { x1: 0, x2: 18, y1: 5, y2: 5, stroke: SERIES[k], 'stroke-width': 2.5, 'stroke-dasharray': DASH[k] || null })); s.append(marker(k, 9, 5, SERIES[k], 3)); }
  return s;
}
function niceScale(min, max, count, intOnly = false) {
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  let stepN = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((st) => st >= raw) || mag * 10;
  if (intOnly) stepN = Math.max(1, Math.ceil(stepN));
  const lo = Math.floor(min / stepN) * stepN, hi = Math.ceil(max / stepN) * stepN;
  const ticks = []; for (let v = lo; v <= hi + 1e-9; v += stepN) ticks.push(Math.round(v * 1000) / 1000);
  const fmt = (t) => (intOnly ? String(Math.round(t)) : String(t));
  const uniq = ticks.filter((t, i) => i === 0 || fmt(t) !== fmt(ticks[i - 1]));
  return { min: lo, max: hi, ticks: uniq };
}
function describe(o, data, unit) {
  const ys = data.map((d) => d.y).filter((v) => v != null);
  if (!ys.length) return o.title || 'グラフ';
  const max = Math.max(...ys), i = data.findIndex((d) => d.y === max);
  const avg = Math.round(ys.reduce((a, b) => a + b, 0) / ys.length);
  return `${o.title || 'グラフ'}。${data.length}件。最大は${data[i].label}の${max}${unit}。平均${avg}${unit}`;
}
function attachScrub(s, wrap, { data, X, Y, W, unit, format, step }) {
  const tip = svg('g', { style: 'display:none' });
  const line = svg('line', { stroke: 'var(--label-secondary)', 'stroke-width': 1, y1: 0, y2: 999 });
  const txt = svg('text', { class: 'tip', fill: 'var(--label-primary)', y: 0, 'text-anchor': 'middle' });
  tip.append(line, txt); s.append(tip);
  let last = -1;
  const show = (e) => {
    const r = s.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(data.length - 1, Math.floor((x - 4) / step)));
    const d = data[i];
    tip.style.display = '';
    line.setAttribute('x1', X(i)); line.setAttribute('x2', X(i)); line.setAttribute('y2', Y(Math.min(...[d.y ?? 0])));
    txt.setAttribute('x', Math.max(30, Math.min(W - 60, X(i))));
    txt.textContent = `${d.label} ${fmtNumber(d.y ?? (d.ys ? d.ys.reduce((a, b) => a + (b || 0), 0) : d.hi), format)}${unit}`;
    if (i !== last) { last = i; wrap.dispatchEvent(new CustomEvent('chart-select', { bubbles: true, detail: { index: i } })); }
  };
  s.addEventListener('pointerdown', show);
  s.addEventListener('pointermove', (e) => { if (e.buttons) show(e); });
  s.addEventListener('pointerup', () => { tip.style.display = 'none'; last = -1; });
  s.addEventListener('pointerleave', () => { tip.style.display = 'none'; last = -1; });
}
