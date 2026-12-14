// p01 の「カメラ映像」の模擬（AR で捕まえる画面の背景）。すみか（みず・みどり・まち・よる）ごとに、
// 端末を胸の高さ（1.3m）に構えた時の外の景色を手続きで描く。地平線より奥は少しぼかし、手前の地面は鮮明に。
// 投げる球・ノラリの位置合わせに使う射影（地面の点 → 画面）も持つ。
//   paintScene(canvas, {biome, w, h, dpr, hour, ar})   一度だけ描く（大きめに描いて手ぶれの分を持つ）
//   grain(ctx, w, h, t)                                   映像の粒（毎フレーム、位置だけ変える）
//   CAM: { f, eye, horizon(h) }                           射影の定数

export const CAM = { f: 480, eye: 1.3, horizonFrac: 0.4 };
export const horizonY = (h) => Math.round(h * CAM.horizonFrac);
/** 地面の座標系（m）: X 右、Y 上、Z 奥 → 画面 */
export function project(X, Y, Z, w, h) {
  const z = Math.max(0.05, Z);
  return { x: w / 2 + (CAM.f * X) / z, y: horizonY(h) + (CAM.f * (CAM.eye - Y)) / z, s: CAM.f / z };
}

function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const lerp = (a, b, k) => a + (b - a) * k;

const SKY = {
  morning: ['#7FA7CC', '#B5CBDD', '#E8DDCC'],
  night: ['#0B1426', '#17233A', '#2B3550'],
};

/** 背景を描いた canvas を返す（幅・高さは見える大きさより左右上下に pad 余分） */
// 本物の路上の写真（Gemini で作った素材。fixtures/img/p01）。地平線の高さ（写真の上からの割合）を合わせて置く
const PHOTOS = { town: { src: 'ar_town.jpg', hz: 0.37 }, green: { src: 'ar_green.jpg', hz: 0.5 }, water: { src: 'ar_water.jpg', hz: 0.31 }, night: { src: 'ar_night.jpg', hz: 0.53 } };
const photoImgs = new Map();
function photoOf(key) {
  if (typeof Image === 'undefined') return null;
  if (!photoImgs.has(key)) {
    const im = new Image();
    im.decoding = 'async';
    im.src = new URL(`../../../../fixtures/img/p01/${PHOTOS[key].src}`, import.meta.url).href;
    photoImgs.set(key, im);
  }
  return photoImgs.get(key);
}
/** 写真が読み込まれたら cb（もう読めていればすぐ）。背景を描き直すのに使う */
export function whenPhoto({ biome = 'town', hour = 7 }, cb) {
  const im = photoOf(sceneKey(biome, hour));
  if (!im) return;
  if (im.complete && im.naturalWidth) { cb(); return; }
  im.addEventListener('load', () => cb(), { once: true });
}
const sceneKey = (biome, hour) => (biome === 'night' || hour >= 18 || hour < 5 ? 'night' : PHOTOS[biome] ? biome : 'town');
// 読み込みを先に始めておく（出会いの画面を開いた瞬間に絵が描けるように）
if (typeof Image !== 'undefined') for (const k of Object.keys(PHOTOS)) photoOf(k);

