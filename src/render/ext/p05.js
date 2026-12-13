// 写真編集（ペルソナ 05）の模擬の写真。外部の画像は使わず、写実寄りの風景・人物を Canvas で描く。
// 1 枚ごとに「写真」「範囲（空・人・通行人・物）」「通行人のいない背景（消去の模擬）」を同じ形で作る。
// 範囲は描いた形から作るので、本物の人の切り抜き（Vision）の代わりになる（模擬のマスク）。
//   getPhoto(id, {long}) -> { id, w, h, image, clean, blur, maskA, maskB, meta }
//     maskA: R=空 G=主役の人 B=通行人1   maskB: R=通行人2 G=物（ボール） B=0
//   getThumb(id, size) -> 正方形の縮小（一覧・写真を選ぶ画面用）
// ブラウザだけで使う（DOM の canvas）。範囲の数値（空の割合など）は recipe.js の PHOTO_META にも持つ（Node の試験用）。

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash2(x, y, s) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, oct = 4) { let t = 0, amp = 0.5, f = 1, n = 0; for (let i = 0; i < oct; i++) { t += amp * vnoise(x * f, y * f, s + i * 31); n += amp; f *= 2.03; amp *= 0.5; } return t / n; }
function hex(c) { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgba(c, a) { const [r, g, b] = Array.isArray(c) ? c : hex(c); return `rgba(${r | 0},${g | 0},${b | 0},${a})`; }
function mixc(a, b, t) { const A = Array.isArray(a) ? a : hex(a), B = Array.isArray(b) ? b : hex(b); return [lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)]; }

/** 塗り＋光の向きの陰影（path の中だけに描く） */
function shadePath(g, path, { base, light, shadow, dir = [1, -0.3], box, rim = null, rimW = 0.12 }) {
  g.save();
  g.fillStyle = base; g.fill(path);
  g.clip(path);
  const [x0, y0, x1, y1] = box;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.hypot(x1 - x0, y1 - y0) / 2;
  const dl = Math.hypot(dir[0], dir[1]) || 1, dx = dir[0] / dl, dy = dir[1] / dl;
  const gr = g.createLinearGradient(cx - dx * r, cy - dy * r, cx + dx * r, cy + dy * r);
  gr.addColorStop(0, shadow); gr.addColorStop(0.5, 'rgba(0,0,0,0)'); gr.addColorStop(1, light);
  g.fillStyle = gr; g.fillRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4);
  if (rim) {
    const rg = g.createLinearGradient(cx + dx * r * (1 - rimW * 2), cy + dy * r * (1 - rimW * 2), cx + dx * r, cy + dy * r);
    rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, rim);
    g.fillStyle = rg; g.fillRect(x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4);
  }
  g.restore();
}
/** A→B の太さの変わる手足（丸い端） */
function limb(A, B, wa, wb) {
  const dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
  const p = new Path2D();
  const a0 = Math.atan2(ny, nx);
  p.moveTo(A[0] + nx * wa, A[1] + ny * wa);
  p.lineTo(B[0] + nx * wb, B[1] + ny * wb);
  p.arc(B[0], B[1], wb, a0, a0 + Math.PI, true);
  p.lineTo(A[0] - nx * wa, A[1] - ny * wa);
  p.arc(A[0], A[1], wa, a0 + Math.PI, a0 + TAU, true);
  p.closePath();
  return p;
}
/** 点の列（[x,y]）を滑らかな閉じた形に */
function blob(pts) {
  const p = new Path2D(), n = pts.length;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let m = mid(pts[n - 1], pts[0]);
  p.moveTo(m[0], m[1]);
  for (let i = 0; i < n; i++) { const c = pts[i], nx = mid(c, pts[(i + 1) % n]); p.quadraticCurveTo(c[0], c[1], nx[0], nx[1]); }
  p.closePath();
  return p;
}
function bboxOf(pts) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; }

/** 画素の後処理: センサーの粒・周辺減光・わずかな色にじみ */
function sensor(g, W, H, { grain = 0.018, vignette = 0.22, seed = 1, lift = 0 } = {}) {
  const im = g.getImageData(0, 0, W, H), d = im.data;
  const cx = W / 2, cy = H / 2, R = Math.hypot(cx, cy);
  const r = rng(seed);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const v = 1 - vignette * Math.pow(Math.hypot(x - cx, y - cy) / R, 2.2);
    const n = (r() + r() - 1) * grain * 255;
    const lum = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    const k = n * (1.2 - lum); // 暗い所ほど粒が見える
    d[i] = clamp(d[i] * v + k + lift, 0, 255); d[i + 1] = clamp(d[i + 1] * v + k + lift, 0, 255); d[i + 2] = clamp(d[i + 2] * v + k * 1.1 + lift, 0, 255);
  }
  g.putImageData(im, 0, 0);
}

// ================================================================ 海辺の人物
const BEACH = {
  sky0: '#b5c3cc', sky1: '#dfe3e0', skyH: '#eceee9',
  seaFar: '#a8b8ba', seaMid: '#7b979b', seaNear: '#567f84',
  wet: '#9c9488', sand: '#cdb99a', sandDeep: '#b39b7a',
  skin: '#c79a7e', skinLit: '#e3b898', skinSh: '#7e5646',
  dress: '#ebe8e1', dressLit: '#fffaf0', dressSh: '#a7afb7',
  hair: '#2b1d17', hat: '#d8bd86', hatSh: '#8e7447', band: '#1c1a1a',
};

function beachPerson(fx, fy, Hp) {
  // 局所座標: 足元が (0,0)、上が −、単位 = 身長
  const P = (x, y) => [fx + x * Hp, fy + y * Hp];
  const parts = {};
  const legL = [P(-0.036, -0.33), P(-0.032, -0.025)], legR = [P(0.03, -0.33), P(0.05, -0.03)];
  parts.legL = limb(legL[0], legL[1], 0.026 * Hp, 0.017 * Hp);
  parts.legR = limb(legR[0], legR[1], 0.026 * Hp, 0.016 * Hp);
  parts.footL = blob([P(-0.05, -0.012), P(-0.03, -0.03), P(-0.012, -0.012), P(-0.02, 0.003), P(-0.05, 0.004)]);
  parts.footR = blob([P(0.035, -0.014), P(0.06, -0.034), P(0.078, -0.012), P(0.07, 0.003), P(0.04, 0.004)]);
  // 腕（左は下ろす、右は帽子のつばへ）
  parts.armL = limb(P(-0.092, -0.785), P(-0.118, -0.63), 0.024 * Hp, 0.019 * Hp);
  parts.foreL = limb(P(-0.118, -0.63), P(-0.122, -0.5), 0.019 * Hp, 0.014 * Hp);
  parts.handL = blob([P(-0.134, -0.505), P(-0.112, -0.51), P(-0.108, -0.47), P(-0.118, -0.452), P(-0.132, -0.466)]);
  parts.armR = limb(P(0.09, -0.785), P(0.165, -0.86), 0.023 * Hp, 0.018 * Hp);
  parts.foreR = limb(P(0.165, -0.86), P(0.112, -0.958), 0.018 * Hp, 0.013 * Hp);
  parts.handR = blob([P(0.098, -0.975), P(0.124, -0.978), P(0.132, -0.955), P(0.116, -0.94), P(0.098, -0.948)]);
  // ワンピース（風で裾が左へ）
  const dressPts = [P(-0.07, -0.805), P(-0.05, -0.79), P(0, -0.775), P(0.05, -0.79), P(0.072, -0.805), P(0.088, -0.77), P(0.074, -0.70), P(0.064, -0.64),
    P(0.10, -0.52), P(0.135, -0.40), P(0.14, -0.315), P(0.09, -0.30), P(0.04, -0.31), P(-0.02, -0.295), P(-0.09, -0.30), P(-0.17, -0.32), P(-0.20, -0.34), P(-0.155, -0.43), P(-0.11, -0.54), P(-0.07, -0.64), P(-0.078, -0.70), P(-0.09, -0.77)];
  parts.dress = blob(dressPts); parts.dressBox = bboxOf(dressPts);
  parts.neck = limb(P(0.004, -0.80), P(0.006, -0.85), 0.02 * Hp, 0.018 * Hp);
  const headPts = []; for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU; headPts.push(P(0.008 + Math.cos(a) * 0.043 * (1 + 0.08 * Math.sin(a)), -0.895 + Math.sin(a) * 0.055)); }
  parts.head = blob(headPts); parts.headBox = bboxOf(headPts);
  const hairBack = [P(-0.06, -0.93), P(-0.075, -0.84), P(-0.10, -0.76), P(-0.08, -0.72), P(-0.03, -0.75), P(0.04, -0.76), P(0.085, -0.73), P(0.1, -0.77), P(0.07, -0.86), P(0.062, -0.93), P(0, -0.955)];
  parts.hairBack = blob(hairBack);
  parts.hairL = blob([P(-0.04, -0.93), P(-0.052, -0.87), P(-0.058, -0.80), P(-0.04, -0.79), P(-0.028, -0.86), P(-0.02, -0.92)]);
  parts.hairR = blob([P(0.05, -0.93), P(0.058, -0.86), P(0.068, -0.79), P(0.052, -0.80), P(0.04, -0.86), P(0.036, -0.92)]);
  // 帽子
  const brim = []; for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU; const rx = 0.158 * (1 + 0.03 * Math.sin(a * 3)), ry = 0.038; const x = Math.cos(a) * rx, y = Math.sin(a) * ry; const c = Math.cos(-0.12), s = Math.sin(-0.12); brim.push(P(0.01 + x * c - y * s, -0.952 + x * s + y * c)); }
  parts.brim = blob(brim); parts.brimBox = bboxOf(brim);
  const crown = [P(-0.058, -0.958), P(-0.056, -0.99), P(-0.035, -1.012), P(0.01, -1.02), P(0.05, -1.01), P(0.068, -0.985), P(0.068, -0.962), P(0.01, -0.95)];
  parts.crown = blob(crown); parts.crownBox = bboxOf(crown);
  parts.band = blob([P(-0.057, -0.97), P(-0.056, -0.984), P(0.01, -0.99), P(0.068, -0.98), P(0.068, -0.966), P(0.01, -0.962)]);
  parts.all = [parts.hairBack, parts.legL, parts.legR, parts.footL, parts.footR, parts.armL, parts.foreL, parts.handL, parts.armR, parts.foreR, parts.handR, parts.dress, parts.neck, parts.head, parts.hairL, parts.hairR, parts.brim, parts.crown];
  parts.P = P; parts.Hp = Hp; parts.fx = fx; parts.fy = fy;
  return parts;
}

