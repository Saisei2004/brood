// 架空の日本の街の地図（依存なし・ネットワークなし）。
// createCity(seed) で決定的に街を作り、city.renderSVG(opts) で SVG 文字列を返す。
// 座標はメートル。x 右・y 下。街は中心 (0,0)、約 3000m 四方。

const FONT = "-apple-system, 'SF Pro Text', 'Inter', 'Noto Sans JP', system-ui, sans-serif";
const HALF_W = { major: 8, minor: 3, path: 1.2 };
const RIVER_HW = 26;
const BANK_W = 20;
const RAIL_CLEAR = 10;

// ---------------------------------------------------------------- 乱数・ノイズ
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashInt(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9E3779B1) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
function makeNoise(seed) {
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const h = (i, j) => hashInt(seed, i, j) / 4294967296;
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const u = fade(x - xi), v = fade(y - yi);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return ((a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v) * 2 - 1;
  };
}
function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];

// ---------------------------------------------------------------- 幾何
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  let t = l > 0 ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
  t = clamp(t, 0, 1);
  const x = ax + dx * t - px, y = ay + dy * t - py;
  return x * x + y * y;
}
function segT(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  return l > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0;
}
function segIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const qx = cx - ax, qy = cy - ay;
  const t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
  const e = 1e-7;
  if (t < -e || t > 1 + e || u < -e || u > 1 + e) return null;
  return { t: clamp(t, 0, 1), u: clamp(u, 0, 1) };
}
function segSegDist(a, b, c, d) {
  if (segIntersect(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y)) return 0;
  return Math.sqrt(Math.min(
    segDist2(a.x, a.y, c.x, c.y, d.x, d.y), segDist2(b.x, b.y, c.x, c.y, d.x, d.y),
    segDist2(c.x, c.y, a.x, a.y, b.x, b.y), segDist2(d.x, d.y, a.x, a.y, b.x, b.y)));
}
function polyArea(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.x * b.y - b.x * a.y; }
  return s / 2;
}
// 各辺を内側へ d[i] だけずらした多角形（ほぼ凸の多角形向け）
function insetPoly(p, d) {
  const n = p.length, sgn = polyArea(p) > 0 ? 1 : -1;
  const lines = [];
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    let dx = b.x - a.x, dy = b.y - a.y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    // y 下向き座標で面積>0 は時計回り。内向きの法線
    const nx = -dy * sgn, ny = dx * sgn;
    lines.push({ x: a.x + nx * d[i], y: a.y + ny * d[i], dx, dy, nx, ny });
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i - 1 + n) % n], L2 = lines[i];
    const den = L1.dx * L2.dy - L1.dy * L2.dx;
    if (Math.abs(den) < 0.05) {
      const dd = d[i];
      out.push({ x: p[i].x + L2.nx * dd, y: p[i].y + L2.ny * dd });
    } else {
      const qx = L2.x - L1.x, qy = L2.y - L1.y;
      const t = (qx * L2.dy - qy * L2.dx) / den;
      out.push({ x: L1.x + L1.dx * t, y: L1.y + L1.dy * t });
    }
  }
  if (polyArea(out) * polyArea(p) <= 0) return null;
  return out;
}
function bilinear(q, u, v) {
  const a = q[0], b = q[1], c = q[2], d = q[3];
  return {
    x: (1 - u) * (1 - v) * a.x + u * (1 - v) * b.x + u * v * c.x + (1 - u) * v * d.x,
    y: (1 - u) * (1 - v) * a.y + u * (1 - v) * b.y + u * v * c.y + (1 - u) * v * d.y,
  };
}
function resample(pts, step) {
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    let s = step - carry;
    while (s < l) { out.push({ x: a.x + (b.x - a.x) * s / l, y: a.y + (b.y - a.y) * s / l }); s += step; }
    carry = l - (s - step);
  }
  const last = pts[pts.length - 1], pl = out[out.length - 1];
  if (Math.hypot(last.x - pl.x, last.y - pl.y) > step * 0.3) out.push({ x: last.x, y: last.y });
  else out[out.length - 1] = { x: last.x, y: last.y };
  return out;
}
function offsetPolyline(pts, d) {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y; const l = Math.hypot(dx, dy) || 1;
    return { x: p.x - (dy / l) * d, y: p.y + (dx / l) * d };
  });
}
function bezier(p0, p1, p2, p3, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, m = 1 - t;
    out.push({
      x: m * m * m * p0.x + 3 * m * m * t * p1.x + 3 * m * t * t * p2.x + t * t * t * p3.x,
      y: m * m * m * p0.y + 3 * m * m * t * p1.y + 3 * m * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}
function polylineLength(pts) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return s;
}

// 線分の格子索引
class SegIndex {
  constructor(cell = 100) { this.cell = cell; this.map = new Map(); this.segs = []; this.stamp = 0; this.marks = []; }
  key(x, y) { return (x + 2048) * 4096 + (y + 2048); }
  add(ax, ay, bx, by, ref) {
    const id = this.segs.length, c = this.cell;
    this.segs.push({ ax, ay, bx, by, ref }); this.marks.push(0);
    const x0 = Math.floor(Math.min(ax, bx) / c), x1 = Math.floor(Math.max(ax, bx) / c);
    const y0 = Math.floor(Math.min(ay, by) / c), y1 = Math.floor(Math.max(ay, by) / c);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = this.key(x, y); let b = this.map.get(k); if (!b) this.map.set(k, (b = [])); b.push(id);
    }
  }
  addPolyline(pts, ref) { for (let i = 1; i < pts.length; i++) this.add(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, ref); }
  query(x0, y0, x1, y1, cb) {
    const c = this.cell, s = ++this.stamp;
    const ix0 = Math.floor(x0 / c), ix1 = Math.floor(x1 / c), iy0 = Math.floor(y0 / c), iy1 = Math.floor(y1 / c);
    for (let x = ix0; x <= ix1; x++) for (let y = iy0; y <= iy1; y++) {
      const b = this.map.get(this.key(x, y)); if (!b) continue;
      for (const id of b) { if (this.marks[id] === s) continue; this.marks[id] = s; cb(this.segs[id], id); }
    }
  }
  nearest(x, y, maxR = 3000, filter) {
    let R = this.cell, best = null, bd = Infinity;
    while (true) {
      this.query(x - R, y - R, x + R, y + R, (s, id) => {
        if (filter && !filter(s)) return;
        const d = segDist2(x, y, s.ax, s.ay, s.bx, s.by);
        if (d < bd) { bd = d; best = { seg: s, id }; }
      });
      if ((best && Math.sqrt(bd) <= R) || R >= maxR) break;
      R *= 2;
    }
    if (!best) return null;
    return { ...best, d: Math.sqrt(bd) };
  }
  dist(x, y, maxR = 400) {
    let bd = maxR * maxR;
    this.query(x - maxR, y - maxR, x + maxR, y + maxR, (s) => {
      const d = segDist2(x, y, s.ax, s.ay, s.bx, s.by); if (d < bd) bd = d;
    });
    return Math.sqrt(bd);
  }
}

// ---------------------------------------------------------------- 名前
const DISTRICT_NAMES = ['本町', '栄町', '若葉台', '桜丘', '緑町', '旭町', '川原町', '松原', '柳町', '富士見台', '青葉町', '白山', '泉町', '寿町', '宮前', '曙町', '弥生町', '錦町', '朝日台', '野中', '向陽町', '田端', '八重町', '新田'];
const RIVER_NAMES = ['白瀬川', '青瀬川', '深見川', '千瀬川', '鳴沢川', '早緑川'];
const ROAD_FAMOUS = ['中央通り', '駅前通り', '市役所通り', '本町通り', '大橋通り', '学園通り'];
const MINOR_NAMES = ['さくら通り', 'けやき通り', 'いちょう通り', 'すずかけ通り', 'もみじ通り', 'ひばり通り'];
const SHOP_NAMES = ['青果 まるた', 'ベーカリー こむぎ', '酒店 やまぶき', '花屋 すずらん', '金物 かどや', '惣菜 ひなた', '文具 しおり', '豆腐店 しらゆき', '精肉 たちばな', '鮮魚 うおはま', '雑貨 ほたる', '米穀 いなほ'];
const CAFE_NAMES = ['喫茶 ひだまり', '珈琲 みなも', 'カフェ つむぎ', '喫茶 こもれび', '茶房 あおい', '珈琲 ともしび', 'カフェ ゆずりは', '甘味処 わかば'];

// ---------------------------------------------------------------- 配色
const PAL_LIGHT = {
  land: '#F5F3EE', block: '#EDEAE3', building: '#E1DDD5', buildingStroke: '#D3CEC4',
  park: '#D3E6C3', forest: '#C6DDB5', bank: '#E0EBD3', school: '#EEE7DA', field: '#E4D9C2', hospital: '#F2E4E2', sport: '#E5ECDC', station: '#E8E5DF', stationBld: '#D4CFC6', farm: '#EDEFE2', farm2: '#E8EBDB',
  water: '#AFD1E8', waterText: '#4B7BA0',
  minor: '#FFFFFF', minorCase: '#E0DAD0', major: '#F9EAC1', majorCase: '#DDBE7E', path: '#FFFFFF', pathOnLand: '#DCD6CB', bridgeCase: '#C9C2B6',
  rail: '#ADA9A1', railInner: '#F5F3EE',
  text: '#3A3A3C', text2: '#76726B', roadText: '#6A655C', parkText: '#4A7838', halo: '#F5F3EE',
  poi: { park: '#5D9A48', station: '#5A5A5F', school: '#A9773C', shop: '#D27E2B', cafe: '#94684A', gym: '#5874C2', hospital: '#D2554D', shrine: '#BD5539' },
  routeCase: '#FFFFFF', userRing: '#FFFFFF', userShadow: 'rgba(0,0,0,0.16)', pinStroke: '#FFFFFF',
};
const PAL_DARK = {
  land: '#1E1E20', block: '#232326', building: '#2E2E32', buildingStroke: '#38383D',
  park: '#1E3125', forest: '#1B2D20', bank: '#1F2A22', school: '#272522', field: '#2D2A24', hospital: '#2E2326', sport: '#222B24', station: '#29292D', stationBld: '#3A3A3F', farm: '#1F2320', farm2: '#222721',
  water: '#1E3850', waterText: '#7FA5C4',
  minor: '#38383D', minorCase: '#28282B', major: '#585346', majorCase: '#2B2A27', path: '#36363A', pathOnLand: '#333337', bridgeCase: '#4B4B51',
  rail: '#58585E', railInner: '#1E1E20',
  text: '#E4E4E7', text2: '#A2A2A8', roadText: '#B3B0A8', parkText: '#8CBA79', halo: '#1E1E20',
  poi: { park: '#6CAA58', station: '#9C9CA2', school: '#C79457', shop: '#E09A4F', cafe: '#B98A67', gym: '#7F95DA', hospital: '#E27069', shrine: '#D36E55' },
  routeCase: '#000000', userRing: '#FFFFFF', userShadow: 'rgba(0,0,0,0.5)', pinStroke: '#FFFFFF',
};
function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgbToHex(r, g, b) { return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase(); }
function mixHex(a, b, t) { const A = hexToRgb(a), B = hexToRgb(b); return rgbToHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
function desat(h, f) { const [r, g, b] = hexToRgb(h); const l = 0.299 * r + 0.587 * g + 0.114 * b; return rgbToHex(l + (r - l) * f, l + (g - l) * f, l + (b - l) * f); }
const NOT_SURFACE = new Set(['text', 'text2', 'roadText', 'parkText', 'waterText', 'routeCase', 'userRing', 'userShadow', 'pinStroke', 'halo', 'land', 'railInner']);
function mutedPalette(P) {
  const out = { ...P, poi: {} };
  for (const k of Object.keys(P)) {
    if (k === 'poi' || typeof P[k] !== 'string' || !P[k].startsWith('#')) continue;
    if (NOT_SURFACE.has(k)) { out[k] = desat(P[k], 0.35); continue; }
    out[k] = mixHex(desat(P[k], 0.3), P.land, 0.35);
  }
  out.land = P.land; out.railInner = P.land; out.halo = P.land;
  for (const k of Object.keys(P.poi)) out.poi[k] = desat(P.poi[k], 0.45);
  return out;
}
// 位置ゲーム（p01）の地図: 道・街区・地の明るさを 3 段に分け、緑と水を少し濃く（色を落としても霞ませない）
const PAL_GAME_LIGHT = {
  ...PAL_LIGHT,
  land: '#DCE7D3', block: '#CEDBC3', building: '#BCC9B1', buildingStroke: '#ABB99F',
  park: '#A6D48A', forest: '#93C67A', bank: '#C7E1B3', school: '#D6DEC9', field: '#D3D6AE', hospital: '#DED6CF', sport: '#C6DDB2', station: '#D2D7CB', stationBld: '#BAC2B2', farm: '#CFDDB9', farm2: '#C7D8AF',
  water: '#7DBDE8', minor: '#FFFFFF', minorCase: '#B9C5AE', major: '#FFF4D2', majorCase: '#CDBF8E', path: '#F6F9F1', pathOnLand: '#BFCAB4', bridgeCase: '#ADB8A2',
  rail: '#9EA697', railInner: '#DCE7D3', halo: '#DCE7D3',
};
const PAL_GAME_DARK = {
  ...PAL_DARK,
  land: '#18222C', block: '#1D2934', building: '#25333F', buildingStroke: '#2D3C4A',
  park: '#1B3A2E', forest: '#18352A', bank: '#1B3029', school: '#212C33', field: '#26302B', hospital: '#2A2830', sport: '#1D3329', station: '#232E38', stationBld: '#33414E', farm: '#1B2C26', farm2: '#1E3029',
  water: '#163E60', minor: '#3B4C5D', minorCase: '#141C24', major: '#4F6072', majorCase: '#141C24', path: '#334352', pathOnLand: '#2C3A47', bridgeCase: '#46586A',
  rail: '#4A5868', railInner: '#18222C', halo: '#18222C',
};
const PALETTES = {
  'light:standard': PAL_LIGHT, 'dark:standard': PAL_DARK,
  'light:muted': mutedPalette(PAL_LIGHT), 'dark:muted': mutedPalette(PAL_DARK),
  'light:game': PAL_GAME_LIGHT, 'dark:game': PAL_GAME_DARK,
};

// ---------------------------------------------------------------- 文字
function textWidth(s, fs, ls = 0) {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 0x80) w += ch === ' ' ? 0.3 : (/[0-9A-Z]/.test(ch) ? 0.62 : 0.55);
    else if (c >= 0xFF61 && c <= 0xFF9F) w += 0.55;
    else w += 1.0;
  }
  const n = [...s].length;
  return w * fs + ls * fs * Math.max(0, n - 1);
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f1 = (v) => Math.round(v * 10) / 10;