function paintPhoto(g, im, hz, w, h, pad, night) {
  // 画面（余白込み）を覆い、写真の地平線が画面の地平線（horizonY）に来る大きさ・位置
  const W = w + pad * 2, H = h + pad * 2, iw = im.naturalWidth, ih = im.naturalHeight;
  const want = horizonY(h) + pad;
  let s = Math.max(W / iw, H / ih);
  s = Math.max(s, want / (hz * ih), (H - want) / ((1 - hz) * ih));
  const dw = iw * s, dh = ih * s;
  const oy = Math.max(0, Math.min(dh - H, hz * dh - want)), ox = (dw - W) / 2;
  g.save();
  g.filter = 'blur(0.5px) saturate(0.96)';
  g.drawImage(im, -pad - ox, -pad - oy, dw, dh);
  g.restore();
  // 上 25% の影（上の「逃げる」・名前のガラスの白い文字を空の上でも読めるように）
  const sc = g.createLinearGradient(0, -pad, 0, h * 0.25);
  sc.addColorStop(0, `rgba(0,0,0,${night ? 0.35 : 0.3})`); sc.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = sc; g.fillRect(-pad, -pad, W, h * 0.25 + pad);
  // 周辺減光（弱く）
  const vg = g.createRadialGradient(w / 2, h * 0.5, h * 0.3, w / 2, h * 0.5, h * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,0,0,${night ? 0.35 : 0.18})`);
  g.fillStyle = vg; g.fillRect(-pad, -pad, W, H);
}

export function paintScene({ biome = 'town', w = 402, h = 874, dpr = 2, hour = 7, pad = 30, seed = 3 }) {
  const night = biome === 'night' || hour >= 18 || hour < 5;
  const W = w + pad * 2, H = h + pad * 2;
  const cv = makeCanvas(W * dpr, H * dpr);
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  g.translate(pad, pad);
  const key = sceneKey(biome, hour), im = photoOf(key);
  if (im && im.complete && im.naturalWidth) { paintPhoto(g, im, PHOTOS[key].hz, w, h, pad, night); return cv; }
  const r = rng(seed + biome.length * 17);
  const hy = horizonY(h);
  // --- 空
  const sk = night ? SKY.night : SKY.morning;
  const gs = g.createLinearGradient(0, -pad, 0, hy + 10);
  gs.addColorStop(0, sk[0]); gs.addColorStop(0.6, sk[1]); gs.addColorStop(1, sk[2]);
  g.fillStyle = gs; g.fillRect(-pad, -pad, W, hy + pad + 10);
  if (!night) {
    // 低い冬の朝日（右上の外）による空の明るさの偏り
    const sun = g.createRadialGradient(w * 1.05, hy * 0.55, 10, w * 1.05, hy * 0.55, w * 0.9);
    sun.addColorStop(0, 'rgba(255,240,214,0.75)'); sun.addColorStop(1, 'rgba(255,240,214,0)');
    g.fillStyle = sun; g.fillRect(-pad, -pad, W, hy + pad);
    // 薄い雲
    g.save(); g.filter = 'blur(10px)';
    for (let i = 0; i < 5; i++) {
      g.fillStyle = `rgba(255,255,255,${0.18 + r() * 0.2})`;
      const cx = r() * w, cy = 40 + r() * hy * 0.45;
      g.beginPath(); g.ellipse(cx, cy, 70 + r() * 90, 10 + r() * 10, 0, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  } else {
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.5})`; g.fillRect(r() * w, r() * hy * 0.7, 1, 1); }
  }
  // --- 奥の景色（ぼかす）
  g.save(); g.filter = 'blur(1.6px)';
  if (biome === 'green' || biome === 'water') treeLine(g, r, w, hy, night, biome === 'water' ? 0.72 : 1);
  else buildings(g, r, w, hy, night);
  g.restore();
  // --- 地面
  if (biome === 'water') waterGround(g, r, w, h, hy, night);
  else if (biome === 'green') grassGround(g, r, w, h, hy, night);
  else townGround(g, r, w, h, hy, night);
  if (night) streetLight(g, w, h, hy);
  // 地平線のかすみ（遠い所ほど空の色に寄る）
  const hz = g.createLinearGradient(0, hy - 40, 0, hy + 60);
  const hc = night ? '43,53,80' : '226,222,212';
  hz.addColorStop(0, `rgba(${hc},0)`); hz.addColorStop(0.45, `rgba(${hc},${night ? 0.35 : 0.55})`); hz.addColorStop(1, `rgba(${hc},0)`);
  g.fillStyle = hz; g.fillRect(-pad, hy - 40, W, 100);
  // --- 周辺減光（レンズ）
  const vg = g.createRadialGradient(w / 2, h * 0.5, h * 0.25, w / 2, h * 0.5, h * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,0,0,${night ? 0.5 : 0.28})`);
  g.fillStyle = vg; g.fillRect(-pad, -pad, W, H);
  return cv;
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

function buildings(g, r, w, hy, night) {
  // 3 層: 遠い（薄い）→ 近い（濃い）。窓の格子と、電柱・電線
  const layers = night ? [['#26314A', 0.55], ['#1D263B', 0.75], ['#151C2C', 1]] : [['#B9BCC0', 0.5], ['#9EA3A9', 0.72], ['#7E8389', 1]];
  layers.forEach(([col, k], li) => {
    let x = -40;
    while (x < w + 40) {
      const bw = 34 + r() * 70, bh = (30 + r() * 120) * k + li * 10;
      const y = hy - bh;
      g.fillStyle = col;
      g.fillRect(x, y, bw, bh + 2);
      // 屋上の設備
      if (r() < 0.4) g.fillRect(x + bw * 0.2, y - 6, bw * 0.25, 6);
      // 窓
      if (li > 0) {
        const cols = Math.max(2, Math.floor(bw / 12)), rows = Math.max(2, Math.floor(bh / 14));
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows - 1; j++) {
          if (r() < 0.2) continue;
          const lit = night && r() < 0.45;
          g.fillStyle = lit ? `rgba(255,214,150,${0.55 + r() * 0.35})` : night ? 'rgba(255,255,255,0.05)' : `rgba(${li === 2 ? '70,76,84' : '120,126,134'},${0.55 + r() * 0.2})`;
          g.fillRect(x + 4 + i * (bw - 6) / cols, y + 6 + j * 14, (bw - 6) / cols - 4, 7);
        }
      }
      x += bw + (r() < 0.3 ? 6 + r() * 14 : 0);
    }
  });
  // 電柱と電線
  g.strokeStyle = night ? 'rgba(10,14,22,0.9)' : 'rgba(58,62,68,0.85)';
  g.fillStyle = g.strokeStyle;
  const poles = [w * 0.12, w * 0.86];
  for (const px of poles) g.fillRect(px - 2.5, hy - 190, 5, 192);
  g.lineWidth = 1;
  for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(-30, hy - 175 + k * 9); g.quadraticCurveTo(w / 2, hy - 150 + k * 9, w + 30, hy - 178 + k * 9); g.stroke(); }
  for (const px of poles) { g.fillRect(px - 14, hy - 180, 28, 3); }
}

function treeLine(g, r, w, hy, night, scale) {
  const cols = night ? ['#16241F', '#1B2D25', '#203429'] : ['#6F8A6A', '#56744F', '#3F5D3C'];
  cols.forEach((col, li) => {
    g.fillStyle = col;
    for (let x = -30; x < w + 30; x += 10 + r() * 16) {
      const R = (16 + r() * 26) * scale * (1 + li * 0.25);
      const y = hy - R * (0.9 + r() * 0.8) + li * 6;
      g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill();
    }
    g.fillRect(-30, hy - 30 * scale + li * 6, w + 60, 40);
  });
  // 幹
  g.fillStyle = night ? '#101814' : '#3A3A30';
  for (let i = 0; i < 9; i++) { const x = r() * w; g.fillRect(x, hy - 18, 3, 18); }
}

function texture(g, r, w, h, hy, n, fn) { for (let i = 0; i < n; i++) { const zf = r(); const y = hy + 4 + Math.pow(zf, 1.8) * (h - hy); fn(r() * (w + 60) - 30, y, (y - hy) / (h - hy)); } }

function grassGround(g, r, w, h, hy, night) {
  const gg = g.createLinearGradient(0, hy, 0, h + 30);
  if (night) { gg.addColorStop(0, '#17241B'); gg.addColorStop(1, '#0E1811'); }
  else { gg.addColorStop(0, '#8CA06E'); gg.addColorStop(0.35, '#6F8C4F'); gg.addColorStop(1, '#4F6E36'); }
  g.fillStyle = gg; g.fillRect(-30, hy, w + 60, h - hy + 40);
  // 刈った芝の縞（遠近で細く）
  for (let k = 0; k < 9; k++) {
    g.fillStyle = k % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)';
    g.beginPath();
    const a = -0.9 + k * 0.22, b = a + 0.22;
    g.moveTo(w / 2 + a * 40, hy); g.lineTo(w / 2 + b * 40, hy); g.lineTo(w / 2 + b * 1400, h + 40); g.lineTo(w / 2 + a * 1400, h + 40); g.closePath(); g.fill();
  }
  // 小道（土）
  g.fillStyle = night ? 'rgba(70,64,52,0.5)' : 'rgba(196,176,140,0.85)';
  g.beginPath(); g.moveTo(w * 0.47, hy); g.lineTo(w * 0.53, hy); g.bezierCurveTo(w * 0.62, hy + 120, w * 1.1, h * 0.75, w * 1.35, h + 30); g.lineTo(w * 0.86, h + 30); g.bezierCurveTo(w * 0.7, h * 0.75, w * 0.5, hy + 120, w * 0.47, hy); g.fill();
  // 草の葉と落ち葉
  texture(g, r, w, h, hy, 2600, (x, y, d) => {
    const L = 2 + d * 11;
    g.strokeStyle = night ? `rgba(40,70,48,${0.5 + r() * 0.4})` : r() < 0.5 ? `rgba(60,92,40,${0.5 + r() * 0.4})` : `rgba(150,170,100,${0.4 + r() * 0.4})`;
    g.lineWidth = 0.6 + d * 1.2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * L * 0.6, y - L); g.stroke();
  });
  texture(g, r, w, h, hy, 60, (x, y, d) => {
    g.fillStyle = night ? 'rgba(80,60,40,0.4)' : ['#B7843E', '#9E5E2C', '#C9A24E'][Math.floor(r() * 3)];
    g.beginPath(); g.ellipse(x, y, 2 + d * 7, 1 + d * 3, r() * 3, 0, Math.PI * 2); g.fill();
  });
}

function townGround(g, r, w, h, hy, night) {
  const gg = g.createLinearGradient(0, hy, 0, h + 30);
  if (night) { gg.addColorStop(0, '#2A2E37'); gg.addColorStop(1, '#16181D'); }
  else { gg.addColorStop(0, '#A8A6A2'); gg.addColorStop(0.4, '#8E8C88'); gg.addColorStop(1, '#6C6A67'); }
  g.fillStyle = gg; g.fillRect(-30, hy, w + 60, h - hy + 40);
  // 歩道のタイル（右）と車道の白線（左）
  const vp = w / 2 + 10;
  g.strokeStyle = night ? 'rgba(220,220,220,0.35)' : 'rgba(250,250,248,0.9)';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(vp - 6, hy); g.lineTo(-w * 0.9, h + 30); g.lineTo(-w * 0.9 + 26, h + 30); g.lineTo(vp - 5, hy); g.fillStyle = g.strokeStyle; g.fill();
  // 縁石
  g.fillStyle = night ? 'rgba(150,150,160,0.4)' : 'rgba(208,205,198,1)';
  g.beginPath(); g.moveTo(vp + 4, hy); g.lineTo(vp + 7, hy); g.lineTo(w * 0.05, h + 30); g.lineTo(-w * 0.1, h + 30); g.closePath(); g.fill();
  // タイルの目地（奥行きで詰まる横線と、消失点へ向かう縦線）
  g.strokeStyle = night ? 'rgba(0,0,0,0.25)' : 'rgba(90,86,80,0.35)';
  for (let k = 1; k < 26; k++) {
    const Z = 1.2 + k * 0.6, y = hy + (CAM.f * CAM.eye) / (Z * 1.0);
    if (y > h + 30) continue;
    g.lineWidth = 0.5 + (y - hy) / (h - hy);
    const xL = lerp(vp + 7, w * 0.05, (y - hy) / (h + 30 - hy));
    g.beginPath(); g.moveTo(xL, y); g.lineTo(w + 30, y); g.stroke();
  }
  for (let k = 0; k < 8; k++) { g.lineWidth = 0.6; g.beginPath(); g.moveTo(vp + 8 + k * 2, hy); g.lineTo(w * 0.05 + k * 110, h + 30); g.stroke(); }
  // アスファルトの粒
  texture(g, r, w, h, hy, 3500, (x, y, d) => {
    g.fillStyle = r() < 0.5 ? `rgba(255,255,255,${0.05 + r() * 0.08})` : `rgba(0,0,0,${0.06 + r() * 0.1})`;
    const s = 0.6 + d * 1.6; g.fillRect(x, y, s, s);
  });
  // マンホール
  const mp = project(-0.6, 0, 3.4, w, h), mr = mp.s * 0.3;
  g.fillStyle = night ? 'rgba(60,62,70,0.9)' : 'rgba(96,94,90,0.95)';
  g.beginPath(); g.ellipse(mp.x, mp.y, mr, mr * 0.28, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1;
  for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(mp.x - mr * 0.8, mp.y + k * mr * 0.05); g.lineTo(mp.x + mr * 0.8, mp.y + k * mr * 0.05); g.stroke(); }
}

function waterGround(g, r, w, h, hy, night) {
  // 川面（空を映す）→ 手前の土手（芝）
  const wy = hy + 70;
  const gw = g.createLinearGradient(0, hy, 0, wy);
  gw.addColorStop(0, night ? '#1B2740' : '#A9BED0'); gw.addColorStop(1, night ? '#0F1828' : '#6E8DA6');
  g.fillStyle = gw; g.fillRect(-30, hy, w + 60, wy - hy + 2);
  // 向こう岸の木の映り込み
  g.save(); g.globalAlpha = 0.35; g.filter = 'blur(3px)'; g.scale(1, -0.5); g.translate(0, -hy * 3);
  treeLine(g, rng(9), w, hy, night, 0.7); g.restore();
  // さざなみ
  for (let i = 0; i < 140; i++) {
    const y = hy + 4 + Math.pow(r(), 1.4) * (wy - hy - 4), d = (y - hy) / (wy - hy);
    g.strokeStyle = r() < 0.5 ? `rgba(255,255,255,${0.15 + r() * 0.25})` : `rgba(30,50,70,${0.15 + r() * 0.2})`;
    g.lineWidth = 0.6 + d; const x = r() * w, L = 6 + d * 30;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + L, y); g.stroke();
  }
  // 土手（石積みの縁 → 芝）
  g.fillStyle = night ? '#2D3238' : '#B4AEA2';
  g.beginPath(); g.moveTo(-30, wy - 2); g.lineTo(w + 30, wy - 6); g.lineTo(w + 30, wy + 8); g.lineTo(-30, wy + 14); g.fill();
  g.save(); g.beginPath(); g.rect(-30, wy + 8, w + 60, h); g.clip();
  const gg = g.createLinearGradient(0, wy, 0, h + 30);
  if (night) { gg.addColorStop(0, '#16241B'); gg.addColorStop(1, '#0E1811'); } else { gg.addColorStop(0, '#7E9A60'); gg.addColorStop(1, '#4F6E36'); }
  g.fillStyle = gg; g.fillRect(-30, wy + 8, w + 60, h);
  texture(g, r, w, h, wy, 2400, (x, y, d) => {
    const L = 3 + d * 12;
    g.strokeStyle = night ? `rgba(40,70,48,${0.5 + r() * 0.4})` : r() < 0.5 ? `rgba(60,92,40,${0.5 + r() * 0.4})` : `rgba(150,170,100,${0.4 + r() * 0.4})`;
    g.lineWidth = 0.6 + d * 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * L * 0.6, y - L); g.stroke();
  });
  g.restore();
}

function streetLight(g, w, h, hy) {
  const x = w * 0.82;
  g.fillStyle = '#0B0F18'; g.fillRect(x - 2, hy - 210, 4, 260);
  g.fillRect(x - 26, hy - 212, 28, 4);
  g.fillStyle = 'rgba(255,226,170,0.95)'; g.fillRect(x - 26, hy - 208, 14, 3);
  const pool = g.createRadialGradient(x - 40, hy + 160, 10, x - 40, hy + 160, 260);
  pool.addColorStop(0, 'rgba(255,214,150,0.32)'); pool.addColorStop(1, 'rgba(255,214,150,0)');
  g.fillStyle = pool; g.fillRect(-30, hy, w + 60, h);
}

let NOISE = null;
/** 映像の粒。毎フレーム位置をずらして重ねる */
export function grain(ctx, w, h, t, alpha = 0.07) {
  if (!NOISE) {
    NOISE = makeCanvas(160, 160);
    const n = NOISE.getContext('2d'), im = n.createImageData(160, 160), r = rng(5);
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.floor(r() * 255); im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    n.putImageData(im, 0, 0);
  }
  ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'overlay';
  const ox = Math.floor((t * 7919) % 160), oy = Math.floor((t * 104729) % 160);
  for (let x = -ox; x < w; x += 160) for (let y = -oy; y < h; y += 160) ctx.drawImage(NOISE, x, y);
  ctx.restore();
}

/** AR を切った時の背景（絵の舞台: 平らな色と地面の楕円だけ。カメラは使わない） */
export function paintFlat({ biome = 'town', w = 402, h = 874, dpr = 2, theme = 'light' }) {
  const cv = makeCanvas(w * dpr, h * dpr), g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const dark = theme === 'dark';
  const C = {
    water: dark ? ['#13222E', '#1B3242', '#24465A'] : ['#DCEAF0', '#C2DCE6', '#9CC6D4'],
    green: dark ? ['#15231A', '#1C3122', '#27452F'] : ['#E6EFDC', '#CFE2BF', '#A9CB91'],
    town: dark ? ['#1C1E24', '#262931', '#343844'] : ['#ECEAE5', '#DCD9D2', '#C4C0B7'],
    night: ['#0E1424', '#182038', '#24304E'],
  }[biome] || [];
  const gs = g.createLinearGradient(0, 0, 0, h);
  gs.addColorStop(0, C[0]); gs.addColorStop(0.45, C[1]); gs.addColorStop(1, C[2]);
  g.fillStyle = gs; g.fillRect(0, 0, w, h);
  // すみかの色と光（写真を大きくぼかして、地の色に寄せる。形は見せず、空・緑・水の気配だけ）
  const key = sceneKey(biome, biome === 'night' ? 21 : 7), im = photoOf(key);
  if (im && im.complete && im.naturalWidth) {
    g.save(); g.globalAlpha = dark || biome === 'night' ? 0.5 : 0.42; g.filter = 'blur(26px) saturate(1.1)';
    const s = Math.max(w / im.naturalWidth, h / im.naturalHeight) * 1.15;
    g.drawImage(im, (w - im.naturalWidth * s) / 2, (h - im.naturalHeight * s) / 2, im.naturalWidth * s, im.naturalHeight * s);
    g.restore();
  }
  // 地平線の明るさ
  const hzY = horizonY(h);
  const hz = g.createLinearGradient(0, hzY - 90, 0, hzY + 140);
  hz.addColorStop(0, 'rgba(255,255,255,0)'); hz.addColorStop(0.5, dark || biome === 'night' ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.35)'); hz.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hz; g.fillRect(0, hzY - 90, w, 230);
  // 舞台の地面（楕円の段）
  const p = project(0, 0, 2.4, w, h);
  g.fillStyle = dark || biome === 'night' ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.55)';
  g.beginPath(); g.ellipse(w / 2, p.y + 4, 170, 46, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = dark || biome === 'night' ? 'rgba(0,0,0,0.18)' : 'rgba(0,0,0,0.05)';
  g.beginPath(); g.ellipse(w / 2, p.y + 10, 170, 46, 0, 0, Math.PI); g.fill();
  return cv;
}
