// 画面部品: 地図（§4.5）。外部の地図タイルは使わず、src/render/map.js の手続きの街を描く（同じ種は同じ街）。
// pins は source の行の x・y（街の座標 m）か、無ければ街の名所から。押すと scope.row で tap を実行。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { createCity } from '../../render/map.js';
import { runQuery } from './_shared.js';
import { toXY } from '../input.location.js';

const cities = new Map();
export function cityOf(seed) { if (!cities.has(seed)) cities.set(seed, createCity(seed)); return cities.get(seed); }

registerBlock('ui.map', {
  render(item, c) {
    const city = cityOf(Number(item.seed ?? 7));
    const theme = c.view.theme === 'dark' ? 'dark' : 'light';
    const rows = item.source ? runQuery(c, item.source) || [] : [];
    // track: 通った道（proc.distance_speed の path・json の列に残した path）。点は {x, y} か {lat, lon}
    let track = item.track != null ? c.rt.resolveSafe(item.track, c.scope) : null;
    if (typeof track === 'string') { try { track = JSON.parse(track); } catch { track = null; } }
    const xy = (p) => (p && p.x != null ? { x: p.x, y: p.y } : p && p.lat != null ? toXY(p.lat, p.lon) : null);
    const route = Array.isArray(track) ? track.map(xy).filter(Boolean) : [];
    const rowPins = rows.map((r) => { const q = xy(r); return q ? { ...q, id: r.id, label: r.name || r.title } : null; }).filter(Boolean);
    const pins = rowPins.length ? rowPins : route.length ? [{ ...route[route.length - 1], id: 'now', label: '' }] : city.places.slice(0, 6).map((p) => ({ x: p.x, y: p.y, id: p.id, label: p.name }));
    const pts = route.length ? route : pins;
    const center = pts.length ? { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length } : { x: 0, y: 0 };
    const W = 402, H = item._full ? 874 : 220;
    const el = h('div', { class: item._full ? 'map-full' : 'map-inline', role: 'img', 'aria-label': `地図。${pins.length}か所の印` });
    el.innerHTML = city.renderSVG({ width: W, height: H, center, zoom: item._full ? 1 : 0.6, theme, pins, padding: 40, ...(route.length > 1 ? { route } : {}) });
    el.addEventListener('click', (e) => {
      const g = e.target.closest('[data-pin-id], [data-id]');
      const id = g?.dataset.pinId || g?.dataset.id;
      const r = rows.find((x) => String(x.id) === String(id));
      if (r && item.tap) c.act(item, { row: r });
    });
    return el;
  },
});