function drawBeachPerson(g, pp, mode) {
  const { P, Hp } = pp;
  if (mode !== 'color') { g.fillStyle = mode; for (const p of pp.all) g.fill(p); return; }
  const C = BEACH, dir = [1, -0.25];
  const skin = (p, box) => shadePath(g, p, { base: C.skin, light: rgba(C.skinLit, 0.85), shadow: rgba(C.skinSh, 0.8), dir, box, rim: 'rgba(255,226,190,0.55)' });
  shadePath(g, pp.hairBack, { base: C.hair, light: 'rgba(120,80,55,0.55)', shadow: 'rgba(0,0,0,0.4)', dir, box: bboxOf([P(-0.1, -0.96), P(0.1, -0.72)]) });
  const boxOfSeg = (a, b, w) => [Math.min(a[0], b[0]) - w, Math.min(a[1], b[1]) - w, Math.max(a[0], b[0]) + w, Math.max(a[1], b[1]) + w];
  skin(pp.legL, boxOfSeg(P(-0.036, -0.33), P(-0.032, -0.02), 0.03 * Hp));
  skin(pp.legR, boxOfSeg(P(0.03, -0.33), P(0.05, -0.03), 0.03 * Hp));
  // サンダル（足の甲の帯）
  g.fillStyle = '#6b4a33'; g.fill(pp.footL); g.fill(pp.footR);
  g.fillStyle = rgba(C.skinLit, 0.5); g.fill(blob([P(-0.046, -0.014), P(-0.032, -0.024), P(-0.02, -0.014), P(-0.03, -0.008)]));
  skin(pp.armL, boxOfSeg(P(-0.092, -0.785), P(-0.118, -0.63), 0.03 * Hp));
  skin(pp.foreL, boxOfSeg(P(-0.118, -0.63), P(-0.122, -0.5), 0.03 * Hp));
  skin(pp.handL, boxOfSeg(P(-0.134, -0.51), P(-0.108, -0.45), 0.01 * Hp));
  skin(pp.armR, boxOfSeg(P(0.09, -0.785), P(0.165, -0.86), 0.03 * Hp));
  skin(pp.foreR, boxOfSeg(P(0.165, -0.86), P(0.112, -0.958), 0.03 * Hp));
  // ワンピース
  shadePath(g, pp.dress, { base: C.dress, light: rgba(C.dressLit, 0.9), shadow: rgba(C.dressSh, 0.85), dir: [1, -0.15], box: pp.dressBox, rim: 'rgba(255,240,215,0.8)', rimW: 0.1 });
  g.save(); g.clip(pp.dress);
  // 布のしわ（縦の陰影）と胸の下・腰の影
  const r = rng(7);
  for (let i = 0; i < 14; i++) {
    const x = lerp(-0.16, 0.12, i / 13) + (r() - 0.5) * 0.02, top = -0.62 + r() * 0.06;
    const a = P(x * 0.55, top), b = P(x + (r() - 0.5) * 0.02 - 0.02, -0.30);
    const gr = g.createLinearGradient(a[0], 0, a[0] + 0.012 * Hp, 0);
    gr.addColorStop(0, 'rgba(90,100,115,0)'); gr.addColorStop(0.5, `rgba(90,100,115,${0.08 + r() * 0.1})`); gr.addColorStop(1, 'rgba(90,100,115,0)');
    g.strokeStyle = gr; g.lineWidth = 0.012 * Hp; g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo(lerp(a[0], b[0], 0.5) + (r() - 0.5) * 6, lerp(a[1], b[1], 0.5), b[0], b[1]); g.stroke();
  }
  let wg = g.createLinearGradient(0, P(0, -0.66)[1], 0, P(0, -0.6)[1]);
  wg.addColorStop(0, 'rgba(70,78,90,0)'); wg.addColorStop(0.5, 'rgba(70,78,90,0.22)'); wg.addColorStop(1, 'rgba(70,78,90,0)');
  g.fillStyle = wg; g.fillRect(P(-0.3, 0)[0], P(0, -0.67)[1], 0.6 * Hp, 0.08 * Hp);
  // 腰の紐
  g.strokeStyle = 'rgba(200,190,170,0.9)'; g.lineWidth = 0.006 * Hp; g.beginPath(); g.moveTo(...P(-0.07, -0.64)); g.quadraticCurveTo(...P(0, -0.632), ...P(0.066, -0.642)); g.stroke();
  g.restore();
  // 首・顔
  skin(pp.neck, boxOfSeg(P(0.004, -0.80), P(0.006, -0.85), 0.025 * Hp));
  skin(pp.head, pp.headBox);
  // 顔の細部（帽子の影の中なので控えめ）
  const eye = (x) => { const e = P(x, -0.905); const gr = g.createRadialGradient(e[0], e[1], 0, e[0], e[1], 0.012 * Hp); gr.addColorStop(0, 'rgba(40,24,20,0.75)'); gr.addColorStop(1, 'rgba(40,24,20,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(e[0], e[1], 0.012 * Hp, 0.006 * Hp, 0, 0, TAU); g.fill(); };
  eye(-0.012); eye(0.026);
  g.strokeStyle = 'rgba(110,70,55,0.45)'; g.lineWidth = 0.003 * Hp; g.beginPath(); g.moveTo(...P(0.009, -0.9)); g.quadraticCurveTo(...P(0.016, -0.878), ...P(0.007, -0.874)); g.stroke();
  g.fillStyle = 'rgba(165,85,80,0.7)'; g.beginPath(); g.ellipse(...P(0.008, -0.858), 0.011 * Hp, 0.0045 * Hp, -0.05, 0, TAU); g.fill();
  g.fillStyle = 'rgba(210,120,110,0.18)'; g.beginPath(); g.ellipse(...P(0.034, -0.878), 0.012 * Hp, 0.008 * Hp, 0, 0, TAU); g.fill();
  // 前髪の横
  g.fillStyle = C.hair; g.fill(pp.hairL); g.fill(pp.hairR);
  g.save(); g.clip(pp.hairR); g.fillStyle = 'rgba(150,100,70,0.35)'; g.fillRect(...P(0.04, -0.95), 0.05 * Hp, 0.2 * Hp); g.restore();
  // 帽子の影（顔の上半分）
  g.save(); g.clip(pp.head);
  const hs = g.createLinearGradient(0, P(0, -0.95)[1], 0, P(0, -0.86)[1]);
  hs.addColorStop(0, 'rgba(60,35,25,0.55)'); hs.addColorStop(0.55, 'rgba(60,35,25,0.32)'); hs.addColorStop(1, 'rgba(60,35,25,0)');
  g.fillStyle = hs; g.fillRect(...P(-0.08, -0.96), 0.18 * Hp, 0.12 * Hp);
  g.restore();
  // 帽子（麦わら）
  shadePath(g, pp.brim, { base: C.hat, light: 'rgba(255,238,190,0.7)', shadow: rgba(C.hatSh, 0.7), dir: [1, -0.6], box: pp.brimBox, rim: 'rgba(255,245,215,0.7)' });
  g.save(); g.clip(pp.brim);
  g.strokeStyle = 'rgba(120,95,55,0.28)'; g.lineWidth = 0.0018 * Hp;
  const bc = P(0.01, -0.952);
  for (let i = 0; i < 70; i++) { const a = (i / 70) * TAU; g.beginPath(); g.moveTo(bc[0] + Math.cos(a) * 0.06 * Hp, bc[1] + Math.sin(a) * 0.015 * Hp); g.lineTo(bc[0] + Math.cos(a) * 0.17 * Hp, bc[1] + Math.sin(a) * 0.045 * Hp); g.stroke(); }
  for (let k = 0; k < 7; k++) { g.beginPath(); g.ellipse(bc[0], bc[1], (0.07 + k * 0.014) * Hp, (0.018 + k * 0.0035) * Hp, -0.12, 0, TAU); g.stroke(); }
  // つばの裏（下側）の影
  const ub = g.createLinearGradient(0, bc[1] - 0.01 * Hp, 0, bc[1] + 0.04 * Hp);
  ub.addColorStop(0, 'rgba(70,50,25,0)'); ub.addColorStop(1, 'rgba(70,50,25,0.45)');
  g.fillStyle = ub; g.fillRect(bc[0] - 0.2 * Hp, bc[1] - 0.01 * Hp, 0.4 * Hp, 0.06 * Hp);
  g.restore();
  shadePath(g, pp.crown, { base: C.hat, light: 'rgba(255,240,200,0.75)', shadow: rgba(C.hatSh, 0.75), dir: [1, -0.4], box: pp.crownBox });
  g.fillStyle = C.band; g.fill(pp.band);
  g.save(); g.clip(pp.band); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(...P(0.03, -1), 0.05 * Hp, 0.05 * Hp); g.restore();
  // 手（つばを持つ）は帽子の上
  shadePath(g, pp.handR, { base: C.skin, light: rgba(C.skinLit, 0.85), shadow: rgba(C.skinSh, 0.6), dir, box: boxOfSeg(P(0.098, -0.98), P(0.132, -0.94), 0.01 * Hp) });
}

/** 遠くの通行人（小さい）。kind 0: 赤いシャツ、1: 紺 */
function passerby(fx, fy, Hs, kind) {
  const P = (x, y) => [fx + x * Hs, fy + y * Hs];
  const parts = {};
  const step = kind === 0 ? 0.08 : -0.06;
  parts.legA = limb(P(-0.03, -0.48), P(-0.03 - step, -0.02), 0.045 * Hs, 0.03 * Hs);
  parts.legB = limb(P(0.03, -0.48), P(0.03 + step, -0.02), 0.045 * Hs, 0.03 * Hs);
  parts.body = blob([P(-0.11, -0.80), P(0.11, -0.80), P(0.12, -0.62), P(0.10, -0.46), P(-0.10, -0.46), P(-0.12, -0.62)]);
  parts.armA = limb(P(-0.11, -0.78), P(-0.14 + step * 0.6, -0.52), 0.035 * Hs, 0.028 * Hs);
  parts.armB = limb(P(0.11, -0.78), P(0.14 - step * 0.6, -0.52), 0.035 * Hs, 0.028 * Hs);
  parts.head = blob([P(-0.06, -0.86), P(0, -0.82), P(0.06, -0.86), P(0.065, -0.94), P(0, -0.99), P(-0.065, -0.94)]);
  parts.all = [parts.legA, parts.legB, parts.body, parts.armA, parts.armB, parts.head];
  parts.box = bboxOf([P(-0.2, -1), P(0.2, 0.02)]);
  parts.kind = kind; parts.P = P; parts.Hs = Hs;
  return parts;
}
function drawPasserby(g, p, mode) {
  if (mode !== 'color') { g.fillStyle = mode; for (const x of p.all) g.fill(x); return; }
  const shirt = p.kind === 0 ? '#a8382e' : '#2f3c57', pants = p.kind === 0 ? '#2b2e36' : '#b7ab95', skin = '#a87a60';
  const dir = [1, -0.2];
  shadePath(g, p.legA, { base: pants, light: 'rgba(255,255,255,0.15)', shadow: 'rgba(0,0,0,0.35)', dir, box: p.box });
  shadePath(g, p.legB, { base: pants, light: 'rgba(255,255,255,0.15)', shadow: 'rgba(0,0,0,0.35)', dir, box: p.box });
  shadePath(g, p.armA, { base: skin, light: 'rgba(255,220,190,0.3)', shadow: 'rgba(0,0,0,0.3)', dir, box: p.box });
  shadePath(g, p.body, { base: shirt, light: 'rgba(255,230,200,0.3)', shadow: 'rgba(0,0,0,0.35)', dir, box: p.box });
  shadePath(g, p.armB, { base: skin, light: 'rgba(255,220,190,0.3)', shadow: 'rgba(0,0,0,0.3)', dir, box: p.box });
  shadePath(g, p.head, { base: skin, light: 'rgba(255,220,190,0.35)', shadow: 'rgba(0,0,0,0.3)', dir, box: p.box });
  g.save(); g.clip(p.head); g.fillStyle = '#231a16'; g.fillRect(...p.P(-0.1, -1.02), 0.2 * p.Hs, 0.1 * p.Hs); g.restore();
}

function drawBeach(g, W, H, { mode = 'color', clean = false, layer = null } = {}) {
  // 水平は 2.3° 傾いている（撮る時に傾けた）。全体を回して描く
  const tilt = (-2.3 * Math.PI) / 180;
  const cover = Math.abs(Math.cos(tilt)) + Math.abs(Math.sin(tilt)) * Math.max(W / H, H / W);
  g.save();
  g.translate(W / 2, H / 2); g.rotate(tilt); g.scale(cover, cover); g.translate(-W / 2, -H / 2);
  const yh = H * 0.455, ySea = H * 0.62, yWet = H * 0.665, yDry = H * 0.905;
  const person = beachPerson(W * 0.43, H * 0.80, H * 0.56);
  const p1 = passerby(W * 0.78, H * 0.676, H * 0.072, 0), p2 = passerby(W * 0.865, H * 0.69, H * 0.078, 1);
  if (mode !== 'color') {
    g.fillStyle = '#000'; g.fillRect(-W, -H, W * 3, H * 3);
    if (layer === 'sky') { g.fillStyle = '#fff'; g.fillRect(-W, -H, W * 3, yh + H); g.fillStyle = '#000'; drawHeadland(g, W, H, yh, '#000'); drawBeachPerson(g, person, '#000'); }
    if (layer === 'subject') drawBeachPerson(g, person, '#fff');
    const withShadow = (p) => { drawPasserby(g, p, '#fff'); g.beginPath(); g.ellipse(p.P(0, 0)[0] - p.Hs * 0.35, p.P(0, 0)[1], p.Hs * 0.5, p.Hs * 0.07, 0, 0, TAU); g.fill(); g.fillRect(p.P(-0.25, 0)[0], p.P(0, 0)[1], p.Hs * 0.5, p.Hs * 1.0); };
    if (layer === 'p1b') drawPasserby(g, p1, '#fff');
    if (layer === 'p2b') drawPasserby(g, p2, '#fff');
    if (layer === 'p1') withShadow(p1);
    if (layer === 'p2') withShadow(p2);
    if (layer === 'ball') { g.fillStyle = '#fff'; g.beginPath(); g.arc(W * 0.74, H * 0.865, H * 0.028, 0, TAU); g.fill(); }
    g.restore();
    return;
  }
  // 空
  let gr = g.createLinearGradient(0, -H * 0.1, 0, yh);
  gr.addColorStop(0, BEACH.sky0); gr.addColorStop(0.62, BEACH.sky1); gr.addColorStop(1, BEACH.skyH);
  g.fillStyle = gr; g.fillRect(-W, -H, W * 3, yh + H + 2);
  // 太陽の明るみ（右上の外）
  gr = g.createRadialGradient(W * 1.05, H * 0.06, 0, W * 1.05, H * 0.06, W * 0.9);
  gr.addColorStop(0, 'rgba(255,248,230,0.75)'); gr.addColorStop(0.35, 'rgba(255,244,225,0.25)'); gr.addColorStop(1, 'rgba(255,244,225,0)');
  g.fillStyle = gr; g.fillRect(-W, -H, W * 3, yh + H);
  // 薄い雲（横に流れる筋）
  cloudPass(g, W, H, yh, { seed: 3, amount: 0.55, color: [246, 246, 242], stretch: 5 });
  drawHeadland(g, W, H, yh, null);
  // 海
  gr = g.createLinearGradient(0, yh, 0, ySea);
  gr.addColorStop(0, BEACH.seaFar); gr.addColorStop(0.18, BEACH.seaMid); gr.addColorStop(1, BEACH.seaNear);
  g.fillStyle = gr; g.fillRect(-W, yh, W * 3, ySea - yh + 6);
  waves(g, W, H, yh, ySea);
  // 波打ち際・濡れた砂・乾いた砂
  gr = g.createLinearGradient(0, ySea, 0, yDry);
  gr.addColorStop(0, '#c9cfcc'); gr.addColorStop(0.12, '#aaa79d'); gr.addColorStop(0.55, BEACH.wet); gr.addColorStop(1, '#b4a388');
  g.fillStyle = gr; g.fillRect(-W, ySea, W * 3, H * 2);
  wetSandReflect(g, W, H, ySea, yDry, person, [p1, p2], clean);
  surf(g, W, H, ySea, yWet);
  gr = g.createLinearGradient(0, yDry - H * 0.02, 0, H * 1.1);
  gr.addColorStop(0, 'rgba(191,171,140,0)'); gr.addColorStop(0.12, 'rgba(196,178,146,0.85)'); gr.addColorStop(0.3, BEACH.sand); gr.addColorStop(1, BEACH.sandDeep);
  g.fillStyle = gr; g.beginPath(); g.moveTo(-W, yDry + 6);
  for (let x = -W; x <= W * 2; x += 20) g.lineTo(x, yDry + Math.sin(x * 0.011) * 5 + Math.sin(x * 0.037) * 2);
  g.lineTo(W * 2, H * 2); g.lineTo(-W, H * 2); g.closePath(); g.fill();
  sandTexture(g, W, H, yDry + H * 0.01);
  footprints(g, W, H, person);
  // ボール
  const bx = W * 0.74, by = H * 0.865, br = H * 0.028;
  g.fillStyle = 'rgba(70,55,40,0.35)'; g.beginPath(); g.ellipse(bx - br * 0.9, by + br * 0.8, br * 1.4, br * 0.35, 0, 0, TAU); g.fill();
  g.save(); g.beginPath(); g.arc(bx, by, br, 0, TAU); g.clip();
  const cols = ['#f4f1ea', '#d2463c', '#f4f1ea', '#2e74b5', '#f4f1ea', '#f0b938'];
  for (let i = 0; i < 6; i++) { g.fillStyle = cols[i]; g.beginPath(); g.moveTo(bx, by - br * 0.1); g.arc(bx, by - br * 0.1, br * 1.6, (i / 6) * TAU + 0.3, ((i + 1) / 6) * TAU + 0.3); g.closePath(); g.fill(); }
  gr = g.createRadialGradient(bx + br * 0.4, by - br * 0.45, br * 0.1, bx, by, br * 1.1);
  gr.addColorStop(0, 'rgba(255,255,255,0.45)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(40,30,20,0.45)');
  g.fillStyle = gr; g.fillRect(bx - br, by - br, br * 2, br * 2); g.restore();
  // 人の影（左奥へ伸びる）
  g.save(); g.filter = `blur(${Math.max(1, H * 0.004)}px)`;
  g.fillStyle = 'rgba(70,60,52,0.38)';
  g.beginPath(); g.moveTo(person.fx - H * 0.03, person.fy); g.lineTo(person.fx - H * 0.31, person.fy - H * 0.07); g.lineTo(person.fx - H * 0.33, person.fy - H * 0.055); g.lineTo(person.fx + H * 0.025, person.fy + H * 0.006); g.closePath(); g.fill();
  g.restore();
  if (!clean) {
    for (const p of [p1, p2]) { g.fillStyle = 'rgba(70,60,52,0.3)'; g.beginPath(); g.ellipse(p.P(0, 0)[0] - p.Hs * 0.35, p.P(0, 0)[1], p.Hs * 0.45, p.Hs * 0.05, 0, 0, TAU); g.fill(); drawPasserby(g, p, 'color'); }
  }
  drawBeachPerson(g, person, 'color');
  g.restore();
}
function drawHeadland(g, W, H, yh, solid) {
  const pts = [[-W * 0.2, yh + 1], [-W * 0.2, yh - H * 0.03], [W * 0.02, yh - H * 0.034], [W * 0.1, yh - H * 0.026], [W * 0.17, yh - H * 0.018], [W * 0.26, yh - H * 0.006], [W * 0.31, yh + 1]];
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
  g.lineTo(pts.at(-1)[0], pts.at(-1)[1]); g.closePath();
  if (solid) { g.fillStyle = solid; g.fill(); return; }
  const gr = g.createLinearGradient(0, yh - H * 0.035, 0, yh);
  gr.addColorStop(0, '#93a3a3'); gr.addColorStop(1, '#a9b5b2');
  g.fillStyle = gr; g.fill();
}
function cloudPass(g, W, H, yh, { seed, amount, color, stretch, x0 = -W, x1 = 2 * W, y0 = -H * 0.2 }) {
  const w = Math.round(W * 0.5), hgt = Math.round((yh - y0) * 0.5);
  const c = mk(w, hgt), cg = c.getContext('2d'), im = cg.createImageData(w, hgt), d = im.data;
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / hgt;
    let n = fbm(u * 3 / stretch * 4, v * 6, seed, 5);
    n = smooth(0.48, 0.78, n) * amount * (0.4 + 0.6 * smooth(0.0, 0.7, v)) * (1 - smooth(0.85, 1, v) * 0.6);
    const i = (y * w + x) * 4; d[i] = color[0]; d[i + 1] = color[1]; d[i + 2] = color[2]; d[i + 3] = n * 255;
  }
  cg.putImageData(im, 0, 0);
  g.save(); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, y0, W, yh - y0); g.restore();
}
function waves(g, W, H, yh, ySea) {
  const r = rng(11);
  const span = ySea - yh;
  for (let i = 0; i < 900; i++) {
    const t = Math.pow(r(), 1.7);
    const y = yh + t * span;
    const len = (6 + r() * 40) * (0.3 + t * 2.4) * (W / 900);
    const x = -W * 0.1 + r() * W * 1.2;
    const light = r() < 0.55;
    g.strokeStyle = light ? `rgba(225,235,232,${0.08 + r() * 0.2})` : `rgba(30,60,66,${0.07 + r() * 0.16})`;
    g.lineWidth = Math.max(0.6, (0.4 + t * 2.2) * (H / 1200));
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y + (r() - 0.5) * 0.6); g.stroke();
  }
  // 太陽のきらめき（右寄りの帯）
  for (let i = 0; i < 260; i++) {
    const t = Math.pow(r(), 1.3), y = yh + t * span * 0.95;
    const x = W * (0.86 + (r() - 0.5) * (0.16 + t * 0.5));
    g.fillStyle = `rgba(255,250,235,${0.25 + r() * 0.6})`;
    g.fillRect(x, y, (1 + r() * 4) * (0.5 + t), Math.max(0.7, 0.6 + t));
  }
  // 遠くの海は霞む
  const gr = g.createLinearGradient(0, yh, 0, yh + span * 0.35);
  gr.addColorStop(0, 'rgba(225,229,226,0.65)'); gr.addColorStop(1, 'rgba(225,229,226,0)');
  g.fillStyle = gr; g.fillRect(-W, yh, W * 3, span * 0.4);
}
function surf(g, W, H, ySea, yWet) {
  const r = rng(23);
  // 寄せる波の泡（不規則な白い帯）
  for (let k = 0; k < 4; k++) {
    const base = ySea - H * 0.012 + k * H * 0.011;
    g.beginPath(); g.moveTo(-W, base + H);
    for (let x = -W; x <= W * 2; x += 8) g.lineTo(x, base + Math.sin(x * 0.013 + k * 2) * H * 0.004 + (fbm(x * 0.02, k, 5) - 0.5) * H * 0.012);
    g.lineTo(W * 2, base + H); g.closePath();
    g.save(); g.clip();
    const gr = g.createLinearGradient(0, base - H * 0.006, 0, base + H * 0.02);
    gr.addColorStop(0, `rgba(250,250,246,${0.85 - k * 0.18})`); gr.addColorStop(0.35, `rgba(240,242,238,${0.45 - k * 0.08})`); gr.addColorStop(1, 'rgba(240,242,238,0)');
    g.fillStyle = gr; g.fillRect(-W, base - H * 0.01, W * 3, H * 0.04);
    g.restore();
  }
  // 泡のレース（点の集まり）
  for (let i = 0; i < 2200; i++) {
    const x = -W * 0.05 + r() * W * 1.1, y = lerp(ySea - H * 0.005, yWet + H * 0.01, Math.pow(r(), 1.4));
    if (fbm(x * 0.03, y * 0.08, 9) < 0.5) continue;
    g.fillStyle = `rgba(252,252,248,${0.2 + r() * 0.5})`;
    g.fillRect(x, y, 1 + r() * 3 * (W / 900), 0.8 + r() * 1.2);
  }
}
function wetSandReflect(g, W, H, ySea, yDry, person, others, clean) {
  // 濡れた砂は空と人を映す
  g.save();
  g.beginPath(); g.rect(-W, ySea + H * 0.02, W * 3, yDry - ySea); g.clip();
  const gr = g.createLinearGradient(0, ySea, 0, yDry);
  gr.addColorStop(0, 'rgba(225,230,228,0.55)'); gr.addColorStop(0.5, 'rgba(210,214,210,0.2)'); gr.addColorStop(1, 'rgba(210,214,210,0)');
  g.fillStyle = gr; g.fillRect(-W, ySea, W * 3, yDry - ySea);
  const mirror = (fy, draw) => { g.save(); g.translate(0, fy * 2); g.scale(1, -1); g.globalAlpha = 0.22; g.filter = `blur(${H * 0.003}px)`; draw(); g.restore(); };
  mirror(person.fy + H * 0.004, () => drawBeachPerson(g, person, 'color'));
  if (!clean) for (const p of others) mirror(p.fy + H * 0.002, () => drawPasserby(g, p, 'color'));
  // 水の筋
  const r = rng(41);
  for (let i = 0; i < 160; i++) { const y = lerp(ySea + H * 0.02, yDry, r()); g.fillStyle = `rgba(240,240,236,${0.05 + r() * 0.12})`; g.fillRect(-W * 0.1 + r() * W * 1.2, y, (20 + r() * 120) * (W / 900), 1); }
  g.restore();
}
function sandTexture(g, W, H, y0) {
  const x0 = 0, w = W, hgt = Math.round(H - y0);
  if (hgt <= 0) return;
  const im = g.getImageData(0, 0, 1, 1); // 回転中なので画素の処理は別の面で
  void im;
  const c = mk(w, hgt), cg = c.getContext('2d'), id = cg.createImageData(w, hgt), d = id.data;
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
    const n = fbm(x * 0.05, y * 0.12, 77, 3) - 0.5, f = hash2(x, y, 5) - 0.5, rip = Math.sin(x * 0.02 + fbm(x * 0.004, y * 0.01, 3) * 9 + y * 0.09) * 0.5;
    const v = n * 0.5 + f * 0.6 + rip * 0.25;
    const i = (y * w + x) * 4;
    d[i] = v > 0 ? 255 : 40; d[i + 1] = v > 0 ? 245 : 30; d[i + 2] = v > 0 ? 225 : 20; d[i + 3] = Math.abs(v) * 70;
  }
  cg.putImageData(id, 0, 0);
  for (let k = -1; k <= 1; k++) g.drawImage(c, x0 + k * w, y0, w, hgt * 1.6);
}
function footprints(g, W, H, person) {
  const r = rng(31);
  for (let i = 0; i < 11; i++) {
    const t = i / 10;
    const x = person.fx - W * 0.05 + Math.sin(i * 1.7) * W * 0.02 - t * W * 0.25 + (i % 2 ? 1 : -1) * W * 0.012;
    const y = lerp(H * 0.93, H * 1.02, t);
    if (y < H * 0.95) continue;
    const s = (0.8 + t * 0.6) * (W / 900);
    g.fillStyle = 'rgba(120,100,75,0.16)'; g.beginPath(); g.ellipse(x, y, 9 * s, 4 * s, -0.2 + r() * 0.2, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,245,225,0.25)'; g.beginPath(); g.ellipse(x + 2 * s, y - 2 * s, 8 * s, 2 * s, -0.2, 0, Math.PI); g.fill();
  }
}