// ================================================================ 街を作る
export function createCity(seed = 1) {
  seed = (Number(seed) >>> 0) || 1;
  const rng = mulberry32(hashInt(seed, 1));
  const nz = [1, 2, 3, 4, 5].map((k) => makeNoise(hashInt(seed, 100 + k)));
  const EXT = 1750; // 市街地の外周の目安
  const EXT2 = 2900; // 郊外（田畑）まで含めた生成範囲
  const bounds = { minX: -1500, minY: -1500, maxX: 1500, maxY: 1500 };

  // ---- 川（東西にゆるく蛇行）
  const ry0 = (rng() - 0.5) * 500, rp1 = rng() * 6.28, rp2 = rng() * 6.28;
  const riverY = (x) => ry0 + 170 * Math.sin(x / 820 + rp1) + 55 * Math.sin(x / 310 + rp2);
  const riverPts = [];
  for (let x = -3300; x <= 3300; x += 20) riverPts.push({ x, y: riverY(x) });
  const riverIdx = new SegIndex(80); riverIdx.addPolyline(riverPts, 'river');
  const riverDist = (x, y, m = 400) => riverIdx.dist(x, y, m);

  // ---- 鉄道（斜めに縦断）
  const railSign = rng() < 0.5 ? -1 : 1;
  const rx0 = (rng() < 0.5 ? -1 : 1) * (200 + rng() * 380);
  const rslope = railSign * (0.22 + rng() * 0.18), rp3 = rng() * 6.28;
  const railPts = [];
  for (let y = -3300; y <= 3300; y += 20) railPts.push({ x: rx0 + rslope * y + 110 * Math.sin(y / 950 + rp3), y });
  const railIdx = new SegIndex(80); railIdx.addPolyline(railPts, 'rail');
  const railDist = (x, y, m = 400) => railIdx.dist(x, y, m);

  // ---- 格子（少し回して、ゆるく歪ませる）
  const theta = (rng() - 0.5) * 0.26;
  const us = [], vs = [];
  for (let u = -3400; u <= 3400; u += 88 + rng() * 52) us.push(u);
  for (let v = -3400; v <= 3400; v += 62 + rng() * 34) vs.push(v);
  const NU = us.length, NV = vs.length;
  const ct = Math.cos(theta), st = Math.sin(theta);
  const warp = (x, y) => ({
    x: x + 80 * nz[0](x / 760, y / 760) + 11 * nz[2](x / 210, y / 210),
    y: y + 80 * nz[1](x / 760, y / 760) + 11 * nz[3](x / 210, y / 210),
  });
  const nodes = new Array(NU * NV).fill(null);
  const NI = (i, j) => i * NV + j;
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const p = warp(us[i] * ct - vs[j] * st, us[i] * st + vs[j] * ct);
    if (Math.abs(p.x) <= EXT2 + 160 && Math.abs(p.y) <= EXT2 + 160) nodes[NI(i, j)] = p;
  }
  const node = (i, j) => (i >= 0 && j >= 0 && i < NU && j < NV ? nodes[NI(i, j)] : null);
  const isUrban = (x, y) => Math.pow(Math.pow(Math.abs(x), 2.6) + Math.pow(Math.abs(y), 2.6), 1 / 2.6) < 1820 + 260 * nz[4](x / 760 + 9.1, y / 760 - 3.7) + 70 * nz[3](x / 230 - 4.2, y / 230 + 7.7);
  const inCore = (p, m = 1550) => Math.abs(p.x) < m && Math.abs(p.y) < m;

  // ---- 幹線（格子の行2本・列1〜2本）
  function lineNodes(isRow, k) {
    const out = [];
    if (isRow) for (let i = 0; i < NU; i++) { const p = node(i, k); if (p) out.push(p); }
    else for (let j = 0; j < NV; j++) { const p = node(k, j); if (p) out.push(p); }
    return out;
  }
  function centerOf(pts, axis) { // axis='x' → 線上で x が 0 に近い点
    let best = null, bd = Infinity;
    for (const p of pts) { const d = Math.abs(p[axis]); if (d < bd) { bd = d; best = p; } }
    return best;
  }
  const rowInfo = [];
  for (let j = 0; j < NV; j++) {
    const pts = lineNodes(true, j).filter((p) => inCore(p, 1600));
    if (pts.length < 12) continue;
    const c = centerOf(pts, 'x');
    if (Math.abs(c.y) > 1150) continue;
    let mr = Infinity; for (const p of pts) mr = Math.min(mr, riverDist(p.x, p.y, 300));
    rowInfo.push({ j, y: c.y, mr, north: c.y < riverY(c.x) });
  }
  const majorRows = new Set();
  {
    const pickRow = (list) => {
      const ok = shuffle(list.filter((r) => r.mr > 150 && [...majorRows].every((j) => Math.abs(rowInfo.find((q) => q.j === j).y - r.y) > 550)), rng);
      if (ok.length) return ok[0];
      const fb = list.filter((r) => [...majorRows].every((j) => Math.abs(rowInfo.find((q) => q.j === j).y - r.y) > 450)).sort((a, b) => b.mr - a.mr);
      return fb[0];
    };
    const n = pickRow(rowInfo.filter((r) => r.north)); if (n) majorRows.add(n.j);
    const s = pickRow(rowInfo.filter((r) => !r.north)); if (s) majorRows.add(s.j);
    while (majorRows.size < 2) { const r = pickRow(rowInfo); if (!r) break; majorRows.add(r.j); }
  }
  const colInfo = [];
  for (let i = 0; i < NU; i++) {
    const pts = lineNodes(false, i).filter((p) => inCore(p, 1600));
    if (pts.length < 12) continue;
    const c = centerOf(pts, 'y');
    if (Math.abs(c.x) > 1050) continue;
    colInfo.push({ i, x: c.x });
  }
  const majorCols = new Set();
  {
    const want = rng() < 0.55 ? 2 : 1;
    for (const c of shuffle(colInfo.slice(), rng)) {
      if (majorCols.size >= want) break;
      // 鉄道と並びすぎない
      const pts = lineNodes(false, c.i).filter((p) => inCore(p, 1400));
      let near = 0; for (const p of pts) if (railDist(p.x, p.y, 200) < 120) near++;
      if (near > 3) continue;
      if ([...majorCols].every((i) => Math.abs(colInfo.find((q) => q.i === i).x - c.x) > 750)) majorCols.add(c.i);
    }
  }
  const majorColX = [...majorCols].map((i) => colInfo.find((q) => q.i === i).x);

  // ---- 独立した道: バイパス（幹線のS字）、旧街道（斜め）、古い小道
  let bx = 0, bestGap = -1;
  for (let k = 0; k < 24; k++) {
    const x = -1000 + rng() * 2000;
    const gap = Math.min(...majorColX.map((m) => Math.abs(m - x)), 2000, Math.abs(x - rx0) + 200);
    if (gap > bestGap) { bestGap = gap; bx = x; }
  }
  const bsgn = rng() < 0.5 ? -1 : 1;
  const bypassCore = resample(bezier(
    { x: bx - 380 * bsgn, y: EXT + 150 }, { x: bx + 520 * bsgn, y: 450 },
    { x: bx - 520 * bsgn, y: -450 }, { x: bx + 380 * bsgn, y: -EXT - 150 }, 80), 28);
  // 郊外ではゆるく真っすぐ延びる
  const bypassPts = (() => {
    const a = bypassCore[0], a2 = bypassCore[1], b = bypassCore[bypassCore.length - 1], b2 = bypassCore[bypassCore.length - 2];
    const ext = (p, q, L) => { const dx = p.x - q.x, dy = p.y - q.y, l = Math.hypot(dx, dy); return resample([p, { x: p.x + dx / l * L, y: p.y + dy / l * L }], 28).slice(1); };
    return [...ext(a, a2, 1300).reverse(), ...bypassCore, ...ext(b, b2, 1300)];
  })();

  const os = -railSign * (0.55 + rng() * 0.25), ox0 = (rng() - 0.5) * 700, op = rng() * 6.28;
  const oldPts = [];
  for (let y = -EXT2 - 150; y <= EXT2 + 150; y += 25) oldPts.push({ x: ox0 + os * y + 70 * Math.sin(y / 480 + op) + 25 * nz[4](y / 160, 3.3), y });

  const indepIdx = new SegIndex(100);
  indepIdx.addPolyline(bypassPts, 'major');
  indepIdx.addPolyline(oldPts, 'minor');

  // ---- 駅（鉄道と幹線の交点）
  const stations = [];
  {
    const cands = [];
    const lines = [...[...majorRows].map((j) => lineNodes(true, j)), ...[...majorCols].map((i) => lineNodes(false, i)), bypassPts];
    lines.forEach((pts, li) => {
      for (let a = 1; a < pts.length; a++) for (let b = 1; b < railPts.length; b++) {
        const p = pts[a - 1], q = pts[a], r = railPts[b - 1], s = railPts[b];
        if (Math.max(p.x, q.x) < Math.min(r.x, s.x) || Math.min(p.x, q.x) > Math.max(r.x, s.x)) continue;
        if (Math.max(p.y, q.y) < Math.min(r.y, s.y) || Math.min(p.y, q.y) > Math.max(r.y, s.y)) continue;
        const hit = segIntersect(p.x, p.y, q.x, q.y, r.x, r.y, s.x, s.y);
        if (!hit) continue;
        const x = r.x + (s.x - r.x) * hit.u, y = r.y + (s.y - r.y) * hit.u;
        if (!inCore({ x, y }, 1200) || riverDist(x, y) < 220) continue;
        cands.push({ x, y, ang: Math.atan2(s.y - r.y, s.x - r.x), li, score: Math.hypot(x, y) });
      }
    });
    cands.sort((a, b) => a.score - b.score);
    for (const c of cands) {
      if (stations.length >= 2) break;
      if (stations.every((s) => Math.hypot(s.x - c.x, s.y - c.y) > 750)) stations.push(c);
    }
  }
  // 駅は線路の上で少しずらし、交差点にかぶせない（ホームの中心）
  for (const s of stations) { const dx = Math.cos(s.ang), dy = Math.sin(s.ang); s.x += dx * 70; s.y += dy * 70; }
  const stationNear = (x, y, m) => stations.some((s) => Math.hypot(s.x - x, s.y - y) < m);

  // ---- 格子の辺
  const H = new Array(NU * NV).fill(null), V = new Array(NU * NV).fill(null);
  const bridgeCols = new Set(majorCols);
  {
    const xs = [...majorColX, bx];
    for (const c of shuffle(colInfo.slice(), rng)) {
      if (bridgeCols.size >= majorCols.size + 3) break;
      if (xs.every((x) => Math.abs(x - c.x) > 330)) { bridgeCols.add(c.i); xs.push(c.x); }
    }
  }
  const crossLine = new Map();
  const canCross = (key) => { if (!crossLine.has(key)) crossLine.set(key, rng() < 0.3); return crossLine.get(key); };
  function makeEdge(a, b, isRow, k) {
    const major = isRow ? majorRows.has(k) : majorCols.has(k);
    const e = { cls: major ? 'major' : 'minor', removed: false, bridge: false, isRow, k };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // 川
    if (riverDist(mid.x, mid.y, 200) < RIVER_HW + 120) {
      let d = Infinity;
      riverIdx.query(Math.min(a.x, b.x) - 60, Math.min(a.y, b.y) - 60, Math.max(a.x, b.x) + 60, Math.max(a.y, b.y) + 60, (s) => {
        d = Math.min(d, segSegDist(a, b, { x: s.ax, y: s.ay }, { x: s.bx, y: s.by }));
      });
      if (d < RIVER_HW + 6) {
        if (!isRow && bridgeCols.has(k)) e.bridge = true; else e.removed = true;
      }
    }
    // 鉄道
    if (!e.removed && railDist(mid.x, mid.y, 200) < 120) {
      let d = Infinity;
      railIdx.query(Math.min(a.x, b.x) - 30, Math.min(a.y, b.y) - 30, Math.max(a.x, b.x) + 30, Math.max(a.y, b.y) + 30, (s) => {
        d = Math.min(d, segSegDist(a, b, { x: s.ax, y: s.ay }, { x: s.bx, y: s.by }));
      });
      if (d < RAIL_CLEAR) {
        if (major) e.railCross = true;
        else if (stationNear(mid.x, mid.y, 150)) e.removed = true;
        else if (canCross((isRow ? 'r' : 'c') + k)) e.railCross = true;
        else e.removed = true;
      }
    }
    // 独立した道と重なる短い辺
    if (!e.removed && !major) {
      const da = indepIdx.dist(a.x, a.y, 60), db = indepIdx.dist(b.x, b.y, 60), dm = indepIdx.dist(mid.x, mid.y, 60);
      if (dm < 14 || (da < 26 && db < 26)) e.removed = true;
    }
    // 郊外は粗い農道だけ
    if (!e.removed && !major && !isUrban(mid.x, mid.y)) {
      e.rural = true;
      const keep = (isRow ? k % 3 === 0 : k % 4 === 0) && rng() > 0.12;
      if (!keep && !(e.bridge && isUrban(a.x, a.y) !== isUrban(b.x, b.y))) e.removed = true;
    }
    // ところどころ行き止まり・まとまった街区
    if (!e.removed && !major && !e.bridge && !e.railCross && !e.rural && rng() < 0.065) e.removed = true;
    return e;
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const a = node(i, j); if (!a) continue;
    const b = node(i + 1, j); if (b) H[NI(i, j)] = makeEdge(a, b, true, j);
    const c = node(i, j + 1); if (c) V[NI(i, j)] = makeEdge(a, c, false, i);
  }
  const Hk = (i, j) => (i >= 0 && j >= 0 && i < NU && j < NV ? H[NI(i, j)] : null);
  const Vk = (i, j) => (i >= 0 && j >= 0 && i < NU && j < NV ? V[NI(i, j)] : null);
  const live = (e) => e && !e.removed;

  // ---- 街区（格子のマス）
  const cells = [];
  const cellMap = new Map();
  for (let i = 0; i < NU - 1; i++) for (let j = 0; j < NV - 1; j++) {
    const A = node(i, j), B = node(i + 1, j), C = node(i + 1, j + 1), D = node(i, j + 1);
    if (!A || !B || !C || !D) continue;
    const cx = (A.x + B.x + C.x + D.x) / 4, cy = (A.y + B.y + C.y + D.y) / 4;
    const r = Math.max(...[A, B, C, D].map((p) => Math.hypot(p.x - cx, p.y - cy)));
    const c = { i, j, pts: [A, B, C, D], cx, cy, r, use: isUrban(cx, cy) ? null : 'farm', group: null, id: cells.length };
    c.minX = Math.min(A.x, B.x, C.x, D.x); c.maxX = Math.max(A.x, B.x, C.x, D.x);
    c.minY = Math.min(A.y, B.y, C.y, D.y); c.maxY = Math.max(A.y, B.y, C.y, D.y);
    cells.push(c); cellMap.set(NI(i, j), c);
  }
  const cellAt = (i, j) => cellMap.get(NI(i, j)) || null;
  const sidesOf = (c) => [Hk(c.i, c.j), Vk(c.i + 1, c.j), Hk(c.i, c.j + 1), Vk(c.i, c.j)];
  for (const c of cells) {
    c.dRiver = riverDist(c.cx, c.cy, 500); c.dRail = railDist(c.cx, c.cy, 500); c.dIndep = indepIdx.dist(c.cx, c.cy, 500);
    c.dStation = Math.min(9999, ...stations.map((s) => Math.hypot(s.x - c.cx, s.y - c.cy)));
  }

  // ---- 地区（町名）
  const dnames = shuffle(DISTRICT_NAMES.slice(), rng);
  const districts = [];
  for (let gx = 0; gx < 4; gx++) for (let gy = 0; gy < 4; gy++) {
    let x = -1350 + gx * 900 + (rng() - 0.5) * 380, y = -1350 + gy * 900 + (rng() - 0.5) * 380;
    if (!inCore({ x, y }, 1420)) continue;
    const dr = riverDist(x, y, 300);
    if (dr < RIVER_HW + 120) { const side = y < riverY(x) ? -1 : 1; y += side * (RIVER_HW + 140 - dr); }
    districts.push({ name: dnames[districts.length], x, y });
  }
  const districtOf = (x, y) => {
    let best = districts[0], bd = Infinity;
    for (const d of districts) { const dd = Math.hypot(d.x - x, d.y - y); if (dd < bd) { bd = dd; best = d; } }
    return best.name;
  };

  // ---- 施設（マス単位）
  const groups = [];
  const usedNames = new Set();
  const uniqueName = (cands) => { for (const n of cands) if (!usedNames.has(n)) { usedNames.add(n); return n; } const n = cands[0] + '・' + usedNames.size; usedNames.add(n); return n; };
  const clean = (c) => c && !c.use && Math.abs(c.cx) < 1300 && Math.abs(c.cy) < 1300 && c.dRiver > RIVER_HW + BANK_W + 20 + c.r &&
    c.dRail > 22 + c.r && c.dIndep > c.r + 8 && c.dStation > 220 && sidesOf(c).every((e) => live(e));
  const farFromGroups = (x, y, m) => groups.every((g) => Math.hypot(g.x - x, g.y - y) > m);
  function claim(kind, list, interior, extra) {
    const x = list.reduce((s, c) => s + c.cx, 0) / list.length, y = list.reduce((s, c) => s + c.cy, 0) / list.length;
    const g = { kind, cells: list, x, y, features: [], ...extra };
    for (const c of list) { c.use = kind; c.group = g; }
    for (const e of interior) if (e) e.removed = true;
    groups.push(g);
    return g;
  }
  const order = shuffle(cells.filter((c) => clean(c)), rng);
  // 大きな公園 2×2
  {
    const cand = order.slice().sort((a, b) => Math.hypot(a.cx, a.cy) - Math.hypot(b.cx, b.cy));
    for (const c of cand) {
      const q = [c, cellAt(c.i + 1, c.j), cellAt(c.i, c.j + 1), cellAt(c.i + 1, c.j + 1)];
      if (!q.every(clean)) continue;
      const inner = [Hk(c.i, c.j + 1), Hk(c.i + 1, c.j + 1), Vk(c.i + 1, c.j), Vk(c.i + 1, c.j + 1)];
      if (inner.some((e) => !e || e.cls === 'major')) continue;
      if (Math.hypot(c.cx, c.cy) > 900 && rng() < 0.6) continue;
      claim('park', q, inner, { size: 'large' });
      break;
    }
  }
  function placeCells(kind, w, h, n, minGap, extra = {}, pref) {
    let placed = 0;
    for (const c of order) {
      if (placed >= n) break;
      const q = [];
      for (let a = 0; a < w; a++) for (let b = 0; b < h; b++) q.push(cellAt(c.i + a, c.j + b));
      if (!q.every(clean)) continue;
      const inner = [];
      if (w === 2) inner.push(Vk(c.i + 1, c.j));
      if (h === 2) inner.push(Hk(c.i, c.j + 1));
      if (inner.some((e) => !e || e.cls === 'major')) continue;
      const x = q.reduce((s, k) => s + k.cx, 0) / q.length, y = q.reduce((s, k) => s + k.cy, 0) / q.length;
      if (!farFromGroups(x, y, minGap)) continue;
      if (pref && !pref(c)) continue;
      claim(kind, q, inner, { ...extra });
      placed++;
    }
  }
  const alongMajor = (c) => sidesOf(c).some((e) => e && e.cls === 'major');
  placeCells('school', 2, 1, 1, 420, { level: 'jh' });
  placeCells('school', 1, 2, 1, 420, { level: 'jh2' });
  placeCells('school', 1, 1, 2, 420, { level: 'el' });
  placeCells('park', 2, 1, 1, 380, { size: 'medium' });
  placeCells('park', 1, 1, 2, 380, { size: 'small' });
  placeCells('shrine', 1, 1, 2, 380, {}, (c) => c.dIndep < 220 || rng() < 0.3);
  placeCells('hospital', 1, 1, 1, 380, {}, alongMajor);
  placeCells('gym', 1, 1, 1, 380, {});
  // 学校は最大3校
  {
    const sch = groups.filter((g) => g.kind === 'school');
    for (const g of sch.slice(3)) { g.kind = 'gone'; for (const c of g.cells) { c.use = null; c.group = null; } }
  }

  // 公園の中の池と小道
  const parkPaths = [];
  for (const g of groups) {
    if (g.kind !== 'park' || g.size !== 'large') continue;
    const [c00, c10, c01, c11] = g.cells;
    const ctr = c00.pts[2]; // 中央の節点
    const R = 26 + rng() * 10, ph = rng() * 6.28, ph2 = rng() * 6.28;
    const pond = [];
    const pc = { x: ctr.x + (rng() - 0.5) * 30, y: ctr.y + (rng() - 0.5) * 24 };
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      const r = R * (1 + 0.22 * Math.sin(2 * a + ph) + 0.1 * Math.sin(3 * a + ph2));
      pond.push({ x: pc.x + Math.cos(a) * r * 1.35, y: pc.y + Math.sin(a) * r });
    }
    g.features.push({ type: 'water', poly: pond });
    g.pond = { ...pc, R };
    // 池の周りを回る小道と、外の道へ出る小道
    const loop = [];
    for (let k = 0; k <= 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const r = R * (1 + 0.22 * Math.sin(2 * a + ph) + 0.1 * Math.sin(3 * a + ph2)) + 14;
      loop.push({ x: pc.x + Math.cos(a) * r * 1.3, y: pc.y + Math.sin(a) * r });
    }
    parkPaths.push(loop);
    const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    const exits = [mid(c00.pts[0], c00.pts[1]), mid(c11.pts[1], c11.pts[2]), mid(c11.pts[2], c11.pts[3]), mid(c00.pts[3], c00.pts[0])];
    for (const ex of exits) {
      let bi = 0, bd = Infinity;
      loop.forEach((p, k) => { const d = Math.hypot(p.x - ex.x, p.y - ex.y); if (d < bd) { bd = d; bi = k; } });
      const lp = loop[bi];
      const m = { x: (lp.x + ex.x) / 2 + (rng() - 0.5) * 16, y: (lp.y + ex.y) / 2 + (rng() - 0.5) * 16 };
      parkPaths.push(resample(bezier(lp, m, m, ex, 8), 6));
    }
  }

  // ---- 道の一覧（格子の連続区間＋独立した道）
  const streets = [];
  const rawStreets = []; // 内部: {cls, name, pts, indep, bridgeSegs:Set}
  const majorRowNames = shuffle(ROAD_FAMOUS.slice(), rng);
  const lineName = new Map();
  [...majorRows].forEach((j, k) => lineName.set('r' + j, k === 0 ? '中央通り' : majorRowNames.find((n) => n !== '中央通り' && n !== '駅前通り' && !usedNames.has(n))));
  for (const n of lineName.values()) usedNames.add(n);
  [...majorCols].forEach((i) => {
    // 駅に近い列は駅前通り
    const pts = lineNodes(false, i);
    let dmin = Infinity; for (const p of pts) for (const s of stations) dmin = Math.min(dmin, Math.hypot(p.x - s.x, p.y - s.y));
    const nm = dmin < 260 && !usedNames.has('駅前通り') ? '駅前通り' : majorRowNames.find((n) => !usedNames.has(n) && n !== '駅前通り');
    usedNames.add(nm); lineName.set('c' + i, nm);
  });
  {
    const mn = shuffle(MINOR_NAMES.slice(), rng);
    const cands = shuffle([...rowInfo.filter((r) => !majorRows.has(r.j) && Math.abs(r.y) < 1100).map((r) => 'r' + r.j),
      ...colInfo.filter((c) => !majorCols.has(c.i)).map((c) => 'c' + c.i)], rng);
    for (let k = 0; k < 4 && k < cands.length; k++) lineName.set(cands[k], mn[k]);
  }
  function pushStreet(cls, name, pts, indep) {
    if (pts.length < 2) return;
    rawStreets.push({ cls, name, pts, indep });
  }
  for (let j = 0; j < NV; j++) {
    let run = [];
    const cls = majorRows.has(j) ? 'major' : 'minor';
    for (let i = 0; i < NU; i++) {
      const e = Hk(i, j);
      if (live(e)) { if (!run.length) run.push(node(i, j)); run.push(node(i + 1, j)); }
      else { pushStreet(cls, lineName.get('r' + j), run, false); run = []; }
    }
    pushStreet(cls, lineName.get('r' + j), run, false);
  }
  for (let i = 0; i < NU; i++) {
    let run = [];
    const cls = majorCols.has(i) ? 'major' : 'minor';
    for (let j = 0; j < NV; j++) {
      const e = Vk(i, j);
      if (live(e)) { if (!run.length) run.push(node(i, j)); run.push(node(i, j + 1)); }
      else { pushStreet(cls, lineName.get('c' + i), run, false); run = []; }
    }
    pushStreet(cls, lineName.get('c' + i), run, false);
  }
  const riverName = pick(RIVER_NAMES, rng);
  const railName = riverName.replace('川', '') + '線';
  const bypassName = districtOf(bx, 0).replace(/(町|台)$/, '') + 'バイパス';
  const oldName = '旧' + pick(['宿場', '松並', '白坂', '早瀬', '霞', '朝霧'], rng) + '街道';
  pushStreet('major', bypassName, bypassPts, true);
  pushStreet('minor', oldName, oldPts, true);
  // 川沿いの遊歩道
  for (const side of [-1, 1]) {
    const pts = offsetPolyline(riverPts, side * (RIVER_HW + 13)).filter((p) => Math.abs(p.x) < EXT2 + 100);
    pushStreet('path', undefined, pts, true);
  }
  for (const pp of parkPaths) pushStreet('path', undefined, pp, true);
  // 古い小道（斜めに抜ける細道）2本
  for (let k = 0; k < 2; k++) {
    for (let tries = 0; tries < 40; tries++) {
      const i = 4 + Math.floor(rng() * (NU - 8)), j = 4 + Math.floor(rng() * (NV - 8));
      const a = node(i, j); const di = 3 + Math.floor(rng() * 3), dj = (rng() < 0.5 ? -1 : 1) * (4 + Math.floor(rng() * 3));
      const b = node(i + di, j + dj);
      if (!a || !b || !inCore(a, 1300) || !inCore(b, 1300)) continue;
      const m1 = { x: a.x + (b.x - a.x) * 0.33 + (rng() - 0.5) * 60, y: a.y + (b.y - a.y) * 0.33 + (rng() - 0.5) * 60 };
      const m2 = { x: a.x + (b.x - a.x) * 0.66 + (rng() - 0.5) * 60, y: a.y + (b.y - a.y) * 0.66 + (rng() - 0.5) * 60 };
      const pts = resample(bezier(a, m1, m2, b, 20), 15); pts[0] = a; pts[pts.length - 1] = b;
      let bad = false;
      for (const p of pts) {
        if (riverDist(p.x, p.y, 200) < RIVER_HW + 30 || railDist(p.x, p.y, 100) < 25 || indepIdx.dist(p.x, p.y, 60) < 30) { bad = true; break; }
        const cl = cells.find((c) => p.x >= c.minX && p.x <= c.maxX && p.y >= c.minY && p.y <= c.maxY && c.use);
        if (cl) { bad = true; break; }
      }
      if (bad) continue;
      pushStreet('minor', undefined, pts, true);
      indepIdx.addPolyline(pts, 'minor');
      break;
    }
  }
  // 独立した道で街区の中に入る区間の目印
  const lanePolys = rawStreets.filter((s) => s.indep);

  // 橋の区間
  for (const s of rawStreets) {
    s.bridgeSegs = new Set();
    if (s.cls === 'path') continue;
    for (let k = 1; k < s.pts.length; k++) {
      const a = s.pts[k - 1], b = s.pts[k];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (riverDist(mx, my, 200) > RIVER_HW + 120) continue;
      let d = Infinity;
      riverIdx.query(Math.min(a.x, b.x) - 40, Math.min(a.y, b.y) - 40, Math.max(a.x, b.x) + 40, Math.max(a.y, b.y) + 40, (r) => {
        d = Math.min(d, segSegDist(a, b, { x: r.ax, y: r.ay }, { x: r.bx, y: r.by }));
      });
      if (d < RIVER_HW + 2) s.bridgeSegs.add(k);
    }
  }
  rawStreets.forEach((s, k) => {
    s.id = 's' + (k + 1);
    s.minX = Math.min(...s.pts.map((p) => p.x)); s.maxX = Math.max(...s.pts.map((p) => p.x));
    s.minY = Math.min(...s.pts.map((p) => p.y)); s.maxY = Math.max(...s.pts.map((p) => p.y));
    const o = { id: s.id, cls: s.cls, points: s.pts.map((p) => ({ x: f1(p.x), y: f1(p.y) })) };
    if (s.name) o.name = s.name;
    streets.push(o);
  });

  // ---- 道路網（交点で分割した無向グラフ）
  const gx = [], gy = [], nodeKey = new Map();
  const ea = [], eb = [], elen = [], ecls = [];
  const adj = [];
  const keyOf = (p) => Math.round(p.x * 50) + ',' + Math.round(p.y * 50);
  function gNode(p) {
    const k = keyOf(p); let id = nodeKey.get(k);
    if (id === undefined) { id = gx.length; nodeKey.set(k, id); gx.push(p.x); gy.push(p.y); adj.push([]); }
    return id;
  }
  {
    const segs = [];
    const sIdx = new SegIndex(120);
    rawStreets.forEach((s, sid) => {
      for (let k = 1; k < s.pts.length; k++) {
        const a = s.pts[k - 1], b = s.pts[k];
        const seg = { sid, a, b, splits: [], indep: s.indep };
        segs.push(seg); sIdx.add(a.x, a.y, b.x, b.y, seg);
      }
    });
    for (const A of segs) {
      if (!A.indep) continue;
      sIdx.query(Math.min(A.a.x, A.b.x) - 1, Math.min(A.a.y, A.b.y) - 1, Math.max(A.a.x, A.b.x) + 1, Math.max(A.a.y, A.b.y) + 1, (s) => {
        const B = s.ref;
        if (B.sid === A.sid) return;
        if (B.indep && B.sid < A.sid) return;
        const r = segIntersect(A.a.x, A.a.y, A.b.x, A.b.y, B.a.x, B.a.y, B.b.x, B.b.y);
        if (!r) return;
        let P;
        if (r.t < 1e-4) P = A.a; else if (r.t > 1 - 1e-4) P = A.b;
        else if (r.u < 1e-4) P = B.a; else if (r.u > 1 - 1e-4) P = B.b;
        else P = { x: A.a.x + (A.b.x - A.a.x) * r.t, y: A.a.y + (A.b.y - A.a.y) * r.t };
        A.splits.push({ t: r.t, P }); B.splits.push({ t: r.u, P });
      });
    }
    for (const s of segs) {
      const pts = [{ t: 0, P: s.a }, ...s.splits.sort((p, q) => p.t - q.t), { t: 1, P: s.b }];
      for (let k = 1; k < pts.length; k++) {
        const p = pts[k - 1].P, q = pts[k].P;
        const l = Math.hypot(q.x - p.x, q.y - p.y);
        if (l < 0.05) continue;
        const u = gNode(p), v = gNode(q);
        if (u === v) continue;
        const id = ea.length;
        ea.push(u); eb.push(v); elen.push(l); ecls.push(rawStreets[s.sid].cls);
        adj[u].push(id); adj[v].push(id);
      }
    }
  }
  const eDead = new Uint8Array(ea.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let n = 0; n < gx.length; n++) {
      const live2 = adj[n].filter((e) => !eDead[e]);
      if (live2.length === 1 && elen[live2[0]] < 5) eDead[live2[0]] = 1;
    }
  }
  const edgeIdx = new SegIndex(100);
  for (let e = 0; e < ea.length; e++) if (!eDead[e]) edgeIdx.add(gx[ea[e]], gy[ea[e]], gx[eb[e]], gy[eb[e]], e);

  // ---- 場所の一覧
  const placesInt = [];
  const addPlace = (name, kind, x, y, extra = {}) => placesInt.push({ name, kind, x, y, ...extra });
  stations.forEach((s, k) => {
    s.name = k === 0 ? '中央駅' : uniqueName([districtOf(s.x, s.y) + '駅', '東' + districtOf(s.x, s.y) + '駅']);
    usedNames.add(s.name);
    addPlace(s.name, 'station', s.x, s.y, { rank: 0 });
  });
  for (const g of groups) {
    if (g.kind === 'gone') continue;
    const d = districtOf(g.x, g.y);
    let name;
    if (g.kind === 'park') name = g.size === 'large' ? uniqueName([d + '中央公園', d + '公園']) : g.size === 'medium' ? uniqueName([d + '公園', d + 'ふれあい公園']) : uniqueName([d + '児童公園', d + '第二児童公園', d + 'ひだまり公園']);
    else if (g.kind === 'school') name = g.level === 'el' ? uniqueName([d + '小学校', '第二' + d + '小学校', d + '南小学校']) : (g.level === 'jh2' ? uniqueName([d + '高校', d + '中学校', '第二' + d + '中学校']) : uniqueName([d + '中学校', '第二' + d + '中学校', d + '高校']));
    else if (g.kind === 'shrine') name = uniqueName([d.replace(/(町|台)$/, '') + '神社', '稲荷神社', '天神社', '八坂社']);
    else if (g.kind === 'hospital') name = uniqueName([d.replace(/(町|台)$/, '') + '総合病院', '市立病院']);
    else if (g.kind === 'gym') name = uniqueName(['市民体育館', d + 'スポーツセンター']);
    g.name = name;
    addPlace(name, g.kind, g.x, g.y, { rank: g.kind === 'park' ? (g.size === 'large' ? 1 : 2) : 3, group: g });
  }
  // 河川敷の緑地
  {
    let best = null;
    for (let x = -700; x <= 700; x += 50) {
      const y = riverY(x) + (rng() < 0.5 ? -1 : 1) * (RIVER_HW + BANK_W * 0.6);
      if (stationNear(x, y, 300) || railDist(x, y) < 150 || indepIdx.dist(x, y, 200) < 120) continue;
      if (!best || Math.abs(x) < Math.abs(best.x)) best = { x, y };
    }
    if (best) addPlace(uniqueName([riverName + '緑地', riverName + '河川敷公園']), 'park', best.x, best.y, { rank: 2, bank: true });
  }
  // 店・喫茶・診療所・ジム（道沿い）
  {
    const roadEdges = [];
    for (let e = 0; e < ea.length; e++) if (!eDead[e] && ecls[e] !== 'path' && elen[e] > 30) roadEdges.push(e);
    const tryPoi = (kind, name, prefer) => {
      for (let tries = 0; tries < 400; tries++) {
        const e = pick(roadEdges, rng);
        const x1 = gx[ea[e]], y1 = gy[ea[e]], x2 = gx[eb[e]], y2 = gy[eb[e]];
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        if (!prefer(mx, my, e)) continue;
        const l = elen[e], nx = -(y2 - y1) / l, ny = (x2 - x1) / l, sd = rng() < 0.5 ? -1 : 1;
        const off = HALF_W[ecls[e]] + 11;
        const t = 0.25 + rng() * 0.5;
        const x = x1 + (x2 - x1) * t + nx * off * sd, y = y1 + (y2 - y1) * t + ny * off * sd;
        if (!inCore({ x, y }, 1350)) continue;
        if (riverDist(x, y) < RIVER_HW + BANK_W + 8 || railDist(x, y) < 22 || indepIdx.dist(x, y, 50) < 12) continue;
        if (placesInt.some((p) => Math.hypot(p.x - x, p.y - y) < 70)) continue;
        if (groups.some((g) => g.kind !== 'gone' && g.cells.some((c) => x >= c.minX && x <= c.maxX && y >= c.minY && y <= c.maxY))) continue;
        addPlace(name, kind, x, y, { rank: 4 });
        return true;
      }
      return false;
    };
    const nearSt = (x, y) => stations.some((s) => Math.hypot(s.x - x, s.y - y) < 420);
    const onMajor = (x, y, e) => ecls[e] === 'major' || nearSt(x, y);
    const shops = shuffle(SHOP_NAMES.slice(), rng), cafes = shuffle(CAFE_NAMES.slice(), rng);
    for (let k = 0; k < 9; k++) tryPoi('shop', shops[k], k < 5 ? nearSt : onMajor);
    for (let k = 0; k < 6; k++) tryPoi('cafe', cafes[k], k < 3 ? nearSt : onMajor);
    tryPoi('hospital', uniqueName([districtOf(0, 0) + 'クリニック', 'わかばクリニック']), onMajor);
    tryPoi('gym', uniqueName(['フィットネス ハル', 'フィットネス かぜ']), onMajor);
  }
  placesInt.forEach((p, k) => { p.id = 'pl' + String(k + 1).padStart(2, '0'); });
  const places = placesInt.map((p) => ({ id: p.id, name: p.name, kind: p.kind, x: f1(p.x), y: f1(p.y) }));

  // ---- マスの中身（遅延生成）
  const cellIdx = new SegIndex(200);
  for (const c of cells) cellIdx.add(c.minX, c.minY, c.maxX, c.maxY, c);
  const cellCache = new Map();
  const featIdx = { river: riverIdx, rail: railIdx };
  const indepRoadIdx = new SegIndex(100);
  for (const s of lanePolys) if (s.cls !== 'path') indepRoadIdx.addPolyline(s.pts, s.cls);
  const pathIdx = new SegIndex(100);
  for (const s of lanePolys) if (s.cls === 'path') pathIdx.addPolyline(s.pts, 'path');

  function sideInset(e, extra, removed = 0) {
    if (!e || e.removed) return removed;
    return HALF_W[e.cls] + extra;
  }
  function cellContent(c) {
    let out = cellCache.get(c.id);
    if (out) return out;
    out = { block: null, land: null, buildings: [], fields: [], tracks: [] };
    const sides = sidesOf(c);
    const r = mulberry32(hashInt(seed, c.i * 7919 + 13, c.j * 104729 + 7));
    const nearFeat = c.dRiver < c.r + RIVER_HW + BANK_W + 30 || c.dRail < c.r + 30 || c.dIndep < c.r + 20 || c.dStation < c.r + 140;
    if (c.use === 'farm') {
      out.land = insetPoly(c.pts, sides.map((e) => sideInset(e, 0.8, 0)));
      out.alt = r() < 0.4;
      // ところどころ農家
      if (r() < 0.12) {
        const q = insetPoly(c.pts, sides.map((e) => sideInset(e, 3, 2)));
        if (q) {
          const u0 = 0.1 + r() * 0.5, v0 = 0.08 + r() * 0.3;
          const b1 = [bilinear(q, u0, v0), bilinear(q, u0 + 0.14, v0), bilinear(q, u0 + 0.14, v0 + 0.16), bilinear(q, u0, v0 + 0.16)];
          const b2 = [bilinear(q, u0 + 0.18, v0 + 0.02), bilinear(q, u0 + 0.26, v0 + 0.02), bilinear(q, u0 + 0.26, v0 + 0.12), bilinear(q, u0 + 0.18, v0 + 0.12)];
          for (const b of [b1, b2]) {
            const cx = (b[0].x + b[2].x) / 2, cy = (b[0].y + b[2].y) / 2;
            if (riverIdx.dist(cx, cy, 200) > RIVER_HW + BANK_W + 10 && railIdx.dist(cx, cy, 60) > RAIL_CLEAR + 12 && indepIdx.dist(cx, cy, 40) > 16) out.buildings.push(b);
          }
        }
      }
      cellCache.set(c.id, out);
      return out;
    }
    if (!c.use) out.block = insetPoly(c.pts, sides.map((e) => sideInset(e, 1.6, 0)));
    else out.land = insetPoly(c.pts, sides.map((e) => sideInset(e, 1.0, 0)));
    const Q = insetPoly(c.pts, sides.map((e) => sideInset(e, 2.6, 1.2)));
    if (!Q) { cellCache.set(c.id, out); return out; }
    const okBuilding = (poly) => {
      if (!nearFeat) return true;
      let cx = 0, cy = 0; for (const p of poly) { cx += p.x; cy += p.y; } cx /= poly.length; cy /= poly.length;
      let rr = 0; for (const p of poly) rr = Math.max(rr, Math.hypot(p.x - cx, p.y - cy));
      if (featIdx.river.dist(cx, cy, 200) < RIVER_HW + BANK_W + 3 + rr) return false;
      if (featIdx.rail.dist(cx, cy, 100) < RAIL_CLEAR + 4 + rr) return false;
      let bad = false;
      indepRoadIdx.query(cx - rr - 12, cy - rr - 12, cx + rr + 12, cy + rr + 12, (s) => {
        if (bad) return;
        const d = Math.sqrt(segDist2(cx, cy, s.ax, s.ay, s.bx, s.by));
        if (d < HALF_W[s.ref] + 2.2 + rr) bad = true;
      });
      if (bad) return false;
      if (pathIdx.dist(cx, cy, 30) < 2 + rr) return false;
      for (const s of stations) {
        const dx = cx - s.x, dy = cy - s.y, ca = Math.cos(s.ang), sa = Math.sin(s.ang);
        const along = dx * ca + dy * sa, across = -dx * sa + dy * ca;
        if (Math.abs(along) < 110 + rr && Math.abs(across) < 40 + rr) return false;
      }
      return true;
    };
    const Lu = (Math.hypot(Q[1].x - Q[0].x, Q[1].y - Q[0].y) + Math.hypot(Q[2].x - Q[3].x, Q[2].y - Q[3].y)) / 2;
    const Lv = (Math.hypot(Q[3].x - Q[0].x, Q[3].y - Q[0].y) + Math.hypot(Q[2].x - Q[1].x, Q[2].y - Q[1].y)) / 2;
    // (a,b): a = 長い辺に沿う 0..1, b = 奥行 0..1
    const swap = Lv > Lu;
    const P = (a, b) => (swap ? bilinear(Q, b, a) : bilinear(Q, a, b));
    const LA = swap ? Lv : Lu, LB = swap ? Lu : Lv;
    const rect = (a0, b0, a1, b1) => [P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)];
    // L 字（(a1,b1) の角を欠く）
    const lshape = (a0, b0, a1, b1, _corner, fa, fb) => {
      const am = a0 + (a1 - a0) * fa, bm = b0 + (b1 - b0) * fb;
      return [P(a0, b0), P(a1, b0), P(a1, bm), P(am, bm), P(am, b1), P(a0, b1)];
    };
    const g = c.group;
    if (c.use === 'park' || c.use === 'shrine') {
      if (c.use === 'shrine') {
        // 社殿と参道沿いの小さな建物
        const w = 12 / LA, d = 9 / LB;
        out.buildings.push(rect(0.5 - w, 0.42 - d, 0.5 + w, 0.42 + d));
        out.buildings.push(rect(0.5 - 4 / LA, 0.62, 0.5 + 4 / LA, 0.62 + 5 / LB));
      } else if (g.size !== 'large' && LA > 40) {
        const w = 4 / LA;
        out.buildings.push(rect(0.12, 0.12, 0.12 + w, 0.12 + 3 / LB)); // あずまや程度
      }
    } else if (c.use === 'school') {
      const two = g.cells.length === 2;
      const idx = g.cells.indexOf(c);
      if (!two) {
        out.fields.push(rect(0.05, 0.06, 0.62, 0.94));
        out.tracks.push(rect(0.11, 0.16, 0.56, 0.84));
        out.buildings.push(lshape(0.68, 0.1, 0.95, 0.9, 0, 0.45, 0.32));
      } else if (idx === 0) {
        out.fields.push(rect(0.05, 0.05, 0.95, 0.95));
        out.tracks.push(rect(0.12, 0.14, 0.88, 0.86));
      } else {
        out.buildings.push(lshape(0.1, 0.1, 0.9, 0.55, 0, 0.62, 0.45));
        out.buildings.push(rect(0.15, 0.68, 0.6, 0.9));
      }
    } else if (c.use === 'hospital') {
      out.buildings.push(rect(0.12, 0.15, 0.7, 0.55));
      out.buildings.push(rect(0.32, 0.55, 0.5, 0.85));
      out.buildings.push(rect(0.76, 0.2, 0.92, 0.48));
    } else if (c.use === 'gym') {
      out.buildings.push(rect(0.1, 0.12, 0.66, 0.78));
      out.fields.push(rect(0.72, 0.1, 0.95, 0.9));
    } else {
      // 住宅地: 長い辺の両側に間口 8〜14m の区画
      const rows = LB > 30 ? 2 : 1;
      let edge0 = 0, edge1 = 1;
      const rowDepth = LB / rows;
      for (let row = 0; row < rows; row++) {
        let a = 0;
        const front = row === 0 ? 0 : 1;
        while (a < LA - 4) {
          let w = 7 + r() * 5.5;
          let apt = r() < 0.13;
          if (apt) w = 16 + r() * 12;
          if (a + w > LA - 5) w = LA - a;
          const a0 = a / LA, a1 = (a + w) / LA;
          a += w;
          if (r() < 0.07) continue; // 空き地・駐車場
          const side = 0.5 + r() * 0.9;
          const fs = 0.3 + r() * 1.4;
          const depth = Math.min(rowDepth - 1.2, apt ? 12 + r() * 7 : 9 + r() * 6);
          if (depth < 4 || w - 2 * side < 4) continue;
          let b0 = fs / LB, b1 = (fs + depth) / LB;
          if (front === 1) { const t0 = 1 - b1, t1 = 1 - b0; b0 = t0; b1 = t1; }
          const aa0 = a0 + side / LA, aa1 = a1 - side / LA;
          let poly;
          if (!apt && r() < 0.28) {
            const fa = 0.5 + r() * 0.2, fb = 0.45 + r() * 0.2;
            const am = aa0 + (aa1 - aa0) * fa, bm = front === 0 ? b0 + (b1 - b0) * fb : b1 - (b1 - b0) * fb;
            if (front === 0) poly = r() < 0.5 ? [P(aa0, b0), P(aa1, b0), P(aa1, bm), P(am, bm), P(am, b1), P(aa0, b1)]
              : [P(aa0, b0), P(aa1, b0), P(aa1, b1), P(aa1 - (am - aa0), b1), P(aa1 - (am - aa0), bm), P(aa0, bm)];
            else poly = r() < 0.5 ? [P(aa0, b1), P(aa1, b1), P(aa1, bm), P(am, bm), P(am, b0), P(aa0, b0)]
              : [P(aa0, b1), P(aa1, b1), P(aa1, b0), P(aa1 - (am - aa0), b0), P(aa1 - (am - aa0), bm), P(aa0, bm)];
          } else poly = rect(aa0, b0, aa1, b1);
          if (okBuilding(poly)) {
            out.buildings.push(poly);
            if (front === 0) edge0 = Math.max(edge0, b1); else edge1 = Math.min(edge1, b0);
          }
        }
      }
      // 奥行が深い街区は中ほどに離れや蔵
      const mids = [];
      if (LB > 46) {
        for (let k = 0; k < 3; k++) {
          const a0 = 0.15 + r() * 0.6 + k * 0.0, w = (6 + r() * 5) / LA, d = (5 + r() * 4) / LB;
          const lo = edge0 + 1.6 / LB, hi = edge1 - 1.6 / LB;
          if (hi - lo < d) continue;
          const m = lo + (hi - lo - d) * r();
          const poly = rect(a0, m, a0 + w, m + d);
          const clash = mids.some((q) => !(a0 + w + 1.5 / LA < q[0] || a0 > q[1] + 1.5 / LA));
          if (!clash && r() < 0.6 && okBuilding(poly)) { out.buildings.push(poly); mids.push([a0, a0 + w]); }
        }
      }
    }
    if (c.use && c.use !== 'park') out.buildings = out.buildings.filter(okBuilding);
    cellCache.set(c.id, out);
    return out;
  }

  // ---- 駅の形
  for (const s of stations) {
    const ca = Math.cos(s.ang), sa = Math.sin(s.ang);
    const R = (al, ac) => ({ x: s.x + ca * al - sa * ac, y: s.y + sa * al + ca * ac });
    s.area = [R(-95, -24), R(95, -24), R(95, 24), R(-95, 24)];
    s.platforms = [[R(-80, -11), R(80, -11), R(80, -6), R(-80, -6)], [R(-80, 6), R(80, 6), R(80, 11), R(-80, 11)]];
    const side = hashInt(seed, Math.round(s.x)) % 2 ? 1 : -1;
    s.building = [R(-22, side * 15), R(22, side * 15), R(22, side * 34), R(-22, side * 34)];
  }

  // ================================================================ API
  const internalRng = mulberry32(hashInt(seed, 777));

  function snap(p) {
    const n = edgeIdx.nearest(p.x, p.y, 4000);
    if (!n) return null;
    const e = n.seg.ref, s = n.seg;
    const t = segT(p.x, p.y, s.ax, s.ay, s.bx, s.by);
    return { e, t, x: s.ax + (s.bx - s.ax) * t, y: s.ay + (s.by - s.ay) * t };
  }
  function route(a, b) {
    const A = snap(a), B = snap(b);
    if (!A || !B) return [];
    if (A.e === B.e) return [{ x: f1(A.x), y: f1(A.y) }, { x: f1(B.x), y: f1(B.y) }];
    const N = gx.length;
    const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
    const heap = [];
    const push = (n, d) => {
      heap.push([d, n]); let i = heap.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last; let i = 0;
        while (true) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
        }
      }
      return top;
    };
    const w = (e) => elen[e] * (ecls[e] === 'major' ? 0.97 : ecls[e] === 'path' ? 1.1 : 1);
    const sa = ea[A.e], sb = eb[A.e];
    dist[sa] = A.t * w(A.e); dist[sb] = (1 - A.t) * w(A.e);
    push(sa, dist[sa]); push(sb, dist[sb]);
    const ta = ea[B.e], tb = eb[B.e];
    const endA = B.t * w(B.e), endB = (1 - B.t) * w(B.e);
    let best = Infinity, bestEnd = -1;
    while (heap.length) {
      const [d, n] = pop();
      if (d > dist[n]) continue;
      if (d >= best) break;
      if (n === ta && d + endA < best) { best = d + endA; bestEnd = ta; }
      if (n === tb && d + endB < best) { best = d + endB; bestEnd = tb; }
      for (const e of adj[n]) {
        if (eDead[e]) continue;
        const m = ea[e] === n ? eb[e] : ea[e];
        const nd = d + w(e);
        if (nd < dist[m]) { dist[m] = nd; prev[m] = n; push(m, nd); }
      }
    }
    if (bestEnd < 0) return [{ x: f1(A.x), y: f1(A.y) }, { x: f1(B.x), y: f1(B.y) }];
    const chain = [];
    for (let n = bestEnd; n >= 0; n = prev[n]) chain.push(n);
    chain.reverse();
    const out = [{ x: A.x, y: A.y }, ...chain.map((n) => ({ x: gx[n], y: gy[n] })), { x: B.x, y: B.y }];
    const ded = [];
    for (const p of out) { const q = ded[ded.length - 1]; if (!q || Math.hypot(q.x - p.x, q.y - p.y) > 0.3) ded.push(p); }
    return ded.map((p) => ({ x: f1(p.x), y: f1(p.y) }));
  }

  function track(points, opts = {}) {
    const { seed: ts = 1, spacing_m = 5, noise_m = 3, speed_mps = 1.4 } = opts;
    if (!points || points.length === 0) return [];
    if (points.length === 1) return [{ x: points[0].x, y: points[0].y, t: 0 }];
    const r = mulberry32(hashInt(seed, ts, 4242));
    const gauss = () => { const u = Math.max(1e-9, r()), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    const pts = resample(points, spacing_m);
    const k = 0.9, sig = noise_m * Math.sqrt(1 - k * k);
    let ox = gauss() * noise_m * 0.5, oy = gauss() * noise_m * 0.5;
    return pts.map((p, i) => {
      ox = k * ox + sig * gauss(); oy = k * oy + sig * gauss();
      return { x: f1(p.x + ox), y: f1(p.y + oy), t: f1((i * spacing_m) / speed_mps) };
    });
  }

  const roadEdgeList = [], roadCum = [];
  {
    let s = 0;
    for (let e = 0; e < ea.length; e++) {
      if (eDead[e] || ecls[e] === 'path') continue;
      const mx = (gx[ea[e]] + gx[eb[e]]) / 2, my = (gy[ea[e]] + gy[eb[e]]) / 2;
      if (!inCore({ x: mx, y: my }, 1480)) continue;
      s += elen[e]; roadEdgeList.push(e); roadCum.push(s);
    }
  }
  function randomPointOnStreet(rnd) {
    const R = typeof rnd === 'function' ? rnd : internalRng;
    const total = roadCum[roadCum.length - 1];
    const x = R() * total;
    let lo = 0, hi = roadCum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (roadCum[m] < x) lo = m + 1; else hi = m; }
    const e = roadEdgeList[lo], t = R();
    return { x: f1(gx[ea[e]] + (gx[eb[e]] - gx[ea[e]]) * t), y: f1(gy[ea[e]] + (gy[eb[e]] - gy[ea[e]]) * t) };
  }

  const city = {
    seed, bounds, places, streets,
    river: { name: riverName, points: riverPts.map((p) => ({ x: p.x, y: f1(p.y) })), width_m: RIVER_HW * 2 },
    railway: { name: railName, points: railPts.map((p) => ({ x: f1(p.x), y: p.y })), stations: stations.map((s) => ({ name: s.name, x: f1(s.x), y: f1(s.y) })) },
    districts: districts.map((d) => ({ name: d.name, x: f1(d.x), y: f1(d.y) })),
    route, track, randomPointOnStreet,
    project(opts, p) { const T = makeTransform(opts); return T.toScreen(p.x, p.y); },
    unproject(opts, p) { const T = makeTransform(opts); return T.toWorld(p.x, p.y); },
    renderSVG(opts = {}) {
      return renderCity({
        rawStreets, riverPts, railPts, cells, cellIdx, cellContent, groups, stations, placesInt, districts,
        riverName, railName, seed,
      }, opts);
    },
  };
  return city;
}

