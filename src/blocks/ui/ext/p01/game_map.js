// 画面部品 ui.map の「位置ゲーム」の見た目（DESIGN-SYSTEM §4.3 の変種 game、§10 P01 冒険）。位置ゲームの時だけ（own.js）。
//   - 地図は色を落とした街（src/render/map.js の muted）を、自分を中心に、進む向きを上にして、手前に傾ける（3D）
//   - 自分は地面に貼った矢印、捕まえられる範囲（40m）の輪。GPS が弱い間は輪を破線にして、ノラリを出さない
//   - ノラリは地面に立つ絵（遠いほど小さい）。範囲の中なら押すと捕まえる画面へ、外なら「あと何 m」
//   - 下に浮く 3 つ（左: ノラリ帳、中央: メニュー＝主、右: 近く）は画面の toolbar から。シートは使わない
//   - 乗り物の速さでは「歩いている時だけ遊べます」の帯を出し、ノラリを隠す（原則 1）
import { h, icon, pressable } from '../../../../ui/dom.js';
import { ownFor } from '../../../ext/p01/own.js';
import { city } from '../../../ext/p01/location.js';
import { creatureSVG } from '../../../../render/ext/p01.js';
import { glyph } from './glyphs.js';
import { defineTemplate } from '../../../../app/templates.js';
import { renderItem } from '../../../../app/context.js';
import { showToast } from '../../../../ui/overlays.js';

const TILT = 50, PERSP = 980, ZOOM = 1.55, SIZE = 3600;
const rad = (d) => (d * Math.PI) / 180;
const artCache = new Map();
function art(no) { if (!artCache.has(no)) artCache.set(no, creatureSVG(no, { size: 100, ground: false })); return artCache.get(no); }