// ================================================================ 夕方の街角（night: 夜）
function streetGeom(W, H) {
  const vp = [W * 0.44, H * 0.5];
  return { vp, yGround: H * 0.5 };
}
function drawStreet(g, W, H, { mode = 'color', night = false, layer = null, clean = false } = {}) {
  const r = rng(night ? 202 : 101);
  const { vp } = streetGeom(W, H);
  const sky = skylinePts(W, H, vp);
  const walker = streetWalker(W * 0.61, H * 0.86, H * 0.34);
  const cyc = clean ? null : streetCyclist(W * 0.3, H * 0.69, H * 0.15);
  if (mode !== 'color') {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    if (layer === 'sky') {
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0); for (let i = sky.length - 1; i >= 0; i--) g.lineTo(sky[i][0], sky[i][1]); g.closePath(); g.fill();
      g.strokeStyle = '#000'; g.lineWidth = Math.max(1.5, H * 0.002); wires(g, W, H, vp, true); poles(g, W, H, vp, '#000');
      if (night) { g.globalCompositeOperation = 'multiply'; g.fillStyle = '#333'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; }
    }
    if (layer === 'subject') drawWalker(g, walker, '#fff');
    if ((layer === 'p1' || layer === 'p1b') && cyc) drawCyclist(g, cyc, '#fff');
    return;
  }
  // 空
  let gr = g.createLinearGradient(0, 0, 0, H * 0.52);
  if (night) { gr.addColorStop(0, '#05070f'); gr.addColorStop(0.6, '#0d1226'); gr.addColorStop(1, '#1d1a2c'); }
  else { gr.addColorStop(0, '#2a3d6e'); gr.addColorStop(0.35, '#5a5f8f'); gr.addColorStop(0.62, '#c98a7c'); gr.addColorStop(0.85, '#f0b27a'); gr.addColorStop(1, '#f6cf98'); }
  g.fillStyle = gr; g.fillRect(0, 0, W, H * 0.6);
  if (!night) {
    cloudPass(g, W, H, H * 0.42, { seed: 8, amount: 0.75, color: [242, 170, 150], stretch: 3, x0: 0, x1: W, y0: -H * 0.05 });
    cloudPass(g, W, H, H * 0.3, { seed: 15, amount: 0.45, color: [120, 105, 150], stretch: 4, x0: 0, x1: W, y0: -H * 0.08 });
    gr = g.createRadialGradient(vp[0] + W * 0.05, H * 0.47, 0, vp[0] + W * 0.05, H * 0.47, W * 0.5);
    gr.addColorStop(0, 'rgba(255,214,150,0.6)'); gr.addColorStop(1, 'rgba(255,214,150,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H * 0.6);
  } else {
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(220,225,255,${0.1 + r() * 0.35})`; g.fillRect(r() * W, r() * H * 0.25, 1.2, 1.2); }
  }
  // 遠くの街並み（霞んだ層）
  const far = night ? '#151826' : '#6e5f7a';
  g.fillStyle = far; g.beginPath(); g.moveTo(vp[0] - W * 0.2, vp[1] + 2);
  let x = vp[0] - W * 0.2; while (x < vp[0] + W * 0.2) { const hh = H * (0.02 + r() * 0.05); g.lineTo(x, vp[1] - hh); x += W * (0.015 + r() * 0.03); g.lineTo(x, vp[1] - hh); }
  g.lineTo(x, vp[1] + 2); g.closePath(); g.fill();
  // 両側の建物
  buildings(g, W, H, vp, r, night);
  // 道
  gr = g.createLinearGradient(0, vp[1], 0, H);
  gr.addColorStop(0, night ? '#1a1a22' : '#5d5660'); gr.addColorStop(0.4, night ? '#16161c' : '#45424a'); gr.addColorStop(1, night ? '#0d0d11' : '#2c2b30');
  g.fillStyle = gr; g.beginPath(); g.moveTo(vp[0] - W * 0.01, vp[1]); g.lineTo(vp[0] + W * 0.02, vp[1]); g.lineTo(W * 1.3, H); g.lineTo(-W * 0.35, H); g.closePath(); g.fill();
  roadDetails(g, W, H, vp, r, night);
  poles(g, W, H, vp, null, night);
  wires(g, W, H, vp, false, night);
  if (cyc) drawCyclist(g, cyc, 'color', night);
  // 歩く人の影と本人
  g.save(); g.globalAlpha = night ? 0.35 : 0.45; g.filter = `blur(${H * 0.004}px)`; g.fillStyle = '#111';
  g.beginPath(); g.ellipse(walker.fx - H * 0.015, walker.fy + H * 0.004, H * 0.05, H * 0.008, 0, 0, TAU); g.fill(); g.restore();
  drawWalker(g, walker, 'color', night);
  // 光のにじみ（街灯・窓）
  bloom(g, W, H, night);
}
function skylinePts(W, H, vp) {
  // 建物の上端（空の範囲の下端）。左右の建物は手前ほど高い
  const pts = [];
  const r = rng(55);
  const L = [[0, H * 0.05], [W * 0.1, H * 0.06], [W * 0.1, H * 0.16], [W * 0.2, H * 0.19], [W * 0.2, H * 0.26], [W * 0.29, H * 0.3], [W * 0.29, H * 0.34], [W * 0.35, H * 0.37], [W * 0.35, H * 0.41], [W * 0.4, H * 0.43], [vp[0] - W * 0.02, vp[1] - H * 0.06]];
  const R = [[vp[0] + W * 0.05, vp[1] - H * 0.07], [W * 0.52, H * 0.4], [W * 0.52, H * 0.36], [W * 0.6, H * 0.31], [W * 0.6, H * 0.24], [W * 0.74, H * 0.17], [W * 0.74, H * 0.1], [W * 0.88, H * 0.04], [W * 0.88, -H * 0.02], [W, -H * 0.02]];
  for (const p of L) pts.push(p);
  pts.push([vp[0] - W * 0.01, vp[1] - H * 0.03 - r() * 4], [vp[0] + W * 0.03, vp[1] - H * 0.045]);
  for (const p of R) pts.push(p);
  return pts;
}
function buildings(g, W, H, vp, r, night) {
  const sky = skylinePts(W, H, vp);
  // 左の建物（手前→奥）、右も。面は vp へ向かう台形
  const sides = [
    { pts: sky.slice(0, 11), side: -1 },
    { pts: sky.slice(13), side: 1 },
  ];
  for (const s of sides) {
    const base = night ? (s.side < 0 ? '#191a22' : '#15161d') : (s.side < 0 ? '#3e3542' : '#4a3d44');
    g.fillStyle = base;
    g.beginPath();
    if (s.side < 0) { g.moveTo(0, H); for (const p of s.pts) g.lineTo(p[0], p[1]); g.lineTo(vp[0] - W * 0.02, vp[1] + H * 0.005); g.lineTo(0, H * 0.78); }
    else { g.moveTo(vp[0] + W * 0.05, vp[1] + H * 0.005); for (const p of s.pts) g.lineTo(p[0], p[1]); g.lineTo(W, H * 0.8); g.lineTo(vp[0] + W * 0.05, vp[1] + H * 0.01); }
    g.closePath(); g.fill();
    // 夕日の当たり（右の建物の上の方が暖かい）
    if (!night && s.side > 0) {
      g.save(); g.clip();
      const gr = g.createLinearGradient(0, 0, 0, H * 0.5);
      gr.addColorStop(0, 'rgba(230,140,100,0.35)'); gr.addColorStop(1, 'rgba(230,140,100,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H); g.restore();
    }
  }
  // 窓・看板・店の明かり（奥へ行くほど小さく）
  const facade = (side, t0, t1, rows) => {
    for (let k = 0; k < 26; k++) {
      const t = lerp(t0, t1, k / 25); // 0=手前 1=奥
      const xEdge = side < 0 ? lerp(0, vp[0] - W * 0.03, t) : lerp(W, vp[0] + W * 0.06, t);
      const scale = 1 - t * 0.9;
      const top = lerp(H * 0.08, vp[1] - H * 0.06, t), bot = lerp(H * 0.8, vp[1] + H * 0.005, t);
      for (let j = 0; j < rows; j++) {
        const y = lerp(top, bot - (bot - top) * 0.25, j / rows);
        const w = W * 0.022 * scale, hgt = H * 0.018 * scale;
        if (r() < 0.25) continue;
        const lit = night ? r() < 0.55 : r() < 0.3;
        const warm = r() < 0.75;
        const col = lit ? (warm ? [255, 196, 120] : [200, 225, 255]) : night ? [30, 32, 40] : [70, 72, 92];
        g.fillStyle = rgba(col, lit ? 0.85 : 0.75);
        g.fillRect(xEdge - (side < 0 ? 0 : w) + (side < 0 ? 1 : -1) * W * 0.01 * scale, y, w, hgt);
        if (!lit && !night) { g.fillStyle = 'rgba(240,170,140,0.18)'; g.fillRect(xEdge - (side < 0 ? 0 : w) + (side < 0 ? 1 : -1) * W * 0.01 * scale, y, w, hgt * 0.4); }
      }
    }
  };
  facade(-1, 0.05, 0.95, 7); facade(1, 0.05, 0.95, 7);
  // 縦の看板（店の名前は一般の言葉）
  const signs = [{ side: -1, t: 0.18, text: '喫茶', col: '#e9e2c8', fg: '#7a2b22' }, { side: -1, t: 0.45, text: '書店', col: '#f2f0e8', fg: '#23324d' }, { side: 1, t: 0.25, text: '酒', col: '#c4483b', fg: '#fff3e0' }, { side: 1, t: 0.55, text: '薬', col: '#f6f1d8', fg: '#2a6a3f' }];
  for (const s of signs) {
    const scale = 1 - s.t * 0.9;
    const x = s.side < 0 ? lerp(0, vp[0], s.t) + W * 0.035 * scale : lerp(W, vp[0], s.t) - W * 0.07 * scale;
    const y = lerp(H * 0.32, vp[1] - H * 0.03, s.t);
    const w = W * 0.045 * scale, hh = H * 0.14 * scale;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 3 * scale, y + 3 * scale, w, hh);
    g.fillStyle = s.col; g.fillRect(x, y, w, hh);
    if (night || true) { const gl = g.createRadialGradient(x + w / 2, y + hh / 2, 0, x + w / 2, y + hh / 2, hh); gl.addColorStop(0, rgba(s.col, night ? 0.35 : 0.18)); gl.addColorStop(1, rgba(s.col, 0)); g.fillStyle = gl; g.fillRect(x - hh, y - hh / 2, w + hh * 2, hh * 2); }
    g.fillStyle = s.fg; g.font = `600 ${Math.max(6, w * 0.62)}px "Noto Sans JP", "Hiragino Sans", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const chars = [...s.text];
    chars.forEach((ch, i) => g.fillText(ch, x + w / 2, y + hh * ((i + 1) / (chars.length + 1))));
  }
  // 1 階の店（手前左の明るいガラス戸・自販機）
  const shop = (x0, x1, y0, y1, col) => { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, rgba(col, 0.95)); gr.addColorStop(1, rgba(col, 0.6)); g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0); };
  shop(W * 0.0, W * 0.12, H * 0.6, H * 0.78, night ? [255, 205, 140] : [255, 214, 160]);
  g.fillStyle = 'rgba(40,30,30,0.6)'; for (let i = 0; i < 4; i++) g.fillRect(W * (0.005 + i * 0.03), H * 0.6, W * 0.004, H * 0.18);
  shop(W * 0.92, W * 1.0, H * 0.585, H * 0.79, [215, 235, 255]); // 自販機
  g.fillStyle = 'rgba(60,70,90,0.5)'; for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) g.fillRect(W * (0.928 + i * 0.022), H * (0.6 + j * 0.03), W * 0.014, H * 0.02);
  // のれん
  g.fillStyle = night ? '#3c2a5a' : '#2d3a5c'; for (let i = 0; i < 4; i++) g.fillRect(W * (0.13 + i * 0.024), H * 0.565, W * 0.021, H * 0.05);
}
function roadDetails(g, W, H, vp, r, night) {
  // 歩道の縁と白線（遠近）
  g.strokeStyle = night ? 'rgba(200,200,210,0.35)' : 'rgba(225,215,210,0.55)';
  for (let i = 0; i < 9; i++) {
    const t0 = Math.pow(i / 9, 1.8), t1 = Math.pow((i + 0.45) / 9, 1.8);
    const y0 = lerp(vp[1], H, t0), y1 = lerp(vp[1], H, t1);
    const xc = (y) => lerp(vp[0] + W * 0.005, W * 0.42, (y - vp[1]) / (H - vp[1]));
    g.lineWidth = Math.max(1, (y0 - vp[1]) * 0.03);
    g.beginPath(); g.moveTo(xc(y0), y0); g.lineTo(xc(y1), y1); g.stroke();
  }
  g.strokeStyle = night ? 'rgba(160,160,170,0.4)' : 'rgba(200,190,190,0.5)'; g.lineWidth = Math.max(1, H * 0.003);
  g.beginPath(); g.moveTo(vp[0] - W * 0.01, vp[1]); g.lineTo(-W * 0.05, H * 0.9); g.stroke();
  g.beginPath(); g.moveTo(vp[0] + W * 0.025, vp[1]); g.lineTo(W * 1.1, H * 0.93); g.stroke();
  // 濡れた路面の映り込み（店と街灯）
  const refl = (x, y0, len, col, a) => { const gr = g.createLinearGradient(0, y0, 0, y0 + len); gr.addColorStop(0, rgba(col, a)); gr.addColorStop(1, rgba(col, 0)); g.fillStyle = gr; g.fillRect(x - W * 0.012, y0, W * 0.024, len); };
  refl(W * 0.06, H * 0.79, H * 0.18, [255, 205, 150], night ? 0.35 : 0.22);
  refl(W * 0.96, H * 0.8, H * 0.15, [210, 230, 255], 0.25);
  refl(W * 0.2, H * 0.62, H * 0.2, [255, 220, 170], night ? 0.3 : 0.18);
  refl(W * 0.79, H * 0.63, H * 0.2, [255, 220, 170], night ? 0.3 : 0.18);
  // 路面の粗さ
  for (let i = 0; i < 1600; i++) { const y = lerp(vp[1], H, Math.pow(r(), 0.7)), x = r() * W; g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + r() * 0.05})`; g.fillRect(x, y, 1 + (y - vp[1]) / H * 4, 1); }
  // 遠くの車の尾灯
  g.fillStyle = 'rgba(255,60,50,0.95)'; g.fillRect(vp[0] - W * 0.006, vp[1] - H * 0.004, W * 0.004, H * 0.003); g.fillRect(vp[0] + W * 0.006, vp[1] - H * 0.004, W * 0.004, H * 0.003);
}
function poles(g, W, H, vp, solid, night) {
  const list = [[W * 0.2, H * 0.0, H * 0.84, W * 0.018], [W * 0.79, H * 0.08, H * 0.82, W * 0.016], [W * 0.33, H * 0.3, H * 0.62, W * 0.008], [W * 0.62, H * 0.3, H * 0.64, W * 0.008]];
  for (const [x, y0, y1, w] of list) {
    g.fillStyle = solid || (night ? '#0b0b0f' : '#2a2429'); g.fillRect(x - w / 2, y0, w, y1 - y0);
    if (!solid) { g.fillStyle = 'rgba(255,190,150,0.18)'; g.fillRect(x + w * 0.1, y0, w * 0.3, y1 - y0); }
    // 街灯
    const lx = x + (x < W / 2 ? 1 : -1) * w * 2.2, ly = y0 + (y1 - y0) * 0.36;
    if (solid) { g.fillRect(Math.min(x, lx), ly - w * 0.2, Math.abs(lx - x) + w * 0.6, w * 0.45); continue; }
    g.fillStyle = night ? '#0b0b0f' : '#2a2429'; g.fillRect(Math.min(x, lx), ly - w * 0.2, Math.abs(lx - x) + w * 0.6, w * 0.4);
    const gl = g.createRadialGradient(lx, ly + w * 0.4, 0, lx, ly + w * 0.4, w * 5);
    gl.addColorStop(0, 'rgba(255,240,210,1)'); gl.addColorStop(0.15, 'rgba(255,215,160,0.65)'); gl.addColorStop(1, 'rgba(255,200,140,0)');
    g.fillStyle = gl; g.fillRect(lx - w * 5, ly - w * 5, w * 10, w * 10);
  }
}
function wires(g, W, H, vp, solid, night) {
  g.save();
  if (!solid) { g.strokeStyle = night ? 'rgba(10,10,14,0.9)' : 'rgba(35,28,35,0.85)'; g.lineWidth = Math.max(1, H * 0.0016); }
  const a = [W * 0.2, H * 0.06], b = [W * 0.79, H * 0.13], c = [W * 0.33, H * 0.33], d = [W * 0.62, H * 0.33];
  const sag = (p, q, s) => { g.beginPath(); g.moveTo(p[0], p[1]); g.quadraticCurveTo((p[0] + q[0]) / 2, Math.max(p[1], q[1]) + s, q[0], q[1]); g.stroke(); };
  for (let k = 0; k < 3; k++) { const o = k * H * 0.012; sag([a[0], a[1] + o], [c[0], c[1] + o * 0.4], H * 0.03); sag([b[0], b[1] + o], [d[0], d[1] + o * 0.4], H * 0.03); sag([a[0], a[1] + o], [b[0], b[1] + o], H * 0.05 + k * H * 0.01); }
  sag([c[0], c[1]], [vp[0] - W * 0.02, vp[1] - H * 0.08], H * 0.01); sag([d[0], d[1]], [vp[0] + W * 0.04, vp[1] - H * 0.08], H * 0.01);
  g.restore();
}
function streetWalker(fx, fy, Hp) {
  const P = (x, y) => [fx + x * Hp, fy + y * Hp];
  const parts = {};
  parts.legA = limb(P(-0.03, -0.47), P(-0.07, -0.02), 0.04 * Hp, 0.026 * Hp);
  parts.legB = limb(P(0.03, -0.47), P(0.06, -0.03), 0.04 * Hp, 0.026 * Hp);
  parts.shoeA = blob([P(-0.1, -0.01), P(-0.06, -0.035), P(-0.04, -0.005), P(-0.06, 0.008)]);
  parts.shoeB = blob([P(0.04, -0.02), P(0.08, -0.04), P(0.1, -0.012), P(0.08, 0.004)]);
  const coat = [P(-0.1, -0.83), P(0.1, -0.83), P(0.13, -0.72), P(0.14, -0.5), P(0.12, -0.38), P(-0.12, -0.38), P(-0.14, -0.5), P(-0.13, -0.72)];
  parts.coat = blob(coat); parts.coatBox = bboxOf(coat);
  parts.armA = limb(P(-0.12, -0.8), P(-0.16, -0.5), 0.04 * Hp, 0.03 * Hp);
  parts.armB = limb(P(0.12, -0.8), P(0.15, -0.52), 0.04 * Hp, 0.03 * Hp);
  parts.bag = blob([P(0.13, -0.58), P(0.22, -0.58), P(0.23, -0.44), P(0.12, -0.44)]);
  parts.neck = limb(P(0, -0.84), P(0, -0.88), 0.03 * Hp, 0.03 * Hp);
  parts.head = blob([P(-0.06, -0.9), P(0, -0.86), P(0.06, -0.9), P(0.065, -0.96), P(0, -1.0), P(-0.065, -0.96)]);
  parts.hair = blob([P(-0.068, -0.94), P(-0.06, -0.995), P(0, -1.012), P(0.06, -0.995), P(0.068, -0.94), P(0.04, -0.96), P(-0.03, -0.965)]);
  parts.all = [parts.legA, parts.legB, parts.shoeA, parts.shoeB, parts.coat, parts.armA, parts.armB, parts.bag, parts.neck, parts.head, parts.hair];
  parts.P = P; parts.Hp = Hp; parts.fx = fx; parts.fy = fy; parts.box = bboxOf([P(-0.2, -1.02), P(0.25, 0.02)]);
  return parts;
}
function drawWalker(g, p, mode, night) {
  if (mode !== 'color') { g.fillStyle = mode; for (const x of p.all) g.fill(x); return; }
  const dir = [-1, -0.3]; // 背後の夕日で縁が光る（左上から）
  const rim = night ? 'rgba(255,200,150,0.5)' : 'rgba(255,190,140,0.85)';
  const S = (path, base, box = p.box) => shadePath(g, path, { base, light: night ? 'rgba(255,200,150,0.18)' : 'rgba(255,170,120,0.35)', shadow: 'rgba(0,0,0,0.45)', dir, box, rim, rimW: 0.08 });
  S(p.legA, '#26262c'); S(p.legB, '#2b2b32'); S(p.shoeA, '#141416'); S(p.shoeB, '#141416');
  S(p.armA, '#6b5a4a'); S(p.coat, '#7a6450', p.coatBox); S(p.armB, '#6b5a4a'); S(p.bag, '#3a2a22');
  S(p.neck, '#8a6552'); S(p.head, '#9a6f58'); S(p.hair, '#1d1715');
  g.save(); g.clip(p.coat); g.strokeStyle = 'rgba(40,30,25,0.5)'; g.lineWidth = p.Hp * 0.006; g.beginPath(); g.moveTo(...p.P(0, -0.83)); g.lineTo(...p.P(0.01, -0.38)); g.stroke(); g.restore();
}
function streetCyclist(fx, fy, Hs) {
  const P = (x, y) => [fx + x * Hs, fy + y * Hs];
  const p = { P, Hs, fx, fy };
  p.wheelA = new Path2D(); p.wheelA.arc(...P(-0.22, -0.13), 0.13 * Hs, 0, TAU);
  p.wheelB = new Path2D(); p.wheelB.arc(...P(0.22, -0.13), 0.13 * Hs, 0, TAU);
  p.frame = blob([P(-0.22, -0.13), P(0, -0.3), P(0.22, -0.13), P(0.05, -0.2)]);
  p.body = blob([P(-0.06, -0.78), P(0.07, -0.76), P(0.1, -0.5), P(0.04, -0.38), P(-0.08, -0.4), P(-0.1, -0.55)]);
  p.leg = limb(P(-0.02, -0.42), P(0.05, -0.15), 0.045 * Hs, 0.03 * Hs);
  p.arm = limb(P(0.05, -0.72), P(0.2, -0.45), 0.035 * Hs, 0.03 * Hs);
  p.head = blob([P(-0.05, -0.8), P(0.05, -0.8), P(0.06, -0.9), P(0, -0.95), P(-0.06, -0.9)]);
  p.all = [p.wheelA, p.wheelB, p.frame, p.body, p.leg, p.arm, p.head];
  p.box = bboxOf([P(-0.36, -0.96), P(0.36, 0)]);
  return p;
}
function drawCyclist(g, p, mode, night) {
  if (mode !== 'color') { g.fillStyle = mode; for (const x of p.all) g.fill(x); g.strokeStyle = mode; g.lineWidth = p.Hs * 0.05; g.stroke(p.wheelA); g.stroke(p.wheelB); return; }
  g.strokeStyle = night ? '#08080a' : '#1d1a1e'; g.lineWidth = p.Hs * 0.03; g.stroke(p.wheelA); g.stroke(p.wheelB); g.lineWidth = p.Hs * 0.025; g.stroke(p.frame);
  const S = (path, base) => shadePath(g, path, { base, light: 'rgba(255,180,130,0.25)', shadow: 'rgba(0,0,0,0.4)', dir: [-1, -0.3], box: p.box });
  S(p.leg, '#2d2f3a'); S(p.body, '#56607a'); S(p.arm, '#56607a'); S(p.head, '#8b6650');
  g.fillStyle = 'rgba(255,240,200,0.9)'; g.beginPath(); g.arc(...p.P(0.32, -0.25), p.Hs * 0.02, 0, TAU); g.fill();
}
function bloom(g, W, H, night) {
  // 明るい所をぼかして足す（レンズのにじみ）
  const c = mk(W / 4, H / 4), cg = c.getContext('2d');
  cg.drawImage(g.canvas, 0, 0, W / 4, H / 4);
  const im = cg.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 765; const k = smooth(night ? 0.55 : 0.72, 1, l); d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
  cg.putImageData(im, 0, 0);
  g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = night ? 0.9 : 0.5; g.filter = `blur(${W * 0.012}px)`; g.drawImage(c, 0, 0, W, H); g.restore();
}

// ================================================================ 公園の木と空（横長）
function drawPark(g, W, H, { mode = 'color', layer = null, clean = false } = {}) {
  const yh = H * 0.62;
  const trees = parkTrees(W, H, yh);
  const kid = clean ? null : parkKid(W * 0.7, H * 0.83, H * 0.2);
  const bench = parkBench(W, H);
  if (mode !== 'color') {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    if (layer === 'sky') {
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, yh);
      g.fillStyle = '#000'; drawHills(g, W, H, yh, '#000');
      for (const t of trees) drawTree(g, t, '#000');
    }
    if ((layer === 'p1' || layer === 'p1b') && kid) drawKid(g, kid, '#fff');
    return;
  }
  let gr = g.createLinearGradient(0, 0, 0, yh);
  gr.addColorStop(0, '#6f9fd0'); gr.addColorStop(0.6, '#a8c6e0'); gr.addColorStop(1, '#d9e4ea');
  g.fillStyle = gr; g.fillRect(0, 0, W, yh + 2);
  cumulus(g, W, H, yh);
  drawHills(g, W, H, yh, null);
  // 芝生
  gr = g.createLinearGradient(0, yh, 0, H);
  gr.addColorStop(0, '#7c9a55'); gr.addColorStop(0.35, '#5f8a3e'); gr.addColorStop(1, '#3f6a2a');
  g.fillStyle = gr; g.fillRect(0, yh - 2, W, H - yh + 2);
  grassTexture(g, W, H, yh);
  // 小道
  g.fillStyle = '#c9b694'; g.beginPath(); g.moveTo(W * 0.45, yh); g.bezierCurveTo(W * 0.5, H * 0.7, W * 0.32, H * 0.8, W * 0.22, H); g.lineTo(W * 0.62, H); g.bezierCurveTo(W * 0.56, H * 0.82, W * 0.58, H * 0.7, W * 0.49, yh); g.closePath(); g.fill();
  g.save(); g.clip(); for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${hash2(i, 1, 2) < 0.5 ? '255,250,240' : '90,75,55'},${0.08 + hash2(i, 2, 2) * 0.12})`; g.fillRect(W * (0.2 + hash2(i, 3, 2) * 0.45), lerp(yh, H, Math.pow(hash2(i, 4, 2), 0.8)), 2, 1.5); } g.restore();
  for (const t of trees) { treeShadow(g, t, H); }
  for (const t of trees) drawTree(g, t, 'color');
  drawBench(g, bench);
  if (kid) drawKid(g, kid, 'color');
  sensor(g, W, H, { grain: 0.012, vignette: 0.18, seed: 4 });
}
function parkTrees(W, H, yh) {
  return [
    { x: W * 0.16, base: H * 0.78, h: H * 0.72, r: W * 0.17, seed: 3, dark: 0.0 },
    { x: W * 0.86, base: H * 0.7, h: H * 0.5, r: W * 0.13, seed: 9, dark: 0.1 },
    { x: W * 0.62, base: yh + H * 0.02, h: H * 0.22, r: W * 0.06, seed: 21, dark: 0.25 },
  ];
}
function treeClumps(t) {
  const r = rng(t.seed);
  const cl = [];
  const cy = t.base - t.h * 0.68;
  for (let i = 0; i < 26; i++) {
    const a = r() * TAU, d = Math.sqrt(r());
    cl.push({ x: t.x + Math.cos(a) * d * t.r * 1.05, y: cy + Math.sin(a) * d * t.r * 0.8 - r() * t.r * 0.2, r: t.r * (0.28 + r() * 0.22) });
  }
  return cl;
}
function drawTree(g, t, mode) {
  const cl = treeClumps(t);
  const trunk = new Path2D();
  trunk.moveTo(t.x - t.r * 0.09, t.base); trunk.quadraticCurveTo(t.x - t.r * 0.05, t.base - t.h * 0.35, t.x - t.r * 0.02, t.base - t.h * 0.6);
  trunk.lineTo(t.x + t.r * 0.04, t.base - t.h * 0.6); trunk.quadraticCurveTo(t.x + t.r * 0.06, t.base - t.h * 0.3, t.x + t.r * 0.11, t.base); trunk.closePath();
  if (mode !== 'color') { g.fillStyle = mode; g.fill(trunk); for (const c of cl) { g.beginPath(); g.arc(c.x, c.y, c.r, 0, TAU); g.fill(); } return; }
  shadePath(g, trunk, { base: '#4a3a2c', light: 'rgba(200,170,120,0.35)', shadow: 'rgba(0,0,0,0.5)', dir: [1, -0.2], box: [t.x - t.r * 0.12, t.base - t.h * 0.6, t.x + t.r * 0.12, t.base] });
  const r = rng(t.seed + 100);
  for (const c of cl) {
    const gr = g.createRadialGradient(c.x + c.r * 0.35, c.y - c.r * 0.4, c.r * 0.1, c.x, c.y, c.r);
    const dk = t.dark;
    gr.addColorStop(0, rgba(mixc('#9cbf5c', '#5d7a3a', dk), 1)); gr.addColorStop(0.55, rgba(mixc('#4f7a33', '#3a5a28', dk), 1)); gr.addColorStop(1, rgba(mixc('#2c4a1f', '#1f3518', dk), 1));
    g.fillStyle = gr; g.beginPath(); g.arc(c.x, c.y, c.r, 0, TAU); g.fill();
    // 葉の粒
    for (let i = 0; i < c.r * 2.4; i++) { const a = r() * TAU, d = Math.sqrt(r()) * c.r; g.fillStyle = r() < 0.5 ? 'rgba(190,220,120,0.35)' : 'rgba(20,40,15,0.35)'; g.beginPath(); g.arc(c.x + Math.cos(a) * d, c.y + Math.sin(a) * d, 1 + r() * c.r * 0.06, 0, TAU); g.fill(); }
  }
  // 葉のすき間から空（縁の小さな穴）
  for (let i = 0; i < 24; i++) { const c = cl[i % cl.length], a = r() * TAU; g.fillStyle = 'rgba(190,212,230,0.75)'; g.beginPath(); g.arc(c.x + Math.cos(a) * c.r * 0.82, c.y + Math.sin(a) * c.r * 0.82, c.r * 0.06, 0, TAU); g.fill(); }
}
function treeShadow(g, t, H) { g.save(); g.filter = `blur(${H * 0.01}px)`; g.fillStyle = 'rgba(20,40,10,0.35)'; g.beginPath(); g.ellipse(t.x - t.r * 0.4, t.base + H * 0.01, t.r * 1.1, t.r * 0.18, 0, 0, TAU); g.fill(); g.restore(); }
function drawHills(g, W, H, yh, solid) {
  g.fillStyle = solid || '#7f95a3'; g.beginPath(); g.moveTo(0, yh); for (let x = 0; x <= W; x += 10) g.lineTo(x, yh - H * 0.05 - Math.sin(x / W * 5) * H * 0.02 - fbm(x * 0.01, 1, 3) * H * 0.04); g.lineTo(W, yh + 2); g.lineTo(0, yh + 2); g.closePath(); g.fill();
  if (solid) return;
  g.fillStyle = '#5f7a5a'; g.beginPath(); g.moveTo(0, yh + 2); for (let x = 0; x <= W; x += 8) g.lineTo(x, yh - H * 0.015 - fbm(x * 0.03, 4, 7) * H * 0.04); g.lineTo(W, yh + 2); g.closePath(); g.fill();
}
function cumulus(g, W, H, yh) {
  const r = rng(77);
  const puff = (cx, cy, s) => {
    for (let i = 0; i < 14; i++) {
      const x = cx + (r() - 0.5) * s * 2.2, y = cy + (r() - 0.6) * s * 0.7, rr = s * (0.35 + r() * 0.35);
      const gr = g.createRadialGradient(x - rr * 0.2, y - rr * 0.35, rr * 0.1, x, y, rr);
      gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.7, 'rgba(236,240,246,0.85)'); gr.addColorStop(1, 'rgba(200,212,226,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
    }
    const gr = g.createLinearGradient(0, cy, 0, cy + s * 0.5); gr.addColorStop(0, 'rgba(160,175,195,0)'); gr.addColorStop(1, 'rgba(160,175,195,0.35)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy + s * 0.2, s * 1.2, s * 0.3, 0, 0, TAU); g.fill();
  };
  puff(W * 0.45, H * 0.18, H * 0.11); puff(W * 0.78, H * 0.3, H * 0.08); puff(W * 0.25, H * 0.42, H * 0.05); puff(W * 0.62, H * 0.47, H * 0.04);
}
function grassTexture(g, W, H, yh) {
  const r = rng(5);
  for (let i = 0; i < 9000; i++) {
    const y = lerp(yh, H, Math.pow(r(), 0.8)), x = r() * W, t = (y - yh) / (H - yh);
    g.strokeStyle = r() < 0.5 ? `rgba(160,200,90,${0.15 + r() * 0.25})` : `rgba(25,55,15,${0.15 + r() * 0.25})`;
    g.lineWidth = 0.6 + t * 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3 * t, y - (2 + r() * 8) * (0.3 + t)); g.stroke();
  }
}
function parkBench(W, H) { return { x: W * 0.32, y: H * 0.74, w: W * 0.12, h: H * 0.05 }; }
function drawBench(g, b) {
  g.fillStyle = 'rgba(20,35,10,0.35)'; g.beginPath(); g.ellipse(b.x + b.w / 2, b.y + b.h * 1.05, b.w * 0.6, b.h * 0.15, 0, 0, TAU); g.fill();
  g.fillStyle = '#6e4b32'; for (let i = 0; i < 3; i++) g.fillRect(b.x, b.y + i * b.h * 0.18, b.w, b.h * 0.12);
  g.fillStyle = '#5a3c28'; g.fillRect(b.x, b.y + b.h * 0.6, b.w, b.h * 0.1);
  g.fillStyle = '#2a2a2a'; g.fillRect(b.x + b.w * 0.06, b.y + b.h * 0.5, b.w * 0.04, b.h * 0.55); g.fillRect(b.x + b.w * 0.9, b.y + b.h * 0.5, b.w * 0.04, b.h * 0.55);
}
function parkKid(fx, fy, Hs) { return passerby(fx, fy, Hs, 1); }
function drawKid(g, p, mode) { if (mode === 'color') { g.fillStyle = 'rgba(20,40,10,0.35)'; g.beginPath(); g.ellipse(p.fx - p.Hs * 0.2, p.fy, p.Hs * 0.35, p.Hs * 0.05, 0, 0, TAU); g.fill(); } drawPasserby(g, p, mode); }

