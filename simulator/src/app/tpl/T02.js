// 型 T02「地図＋下シート」の本実装（DESIGN-SYSTEM §3.2 T02）。担当は p02。使い方は README の「T02 の使い方」。
// 画面の type: map がこの型になる。置き場所は型が決める:
//   地図（本文の最初の ui.map）＝全面。ドラッグで動き、ホイール・ダブルタップで拡大。ピンを押すと pins.tap、何も無い所で pins.deselect
//   シート（残りの部品）＝ 3 段（low・mid・high）。つまみでも中身でもドラッグで動く。mid までは上の地図も触れる
//   浮き（現在地・地図の種類・北を上）＝右上に 1 枚のガラス。ui.banner＝上に浮く帯。ui.metric の hero＝上の案内板（T04 の変種）
//   主ボタン（role primary・prominence large）＝下中央の色付きガラス。シートが無く、ボタンだけなら下に 1 枚のガラスの列（game の変種）
// 見えている部品の組が変わった時だけ段を決め直す: 検索中→high、ピンを選んだ・候補を比べる・見出しのカード→mid、それ以外→low。
// 中身が少なくて low に収まる時は low。ピンを選んだら、ピンがシートの上の真ん中に来るように地図をずらす（吹き出しは描かない）。
import { defineTemplate } from '../templates.js';
import { h, icon as baseIcon, pressable } from '../../ui/dom.js';
import { segment, chips, emptyState } from '../../ui/kit.js';
import { openMenu } from '../../ui/overlays.js';
import { renderItem, partName } from '../context.js';
import { cityOf } from '../../blocks/ui/ui.map.js';
import { runQuery } from '../../blocks/ui/_shared.js';

const W = 402, H = 874, SAFE_TOP = 62, SAFE_BOTTOM = 34, HIGH_TOP = 58;
const isExpr = (s) => typeof s === 'string' && /^\$\{[\s\S]*\}$/.test(s.trim());

/** 記号（土台の記号表 src/ui/icon-map.js。地図・乗り物・店の記号もそこにある） */
export function sym(name, cls = '') { return baseIcon(String(name || 'circle'), { cls }); }
const CAT_ICON = { 食事: 'fork.knife', カフェ: 'cup.and.saucer', コンビニ: 'storefront', 駅: 'tram.fill', 駐車場: 'parkingsign', 公園: 'tree', 薬局: 'pills', パン: 'birthday.cake', 買い物: 'basket', 病院: 'cross.case' };