ownFor('ui.map', {
  render(item, c) {
    if (!item._full) return inlineMap(item, c);
    const rt = c.rt;
    const W = 402, H = 874, UX = W / 2, UY = 590;
    const theme = c.view.theme === 'dark' ? 'dark' : 'light';
    const reach = Number(item.pins?.reach_m ?? 40);
    const circleR = Number(item.circles?.[0]?.radius_m ?? reach);
    const pinsFrom = item.pins?.from || 'world.visible';
    const el = h('div', { class: `p01-map ${theme}`, role: 'application', 'aria-label': '冒険の地図。自分を中心に進む向きが上' });
    const tilt = h('div', { class: 'p01-tilt', style: { left: `${UX}px`, top: `${UY}px`, transform: `perspective(${PERSP}px) rotateX(${TILT}deg)` } });
    const spin = h('div', { class: 'p01-spin' });
    const world = h('div', { class: 'p01-world' });
    spin.append(world); tilt.append(spin);
    // 地面に貼る物（回さない層）: 捕まえられる範囲の輪と自分の矢印
    const ground = h('div', { class: 'p01-tilt', style: { left: `${UX}px`, top: `${UY}px`, transform: `perspective(${PERSP}px) rotateX(${TILT}deg)` } });
    const r = circleR * ZOOM;
    ground.innerHTML = `<svg class="p01-self" width="${r * 2 + 40}" height="${r * 2 + 40}" viewBox="${-r - 20} ${-r - 20} ${r * 2 + 40} ${r * 2 + 40}" aria-hidden="true">
      <circle class="reach-fill" r="${r}"/><circle class="reach" r="${r}"/>
      <ellipse cx="0" cy="3" rx="15" ry="15" class="arrow-shadow"/>
      <path class="arrow-side" d="M0 -20L15 15L0 7L-15 15Z" transform="translate(0 2)"/>
      <path class="arrow-top" d="M0 -20L15 15L0 7L-15 15Z"/><path class="arrow-hi" d="M0 -20L0 7L-15 15Z"/></svg>`;
    const fog = h('div', { class: 'p01-fog' });
    const pinLayer = h('div', { class: 'p01-pins' });
    el.append(tilt, ground, fog, pinLayer);

    // ---- 上: 今日の距離と状態の帯
    const dist = h('div', { class: 'p01-dist glass', role: 'status' }, glyph('footsteps'), h('span', { class: 'v num' }, '0.00'), h('span', { class: 'u' }, 'km'));
    const band = h('div', { class: 'p01-band glass', role: 'status', style: { display: 'none' } }, h('span', { class: 'ic' }), h('span', { class: 'tx' }));
    const top = h('div', { class: 'p01-map-top' }, dist, band);
    el.append(top);

    // ---- 下: 浮く 3 つ（toolbar）
    const tb = c.screen.toolbar || [];
    const bottom = h('div', { class: 'p01-map-bottom' });
    tb.forEach((t, i) => {
      const primary = t.role === 'primary';
      const b = h('button', { class: `p01-fab ${primary ? 'primary glass tint' : 'glass'}`, 'aria-label': t.label }, glyph(t.icon), primary ? null : h('span', { class: 'lb' }, t.label));
      pressable(b, () => c.exec(t.tap));
      if (t.icon === 'binoculars') { b.append(h('span', { class: 'p01-count num', 'aria-hidden': 'true', style: { display: 'none' } })); b._count = true; }
      bottom.append(b);
    });
    el.append(bottom);

    // ---- 街の絵（自分が 260m 動いたら描き直す）
    let rc = null;
    const C = city();
    const drawCity = (p) => {
      rc = { x: Math.round(p.x), y: Math.round(p.y) };
      world.innerHTML = C.renderSVG({ width: SIZE, height: SIZE, center: rc, zoom: ZOOM, theme, style: 'muted', labels: false });
    };

    // ---- 毎フレーム
    let hd = null, lastKey = '', lastBand = '', lastDist = '';
    const pinEls = new Map();
    const project = (wx, wy, u, hdeg) => {
      const dx = (wx - u.x) * ZOOM, dy = (wy - u.y) * ZOOM;
      const a = rad(-hdeg), cs = Math.cos(a), sn = Math.sin(a);
      const lx = dx * cs - dy * sn, ly = dx * sn + dy * cs;
      const z = ly * Math.sin(rad(TILT)), s = PERSP / (PERSP - z);
      return { x: UX + lx * s, y: UY + ly * Math.cos(rad(TILT)) * s, s };
    };
    // 捕まえた・逃げたノラリは地図から消す
    let gone = new Set();
    const refreshGone = () => { gone = goneKeys(rt); };
    refreshGone(); c.onData(refreshGone);
    c.live(() => {
      const ok = !!rt.ref('pos.ok');
      const u = rt.ref('pos.location') || rt.ref('gps.location');   // 不正確な間は粗い位置で描く
      if (!u) { setBand('wait', '位置を調べています'); return; }
      if (!rc || Math.hypot(u.x - rc.x, u.y - rc.y) > 260) drawCity(u);
      const want = Number(rt.ref('heading.deg') ?? rt.ref('pos.course') ?? 0);
      if (hd == null) hd = want; else { const dd = ((want - hd + 540) % 360) - 180; hd += dd * 0.06; }
      world.style.transform = `translate(${(rc.x - u.x) * ZOOM - SIZE / 2}px, ${(rc.y - u.y) * ZOOM - SIZE / 2}px)`;
      spin.style.transform = `rotate(${-hd}deg)`;
      const vehicle = !!rt.ref('walk.vehicle');
      el.classList.toggle('weak', !ok);
      // 帯
      if (vehicle) setBand('vehicle', '歩いている時だけ遊べます');
      else if (!ok) setBand('weak', '位置が不正確です。空の見える所へ移動してください');
      else setBand('', '');
      const km = (Number(rt.ref('walk.distance_m') ?? 0) / 1000).toFixed(2);
      if (km !== lastDist) { lastDist = km; dist.querySelector('.v').textContent = km; dist.setAttribute('aria-label', `今日歩いた距離 ${km}キロメートル`); }
      // ノラリ
      const list = ok && !vehicle ? (rt.ref(pinsFrom) || []).filter((sp) => !gone.has(String(sp.key))) : [];
      const seen = new Set();
      const placed = [];
      for (const sp of list) {
        const p = project(sp.x, sp.y, u, hd);
        if (p.y < 150 || p.y > H + 40 || p.x < -60 || p.x > W + 60) continue;
        seen.add(sp.key);
        let pe = pinEls.get(sp.key);
        if (!pe) {
          pe = h('button', { class: 'p01-pin enter', 'aria-label': '' }, h('span', { class: 'sh' }), h('span', { class: 'art' }));
          pe.querySelector('.art').innerHTML = art(sp.no);
          pressable(pe, () => tapPin(pe._sp));
          pinLayer.append(pe);
          pinEls.set(sp.key, pe);
          requestAnimationFrame(() => pe.classList.remove('enter'));
        }
        const d = Math.round(Math.hypot(sp.x - u.x, sp.y - u.y));
        pe._sp = { ...sp, d };
        const size = Math.max(30, Math.min(92, 70 * p.s * (sp.rarity === 3 ? 1.2 : sp.rarity === 2 ? 1.08 : 1)));
        pe.style.transform = `translate(${(p.x - size / 2).toFixed(1)}px, ${(p.y - size * 0.93).toFixed(1)}px)`;
        pe.style.width = pe.style.height = `${size.toFixed(1)}px`;
        pe.style.zIndex = String(Math.round(p.y));
        const near = d <= reach;
        pe.classList.toggle('near', near);
        const name = speciesName(rt, sp.no);
        const al = `${name}、${d}メートル${near ? '。捕まえられます' : ''}`;
        if (pe.getAttribute('aria-label') !== al) pe.setAttribute('aria-label', al);
        placed.push(sp);
      }
      for (const [k, pe] of pinEls) if (!seen.has(k)) { pe.remove(); pinEls.delete(k); }
      for (const b of bottom.children) if (b._count) { const n = placed.length; const t = n ? String(n) : ''; const ce = b.querySelector('.p01-count'); if (ce.textContent !== t) { ce.textContent = t; ce.style.display = n ? '' : 'none'; } }
      const key = `${ok}`;
      if (key !== lastKey) { lastKey = key; ground.querySelector('.reach').classList.toggle('dashed', !ok); }
    });
    function setBand(kind, text) {
      const k = kind + text;
      if (k === lastBand) return;
      lastBand = k;
      band.style.display = text ? '' : 'none';
      band.className = `p01-band glass ${kind}`;
      band.querySelector('.tx').textContent = text;
      band.querySelector('.ic').replaceChildren(kind === 'vehicle' ? glyph('bus') : kind === 'weak' ? icon('exclamationmark.triangle') : glyph('footsteps'));
    }
    function tapPin(sp) {
      if (!sp) return;
      if (sp.d <= reach) { const tap = item.pins?.tap; if (tap) c.exec(tap, { row: { ...sp, name: speciesName(rt, sp.no) } }); return; }
      farToast(c, sp.d - reach);
    }
    return el;
  },
});