// ================================================================ 目録と生成
export const LIBRARY = [
  { id: 'beach_portrait', title: '海辺', aspect: 3 / 4, taken: '2026-08-14T16:42', place: '由比ヶ浜' },
  { id: 'street_dusk', title: '夕方の街角', aspect: 3 / 4, taken: '2026-11-28T16:51', place: '谷中' },
  { id: 'park_tree', title: '公園の木', aspect: 4 / 3, taken: '2026-10-05T13:10', place: '代々木公園' },
  { id: 'street_night', title: '夜の通り', aspect: 3 / 4, taken: '2026-11-28T19:20', place: '谷中' },
];

const DRAW = {
  beach_portrait: (g, W, H, o) => drawBeach(g, W, H, o),
  street_dusk: (g, W, H, o) => drawStreet(g, W, H, o),
  street_night: (g, W, H, o) => drawStreet(g, W, H, { ...o, night: true }),
  park_tree: (g, W, H, o) => drawPark(g, W, H, o),
};
const POST = {
  beach_portrait: (g, W, H) => { flatten(g, W, H, 0.14, [6, 4, 0]); sensor(g, W, H, { grain: 0.016, vignette: 0.14, seed: 2 }); },
  street_dusk: (g, W, H) => sensor(g, W, H, { grain: 0.03, vignette: 0.25, seed: 3 }),
  street_night: (g, W, H) => sensor(g, W, H, { grain: 0.05, vignette: 0.3, seed: 6 }),
  park_tree: () => {},
};
/** 少し眠い写り（ハイライトを落とし黒を持ち上げる）。編集で直す余地を残す */
function flatten(g, W, H, k, tint) {
  const im = g.getImageData(0, 0, W, H), d = im.data;
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = clamp(d[i + c] * (1 - k) + 255 * k * 0.42 + tint[c], 0, 255);
  g.putImageData(im, 0, 0);
}