defineTemplate('T02', (view, sd, c, o) => {
  const rt = view.rt;
  const body = sd.body || [];
  const mapItem = body.find((b) => b.type === 'ui.map') || { type: 'ui.map' };
  const heroes = body.filter((b) => b.type === 'ui.metric' && b.prominence === 'hero');
  const banners = body.filter((b) => b.type === 'ui.banner');
  const bigBtn = body.find((b) => b.type === 'ui.button' && b.role === 'primary' && b.prominence === 'large');
  const rest = body.filter((b) => b !== mapItem && !heroes.includes(b) && !banners.includes(b) && b !== bigBtn);
  const onlyButtons = rest.every((b) => b.type === 'ui.button' || b.type === 'ui.button_row');
  const variant = rest.length && !onlyButtons ? 'sheet' : 'bar';
  const city = cityOf(Number(mapItem.seed ?? 7));
  const el = h('div', { class: `screen t02 t02--${variant} ${o.inTabs ? 't02--tabs' : ''}`, dataset: { variant } });
  // タブの中ではシートの低い段と下の浮きをタブバー（83pt）の上に置く
  const BOTTOM = o.inTabs ? 83 : SAFE_BOTTOM;
  let searchOpen = false;

  // ================================================================ 地図
  const S = { center: null, zoom: Number(mapItem.zoom ?? 1.1), rot: 0, style: 'standard', follow: c.val(mapItem.follow) || 'none', free: false, sheetTop: H - 150 };
  if (S.follow === 'heading') { S.style = 'muted'; S.zoom = 1.6; }
  if (S.follow === 'user' && heroes.length) S.zoom = 1.5;
  const canvas = h('div', { class: 't02-canvas' });
  const mapBox = h('div', { class: 't02-map', role: 'application', 'aria-label': '地図。ドラッグで動かす。ピンを押すと詳しく見る' }, canvas);
  const dim = h('div', { class: 't02-dim', 'aria-hidden': 'true' });
  el.append(mapBox, dim);

  const userLoc = () => {
    let best = null;
    for (const n of rt.nodes.values()) {
      const t = n.cfg.type;
      if (t !== 'input.location' && t !== 'proc.gps_clean') continue;
      const v = n.out.location ?? n.out.fix ?? (n.block?.primary ? n.out[n.block.primary] : null);
      if (v && v.x != null && (!best || t === 'proc.gps_clean')) best = { x: v.x, y: v.y, accuracy_m: v.accuracy_m ?? v.accuracy ?? v.acc ?? 8, heading: v.heading ?? null };
    }
    const hd = [...rt.nodes.values()].find((n) => n.cfg.type === 'input.heading')?.out.deg;
    if (best && typeof hd === 'number') best.heading = hd;
    return best;
  };
  let tableRows = null;
  const pinSpec = mapItem.pins;
  const pinSource = typeof pinSpec === 'object' && pinSpec && !Array.isArray(pinSpec) ? pinSpec.source : typeof pinSpec === 'string' ? pinSpec : mapItem.source;
  const rowsOf = () => {
    if (pinSource == null) return Array.isArray(pinSpec) ? pinSpec : [];
    if (isExpr(pinSource)) { const v = c.val(pinSource); return Array.isArray(v) ? v : v ? [v] : []; }
    if (!tableRows) tableRows = runQuery(c, pinSource) || [];
    return tableRows;
  };
  c.onData(() => { tableRows = null; });
  const pins = () => rowsOf().filter((r) => r && r.x != null).map((r) => {
    const sc = { row: r };
    const title = pinSpec?.title ? c.val(pinSpec.title, sc) : r.name ?? r.title ?? '';
    const selected = pinSpec?.selected ? !!c.val(pinSpec.selected, sc) : !!r.selected;
    return { row: r, id: String(r.id ?? r.ref ?? `${r.x},${r.y}`), x: r.x, y: r.y, label: title ? String(title) : '', selected };
  });
  const tracks = () => {
    if (!mapItem.track) return [];
    const v = c.val(mapItem.track);
    if (!Array.isArray(v) || !v.length) return [];
    if (v[0] && v[0].x != null) return [{ points: v, selected: true }];
    return v.filter((t) => t && Array.isArray(t.points) && t.points.length > 1);
  };
  const circles = () => { const v = mapItem.circles ? c.val(mapItem.circles) : null; return Array.isArray(v) ? v.filter((x) => x && x.x != null) : []; };

  const opts = (extra = {}) => ({ width: W, height: H, center: S.center || { x: 0, y: 0 }, zoom: S.zoom, rotation: S.rot, theme: view.theme === 'dark' ? 'dark' : 'light', style: S.style, ...extra });
  const project = (p) => city.project(opts(), p);
  const unproject = (p) => city.unproject(opts(), p);
  const topInset = () => (heroes.length ? heroBox.offsetTop + heroBox.offsetHeight + 8 : SAFE_TOP + 8);
  const visibleMid = () => (topInset() + (variant === 'sheet' ? S.sheetTop : H - 120)) / 2;

  let lastKey = '', lastDraw = 0, drawn = { pins: [] };
  function draw(force = false) {
    const user = userLoc();
    if (!S.center) S.center = user ? { x: user.x, y: user.y } : pins()[0] || { x: -120, y: 820 };
    const P = pins(), T = tracks(), C = circles();
    const sel = T.find((t) => t.selected) || null;
    if (S.follow !== 'none' && !S.free && user) {
      // 追従。案内中（上に案内板がある時）は進む向きを上にし、現在地を見える範囲の下寄りに置く（進む先を広く見せる）
      if (S.follow === 'heading' && typeof user.heading === 'number') S.rot = -user.heading;
      else if (heroes.length && sel) { const b = aheadBearing(sel.points, user); if (b != null) S.rot = easeAngle(S.rot, -b); }
      const want = heroes.length ? topInset() + (S.sheetTop - topInset()) * 0.7 : visibleMid();
      S.center = centerFor(user, W / 2, want);
    }
    const key = [S.center.x.toFixed(1), S.center.y.toFixed(1), S.zoom.toFixed(3), S.rot.toFixed(1), S.style, view.theme, Math.round(S.sheetTop),
      P.map((p) => `${p.id}${p.selected ? '*' : ''}${p.label}`).join(','), T.map((t) => `${t.points.length}:${t.points[0].x}:${t.points.at(-1).y}${t.selected ? '*' : ''}`).join(','),
      user ? `${user.x.toFixed(1)},${user.y.toFixed(1)},${Math.round(user.accuracy_m)},${Math.round(user.heading ?? -1)}` : '', C.length].join('|');
    const now = performance.now();
    if (!force && (key === lastKey || now - lastDraw < 90)) return;
    lastKey = key; lastDraw = now;
    // 案内板の裏や時計の上に掛かるピンは描かない（頭が切れて見えるため）
    const minY = heroes.length ? topInset() + 40 : SAFE_TOP + 30;
    const P1 = P.filter((p) => (p.selected && !heroes.length) || city.project(opts(), p).y >= minY);
    // ピンの名前がぶつかる時は優先度の低い方を隠し、44pt 以内に 3 つ以上集まったら数の丸にまとめる（押すと広げる）
    const { pins: P2, clusters } = declutter(P1, user);
    const o2 = opts({ pins: P2.map((p) => ({ x: p.x, y: p.y, id: p.id, label: p.label, selected: p.selected })), route: sel ? sel.points : null, user: user || undefined,
      padding: { top: topInset(), bottom: H - (variant === 'sheet' ? S.sheetTop : H - 100) } });
    let s = city.renderSVG(o2);
    if (clusters.length) s = s.replace(/<\/svg>$/, clusters.map((k, i) => `<g class="map-pin t02-cluster" data-id="cl:${i}" transform="translate(${k.sx.toFixed(1)} ${k.sy.toFixed(1)})"><circle r="17" class="t02-cl"/><text dy="0.36em" text-anchor="middle" class="t02-cl-n">${k.members.length}</text></g>`).join('') + '</svg>');
    // 選んでいない候補の線（薄く）と円は、経路の線の下に差し込む
    const extra = [];
    const dOf = (pts) => pts.map((p, i) => { const q = city.project(o2, p); return `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`; }).join('');
    for (const t of T) if (!t.selected) extra.push(`<g class="t02-alt"><path d="${dOf(t.points)}" fill="none" stroke-linecap="round" stroke-linejoin="round" class="t02-alt-case"/><path d="${dOf(t.points)}" fill="none" stroke-linecap="round" stroke-linejoin="round" class="t02-alt-line"/></g>`);
    for (const ci of C) { const q = city.project(o2, ci); extra.push(`<circle cx="${q.x.toFixed(1)}" cy="${q.y.toFixed(1)}" r="${Math.max(4, (ci.r || 30) * S.zoom).toFixed(1)}" class="t02-circle"/>`); }
    if (extra.length) s = s.includes('<g class="map-route">') ? s.replace('<g class="map-route">', extra.join('') + '<g class="map-route">') : s.replace(/<g class="map-user"|<g class="map-pin|<\/svg>$/, (m) => extra.join('') + m);
    canvas.style.transform = '';
    canvas.innerHTML = s;
    drawn = { pins: P, clusters };
    compass.style.display = Math.abs(S.rot) > 0.5 ? '' : 'none';
    locBtn.classList.toggle('on', S.follow !== 'none' && !S.free);
  }

  // ---- 地図の操作
  let ptr = null;
  const scale = () => (el.getBoundingClientRect().width / (el.offsetWidth || W)) || 1;
  mapBox.addEventListener('pointerdown', (e) => {
    if (e.button != null && e.button !== 0) return;
    ptr = { x0: e.clientX, y0: e.clientY, k: scale(), moved: false, target: e.target };
    try { mapBox.setPointerCapture(e.pointerId); } catch { /* 台本の指は捕まえない */ }
  });
  mapBox.addEventListener('pointermove', (e) => {
    if (!ptr) return;
    const dx = (e.clientX - ptr.x0) / ptr.k, dy = (e.clientY - ptr.y0) / ptr.k;
    if (!ptr.moved && Math.hypot(dx, dy) > 6) { ptr.moved = true; S.free = true; }
    if (ptr.moved) { canvas.style.transform = `translate(${dx}px, ${dy}px)`; ptr.dx = dx; ptr.dy = dy; }
  });
  const endPtr = (e) => {
    if (!ptr) return;
    const p = ptr; ptr = null;
    if (p.moved) {
      const c2 = unproject({ x: W / 2 - p.dx, y: H / 2 - p.dy });
      S.center = { x: c2.x, y: c2.y };
      draw(true);
      return;
    }
    if (e.type === 'pointercancel') return;
    const g = (p.target.closest ? p.target : p.target.parentElement)?.closest?.('.map-pin');
    if (g && g.dataset.id?.startsWith('cl:')) {
      const k = drawn.clusters?.[Number(g.dataset.id.slice(3))];
      if (k) { const save = sheetState.want; sheetState.want = sheetState.detent; fit(k.members); sheetState.want = save; S.free = S.follow !== 'none'; draw(true); }
      return;
    }
    if (g) {
      const pin = drawn.pins.find((q) => q.id === g.dataset.id);
      if (pin) {
        if (pinSpec?.tap) c.exec(pinSpec.tap, { row: pin.row });
        if (mapItem.id) rt.uiEvent({ id: mapItem.id }, 'tap', { row: pin.row });
        return;
      }
    }
    // 何も無い所: 選択を外し、high なら mid へ
    if (sheetState.detent === 'high') setDetent('mid');
    else if (pinSpec?.deselect && drawn.pins.some((q) => q.selected)) c.exec(pinSpec.deselect);
  };
  mapBox.addEventListener('pointerup', endPtr);
  mapBox.addEventListener('pointercancel', endPtr);
  const zoomAt = (f, sx = W / 2, sy = H / 2) => {
    const before = unproject({ x: sx, y: sy });
    S.zoom = Math.max(0.12, Math.min(3.2, S.zoom * f));
    const after = unproject({ x: sx, y: sy });
    S.center = { x: S.center.x + before.x - after.x, y: S.center.y + before.y - after.y };
    S.free = S.follow !== 'none' ? true : S.free;
    draw(true);
  };
  mapBox.addEventListener('wheel', (e) => { e.preventDefault(); const r = mapBox.getBoundingClientRect(), k = scale(); zoomAt(e.deltaY < 0 ? 1.18 : 1 / 1.18, (e.clientX - r.left) / k, (e.clientY - r.top) / k); }, { passive: false });
  mapBox.addEventListener('dblclick', (e) => { const r = mapBox.getBoundingClientRect(), k = scale(); zoomAt(1.6, (e.clientX - r.left) / k, (e.clientY - r.top) / k); });

  /** 点 p が画面の (sx, sy) に来る中心（回っていても可） */
  const centerFor = (p, sx, sy) => { const q = city.unproject(opts({ center: { x: p.x, y: p.y } }), { x: W - sx, y: H - sy }); return { x: q.x, y: q.y }; };
  const placeAt = (p, sx, sy) => { S.center = centerFor(p, sx, sy); };
  /** 線の上で現在地の 30m 先への向き（北が 0、時計回り） */
  function aheadBearing(pts, u) {
    let bi = 0, bd = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((u.x - a.x) * (b.x - a.x) + (u.y - a.y) * (b.y - a.y)) / L2));
      const d = Math.hypot(u.x - (a.x + (b.x - a.x) * t), u.y - (a.y + (b.y - a.y) * t));
      if (d < bd) { bd = d; bi = i; }
    }
    if (bd > 60) return null;
    let j = bi; while (j < pts.length - 1 && Math.hypot(pts[j].x - u.x, pts[j].y - u.y) < 30) j++;
    const q = pts[j]; if (Math.hypot(q.x - u.x, q.y - u.y) < 3) return null;
    return (Math.atan2(q.x - u.x, -(q.y - u.y)) * 180) / Math.PI;
  }
  function easeAngle(a, b) { let d = b - a; while (d > 180) d -= 360; while (d < -180) d += 360; return Math.abs(d) < 0.5 ? b : a + d * 0.2; }
  /** ピンの整理（純正の地図と同じ作法）: 選んだピン・先に並ぶピンを優先して名前を置き、ぶつかる名前は隠す。
   *  選んでいないピンが 44pt 以内に 3 つ以上集まったら数の丸。現在地とほぼ同じ所のピンは 12pt 上へずらす */
  function declutter(list, user) {
    const o = opts();
    const items = list.map((p, i) => ({ p, i, q: city.project(o, p) })).sort((a, b) => (b.p.selected ? 1 : 0) - (a.p.selected ? 1 : 0) || a.i - b.i);
    const used = new Set(), clusters = [];
    for (const a of items) {
      if (used.has(a) || a.p.selected) continue;
      const near = items.filter((b) => !used.has(b) && !b.p.selected && Math.hypot(b.q.x - a.q.x, b.q.y - a.q.y) <= 44);
      if (near.length >= 3) {
        for (const b of near) used.add(b);
        const sx = near.reduce((v, b) => v + b.q.x, 0) / near.length, sy = near.reduce((v, b) => v + b.q.y, 0) / near.length;
        clusters.push({ sx, sy, members: near.map((b) => b.p) });
      }
    }
    const boxes = [];
    const hit = (r) => boxes.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
    const out = [];
    const uq = user ? city.project(o, user) : null;
    for (const a of items) {
      if (used.has(a)) continue;
      let { x, y } = a.p, sy = a.q.y;
      if (uq && Math.hypot(a.q.x - uq.x, a.q.y - uq.y) < 16) { const w = city.unproject(o, { x: a.q.x, y: a.q.y - 12 }); x = w.x; y = w.y; sy -= 12; }
      const k = a.p.selected ? 1.3 : 1;
      boxes.push([a.q.x - 14 * k, sy - 37 * k, a.q.x + 14 * k, sy]);
      out.push({ ...a.p, x, y, _sx: a.q.x, _sy: sy });
    }
    for (const k of clusters) boxes.push([k.sx - 18, k.sy - 18, k.sx + 18, k.sy + 18]);
    // 名前（ピンの下 6〜20pt）。ぶつかれば出さない（押すと詳細で読める）
    for (const p of out) {
      if (!p.label) continue;
      const tw = [...p.label].reduce((v, ch) => v + (/[ -~]/.test(ch) ? 7 : 12), 0) * (p.selected ? 1.08 : 1);
      const r = [p._sx - tw / 2 - 2, p._sy + 5, p._sx + tw / 2 + 2, p._sy + 21];
      if (!p.selected && (hit(r) || r[0] < 2 || r[2] > W - 2)) { p.label = ''; continue; }
      boxes.push(r);
    }
    return { pins: out, clusters };
  }
  /** 点の列が見える範囲（上の余白〜シートの上）に収まるように */
  const fit = (pts) => {
    if (!pts.length) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const top = topInset() + 52, bottom = (variant === 'sheet' ? targetTop(sheetState.want || 'mid') : H - 120) - 28;
    const z = Math.min((W - 150) / Math.max(40, x1 - x0), (bottom - top) / Math.max(40, y1 - y0));
    S.zoom = Math.max(0.15, Math.min(2.2, z)); S.rot = 0;
    placeAt({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, W / 2, (top + bottom) / 2);
  };

  // ---- 浮き（右上の 1 枚のガラス）
  const floatBtn = (name, a11y, onTap) => { const b = h('button', { class: 't02-fbtn', 'aria-label': a11y }, sym(name)); pressable(b, onTap); return b; };
  const locBtn = floatBtn('location', '現在地', () => {
    const u = userLoc();
    S.free = false;
    if (S.follow === 'none') S.follow = 'user';
    if (u) { placeAt(u, W / 2, visibleMid()); }
    draw(true);
  });
  const typeBtn = floatBtn('map', '地図の種類', () => {
    const r = typeBtn.getBoundingClientRect(), k = scale(), host = view.overlay, hr = host.getBoundingClientRect();
    openMenu(host, { x: (r.left - hr.left) / k, y: (r.bottom - hr.top) / k + 6, align: 'right', head: '地図の種類', items: [
      { label: '標準', icon: S.style === 'standard' ? 'checkmark' : null, onTap: () => { S.style = 'standard'; draw(true); } },
      { label: '色を抑える', icon: S.style === 'muted' ? 'checkmark' : null, onTap: () => { S.style = 'muted'; draw(true); } },
    ] });
  });
  const compass = floatBtn('location.north.line', '北を上にする', () => { S.rot = 0; if (S.follow === 'heading') S.follow = 'user'; draw(true); });
  compass.style.display = 'none';
  const floats = h('div', { class: 't02-floats glass', role: 'toolbar', 'aria-label': '地図の操作' }, locBtn, typeBtn, compass);
  el.append(floats);

  // ---- 上: 戻る・題名・案内板・帯
  const topBox = h('div', { class: 't02-top' });
  if ((o.canBack && !heroes.length) || sd.title) {
    const bar = h('div', { class: 't02-nav' });
    if (o.canBack && !heroes.length) { const b = h('button', { class: 'icon-btn glass', 'aria-label': '戻る' }, sym('chevron.left')); pressable(b, () => rt.back()); bar.append(b); }
    if (sd.title) bar.append(h('div', { class: 't02-title glass' }, String(c.val(sd.title) ?? '')));
    el.append(bar);
  }
  const heroBox = h('div', { class: 't02-hero-wrap', 'data-toast-below': '' });
  for (const it of heroes) heroBox.append(place(it, heroPanel(it)));
  for (const it of banners) topBox.append(place(it, floatBanner(it)));
  el.append(heroBox, topBox);

  // ================================================================ シート
  const sheetState = { detent: 'low', want: null, sig: '' };
  const sheet = h('div', { class: 't02-sheet', role: 'region', 'aria-label': '地図の下の一覧' });
  const grab = h('div', { class: 't02-grab', 'aria-hidden': 'true' }, h('i'));
  const scroller = h('div', { class: 't02-body' });
  // 主ボタン（role primary）はシートの見えている下端に固定する（段に関係なく常に見える。中身だけスクロール）
  const foot = h('div', { class: 't02-foot' });
  sheet.append(grab, scroller, foot);
  const footH = () => (foot.offsetHeight || 0);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (S.sheetTop != null) setTop(S.sheetTop, false); }).observe(foot);
  let lowH = 170;
  const targetTop = (d) => (d === 'high' ? HIGH_TOP : d === 'mid' ? Math.round(H * 0.5) : H - lowH);
  function setTop(y, animate) {
    S.sheetTop = y;
    sheet.classList.toggle('animating', !!animate);
    sheet.style.transform = `translateY(${y}px)`;
    const fh = footH();
    scroller.style.height = `${Math.max(0, H - y - 22 - fh)}px`;
    foot.style.top = `${H - y - fh - (o.inTabs ? BOTTOM : 0)}px`;
    const hi = y < H * 0.3;
    dim.classList.toggle('show', hi);
    floats.classList.toggle('hidden', y < H * 0.42);
    if (bigBox) bigBox.style.bottom = `${H - y + 14}px`;
  }
  function setDetent(d, animate = true) {
    sheetState.detent = d;
    scroller.classList.toggle('scrolls', d === 'high');
    sheet.dataset.detent = d;
    setTop(targetTop(d), animate);
  }
  pressable(dim, () => setDetent('mid')); dim.classList.remove('pressable');
  // low・mid で中身が動いた（指で送った・台本が見える所へ寄せた）ら high へ
  scroller.addEventListener('scroll', () => { if (sheetState.detent !== 'high' && scroller.scrollTop > 4) setDetent('high'); }, { passive: true });

  // ドラッグ（つまみ・中身のどこでも。high で中身が上にずれている時は中身を動かす）
  let sd0 = null;
  sheet.addEventListener('pointerdown', (e) => {
    if (e.target.closest('input')) return;
    sd0 = { y0: e.clientY, top0: S.sheetTop, t0: performance.now(), k: scale(), moved: false, last: e.clientY, lt: performance.now(), v: 0 };
  });
  sheet.addEventListener('pointermove', (e) => {
    if (!sd0) return;
    const dy = (e.clientY - sd0.y0) / sd0.k;
    if (!sd0.moved) {
      if (Math.abs(dy) < 6) return;
      if (sheetState.detent === 'high' && (scroller.scrollTop > 0 || dy < 0) && !e.target.closest('.t02-grab')) { sd0 = null; return; }
      sd0.moved = true;
      try { sheet.setPointerCapture(e.pointerId); } catch { /* 台本の指 */ }
    }
    const now = performance.now();
    sd0.v = ((e.clientY - sd0.last) / sd0.k) / Math.max(1, now - sd0.lt); sd0.last = e.clientY; sd0.lt = now;
    setTop(Math.max(HIGH_TOP - 20, Math.min(H - 90, sd0.top0 + dy)), false);
    e.preventDefault();
  });
  const endSheet = () => {
    if (!sd0) return;
    const d = sd0; sd0 = null;
    if (!d.moved) return;
    const proj = S.sheetTop + d.v * 180;
    const cands = ['high', 'mid', 'low'].map((n) => [n, Math.abs(targetTop(n) - proj)]).sort((a, b) => a[1] - b[1]);
    setDetent(cands[0][0]);
    // 押した扱いにしない
    sheet.addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
    setTimeout(() => draw(true), 380);
  };
  sheet.addEventListener('pointerup', endSheet);
  sheet.addEventListener('pointercancel', endSheet);

  // 部品を並べる
  const placed = [];
  for (let i = 0; i < rest.length; i++) {
    const it = rest[i];
    if (it._t02used) continue;
    const next = rest[i + 1];
    let elx = null;
    if (variant === 'bar') continue;
    switch (it.type) {
      case 'ui.search': elx = searchItem(it); break;
      case 'ui.list': elx = listItem(it); break;
      case 'ui.card': {
        const close = next && next.type === 'ui.button' && next.icon === 'xmark' && next.when === it.when ? next : null;
        elx = cardItem(it, close); if (close) i++;
        break;
      }
      case 'ui.button': {
        elx = buttonItem(it);
        if (variant === 'sheet' && c.val(it.role) === 'primary' && it.icon !== 'xmark') { const p = place(it, elx); foot.append(p); continue; }
        break;
      }
      case 'ui.button_row': elx = buttonRow(it); break;
      case 'ui.choice': elx = choiceItem(it); break;
      case 'ui.photo_grid': elx = photoStrip(it); break;
      case 'ui.text': {
        // 0 件の文と、その次の手のボタン（「広い範囲で探す」）は 1 つの空の状態にまとめる
        const core = String(it.when || '').replace(/^\$\{|\}$/g, '').trim();
        const act = next && next.type === 'ui.button' && c.val(next.role) !== 'primary' && core && String(next.when || '').includes(core) ? next : null;
        elx = textItem(it, act); if (act) i++;
        break;
      }
      case 'ui.metric': {
        const end = next && next.type === 'ui.button' && next.when === it.when ? next : null;
        elx = metricRow(it, end); if (end) i++;
        break;
      }
      default: { const e = renderItem(c, it); if (e) { scroller.append(e); placed.push(e); } continue; }
    }
    if (elx) { const p = place(it, elx); scroller.append(p); placed.push(p); }
  }
  let bigBox = null;
  if (variant === 'sheet') {
    el.append(sheet);
    if (bigBtn) { bigBox = h('div', { class: 't02-go-wrap' }, place(bigBtn, goButton(bigBtn))); el.append(bigBox); }
  } else {
    // シートなし: ボタンを下に 1 枚のガラスで並べる（最大 3 つ。主は真ん中）
    const btns = [];
    for (const it of rest) {
      if (it.type === 'ui.button_row') for (const b of c.val(it.items) || []) btns.push({ ...b, when: it.when });
      else if (it.type === 'ui.button') btns.push(it);
    }
    if (bigBtn) btns.push(bigBtn);
    const prim = btns.findIndex((b) => b.role === 'primary');
    if (prim >= 0 && btns.length === 3 && prim !== 1) btns.splice(1, 0, btns.splice(prim, 1)[0]);
    if (btns.length) {
      const bar = h('div', { class: 't02-bar glass', role: 'toolbar' });
      for (const b of btns.slice(0, 3)) bar.append(place(b, barButton(b)));
      el.append(bar);
    }
  }

  // ---- 見えている組が変わったら段を決め直す。ピンの選択・経路が変わったら地図を合わせる
  let lastSel = null, lastTrack = '', lastPins = '', firstFrame = true, pending = 0;
  const decide = () => {
    const vis = placed.filter((p) => p.style.display !== 'none');
    const focused = !!scroller.querySelector('input:focus') || searchOpen;
    const sel = drawn.pins.find((p) => p.selected)?.id || pins().find((p) => p.selected)?.id || null;
    // low に収まる高さ: つまみ＋先頭の 1〜2 個（1 個目が大きければ 1 個）
    const bottoms = vis.map((p) => p.offsetTop + p.offsetHeight);
    const total = (bottoms.at(-1) || 22) + 16 + BOTTOM + footH();
    const n = vis[0] && vis[0].offsetHeight > 110 ? 1 : 2;
    const firstN = (bottoms[Math.min(n, bottoms.length) - 1] || 22) + 16 + (o.inTabs ? BOTTOM : 0) + footH();
    lowH = Math.round(Math.max(120, total <= H * 0.32 + (o.inTabs ? BOTTOM : 0) ? total : Math.min(H * 0.32 + (o.inTabs ? BOTTOM : 0), firstN)));
    const isResult = (p) => p._item?.type === 'ui.list' && p._item.style !== 'grid' && isExpr(p._item.source) && p.offsetHeight > 0;
    let d = 'low';
    if (focused) d = 'high';
    else if (total <= H * 0.32 + (o.inTabs ? BOTTOM : 0) + 2) d = 'low';
    else if (sel || vis.some(isResult) || vis.some((p) => p._item?.type === 'ui.card' && p._item.kind === 'header')) d = 'mid';
    sheetState.want = d;
    scroller.scrollTop = 0;
    setDetent(d, !firstFrame);
  };
  c.live(() => {
    if (!el.isConnected && !firstFrame) return;
    if (variant === 'sheet') {
      const vis = placed.filter((p) => p.style.display !== 'none');
      const focused = !!scroller.querySelector('input:focus') || searchOpen;
      const sel = drawn.pins.find((p) => p.selected)?.id || null;
      const sig = vis.map((p) => `${p._item?.id || p._item?.type}:${p.offsetHeight > 0 ? 1 : 0}`).join(',') + (focused ? '|f' : '') + '|' + (sel || '');
      if (sig !== sheetState.sig) { sheetState.sig = sig; pending = 2; }
      // 部品が中身を描き終えてから（次の刻みで）段を決める
      if (pending && --pending === 0) decide();
    }
    firstFrame = false;
    // 地図を合わせる（シートの段が決まってから）
    if (pending) { draw(false); return; }
    const T = tracks();
    const tk = T.map((t) => `${t.points.length}:${t.points[0].x}:${t.points.at(-1).x}`).join(',');
    const selPin = drawn.pins.find((p) => p.selected) || pins().find((p) => p.selected) || null;
    if (tk !== lastTrack) {
      const had = !!lastTrack;
      lastTrack = tk;
      if (!T.length && had) { const u = userLoc(); S.rot = 0; S.free = false; if (S.zoom < 0.9) S.zoom = 1.1; if (u) placeAt(u, W / 2, (topInset() + targetTop('low')) / 2); }
      if (T.length && (S.follow === 'none' || S.free || !heroes.length)) { fit(T.flatMap((t) => t.points)); S.free = S.follow !== 'none'; }
    } else if (!selPin && !T.length && (() => { const P = pins(); const k = P.map((p) => p.id).join(','); const ch = k !== lastPins; lastPins = k; return ch && P.length > 1 && S.follow === 'none'; })()) {
      const P = pins(); const save = sheetState.want; sheetState.want = 'mid'; fit(P); sheetState.want = save;
    } else if ((selPin?.id || null) !== lastSel) {
      lastSel = selPin?.id || null;
      if (selPin && !T.length) { if (S.zoom < 0.9) S.zoom = 1.2; placeAt(selPin, W / 2, (topInset() + targetTop('mid')) / 2); S.free = S.follow !== 'none'; }
    }
    if (selPin) lastSel = selPin.id;
    draw(false);
  });
  // 最初の絵（中心は現在地か最初のピン）
  requestAnimationFrame(() => draw(true));
  if (variant === 'sheet') setDetent('low', false);
  return el;

  // ================================================================ 部品の描き方
  function place(item, node) {
    node.dataset.part = item.type;
    node.dataset.partLabel = partName(item);
    node._item = item;
    if (item.when != null) {
      const apply = () => { const on = c.test(item.when); if (node._shown !== on) { node._shown = on; node.style.display = on ? '' : 'none'; } };
      apply(); c.live(apply);
    }
    return node;
  }
  function liveText(node, expr, extra) {
    if (!isExpr(expr) && !(typeof expr === 'string' && expr.includes('${'))) { node.textContent = expr ?? ''; return; }
    const up = () => { const v = c.val(expr, extra); const s = v == null ? '' : String(v); if (node.textContent !== s) node.textContent = s; };
    up(); c.live(up);
  }

  // 案内板（次の曲がり角）: 記号＋距離（大）＋文
  function heroPanel(it) {
    const ic = h('div', { class: 'g-sym' }), dist = h('div', { class: 'g-dist num' }), text = h('div', { class: 'g-text' });
    const box = h('div', { class: 't02-guide', role: 'status', 'aria-live': 'polite' }, ic, h('div', { class: 'g-main' }, dist, text));
    let lastSym = '';
    const up = () => {
      const s = String(c.val(it.title) ?? 'arrow.up');
      if (s !== lastSym) { lastSym = s; ic.replaceChildren(sym(s)); }
      const d = String(c.val(it.value) ?? ''), t = String(c.val(it.label) ?? '');
      if (dist.textContent !== d) dist.textContent = d;
      if (text.textContent !== t) text.textContent = t;
      box.setAttribute('aria-label', `${d}先、${t}`);
    };
    up(); c.live(up);
    return box;
  }
  function floatBanner(it) {
    const tone = c.val(it.tone) || 'info';
    const ic = { info: 'info.circle', warning: 'exclamationmark.triangle', critical: 'exclamationmark', positive: 'checkmark.circle' }[tone] || 'info.circle';
    const t = h('div', { class: 'b-text' });
    liveText(t, it.text);
    const b = h('div', { class: `banner ${tone} t02-banner glass`, role: 'status' }, sym(ic), t);
    if (it.tap) pressable(b, () => c.act(it));
    return b;
  }

  function searchItem(it) {
    const input = h('input', { type: 'search', placeholder: c.val(it.placeholder) || '検索', 'aria-label': c.val(it.placeholder) || '検索', enterkeyhint: 'search' });
    const mic = it.voice ? h('button', { class: 't02-mic', 'aria-label': '声で検索' }, sym('mic')) : null;
    const field = h('div', { class: 'search t02-field', role: 'search' }, sym('magnifyingglass'), input, mic);
    const cancel = h('button', { class: 't02-cancel' }, 'キャンセル');
    const row = h('div', { class: 't02-search' }, field, cancel);
    // 声で探している間の帯（聞いています［やめる］）。聞き取った言葉は欄に入る
    const stop = h('button', { class: 't02-listen-stop' }, 'やめる');
    const band = h('div', { class: 't02-listen', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'l-wave', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), h('span', { class: 'l-text' }, '聞いています'), stop);
    const wrap = h('div', { class: 't02-search-wrap' }, row, band);
    let t = null, listening = false;
    const setListen = (on) => { listening = on; row.classList.toggle('listening', on); wrap.classList.toggle('listening', on); input.placeholder = on ? '聞いています…' : c.val(it.placeholder) || '検索'; };
    pressable(stop, () => setListen(false));
    const send = (v) => c.act(it, null, 'change', v);
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => send(input.value.trim()), 250); });
    input.addEventListener('focus', () => { searchOpen = true; row.classList.add('open'); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(t); send(input.value.trim()); input.blur(); searchOpen = false; } });
    pressable(field, () => { searchOpen = true; row.classList.add('open'); input.focus(); }); field.classList.remove('pressable');
    pressable(cancel, () => {
      input.value = ''; send(''); input.blur(); searchOpen = false; setListen(false); row.classList.remove('open');
      const cat = rest.find((x) => x.type === 'ui.choice' && x.mode === 'chips');
      if (cat?.id && rt.ui[cat.id]?.value) c.act(cat, null, 'change', '');
      sheetState.sig = '';
    });
    if (mic) pressable(mic, () => { setListen(!listening); searchOpen = true; row.classList.add('open'); });
    // 声（模擬の say）: 検索欄を開いている時だけ受ける
    const off = rt.on('sim.speech', (p) => {
      if (!row.isConnected) { off(); return; }
      if (!searchOpen && !listening) return;
      input.value = String(p?.text || '').replace(/[。．]$/, '');
      setListen(false);
      send(input.value.trim()); searchOpen = false; input.blur(); sheetState.sig = '';
    });
    // 部品の側で決まった言葉（チップを押した時など）を欄に映す
    const target = typeof it.target === 'string' ? rt.nodes.get(it.target) : null;
    c.live(() => {
      const q = target?.out.query;
      if (document.activeElement !== input && typeof q === 'string' && input.value !== q) input.value = q;
      row.classList.toggle('open', searchOpen || !!input.value);
      // オフライン: 検索はクラウドが要るので、その場所に「オフラインでは使えません」（§5.13、CRITIQUE-r2 U-12）。保存した場所などは使える
      const off = !!rt.net?.offline;
      if (off !== field.classList.contains('offline')) {
        field.classList.toggle('offline', off); input.disabled = off;
        input.placeholder = off ? '検索はオフラインでは使えません' : c.val(it.placeholder) || '検索';
        if (mic) mic.disabled = off;
      }
    });
    return wrap;
  }

  function rowsFor(it) {
    if (isExpr(it.source)) { const v = c.val(it.source); return Array.isArray(v) ? v : []; }
    return runQuery(c, it.source) || [];
  }
  function listItem(it) {
    const box = h('div', { class: `t02-list t02-list-${it.style || 'plain'}` });
    const startBtn = it.style === 'cards' ? rest.find((b) => b.type === 'ui.button' && c.val(b.role) === 'primary' && b.icon !== 'xmark') : null;
    let sig = null;
    const draw = (force) => {
      const rows = rowsFor(it);
      const s = JSON.stringify(rows.map((r) => [r.id, r.title, r.name, r.subtitle, r.selected, r.note, r.value, r.label]));
      if (!force && s === sig) return;
      sig = s;
      const title = it.title ? String(c.val(it.title) ?? '') : '';
      const kids = rows.map((r) => {
        const sc = { row: r }, R = it.row || {};
        const v = (k, d) => (R[k] != null ? c.val(R[k], sc) : d);
        const tap = it.tap ? () => c.act(it, { row: r }) : null;
        if (it.style === 'grid') return tile(v('title', r.name), v('subtitle', ''), v('thumb', 'mappin'), tap);
        if (it.style === 'cards') return compareRow(r, v('title', r.title), v('subtitle', ''), v('trailing', ''), (R.badges || []).map((b) => c.val(b, sc)).flat(), tap, startBtn);
        return plainRow(v('title', r.name ?? r.title ?? ''), v('subtitle', ''), v('thumb', null), tap, it.style === 'compact');
      });
      const inner = it.style === 'grid' ? h('div', { class: 't02-tiles' }, kids) : it.style === 'cards' ? h('div', { class: 'inset t02-cards', role: 'list' }, kids) : h('div', { class: 'inset', role: 'list' }, kids);
      box.replaceChildren(title ? h('h2', { class: 't02-h' }, title) : '', rows.length ? inner : it.empty ? h('p', { class: 't02-note' }, String(c.val(it.empty))) : '');
      box.style.display = rows.length || it.empty ? '' : 'none';
    };
    draw(true);
    c.live(() => draw(false));
    c.onData(() => draw(true));
    return h('div', {}, box);
  }
  function tile(title, sub, icn, tap) {
    const b = h('button', { class: 't02-tile', role: 'listitem', 'aria-label': [title, sub].filter(Boolean).join('、') }, h('span', { class: 't-sym' }, sym(icn || 'mappin')), h('span', { class: 't-title' }, title ?? ''), sub ? h('span', { class: 't-sub num' }, sub) : null);
    if (tap) pressable(b, tap);
    return b;
  }
  function plainRow(title, sub, icn, tap, compact) {
    const r = h(tap ? 'button' : 'div', { class: `row t02-row ${compact ? 'compact' : ''}`, role: 'listitem', 'aria-label': [title, sub].filter(Boolean).join('、') });
    if (icn) { r.append(h('span', { class: `lead ${compact ? 'plain-sym' : 'circle-sym'}` }, sym(icn))); r.style.setProperty('--sep-left', '62px'); }
    const main = h('span', { class: 'main' }, compact ? h('span', { class: 'subtitle cap' }, title ?? '') : h('span', { class: 'title' }, title ?? ''));
    if (sub) main.append(h('span', { class: compact ? 'title' : 'subtitle' }, sub));
    r.append(main);
    if (tap) pressable(r, tap);
    return r;
  }
  function compareRow(r, title, sub, trailing, badges, tap, go) {
    const chain = h('span', { class: 'c-chain' });
    badges.filter(Boolean).forEach((b, i) => {
      if (i) chain.append(h('span', { class: 'c-sep', 'aria-hidden': 'true' }, sym('chevron.right')));
      chain.append(typeof b === 'object' ? h('span', { class: 'c-leg' }, sym(b.icon || 'circle'), h('span', { class: 'num' }, b.text ?? '')) : h('span', { class: 'c-leg' }, String(b)));
    });
    const main = h('span', { class: 'c-main' },
      h('span', { class: 'c-top' }, h('span', { class: 'c-title num' }, title ?? ''), trailing ? h('span', { class: 'c-note' }, trailing) : null),
      sub ? h('span', { class: 'c-sub num' }, sub) : null, badges.filter(Boolean).length ? chain : null);
    const el2 = h(tap ? 'div' : 'div', { class: `row t02-cmp ${r.selected ? 'on' : ''}`, role: 'listitem', 'aria-selected': tap ? String(!!r.selected) : null, 'aria-label': [title, sub, trailing].filter(Boolean).join('、') }, main);
    // 「出発」は下端の 1 つだけ（同じ画面に塗りの主ボタンを 2 つ置かない。CRITIQUE-r2 V-33・U-26）。行は選ぶだけ
    if (false && r.selected && go && (go.when == null || c.test(go.when))) {
      const b = h('button', { class: 't02-cmp-go', 'aria-label': `${title}の道で${c.val(go.label) || '出発'}` }, String(c.val(go.label) || '出発'));
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      pressable(b, () => c.act(go));
      el2.append(b);
    }
    if (tap) pressable(el2, tap);
    return el2;
  }

  function cardItem(it, close) {
    const t = h('div', { class: 'k-title' }), s = h('div', { class: 'k-text' });
    liveText(t, it.title ?? ''); liveText(s, it.text ?? '');
    if (it.kind !== 'header') return h('div', { class: 'inset t02-card' }, t, s);
    const head = h('div', { class: 't02-head' }, h('div', { class: 'k-main' }, t, s));
    if (close) { const b = h('button', { class: 't02-close', 'aria-label': c.val(close.label) || '閉じる' }, sym('xmark')); pressable(b, () => c.act(close)); head.append(b); }
    return head;
  }
  function buttonItem(it) {
    const role = c.val(it.role) || 'secondary';
    const label = h('span', { class: 'label' }); liveText(label, it.label);
    if (it.icon === 'xmark') { const b = h('button', { class: 't02-close solo', 'aria-label': String(c.val(it.label) || '閉じる') }, sym('xmark')); pressable(b, () => c.act(it)); return h('div', { class: 't02-close-wrap' }, b); }
    if (role === 'secondary' && it.icon) {
      const r = h('button', { class: 'row t02-row action', role: 'listitem' }, h('span', { class: 'lead circle-sym' }, sym(c.val(it.icon))), h('span', { class: 'main' }, h('span', { class: 'title' }, label)), h('span', { class: 'chev' }, sym('chevron.right')));
      pressable(r, () => c.act(it));
      return h('div', { class: 'inset t02-action' }, r);
    }
    const b = h('button', { class: `btn ${role === 'primary' ? 'primary big' : role === 'destructive' ? 'destructive' : 'secondary'} block` }, it.icon ? sym(c.val(it.icon)) : null, label);
    pressable(b, () => c.act(it));
    return h('div', { class: 't02-btn' }, b);
  }
  function buttonRow(it) {
    const box = h('div', { class: 't02-acts', role: 'group' });
    const items = Array.isArray(it.items) ? it.items : c.val(it.items) || [];
    for (const b of items) {
      const label = h('span', { class: 'a-label' }); liveText(label, b.label);
      const ic = h('span', { class: 'a-sym' });
      const btn = h('button', { class: `t02-act ${b.role === 'primary' ? 'primary' : ''}` }, ic, label);
      let lastIc = '';
      const up = () => { const n = String(c.val(b.icon) || 'circle'); if (n !== lastIc) { lastIc = n; ic.replaceChildren(sym(n)); } btn.setAttribute('aria-label', label.textContent); };
      up(); c.live(up);
      pressable(btn, () => c.exec(b.tap));
      box.append(btn);
    }
    return box;
  }
  function choiceItem(it) {
    const box = h('div', { class: `t02-choice ${it.mode === 'chips' ? 'chips-mode' : ''}` });
    const items = (c.val(it.items) || []).map(String);
    let cur;
    const value = () => (it.bind ? c.val(it.bind) : null) ?? rt.ui[it.id]?.value ?? (it.mode === 'chips' ? '' : items[0]);
    const draw = () => {
      cur = value();
      let node;
      if (it.mode === 'chips') {
        node = h('div', { class: 'chips', role: 'group', 'aria-label': c.val(it.title) || null });
        for (const x of items) {
          const on = x === cur;
          const b = h('button', { class: `chip ${on ? 'on' : ''}`, 'aria-pressed': String(on) }, CAT_ICON[x] ? sym(CAT_ICON[x]) : null, x);
          pressable(b, () => c.act(it, null, 'change', on ? '' : x));
          node.append(b);
        }
      } else node = segment(items, { value: cur, a11y: c.val(it.title) || null, onChange: (v) => c.act(it, null, 'change', v) });
      box.replaceChildren(it.title && it.mode === 'chips' ? h('h2', { class: 't02-h' }, String(c.val(it.title))) : '', node);
    };
    draw();
    c.live(() => { if (value() !== cur) draw(); });
    return box;
  }
  function photoStrip(it) {
    const box = h('div', { class: 't02-photos', role: 'list', 'aria-label': '写真' });
    let sig = null;
    const up = () => {
      const v = isExpr(it.source) ? c.val(it.source) : runQuery(c, it.source);
      const arr = Array.isArray(v) ? v : [];
      const s = JSON.stringify(arr) + view.theme;
      if (s === sig) return; sig = s;
      box.classList.toggle('is-empty', !arr.some((p) => p.url || p.kind === 'map'));
      box.replaceChildren(...arr.map((p) => {
        if (p.kind === 'map') {
          const t = h('div', { class: 't02-photo', role: 'listitem', 'aria-label': p.label || '地図' });
          t.innerHTML = city.renderSVG({ width: 148, height: 110, center: { x: p.x, y: p.y }, zoom: p.zoom || 2, theme: view.theme === 'dark' ? 'dark' : 'light', style: p.style || 'standard', pins: [{ x: p.x, y: p.y, id: 'p' }], labels: (p.zoom || 2) < 1.2 });
          if (p.label) t.append(h('span', { class: 'p-cap' }, p.label));
          return t;
        }
        if (p.kind === 'add') { const b = h('button', { class: 't02-photo add', 'aria-label': p.label || '写真を追加' }, sym('plus'), h('span', {}, p.label || '写真を追加')); pressable(b, () => c.act(it)); return b; }
        return h('div', { class: 't02-photo', role: 'listitem' }, p.url ? h('img', { src: p.url, alt: p.label || '', loading: 'lazy', decoding: 'async' }) : '');
      }));
    };
    up(); c.live(() => { if (box.parentElement?.style.display !== 'none') up(); });
    return box;
  }
  /** 0 件（土台の空の状態 §13.5 と同じ形: 中央の記号＋見出し＋説明＋次の手） */
  function textItem(it, act) {
    const box = h('div', { class: 't02-empty' });
    let sig = null;
    const up = () => {
      const title = it.title ? String(c.val(it.title) ?? '') : '', body = String(c.val(it.text) ?? '');
      const showAct = act ? act.when == null || c.test(act.when) : false;
      const k = `${title}|${body}|${showAct}`;
      if (k === sig) return; sig = k;
      box.replaceChildren(emptyState({ iconName: 'magnifyingglass', title: title || body, body: title ? body : null, action: showAct ? { label: String(c.val(act.label) ?? ''), onTap: () => c.act(act) } : null }));
    };
    up(); c.live(up);
    return box;
  }
  function metricRow(it, endBtn) {
    const items = Array.isArray(it.items) ? it.items : [{ value: it.value, label: it.label }];
    const box = h('div', { class: 't02-metrics', role: 'group' });
    for (const m of items) {
      const v = h('span', { class: 'm-v num' }), l = h('span', { class: 'm-l' });
      liveText(v, m.value); liveText(l, m.label ?? '');
      box.append(h('div', { class: 't02-m' }, v, l));
    }
    if (endBtn) {
      const role = c.val(endBtn.role) || 'secondary';
      const b = h('button', { class: `btn ${role === 'destructive' ? 'destructive' : 'secondary'} t02-end` }, h('span', { class: 'label' }, String(c.val(endBtn.label) ?? '終了')));
      pressable(b, () => c.act(endBtn));
      box.append(place(endBtn, b));
    }
    return box;
  }
  function goButton(it) {
    const b = h('button', { class: 't02-go glass tint' }, it.icon ? sym(c.val(it.icon)) : null, h('span', { class: 'label' }));
    liveText(b.querySelector('.label'), it.label);
    pressable(b, () => c.act(it));
    return b;
  }
  function barButton(it) {
    const prim = it.role === 'primary';
    const label = h('span', { class: 'b-label' }); liveText(label, it.label);
    const b = h('button', { class: `t02-bbtn ${prim ? 'primary' : ''}` }, it.icon ? sym(c.val(it.icon)) : null, label);
    pressable(b, () => (it.tap ? c.exec(it.tap) : null));
    return b;
  }
});
