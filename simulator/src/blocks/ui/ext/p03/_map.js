// p03 の地図の小道具。街は ui.map と同じ種 7（cityOf）。経路に合わせて拡大率を決める。
import { cityOf } from '../../ui.map.js';

export const city = () => cityOf(7);

/** 点の列 [{x,y}] か [[x,y]] を {x,y} にそろえる */
export const pts = (route) => (route || []).map((p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : p));

/** 経路が収まる中心と拡大率 */
export function fit(route, w, h, pad = 24, maxZoom = 1.4) {
  const p = pts(route);
  if (!p.length) return { center: { x: 0, y: 0 }, zoom: 0.5 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of p) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
  const zoom = Math.min(maxZoom, (w - pad * 2) / Math.max(40, x1 - x0), (h - pad * 2) / Math.max(40, y1 - y0));
  return { center: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, zoom };
}

const cache = new Map();
/** 経路の地図（SVG 文字列）。同じ経路・大きさ・テーマは使い回す */
export function routeSVG(route, { width, height, theme = 'light', pad = 24, labels = true, user = null, center = null, zoom = null, key = null, ends = false, maxZoom = 1.4 } = {}) {
  const k = key ? `${key}:${width}x${height}:${theme}:${ends}` : null;
  if (k && cache.has(k)) return cache.get(k);
  const f = center && zoom ? { center, zoom } : fit(route, width, height, pad, maxZoom);
  const opts = { width, height, center: f.center, zoom: f.zoom, theme, route: pts(route), user, labels, style: 'muted' };
  let svg = city().renderSVG(opts);
  if (ends) svg = svg.replace(/<\/svg>\s*$/, `${endMarks(opts, theme)}</svg>`);
  if (k) { if (cache.size > 80) cache.clear(); cache.set(k, svg); }
  return svg;
}

/** 開始＝白丸（アクセントの縁）、終了＝アクセントの塗りの丸（白の縁）。周回で重なる時は終了を上に */
export function endMarks(opts, theme = 'light') {
  const p = opts.route || [];
  if (p.length < 2) return '';
  const c = city();
  const a = c.project(opts, p[0]), b = c.project(opts, p[p.length - 1]);
  const edge = theme === 'dark' ? '#000' : '#FFF';
  const f = (v) => v.toFixed(1);
  return `<g class="p03-ends"><circle cx="${f(a.x)}" cy="${f(a.y)}" r="7" fill="#FFF" stroke="var(--accent)" stroke-width="3"/>`
    + `<circle cx="${f(b.x)}" cy="${f(b.y)}" r="6.5" fill="var(--accent)" stroke="${edge}" stroke-width="2.5"/></g>`;
}