const cache = new Map();
/** 写真 1 枚（長辺 long px）と範囲・消した後の背景・ぼかしを作る */
export function getPhoto(id, { long = 1200 } = {}) {
  const key = `${id}@${long}`;
  if (cache.has(key)) return cache.get(key);
  const info = LIBRARY.find((x) => x.id === id) || LIBRARY[0];
  const W = Math.round(info.aspect >= 1 ? long : long * info.aspect), H = Math.round(info.aspect >= 1 ? long / info.aspect : long);
  const draw = DRAW[info.id];
  const image = mk(W, H), g = image.getContext('2d', { willReadFrequently: true });
  draw(g, W, H, { mode: 'color' }); POST[info.id]?.(g, W, H);
  const clean = mk(W, H), cg = clean.getContext('2d', { willReadFrequently: true });
  draw(cg, W, H, { mode: 'color', clean: true }); POST[info.id]?.(cg, W, H);
  const layer = (name) => { const c = mk(W, H), lg = c.getContext('2d', { willReadFrequently: true }); draw(lg, W, H, { mode: 'mask', layer: name }); return lg.getImageData(0, 0, W, H).data; };
  const sky = layer('sky'), subj = layer('subject'), p1 = layer('p1'), p2 = layer('p2'), ball = layer('ball');
  const pack = (a, b, c) => { const cv = mk(W, H), pg = cv.getContext('2d'), im = pg.createImageData(W, H), d = im.data; for (let i = 0; i < d.length; i += 4) { d[i] = a ? a[i] : 0; d[i + 1] = b ? b[i] : 0; d[i + 2] = c ? c[i] : 0; d[i + 3] = 255; } pg.putImageData(im, 0, 0); const out = mk(W, H), og = out.getContext('2d'); og.filter = `blur(${Math.max(0.6, long / 1200)}px)`; og.drawImage(cv, 0, 0); return out; };
  const maskA = pack(sky, subj, p1), maskB = pack(p2, ball, null);
  const blur = mk(W, H), bg = blur.getContext('2d');
  bg.filter = `blur(${Math.round(long * 0.008)}px)`; bg.drawImage(clean, 0, 0);
  // 範囲の割合（空が無い写真の判定に使う）
  let skyN = 0, subjN = 0; for (let i = 0; i < sky.length; i += 16) { skyN += sky[i] / 255; subjN += subj[i] / 255; }
  // 通行人の外接（消去の候補の枠に使う。元の写真の uv）
  const bbox = (d) => { let x0 = W, y0 = H, x1 = -1, y1 = -1; for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (d[(y * W + x) * 4] > 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return x1 < 0 ? null : [x0 / W, y0 / H, x1 / W, y1 / H]; };
  const n = sky.length / 16;
  const out = { id: info.id, info, w: W, h: H, image, clean, blur, maskA, maskB, meta: { skyArea: skyN / n, subjectArea: subjN / n }, boxes: { p1: bbox(layer('p1b')), p2: bbox(layer('p2b')) } };
  cache.set(key, out);
  return out;
}

const thumbs = new Map();
/** 正方形の縮小（中央を切り抜く）。size は画素 */
export function getThumb(id, size = 240) {
  const key = `${id}@${size}`;
  if (thumbs.has(key)) return thumbs.get(key);
  const info = LIBRARY.find((x) => x.id === id) || LIBRARY[0];
  const long = Math.round(size * Math.max(info.aspect, 1 / info.aspect) * 1.4);
  const W = Math.round(info.aspect >= 1 ? long : long * info.aspect), H = Math.round(info.aspect >= 1 ? long / info.aspect : long);
  const c = mk(W, H), g = c.getContext('2d', { willReadFrequently: true });
  DRAW[info.id](g, W, H, { mode: 'color' }); POST[info.id]?.(g, W, H);
  const out = mk(size, size), og = out.getContext('2d');
  const s = Math.min(W, H);
  og.imageSmoothingQuality = 'high';
  og.drawImage(c, (W - s) / 2, (H - s) / 2, s, s, 0, 0, size, size);
  thumbs.set(key, out);
  return out;
}
