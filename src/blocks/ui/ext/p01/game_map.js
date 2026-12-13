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
import { spinWait, readyCocoons } from '../../../ext/p01/game.js';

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
      <circle class="reach-fill" r="${r}"/><circle class="reach" r="${r}"/></svg>`;
    // 自分の印（地面に貼った矢印）は、ノラリより前に置く（どれが自分か一目で分かるように）
    const me = h('div', { class: 'p01-tilt p01-me', style: { left: `${UX}px`, top: `${UY}px`, transform: `perspective(${PERSP}px) rotateX(${TILT}deg)` } });
    me.innerHTML = `<svg class="p01-self" width="80" height="80" viewBox="-40 -40 80 80" aria-hidden="true">
      <ellipse cx="0" cy="4" rx="21" ry="21" class="arrow-shadow"/>
      <path class="arrow-side" d="M0 -24L18 18L0 9L-18 18Z" transform="translate(0 3)"/>
      <path class="arrow-top" d="M0 -24L18 18L0 9L-18 18Z"/><path class="arrow-hi" d="M0 -24L0 9L-18 18Z"/></svg>`;
    const fog = h('div', { class: 'p01-fog' });
    const pinLayer = h('div', { class: 'p01-pins' });
    el.append(tilt, ground, fog, pinLayer, me);

    // ---- 上: 知らせる事がある時だけの帯（位置が不正確・乗り物・初めての安全の案内）。歩いた距離は持ち物のシートへ
    const band = h('div', { class: 'p01-band glass', role: 'status', style: { display: 'none' } }, h('span', { class: 'ic' }), h('span', { class: 'tx' }));
    const top = h('div', { class: 'p01-map-top' }, band);
    el.append(top);

    // ---- 下: 浮く 3 つ（toolbar）
    const tb = c.screen.toolbar || [];
    const bottom = h('div', { class: 'p01-map-bottom' });
    tb.forEach((t, i) => {
      const primary = t.role === 'primary';
      const b = h('button', { class: `p01-fab ${primary ? 'primary glass tint' : 'glass'}`, 'aria-label': t.label }, glyph(t.icon), h('span', { class: 'lb' }, t.label));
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
      world.innerHTML = C.renderSVG({ width: SIZE, height: SIZE, center: rc, zoom: ZOOM, theme, style: 'game', labels: false });
    };

    // ---- 毎フレーム
    let hd = null, lastKey = '', lastBand = '', safetyUntil = rt._p01safety ? -1 : null;
    // 閉じていた間に歩いた距離（歩数計の履歴）は、開いた最初の 5 秒だけ帯で知らせる（その起動で 1 回）
    const backM = Number(rt.ref('pedo.since_close_m') ?? 0);
    let backUntil = rt._p01back || !(backM >= 100) ? -1 : null;
    // まゆが満ちていれば、地図が落ち着いてから（2.4 秒）かえす画面へ
    let hatchAt = null;
    // みちしるべ: 待ち時間は 1 秒ごとに調べ直す
    const stopsFrom = item.pins?.stops?.from;
    let coolAt = 0; const cool = new Map();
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
      // 帯。位置が定まった最初の 1 回だけ、歩きながら使う時の安全の案内を 6 秒（その起動で 1 回）
      if (ok && safetyUntil === null) { safetyUntil = performance.now() + 6000; rt._p01safety = true; }
      if (backUntil === null) { backUntil = performance.now() + 5000; rt._p01back = true; }
      if (backUntil > 0 && performance.now() < backUntil) setBand('back', `閉じていた間に${(backM / 1000).toFixed(1)}km歩きました`);
      else if (vehicle) setBand('vehicle', '歩いている時だけ遊べます');
      else if (!ok) setBand('weak', '位置が不正確です。空の見える所へ移動してください');
      else if (safetyUntil > 0 && performance.now() < safetyUntil && !(backUntil > 0 && performance.now() < backUntil + 400)) setBand('safety', '周りに気をつけて歩いてください');
      else setBand('', '');
      // ノラリ
      const list = ok && !vehicle ? (rt.ref(pinsFrom) || []).filter((sp) => !gone.has(String(sp.key))) : [];
      const seen = new Set();
      const placed = [];
      // 画面の位置を先に決める: 自分の印から 24pt 以上離し、ノラリ同士も重ならないよう横へずらす。下の操作の帯（120pt）には出さない
      const spots = [];
      // みちしるべ（地面に立つ標識）。ノラリと同じく自分の印と重ならないよう並べる
      const now = rt.now();
      if (stopsFrom && now >= coolAt) { coolAt = now + 1000; cool.clear(); for (const st of rt.ref(stopsFrom) || []) cool.set(st.name, spinWait(rt.db, st.name, now)); }
      if (stopsFrom && ok && !vehicle) for (const st of rt.ref(stopsFrom) || []) {
        if (Math.hypot(st.x - u.x, st.y - u.y) > 230) continue;
        const p = project(st.x, st.y, u, hd);
        spots.push({ sp: { ...st, key: `stop:${st.key}`, stop: true }, p: { ...p }, size: Math.max(30, Math.min(64, 50 * p.s)) });
      }
      for (const sp of list) {
        const p = project(sp.x, sp.y, u, hd);
        const size = Math.max(30, Math.min(92, 70 * p.s * (sp.rarity === 3 ? 1.2 : sp.rarity === 2 ? 1.08 : 1)));
        spots.push({ sp, p: { ...p }, size });
      }
      spots.sort((a, b) => a.p.y - b.p.y);
      for (let pass = 0; pass < 4; pass++) {
        for (const a of spots) {
          // 絵の箱（足元が p）と、自分の印の箱（半径 20＋間 24）が重なれば、近い方の横へ出す
          const half = a.size * 0.36, top = a.p.y - a.size * 0.9, M = 20 + 24;
          if (a.p.x + half > UX - M && a.p.x - half < UX + M && a.p.y > UY - M && top < UY + M) {
            const right = a.p.x > UX || (a.p.x === UX && a.sp.x >= u.x);
            a.p.x = right ? UX + M + half : UX - M - half;
          }
          for (const b of spots) {
            if (a === b) continue;
            const ox = (a.size + b.size) * 0.42 - Math.abs(a.p.x - b.p.x), oy = Math.max(a.size, b.size) * 0.85 - Math.abs(a.p.y - b.p.y);
            if (ox > 0 && oy > 0) { const sgn = a.p.x < b.p.x || (a.p.x === b.p.x && a.sp.key < b.sp.key) ? -1 : 1; a.p.x += (sgn * ox) / 2; b.p.x -= (sgn * ox) / 2; }
          }
        }
      }
      for (const { sp, p, size } of spots) {
        if (p.y < 150 || p.y > H - 120 || p.x < -60 || p.x > W + 60) continue;
        seen.add(sp.key);
        let pe = pinEls.get(sp.key);
        if (!pe && sp.stop) {
          pe = h('button', { class: 'p01-pin p01-stop enter', 'aria-label': '' }, h('span', { class: 'sh' }), h('span', { class: 'art' }));
          pe.querySelector('.art').innerHTML = STOP_SVG;
          pressable(pe, () => tapStop(pe._sp));
          pinLayer.append(pe);
          pinEls.set(sp.key, pe);
          requestAnimationFrame(() => pe.classList.remove('enter'));
        }
        if (sp.stop) {
          const d = Math.round(Math.hypot(sp.x - u.x, sp.y - u.y)), wait = cool.get(sp.name) || 0, near = d <= reach;
          pe._sp = { ...sp, d };
          pe.style.transform = `translate(${(p.x - size / 2).toFixed(1)}px, ${(p.y - size * 0.96).toFixed(1)}px)`;
          pe.style.width = pe.style.height = `${size.toFixed(1)}px`;
          pe.style.zIndex = String(Math.round(p.y));
          pe.classList.toggle('reach', near && !wait);
          pe.classList.toggle('cool', wait > 0);
          const al = `みちしるべ ${sp.name}、${d}メートル${wait ? '。回したばかりです' : near ? '。回せます' : ''}`;
          if (pe.getAttribute('aria-label') !== al) pe.setAttribute('aria-label', al);
          continue;
        }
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
      // まゆ: 満ちていれば 2.4 秒後にかえす画面へ（乗り物の間・位置が不正確な間は待つ）
      const ready = Number(rt.ref('pedo.ready') ?? 0);
      if (ready > 0 && ok && !vehicle && rt.nav?.sheet == null && rt.nav?.stack?.at(-1)?.screen === rt.def.meta.entry) {
        if (hatchAt == null) hatchAt = performance.now() + 2400;
        else if (performance.now() >= hatchAt) { hatchAt = Infinity; const cc = readyCocoons(rt.db)[0]; if (cc) c.exec('go:hatch', { row: cc }); }
      } else if (hatchAt !== Infinity) hatchAt = null;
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
      band.querySelector('.ic').replaceChildren(kind === 'back' ? glyph('footsteps') : kind === 'vehicle' ? glyph('bus') : kind === 'weak' ? icon('exclamationmark.triangle') : kind === 'safety' ? icon('figure.walk') : glyph('footsteps'));
    }
    function tapStop(st) {
      if (!st) return;
      if (st.d <= reach) { const tap = item.pins?.stops?.tap; if (tap) c.exec(tap, { row: { name: st.name, key: st.key, kind: st.kind, x: st.x, y: st.y } }); return; }
      c.rt.effect({ type: 'toast', text: `あと${st.d - reach}m近づくと回せます`, icon: 'location' });
    }
    function tapPin(sp) {
      if (!sp) return;
      if (sp.d <= reach) { const tap = item.pins?.tap; if (tap) c.exec(tap, { row: { ...sp, name: speciesName(rt, sp.no) } }); return; }
      farToast(c, sp.d - reach);
    }
    return el;
  },
});

// 冒険の画面の型: T02 の変種 heading（自分中心。土台が ui.map の follow: heading の map 画面に付ける）の、位置ゲームだけの描き方。
// 地図は ui.map（位置ゲームの描き方）に任せる。
defineTemplate('T02', (view, sd, c, o) => {
  const el = h('div', { class: 'screen p01-game' });
  const mapItem = (sd.body || []).find((b) => b.type === 'ui.map');
  if (mapItem) { const m = renderItem(c, { ...mapItem, _full: true }); if (m) el.append(m); }
  return el;
}, { variant: 'heading', app: 'location_game' });

// みちしるべの標識（地面に立つ柱と丸い札。札の中は道しるべの矢印）。色は CSS の変数で（近い=アクセント、待ち=灰）
const STOP_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true">
  <rect x="29.5" y="30" width="5" height="30" rx="2" class="pole"/>
  <circle cx="32" cy="24" r="20" class="plate-edge"/><circle cx="32" cy="24" r="16.5" class="plate"/>
  <path d="M32 12.5l7.5 9.5h-4.6v12.5h-5.8V22h-4.6z" class="mark"/></svg>`;

/** 遠いノラリを押した時の知らせ（位置の記号のトースト） */
export function farToast(c, m) { c.rt.effect({ type: 'toast', text: `あと${m}m近づくと捕まえられます`, icon: 'location' }); }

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