// ================================================================ 描画
function makeTransform(opts) {
  const w = opts.width || 402, h = opts.height || 874;
  const z = opts.zoom || 0.5;
  const c = opts.center || { x: 0, y: 0 };
  const rot = ((opts.rotation || 0) * Math.PI) / 180;
  const cs = Math.cos(rot), sn = Math.sin(rot);
  return {
    w, h, z, cx: c.x, cy: c.y, rotDeg: opts.rotation || 0,
    toScreen(x, y) { const dx = x - c.x, dy = y - c.y; return { x: w / 2 + z * (dx * cs - dy * sn), y: h / 2 + z * (dx * sn + dy * cs) }; },
    toWorld(sx, sy) { const dx = (sx - w / 2) / z, dy = (sy - h / 2) / z; return { x: c.x + dx * cs + dy * sn, y: c.y - dx * sn + dy * cs }; },
    sx(x, y) { const dx = x - c.x, dy = y - c.y; return w / 2 + z * (dx * cs - dy * sn); },
    sy(x, y) { const dx = x - c.x, dy = y - c.y; return h / 2 + z * (dx * sn + dy * cs); },
  };
}

function renderCity(M, opts) {
  const T = makeTransform(opts);
  const { w, h, z } = T;
  const theme = opts.theme === 'dark' ? 'dark' : 'light';
  const style = opts.style === 'muted' || opts.style === 'game' ? opts.style : 'standard';
  const P = PALETTES[theme + ':' + style];
  const labelsOn = opts.labels !== false;
  const padTop = (opts.padding && opts.padding.top) || 0, padBottom = (opts.padding && opts.padding.bottom) || 0;
  const R = Math.hypot(w, h) / 2 / z + 30;
  const vx0 = T.cx - R, vx1 = T.cx + R, vy0 = T.cy - R, vy1 = T.cy + R;
  const inView = (o) => !(o.maxX < vx0 || o.minX > vx1 || o.maxY < vy0 || o.minY > vy1);
  const segVis = (a, b) => !(Math.max(a.x, b.x) < vx0 || Math.min(a.x, b.x) > vx1 || Math.max(a.y, b.y) < vy0 || Math.min(a.y, b.y) > vy1);
  const S = (p) => f1(T.sx(p.x, p.y)) + ' ' + f1(T.sy(p.x, p.y));
  const polyD = (poly) => { let d = 'M' + S(poly[0]); for (let k = 1; k < poly.length; k++) d += 'L' + S(poly[k]); return d + 'Z'; };
  const lineD = (pts, segFilter) => {
    let d = '', open = false;
    for (let k = 1; k < pts.length; k++) {
      const ok = segVis(pts[k - 1], pts[k]) && (!segFilter || segFilter(k));
      if (ok) { if (!open) { d += 'M' + S(pts[k - 1]); open = true; } d += 'L' + S(pts[k]); }
      else open = false;
    }
    return d;
  };
  const out = [];
  const pathEl = (d, attrs) => { if (d) out.push(`<path d="${d}" ${attrs}/>`); };

  // ---- 表示の段階
  const showMinor = z >= 0.1;
  const showBlocks = z >= 0.2;
  const showBuildings = z >= 0.75;
  const showPaths = z >= 0.4;
  const showLanduseDetail = z >= 0.6;

  out.push(`<rect width="${w}" height="${h}" fill="${P.land}"/>`);

  // ---- マス（街区・土地利用・建物）
  const visCells = [];
  M.cellIdx.query(vx0, vy0, vx1, vy1, (s) => { const c = s.ref; if (inView(c)) visCells.push(c); });
  const useColor = { farm: P.farm, park: P.park, shrine: P.forest, school: P.school, hospital: P.hospital, gym: P.sport };
  let blockD = '';
  const landD = { farm: '', park: '', shrine: '', school: '', hospital: '', gym: '' };
  let fieldD = '', trackD = '', bldD = '', pondD = '', farm2D = '';
  for (const c of visCells) {
    if (!showBlocks && !c.use) continue;
    const C = M.cellContent(c);
    if (C.block && showBlocks) blockD += polyD(C.block);
    if (c.use === 'farm' && z < 0.1) continue;
    if (C.land && c.use === 'farm' && C.alt && z >= 0.3) farm2D += polyD(C.land);
    else if (C.land && c.use && landD[c.use] !== undefined) landD[c.use] += polyD(C.land);
    if (showLanduseDetail) {
      for (const f of C.fields) fieldD += polyD(f);
      if (z >= 1.1) for (const t of C.tracks) trackD += polyD(t);
    }
    if (showBuildings) for (const b of C.buildings) bldD += polyD(b);
  }
  for (const g of M.groups) for (const f of g.features) if (f.type === 'water') pondD += polyD(f.poly);
  pathEl(blockD, `fill="${P.block}"`);
  for (const k of Object.keys(landD)) pathEl(landD[k], `fill="${useColor[k]}"`);
  pathEl(farm2D, `fill="${P.farm2}"`);
  pathEl(fieldD, `fill="${P.field}"`);
  if (trackD) pathEl(trackD, `fill="none" stroke="${P.minor}" stroke-width="${f1(clamp(1.6 * z, 1, 4))}" stroke-linejoin="round" opacity="0.85"`);

  // ---- 川（河川敷→水面）
  const riverD = lineD(M.riverPts);
  if (riverD) {
    pathEl(riverD, `fill="none" stroke="${P.bank}" stroke-width="${f1(Math.max(2 * (RIVER_HW + BANK_W) * z, 5))}" stroke-linejoin="round" stroke-linecap="round"`);
    pathEl(riverD, `fill="none" stroke="${P.water}" stroke-width="${f1(Math.max(2 * RIVER_HW * z, 3))}" stroke-linejoin="round" stroke-linecap="round"`);
  }
  pathEl(pondD, `fill="${P.water}"`);

  // ---- 駅の敷地・鉄道の通り道
  const railD = lineD(M.railPts);
  if (railD && showBlocks) pathEl(railD, `fill="none" stroke="${P.land}" stroke-width="${f1(2 * (RAIL_CLEAR - 1) * z)}" stroke-linejoin="round"`);
  for (const s of M.stations) {
    if (z >= 0.18) pathEl(polyD(s.area), `fill="${P.station}"`);
  }

  // ---- 建物
  if (bldD) pathEl(bldD, `fill="${P.building}" stroke="${P.buildingStroke}" stroke-width="${z >= 1.6 ? 0.8 : 0.5}" stroke-linejoin="miter"`);
  if (z >= 0.5) for (const s of M.stations) pathEl(polyD(s.building), `fill="${P.stationBld}" stroke="${P.buildingStroke}" stroke-width="0.5"`);

  // ---- 道路
  const wMinor = clamp(6 * z, 0.8, 40), wMajor = clamp(15 * z, 2.2, 90), wPath = clamp(2.4 * z, 1, 7);
  const minorCase = z >= 0.42 ? clamp(0.6 + 0.25 * z, 0.6, 1.4) : 0;
  const majorCase = z >= 0.16 ? clamp(0.7 + 0.3 * z, 0.7, 1.6) : 0;
  const by = { major: '', minor: '', path: '' };
  let bridgeD = '';
  for (const s of M.rawStreets) {
    if (!inView(s)) continue;
    if (s.cls === 'minor' && !showMinor) continue;
    if (s.cls === 'path' && !showPaths) continue;
    by[s.cls] += lineD(s.pts);
    if (s.bridgeSegs.size && z >= 0.3) bridgeD += lineD(s.pts, (k) => s.bridgeSegs.has(k));
  }
  const ROUND = 'fill="none" stroke-linejoin="round" stroke-linecap="round"';
  if (by.path) {
    const dash = z < 1.2 ? '' : ` stroke-dasharray="${f1(4 * Math.min(z, 2))} ${f1(2.5 * Math.min(z, 2))}"`;
    pathEl(by.path, `${ROUND} stroke="${P.path}" stroke-width="${f1(wPath)}" opacity="${theme === 'dark' ? 0.9 : 0.95}"${dash}`);
  }
  if (bridgeD) pathEl(bridgeD, `fill="none" stroke-linecap="butt" stroke-linejoin="round" stroke="${P.bridgeCase}" stroke-width="${f1(Math.max(wMinor, 2) + 2 * clamp(1.4 * z, 1.2, 3))}"`);
  const minorColor = z < 0.3 ? mixHex(P.minor, P.land, theme === 'dark' ? 0.25 : 0.0) : P.minor;
  if (by.minor && minorCase) pathEl(by.minor, `${ROUND} stroke="${P.minorCase}" stroke-width="${f1(wMinor + 2 * minorCase)}"`);
  if (by.minor) pathEl(by.minor, `${ROUND} stroke="${minorColor}" stroke-width="${f1(wMinor)}"`);
  // 鉄道（灰の二重線）は細い道の上、幹線の下
  if (railD) {
    const ro = clamp(6 * z, 2.2, 8);
    pathEl(railD, `fill="none" stroke-linejoin="round" stroke="${P.rail}" stroke-width="${f1(ro)}"`);
    if (ro >= 3.4) pathEl(railD, `fill="none" stroke-linejoin="round" stroke="${P.railInner}" stroke-width="${f1(ro - 2 * clamp(ro * 0.26, 1, 2))}"`);
    if (z >= 0.18) for (const s of M.stations) for (const pf of s.platforms) if (z >= 0.6) pathEl(polyD(pf), `fill="${P.stationBld}"`);
  }
  if (by.major && majorCase) pathEl(by.major, `${ROUND} stroke="${P.majorCase}" stroke-width="${f1(wMajor + 2 * majorCase)}"`);
  if (by.major) pathEl(by.major, `${ROUND} stroke="${P.major}" stroke-width="${f1(wMajor)}"`);

  // ---- 経路
  const reserved = [];
  const route = opts.route && opts.route.length > 1 ? opts.route : null;
  if (route) {
    let d = 'M' + S(route[0]);
    for (let k = 1; k < route.length; k++) d += 'L' + S(route[k]);
    out.push(`<g class="map-route">`);
    pathEl(d, `${ROUND} stroke="${P.routeCase}" stroke-width="10"`);
    pathEl(d, `${ROUND} stroke="var(--accent)" stroke-width="6"`);
    out.push(`</g>`);
    // 経路の上に注記を置かない
    let prev = null;
    for (const p of route) {
      const q = T.toScreen(p.x, p.y);
      if (prev) {
        const L = Math.hypot(q.x - prev.x, q.y - prev.y), n = Math.ceil(L / 10);
        for (let k = 0; k <= n; k++) { const x = prev.x + (q.x - prev.x) * k / n, y = prev.y + (q.y - prev.y) * k / n; reserved.push([x - 6, y - 6, x + 6, y + 6]); }
      }
      prev = q;
    }
  }

  // ---- 現在地・ピンの場所を先に確保
  const user = opts.user;
  let userSP = null;
  if (user) { userSP = T.toScreen(user.x, user.y); reserved.push([userSP.x - 14, userSP.y - 14, userSP.x + 14, userSP.y + 14]); }
  const pins = (opts.pins || []).map((p) => ({ ...p, sp: T.toScreen(p.x, p.y) }));
  for (const p of pins) { const s = p.selected ? 1.3 : 1; reserved.push([p.sp.x - 15 * s, p.sp.y - 37 * s, p.sp.x + 15 * s, p.sp.y + 2]); }

  // ---- 注記
  const labelOut = [];
  if (labelsOn) placeLabels(M, T, P, theme, { padTop, padBottom, reserved, pins, labelOut, wMinor, wMajor });
  out.push(...labelOut);

  // ---- 現在地
  if (user && userSP) {
    const blue = '#0A84FF';
    const acc = (user.accuracy_m || 0) * z;
    const g = [`<g class="map-user" transform="translate(${f1(userSP.x)} ${f1(userSP.y)})">`];
    if (acc > 11) g.push(`<circle r="${f1(acc)}" fill="${blue}" fill-opacity="${theme === 'dark' ? 0.16 : 0.12}" stroke="${blue}" stroke-opacity="0.3" stroke-width="1"/>`);
    if (typeof user.heading === 'number' && isFinite(user.heading)) {
      const a = ((user.heading + T.rotDeg) * Math.PI) / 180;
      const half = (34 * Math.PI) / 180, rr = 40;
      const p1 = { x: Math.sin(a - half) * rr, y: -Math.cos(a - half) * rr }, p2 = { x: Math.sin(a + half) * rr, y: -Math.cos(a + half) * rr };
      g.push(`<path d="M0 0L${f1(p1.x)} ${f1(p1.y)}A${rr} ${rr} 0 0 1 ${f1(p2.x)} ${f1(p2.y)}Z" fill="${blue}" fill-opacity="0.24"/>`);
    }
    g.push(`<circle r="10.5" fill="${P.userShadow}"/>`);
    g.push(`<circle r="9.5" fill="${P.userRing}"/>`);
    g.push(`<circle r="6.6" fill="${blue}"/>`);
    g.push('</g>');
    out.push(g.join(''));
  }

  // ---- ピン（選択中を最後に）
  const sorted = pins.slice().sort((a, b) => (a.selected ? 1 : 0) - (b.selected ? 1 : 0) || a.sp.y - b.sp.y);
  for (const p of sorted) {
    const s = p.selected ? 1.3 : 1;
    const g = [`<g class="map-pin${p.selected ? ' is-selected' : ''}" data-id="${esc(p.id ?? '')}" data-x="${f1(p.sp.x)}" data-y="${f1(p.sp.y)}" transform="translate(${f1(p.sp.x)} ${f1(p.sp.y)}) scale(${s})">`];
    g.push(`<ellipse cx="0" cy="0" rx="4.2" ry="1.6" fill="#000" fill-opacity="${theme === 'dark' ? 0.45 : 0.2}"/>`);
    g.push(`<path d="M0 -0.5C-1.6 -4.6 -13.4 -11.6 -13.4 -22A13.4 13.4 0 1 1 13.4 -22C13.4 -11.6 1.6 -4.6 0 -0.5Z" fill="var(--accent)" stroke="${P.pinStroke}" stroke-width="1.5" stroke-linejoin="round"/>`);
    g.push(`<circle class="map-pin-dot" cx="0" cy="-22" r="4.6" fill="#FFFFFF"/>`);
    if (p.label && labelsOn) {
      const fs = 12;
      g.push(`<text x="0" y="${f1(14 / s)}" font-size="${f1(fs / s)}" font-weight="${p.selected ? 700 : 600}" text-anchor="middle" fill="${P.text}" stroke="${P.halo}" stroke-width="${f1(3 / s)}" stroke-linejoin="round" paint-order="stroke">${esc(p.label)}</text>`);
    }
    g.push('</g>');
    out.push(g.join(''));
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="地図" font-family="${FONT.replace(/"/g, '&quot;')}" style="display:block;-webkit-user-select:none;user-select:none">${out.join('')}</svg>`;
}