// 冒険の画面の型。p02 の T02（地図＋下シート）は地図を自分で描くので、位置ゲームの「自分中心・傾き」の地図は
// 別の型 T02G として置き、位置ゲームの map 画面（ui.map の follow: heading）だけをここへ回す（src/blocks/ext/p01/location.js が印を付ける）。
// コアの直しの依頼: REQUESTS.md「p01: T02 の game の変種」。
defineTemplate('T02G', (view, sd, c, o) => {
  const el = h('div', { class: 'screen p01-game' });
  const mapItem = (sd.body || []).find((b) => b.type === 'ui.map');
  if (mapItem) { const m = renderItem(c, { ...mapItem, _full: true }); if (m) el.append(m); }
  return el;
});

/** 遠いノラリを押した時の知らせ。土台のトーストは完了の印が付くので、位置の記号で出す */
export function farToast(c, m) {
  if (c.view?.overlay) showToast(c.view.overlay, { text: `あと${m}m近づいてください`, iconName: 'location' });
  else c.rt.effect({ type: 'toast', text: `あと${m}m近づいてください` });
}

export function goneKeys(rt) {
  const g = new Set(rt._p01gone || []);
  try { for (const r of rt.db.all('SELECT e.spawn AS k FROM encounters e JOIN creatures c ON c.encounter_id = e.id', [], 'encounters')) g.add(String(r.k)); } catch { /* */ }
  return g;
}

export function speciesName(rt, no) {
  return speciesRow(rt, no)?.name || '';
}
export function speciesRow(rt, no) {
  try { return rt.db.all('SELECT * FROM species WHERE "no" = ?', [Number(no)], 'species')[0] || null; } catch { return null; }
}

// 詳細画面の中の小さな地図（捕まえた場所）。T02 の外で使う時
function inlineMap(item, c) {
  const C = city();
  const rows = item.source ? (c.rt.db.select(item.source, c.rt.ctx(c.scope)) || []) : [];
  const pts = rows.filter((r) => r.x != null);
  const center = pts[0] ? { x: pts[0].x, y: pts[0].y } : { x: -150, y: 700 };
  const el = h('div', { class: 'map-inline p01-inline', role: 'img', 'aria-label': `捕まえた場所の地図。${pts.length}か所` });
  el.innerHTML = C.renderSVG({ width: 402, height: 200, center, zoom: 1.2, theme: c.view.theme === 'dark' ? 'dark' : 'light', style: 'muted', pins: pts.map((p) => ({ x: p.x, y: p.y, id: p.id })), labels: true });
  return el;
}