function placeLabels(M, T, P, theme, ctx) {
  const { w, h, z } = T;
  const rects = ctx.reserved.slice();
  const placedTexts = [];
  const out = ctx.labelOut;
  const M0 = 4;
  const fits = (r) => r[0] >= M0 && r[1] >= ctx.padTop + M0 && r[2] <= w - M0 && r[3] <= h - ctx.padBottom - M0;
  const free = (r) => { for (const q of rects) if (r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]) return false; return true; };
  const tooCloseSame = (text, x, y, m) => placedTexts.some((t) => t.text === text && Math.hypot(t.x - x, t.y - y) < m);
  const halo = (c) => `stroke="${c}" stroke-width="3" stroke-linejoin="round" paint-order="stroke"`;
  const poiText = (k) => (theme === 'dark' ? mixHex(P.poi[k], '#FFFFFF', 0.25) : mixHex(P.poi[k], '#000000', 0.18));

  // 直線に近い区間を探して道・川に沿って置く
  function alongLine(pts, text, opt) {
    const fs = opt.fs, ls = opt.ls || 0;
    const L = textWidth(text, fs, ls) + 8;
    const sp = [];
    for (const p of pts) sp.push(T.toScreen(p.x, p.y));
    const cum = [0];
    for (let k = 1; k < sp.length; k++) cum.push(cum[k - 1] + Math.hypot(sp[k].x - sp[k - 1].x, sp[k].y - sp[k - 1].y));
    const total = cum[cum.length - 1];
    if (total < L + 20) return 0;
    const at = (s) => {
      let lo = 0, hi = cum.length - 1;
      while (lo < hi - 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
      const seg = cum[hi] - cum[lo] || 1, t = (s - cum[lo]) / seg;
      return { x: sp[lo].x + (sp[hi].x - sp[lo].x) * t, y: sp[lo].y + (sp[hi].y - sp[lo].y) * t, k: lo };
    };
    let placed = 0;
    const step = opt.step || 280;
    // 画面の中心に近いところから試す
    const cands = [];
    for (let s = L / 2 + 10; s < total - L / 2 - 10; s += 36) {
      const m = at(s);
      if (m.x < 0 || m.x > w || m.y < 0 || m.y > h) continue;
      cands.push({ s, d: Math.hypot(m.x - w / 2, m.y - (ctx.padTop + (h - ctx.padBottom)) / 2) });
    }
    cands.sort((a, b) => a.d - b.d);
    const used = [];
    for (const c of cands) {
      if (placed >= (opt.max || 2)) break;
      if (used.some((u) => Math.abs(u - c.s) < step)) continue;
      const a = at(c.s - L / 2), b = at(c.s + L / 2);
      const dx = b.x - a.x, dy = b.y - a.y, cl = Math.hypot(dx, dy) || 1;
      let dev = 0;
      for (let k = a.k + 1; k <= b.k; k++) {
        const q = sp[k]; dev = Math.max(dev, Math.abs((q.x - a.x) * dy - (q.y - a.y) * dx) / cl);
      }
      if (dev > (opt.maxDev || 2.2)) continue;
      let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (ang > 90) ang -= 180; else if (ang < -90) ang += 180;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const rad = (ang * Math.PI) / 180, hw = L / 2, hh = fs * 0.62 + 2;
      const ex = Math.abs(Math.cos(rad)) * hw + Math.abs(Math.sin(rad)) * hh, ey = Math.abs(Math.sin(rad)) * hw + Math.abs(Math.cos(rad)) * hh;
      const r = [mx - ex, my - ey, mx + ex, my + ey];
      if (!fits(r) || !free(r) || tooCloseSame(text, mx, my, opt.sameGap || 260)) continue;
      rects.push(r); placedTexts.push({ text, x: mx, y: my }); used.push(c.s);
      const lsAttr = ls ? ` letter-spacing="${f1(ls * fs)}"` : '';
      out.push(`<text transform="translate(${f1(mx)} ${f1(my)}) rotate(${f1(ang)})" font-size="${fs}" font-weight="${opt.weight || 500}" text-anchor="middle" dy="0.35em" fill="${opt.color}"${lsAttr} ${halo(opt.halo)}>${esc(text)}</text>`);
      placed++;
    }
    return placed;
  }
  // 点の注記（記号つき）
  function pointLabel(x, y, text, opt) {
    const p = T.toScreen(x, y);
    if (p.x < -50 || p.x > w + 50 || p.y < -50 || p.y > h + 50) return false;
    const fs = opt.fs, ls = opt.ls || 0, tw = textWidth(text, fs, ls), th = fs * 1.2;
    const icon = opt.icon || 0; // 記号の半径
    const positions = icon
      ? [['right', p.x + icon + 4, p.y], ['left', p.x - icon - 4, p.y], ['below', p.x, p.y + icon + 3 + th / 2], ['above', p.x, p.y - icon - 3 - th / 2]]
      : [['center', p.x, p.y]];
    const iconR = icon ? [p.x - icon - 1, p.y - icon - 1, p.x + icon + 1, p.y + icon + 1] : null;
    if (iconR && (!fits(iconR) || !free(iconR))) return false;
    for (const [pos, tx, ty] of positions) {
      let r;
      if (pos === 'right') r = [tx, ty - th / 2, tx + tw, ty + th / 2];
      else if (pos === 'left') r = [tx - tw, ty - th / 2, tx, ty + th / 2];
      else r = [tx - tw / 2, ty - th / 2, tx + tw / 2, ty + th / 2];
      if (!fits(r) || !free(r)) continue;
      if (opt.sameGap && tooCloseSame(text, p.x, p.y, opt.sameGap)) return false;
      rects.push(r); if (iconR) rects.push(iconR);
      placedTexts.push({ text, x: p.x, y: p.y });
      const anchor = pos === 'right' ? 'start' : pos === 'left' ? 'end' : 'middle';
      const lsAttr = ls ? ` letter-spacing="${f1(ls * fs)}"` : '';
      if (icon && opt.drawIcon) out.push(opt.drawIcon(p.x, p.y));
      out.push(`<text x="${f1(tx)}" y="${f1(ty)}" dy="0.35em" font-size="${fs}" font-weight="${opt.weight || 500}" text-anchor="${anchor}" fill="${opt.color}"${lsAttr} ${halo(opt.halo || P.halo)}>${esc(text)}</text>`);
      return true;
    }
    return false;
  }
  const dot = (kind, r) => (x, y) => {
    const ring = theme === 'dark' ? P.land : '#FFFFFF';
    if (kind === 'station') {
      const s = r * 2;
      return `<rect x="${f1(x - r)}" y="${f1(y - r)}" width="${s}" height="${s}" rx="${f1(r * 0.42)}" fill="${P.poi.station}" stroke="${ring}" stroke-width="1.2"/><rect x="${f1(x - r * 0.5)}" y="${f1(y - r * 0.14)}" width="${f1(r)}" height="${f1(r * 0.28)}" fill="${ring}"/>`;
    }
    return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${P.poi[kind]}" stroke="${ring}" stroke-width="1.2"/>`;
  };

  const roadHalo = (cls) => {
    const wpx = cls === 'major' ? ctx.wMajor : ctx.wMinor;
    if (wpx >= 13) return cls === 'major' ? P.major : P.minor;
    return P.halo;
  };

  // 1. 駅
  for (const s of M.stations) {
    if (z < 0.045) break;
    pointLabel(s.x, s.y, s.name, { fs: z < 0.1 ? 11.5 : z < 0.2 ? 12.5 : 13, weight: 650, color: P.text, icon: z < 0.2 ? 5.5 : 6.5, drawIcon: dot('station', z < 0.2 ? 5.5 : 6.5) });
  }
  // 2. 川の名前
  if (z >= 0.08) {
    const onWater = 2 * RIVER_HW * z >= 15;
    alongLine(M.riverPts, M.riverName, { fs: 12, ls: 0.25, weight: 500, color: P.waterText, halo: onWater ? P.water : P.halo, max: 2, step: 420, maxDev: 3, sameGap: 360 });
  }
  // 3. 幹線の名前
  if (z >= 0.16) {
    const majors = M.rawStreets.filter((s) => s.cls === 'major' && s.name);
    for (const s of majors) alongLine(s.pts, s.name, { fs: 11.5, weight: 600, color: P.roadText, halo: roadHalo('major'), max: 2, step: 380, sameGap: 300 });
  }
  // 4. 町名（引きのとき）
  if (z >= 0.07 && z < 0.5) {
    for (const d of M.districts) if (!M.stations.some((s) => s.name.startsWith(d.name) && Math.hypot(s.x - d.x, s.y - d.y) < 700)) pointLabel(d.x, d.y, d.name, { fs: z < 0.15 ? 11.5 : 12.5, ls: 0.12, weight: 600, color: P.text2 });
  }
  // 5. 公園・施設
  const ranked = M.placesInt.filter((p) => p.kind !== 'station').slice().sort((a, b) => a.rank - b.rank);
  for (const p of ranked) {
    const isPark = p.kind === 'park';
    const minZ = isPark ? (p.rank <= 1 ? 0.14 : 0.3) : p.rank <= 3 ? 0.42 : 0.85;
    if (z < minZ) continue;
    if (isPark && !p.bank && p.group) {
      // 面の中央に緑の文字。小さい面は記号つき
      const g = p.group;
      const big = g.cells.length >= 2 && z >= 0.25;
      if (big || z >= 0.9) {
        pointLabel(p.x, p.y, p.name, { fs: 11.5, weight: 600, color: P.parkText });
        continue;
      }
    }
    const fs = p.rank >= 4 ? 11 : 11.5;
    pointLabel(p.x, p.y, p.name, {
      fs, weight: p.rank >= 4 ? 500 : 600, color: isPark ? P.parkText : poiText(p.kind), icon: 4.6, drawIcon: dot(p.kind, 4.6),
    });
  }
  // 6. 旧街道・名前のある細い道・路線名
  if (z >= 0.45) {
    for (const s of M.rawStreets) {
      if (s.cls !== 'minor' || !s.name) continue;
      if (!s.name.startsWith('旧') && z < 0.95) continue;
      alongLine(s.pts, s.name, { fs: 11, weight: 500, color: P.roadText, halo: roadHalo('minor'), max: 1, step: 400, sameGap: 280 });
    }
  }
  if (z >= 0.22 && z < 1.4) alongLine(M.railPts, M.railName, { fs: 11, weight: 500, color: P.text2, halo: P.halo, max: 1, step: 500, maxDev: 2.5, sameGap: 500 });
}
