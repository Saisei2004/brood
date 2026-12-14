// ペルソナ 07（なにこれ）の映像の模擬。Canvas の手続きの絵と、机の写真（fixtures/img/visual_lens/desk.webp）。
// 場面: desk（机の上のポトス・マグカップ・眼鏡・ノート）/ book（英語の教科書のページ）/ sign（れんが壁の駅の案内）
//       package（台所のグラノーラの箱とバーコード）/ mug_fixed（固定カメラから見たマグカップ。向き angle で回る）
// 物の位置は src/blocks/ext/p07/world.js の表に合わせる（枠の重ね描きと一致させるため）。
// 公開: drawLensScene(ctx, {width, height, scene, t, angle, brightness, prev, mix})  ctx は呼び出し側で dpr を scale 済み。
import { SCENES, W, H, linesOf, sway } from '../../blocks/ext/p07/world.js';

const TAU = Math.PI * 2;
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function mkCanvas(w, h) {
  w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
function getDpr(ctx) { try { const m = ctx.getTransform(); return Math.max(0.5, Math.hypot(m.a, m.b)); } catch { return 1; } }
const cache = new Map();
function cacheGet(key, make, max = 10) {
  if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
  const v = make(); cache.set(key, v);
  while (cache.size > max) cache.delete(cache.keys().next().value);
  return v;
}
const SANS = '"Helvetica Neue", Helvetica, Arial, "Noto Sans JP", sans-serif';
const SERIF = 'Georgia, "Times New Roman", "Noto Serif JP", serif';
// 余白: 揺れても端が見えないように、絵は画面より少し大きく作る
const M = 16;

// 1 行を枠の幅ぴったりに描く（world の textWidth と同じ幅）
function fitText(g, text, x, y, px, weight, family, wPx, color) {
  g.font = `${weight === 'b' ? '700' : '400'} ${px}px ${family}`;
  g.textBaseline = 'alphabetic';
  const mw = g.measureText(text).width || 1;
  g.save(); g.translate(x, y); g.scale(wPx / mw, 1); g.fillStyle = color; g.fillText(text, 0, 0); g.restore();
}
// 粒の細かい質感（紙・壁・石）
function speckle(g, x, y, w, h, n, rnd, colors, size = [0.4, 1.4]) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[(rnd() * colors.length) | 0];
    const s = lerp(size[0], size[1], rnd());
    g.fillRect(x + rnd() * w, y + rnd() * h, s, s);
  }
}
function softShadow(g, cx, cy, rx, ry, a = 0.35) {
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 1);
  gr.addColorStop(0, `rgba(30,18,8,${a})`); gr.addColorStop(0.6, `rgba(30,18,8,${a * 0.45})`); gr.addColorStop(1, 'rgba(30,18,8,0)');
  g.save(); g.translate(cx, cy); g.scale(rx, ry); g.translate(-cx, -cy); g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 1, 0, TAU); g.fill(); g.restore();
}
const P = (fx, fy) => ({ x: fx * W, y: fy * H });

// ================================================================ 机
function wood(g, w, h, rnd, { base = ['#a77a52', '#8a5f3b'], plank = 132, horizontal = true } = {}) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, base[1]); gr.addColorStop(0.45, base[0]); gr.addColorStop(1, base[1]);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // 板ごとの色むら
  for (let y = -rnd() * plank; y < h; y += plank) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '60,35,15' : '255,225,180'},${0.04 + rnd() * 0.07})`;
    g.fillRect(0, y, w, plank);
    g.fillStyle = 'rgba(40,22,10,0.45)'; g.fillRect(0, y, w, 1.2);
    g.fillStyle = 'rgba(255,230,200,0.12)'; g.fillRect(0, y + 1.2, w, 0.8);
  }
  // 木目: 長い波線
  g.lineCap = 'round';
  for (let i = 0; i < 260; i++) {
    const y0 = rnd() * h, amp = 1 + rnd() * 5, fr = 0.004 + rnd() * 0.01, ph = rnd() * TAU;
    g.strokeStyle = `rgba(${rnd() < 0.7 ? '70,40,18' : '230,190,140'},${0.05 + rnd() * 0.13})`;
    g.lineWidth = 0.4 + rnd() * 1.3;
    g.beginPath();
    for (let x = -10; x <= w + 10; x += 8) { const yy = y0 + Math.sin(x * fr + ph) * amp + Math.sin(x * fr * 3.1 + ph) * amp * 0.25; x < 0 ? g.moveTo(x, yy) : g.lineTo(x, yy); }
    g.stroke();
  }
  // 節
  for (let i = 0; i < 3; i++) {
    const cx = rnd() * w, cy = rnd() * h;
    for (let k = 7; k > 0; k--) { g.strokeStyle = `rgba(70,38,16,${0.07 + k * 0.012})`; g.lineWidth = 1; g.beginPath(); g.ellipse(cx, cy, k * 5.5, k * 1.6, 0, 0, TAU); g.stroke(); }
  }
}
function heartLeaf(g, x, y, s, rot, rnd, light = 1) {
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s);
  const path = () => { g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-10, -6, -16, -20, -9, -30); g.bezierCurveTo(-5, -36, 0, -33, 0, -28); g.bezierCurveTo(0, -33, 5, -36, 9, -30); g.bezierCurveTo(16, -20, 10, -6, 0, 0); g.closePath(); };
  // 影
  g.save(); g.translate(2.2, 2.6); path(); g.fillStyle = 'rgba(20,30,10,0.28)'; g.fill(); g.restore();
  path();
  const gr = g.createLinearGradient(-12, -34, 10, 0);
  const l = light;
  gr.addColorStop(0, `rgb(${Math.round(92 * l)},${Math.round(150 * l)},${Math.round(62 * l)})`);
  gr.addColorStop(0.55, `rgb(${Math.round(46 * l)},${Math.round(108 * l)},${Math.round(40 * l)})`);
  gr.addColorStop(1, `rgb(${Math.round(28 * l)},${Math.round(74 * l)},${Math.round(30 * l)})`);
  g.fillStyle = gr; g.fill();
  // 斑（ゴールデンポトスの黄色い筋）
  g.save(); path(); g.clip();
  for (let i = 0; i < 4; i++) {
    g.strokeStyle = `rgba(226,214,120,${0.25 + rnd() * 0.35})`; g.lineWidth = 0.8 + rnd() * 2.2;
    const a = -0.6 + rnd() * 1.2;
    g.beginPath(); g.moveTo(0, -3); g.quadraticCurveTo(Math.sin(a) * 10, -15, Math.sin(a) * 14 + (rnd() - 0.5) * 6, -28); g.stroke();
  }
  // 艶
  const sp = g.createRadialGradient(-5, -22, 0, -5, -22, 14);
  sp.addColorStop(0, 'rgba(255,255,240,0.32)'); sp.addColorStop(1, 'rgba(255,255,240,0)');
  g.fillStyle = sp; g.fillRect(-20, -40, 40, 40);
  g.restore();
  // 葉脈
  g.strokeStyle = 'rgba(210,230,170,0.45)'; g.lineWidth = 0.7;
  g.beginPath(); g.moveTo(0, -1); g.quadraticCurveTo(0.5, -16, 0, -29); g.stroke();
  g.lineWidth = 0.45;
  for (let k = 1; k <= 4; k++) { const yy = -k * 6; g.beginPath(); g.moveTo(0, yy); g.quadraticCurveTo(-4, yy - 2, -8 + k * 0.6, yy - 6); g.moveTo(0, yy); g.quadraticCurveTo(4, yy - 2, 8 - k * 0.6, yy - 6); g.stroke(); }
  g.restore();
}
function drawDesk(g, rnd) {
  const w = W + 2 * M, h = H + 2 * M;
  g.save();
  g.save(); g.translate(-M, -M); wood(g, w, h, rnd); g.restore();
  // 窓の光（左上）と奥の暗がり
  let gr = g.createRadialGradient(W * 0.1, H * 0.05, 30, W * 0.2, H * 0.15, H * 0.9);
  gr.addColorStop(0, 'rgba(255,244,220,0.30)'); gr.addColorStop(0.5, 'rgba(255,240,210,0.06)'); gr.addColorStop(1, 'rgba(20,10,0,0.28)');
  g.fillStyle = gr; g.fillRect(-M, -M, w, h);

  // ---- ノート（方眼）とペン
  const nb = { x: 0.07 * W, y: 0.58 * H, w: 0.36 * W, h: 0.24 * H };
  g.save(); g.translate(nb.x + nb.w / 2, nb.y + nb.h / 2); g.rotate(-0.05);
  g.shadowColor = 'rgba(40,20,5,0.35)'; g.shadowBlur = 14; g.shadowOffsetX = 5; g.shadowOffsetY = 7;
  g.fillStyle = '#f4f1ea'; g.fillRect(-nb.w / 2, -nb.h / 2, nb.w, nb.h);
  g.shadowColor = 'transparent';
  g.strokeStyle = 'rgba(90,140,170,0.32)'; g.lineWidth = 0.5;
  for (let x = -nb.w / 2 + 8; x < nb.w / 2; x += 7.5) { g.beginPath(); g.moveTo(x, -nb.h / 2 + 22); g.lineTo(x, nb.h / 2 - 4); g.stroke(); }
  for (let y = -nb.h / 2 + 22; y < nb.h / 2; y += 7.5) { g.beginPath(); g.moveTo(-nb.w / 2 + 4, y); g.lineTo(nb.w / 2 - 4, y); g.stroke(); }
  g.fillStyle = 'rgba(60,80,100,0.5)'; g.fillRect(-nb.w / 2 + 10, -nb.h / 2 + 8, 34, 1); g.fillRect(-nb.w / 2 + 52, -nb.h / 2 + 8, 22, 1);
  // 綴じ目
  g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(-nb.w / 2, -nb.h / 2, 5, nb.h);
  // ペン
  g.rotate(0.42);
  g.shadowColor = 'rgba(30,15,0,0.4)'; g.shadowBlur = 6; g.shadowOffsetX = 3; g.shadowOffsetY = 4;
  const pg = g.createLinearGradient(0, -4, 0, 4); pg.addColorStop(0, '#5b6a78'); pg.addColorStop(0.45, '#2b3540'); pg.addColorStop(1, '#141a20');
  g.fillStyle = pg; g.beginPath(); g.roundRect(-60, -3.6, 112, 7.2, 3.5); g.fill();
  g.shadowColor = 'transparent';
  g.fillStyle = '#c9ced3'; g.fillRect(48, -3, 10, 6); g.beginPath(); g.moveTo(58, -3); g.lineTo(66, 0); g.lineTo(58, 3); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(-56, -2.6, 100, 1);
  g.restore();

  // ---- 眼鏡
  const gl = { cx: 0.69 * W, cy: 0.635 * H };
  g.save(); g.translate(gl.cx, gl.cy); g.rotate(0.06);
  softShadow(g, 6, 12, 92, 20, 0.28);
  const lens = (lx) => {
    g.save(); g.translate(lx, 0);
    g.beginPath(); g.ellipse(0, 0, 33, 25, 0, 0, TAU);
    const lg = g.createLinearGradient(-30, -25, 30, 25); lg.addColorStop(0, 'rgba(220,235,245,0.28)'); lg.addColorStop(0.5, 'rgba(160,140,110,0.06)'); lg.addColorStop(1, 'rgba(255,255,255,0.18)');
    g.fillStyle = lg; g.fill();
    g.lineWidth = 4.6; g.strokeStyle = '#17130f'; g.stroke();
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.ellipse(0, 0, 33, 25, 0, -2.6, -1.4); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 2; g.beginPath(); g.moveTo(-14, -12); g.lineTo(-3, -18); g.stroke();
    g.restore();
  };
  lens(-40); lens(40);
  g.strokeStyle = '#17130f'; g.lineWidth = 3.4; g.beginPath(); g.moveTo(-8, -6); g.quadraticCurveTo(0, -13, 8, -6); g.stroke();
  // つる（たたんだ状態）
  g.lineWidth = 3; g.beginPath(); g.moveTo(-72, -6); g.lineTo(-62, -14); g.lineTo(52, -16); g.moveTo(72, -6); g.lineTo(62, -13); g.lineTo(-40, -19); g.stroke();
  g.restore();

  // ---- ポトス（素焼きの鉢）
  const pot = { cx: 0.29 * W, top: 0.355 * H, rx: 0.135 * W, ry: 0.035 * H, h: 0.11 * H };
  softShadow(g, pot.cx + 22, pot.top + pot.h + 6, pot.rx * 1.35, pot.ry * 1.7, 0.42);
  g.save();
  g.beginPath(); g.ellipse(pot.cx, pot.top, pot.rx, pot.ry, 0, Math.PI, 0, true);
  g.lineTo(pot.cx + pot.rx * 0.8, pot.top + pot.h); g.ellipse(pot.cx, pot.top + pot.h, pot.rx * 0.8, pot.ry * 0.8, 0, 0, Math.PI); g.closePath();
  let pg2 = g.createLinearGradient(pot.cx - pot.rx, 0, pot.cx + pot.rx, 0);
  pg2.addColorStop(0, '#d98d5e'); pg2.addColorStop(0.35, '#c4724a'); pg2.addColorStop(0.75, '#9d5534'); pg2.addColorStop(1, '#7a3f26');
  g.fillStyle = pg2; g.fill(); g.clip();
  speckle(g, pot.cx - pot.rx, pot.top, pot.rx * 2, pot.h + 6, 600, rnd, ['rgba(255,220,190,0.25)', 'rgba(90,40,20,0.25)', 'rgba(250,240,230,0.12)']);
  g.restore();
  // 縁
  g.beginPath(); g.ellipse(pot.cx, pot.top, pot.rx, pot.ry, 0, 0, TAU);
  g.fillStyle = '#c87b50'; g.fill();
  g.beginPath(); g.ellipse(pot.cx, pot.top + 1.5, pot.rx - 7, pot.ry - 4, 0, 0, TAU);
  const sg = g.createRadialGradient(pot.cx, pot.top + 2, 4, pot.cx, pot.top, pot.rx); sg.addColorStop(0, '#3c2a1c'); sg.addColorStop(1, '#22170f');
  g.fillStyle = sg; g.fill();
  speckle(g, pot.cx - pot.rx + 8, pot.top - pot.ry + 5, pot.rx * 2 - 16, pot.ry * 2 - 8, 120, rnd, ['rgba(120,90,60,0.5)', 'rgba(15,10,5,0.6)']);
  // 葉（奥から手前へ）。鉢から伸びて、つるが机に垂れる
  const leaves = [];
  const add = (x, y, s, r) => leaves.push({ x, y, s, r, l: 0.85 + rnd() * 0.3 });
  for (let i = 0; i < 24; i++) {
    const a = rnd() * TAU, d = rnd() * pot.rx * 1.15;
    add(pot.cx + Math.cos(a) * d, pot.top - 8 + Math.sin(a) * d * 0.55 - rnd() * 26, 0.95 + rnd() * 0.7, a + Math.PI / 2 + (rnd() - 0.5) * 0.8);
  }
  // つる（左下と右下へ）
  const vine = (pts) => {
    g.strokeStyle = '#5c7a35'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.stroke();
    pts.forEach((p, i) => { if (i % 2 === 1) add(p.x, p.y, 0.75 + rnd() * 0.3, (i % 4 === 1 ? -1 : 1) * (0.9 + rnd() * 0.6)); });
  };
  vine([P(0.17, 0.39), P(0.13, 0.43), P(0.11, 0.47), P(0.1, 0.5), P(0.12, 0.52)]);
  vine([P(0.41, 0.39), P(0.45, 0.43), P(0.48, 0.47), P(0.5, 0.495)]);
  leaves.sort((a, b) => a.y - b.y).forEach((lf) => heartLeaf(g, lf.x, lf.y, lf.s, lf.r, rnd, lf.l));

  // ---- マグカップ（白地に藍の線、取っ手は右）
  drawMug(g, 0.72 * W, 0.39 * H, 0.105 * W, 0.11 * H, 62, rnd, { coffee: true, top: 0.32 });
  g.restore();
}

// マグカップ。cx: 中心、top: 口の楕円の中心 y、R: 半径、h: 高さ、angle: 回した角度（90 で取っ手が右）
function drawMug(g, cx, topY, R, h, angle, rnd, { coffee = false, top = 0.28 } = {}) {
  const ry = R * top;
  const th = (angle * Math.PI) / 180;
  const handleAz = Math.PI / 2 - th + Math.PI / 2; // 取っ手の方位（0 が正面）
  const motifAz = -th;                          // 柄の方位
  const hx = Math.sin(handleAz), hz = Math.cos(handleAz);
  softShadow(g, cx + R * 0.3, topY + h + ry * 0.4, R * 1.45, ry * 1.6, 0.45);
  const handle = (front) => {
    if ((hz > 0) !== front) return;
    g.save();
    const sx = cx + hx * R * 0.98;
    const reach = R * 0.55 * Math.abs(hx) + R * 0.12;
    g.lineWidth = R * 0.16 * (0.75 + 0.25 * Math.abs(hx)); g.lineCap = 'round';
    g.strokeStyle = hz > 0 ? '#f3f1ec' : '#cfcac2';
    g.beginPath(); g.moveTo(sx, topY + h * 0.2);
    g.bezierCurveTo(sx + Math.sign(hx || 1) * reach * 1.3, topY + h * 0.18, sx + Math.sign(hx || 1) * reach * 1.25, topY + h * 0.78, sx, topY + h * 0.72);
    g.stroke();
    g.lineWidth *= 0.35; g.strokeStyle = 'rgba(140,130,120,0.45)';
    g.beginPath(); g.moveTo(sx + Math.sign(hx || 1) * 3, topY + h * 0.28); g.bezierCurveTo(sx + Math.sign(hx || 1) * reach * 1.05, topY + h * 0.3, sx + Math.sign(hx || 1) * reach, topY + h * 0.66, sx + Math.sign(hx || 1) * 2, topY + h * 0.62); g.stroke();
    g.restore();
  };
  handle(false);
  // 胴
  g.save();
  g.beginPath(); g.moveTo(cx - R, topY); g.lineTo(cx - R * 0.96, topY + h); g.ellipse(cx, topY + h, R * 0.96, ry * 0.96, 0, Math.PI, 0, true); g.lineTo(cx + R, topY); g.closePath();
  const bg = g.createLinearGradient(cx - R, 0, cx + R, 0);
  bg.addColorStop(0, '#d8d4cc'); bg.addColorStop(0.18, '#f7f5f1'); bg.addColorStop(0.42, '#fffefb'); bg.addColorStop(0.8, '#d9d4cb'); bg.addColorStop(1, '#b7b0a5');
  g.fillStyle = bg; g.fill(); g.clip();
  // 藍の線（2 本）
  for (const [yy, wdt] of [[0.62, 0.06], [0.72, 0.022]]) {
    g.fillStyle = '#2d4a86'; g.beginPath(); g.ellipse(cx, topY + h * yy, R * 1.01, ry, 0, 0, Math.PI); g.lineTo(cx - R, topY + h * yy - h * wdt); g.ellipse(cx, topY + h * yy - h * wdt, R * 1.01, ry, 0, Math.PI, 0, true); g.closePath(); g.fill();
  }
  // 柄（藍の小さな鳥）。正面に来たときだけ見える
  const mz = Math.cos(motifAz), mx = Math.sin(motifAz);
  if (mz > 0.05) {
    g.save(); g.translate(cx + mx * R * 0.92, topY + h * 0.36); g.scale(Math.max(0.08, mz), 1);
    g.fillStyle = `rgba(45,74,134,${0.35 + 0.6 * mz})`;
    g.beginPath(); g.moveTo(-R * 0.28, 0); g.quadraticCurveTo(-R * 0.05, -R * 0.2, R * 0.2, -R * 0.06); g.lineTo(R * 0.34, -R * 0.12); g.lineTo(R * 0.26, R * 0.01); g.quadraticCurveTo(R * 0.02, R * 0.14, -R * 0.28, 0); g.fill();
    g.beginPath(); g.moveTo(-R * 0.08, -R * 0.06); g.quadraticCurveTo(-R * 0.02, -R * 0.3, R * 0.1, -R * 0.26); g.quadraticCurveTo(R * 0.02, -R * 0.12, -R * 0.08, -R * 0.06); g.fill();
    g.restore();
  }
  // 艶
  const hl = g.createLinearGradient(cx - R * 0.6, 0, cx - R * 0.35, 0); hl.addColorStop(0, 'rgba(255,255,255,0)'); hl.addColorStop(0.5, 'rgba(255,255,255,0.75)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hl; g.fillRect(cx - R * 0.6, topY, R * 0.25, h);
  g.restore();
  // 口
  g.beginPath(); g.ellipse(cx, topY, R, ry, 0, 0, TAU); g.fillStyle = '#f2efe9'; g.fill();
  g.lineWidth = 1; g.strokeStyle = 'rgba(150,140,128,0.6)'; g.stroke();
  g.beginPath(); g.ellipse(cx, topY + 1, R * 0.9, ry * 0.86, 0, 0, TAU);
  if (coffee) {
    const cg = g.createRadialGradient(cx - R * 0.2, topY - ry * 0.2, 2, cx, topY, R);
    cg.addColorStop(0, '#6b3f22'); cg.addColorStop(0.6, '#3f2212'); cg.addColorStop(1, '#2a160b');
    g.fillStyle = cg; g.fill();
    g.fillStyle = 'rgba(255,240,220,0.35)'; g.beginPath(); g.ellipse(cx - R * 0.3, topY - ry * 0.25, R * 0.18, ry * 0.18, -0.3, 0, TAU); g.fill();
  } else {
    const ig = g.createLinearGradient(0, topY - ry, 0, topY + ry); ig.addColorStop(0, '#b4ada2'); ig.addColorStop(1, '#ebe7e0');
    g.fillStyle = ig; g.fill();
  }
  handle(true);
}

// ================================================================ 本のページ
function drawBook(g, rnd) {
  const w = W + 2 * M, h = H + 2 * M;
  g.save(); g.translate(-M, -M); wood(g, w, h, rnd, { base: ['#6f4c33', '#4c321f'] }); g.restore();
  g.save();
  // ページ（左に綴じ目。少し湾曲）
  const px = 0.045 * W, py = 0.095 * H, pw = 0.93 * W, ph = 0.79 * H;
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 22; g.shadowOffsetY = 8;
  g.fillStyle = '#efe9db'; g.beginPath(); g.moveTo(px, py + 6); g.quadraticCurveTo(px + pw / 2, py - 4, px + pw, py + 2); g.lineTo(px + pw + 2, py + ph); g.quadraticCurveTo(px + pw / 2, py + ph + 8, px - 2, py + ph + 2); g.closePath(); g.fill();
  g.shadowColor = 'transparent';
  // 下のページの重なり（右端）
  for (let i = 1; i <= 5; i++) { g.strokeStyle = `rgba(160,150,130,${0.5 - i * 0.07})`; g.lineWidth = 0.8; g.beginPath(); g.moveTo(px + pw + i * 1.2, py + 4 + i); g.lineTo(px + pw + i * 1.2, py + ph - i); g.stroke(); }
  g.save(); g.beginPath(); g.rect(px - 4, py - 6, pw + 8, ph + 14); g.clip();
  // 紙の質感と綴じ目の影
  speckle(g, px, py, pw, ph, 2600, rnd, ['rgba(120,100,70,0.10)', 'rgba(255,255,255,0.4)', 'rgba(90,80,60,0.07)'], [0.3, 1.1]);
  let gg = g.createLinearGradient(px, 0, px + 60, 0); gg.addColorStop(0, 'rgba(60,45,25,0.42)'); gg.addColorStop(0.4, 'rgba(60,45,25,0.12)'); gg.addColorStop(1, 'rgba(60,45,25,0)');
  g.fillStyle = gg; g.fillRect(px - 4, py - 6, 64, ph + 14);
  gg = g.createLinearGradient(0, py, 0, py + ph); gg.addColorStop(0, 'rgba(255,250,235,0.25)'); gg.addColorStop(1, 'rgba(80,60,30,0.12)');
  g.fillStyle = gg; g.fillRect(px, py, pw, ph);
  g.restore();
  // 柱（ページの上）
  g.font = `italic 400 10px ${SERIF}`; g.fillStyle = 'rgba(60,52,40,0.75)';
  g.fillText('Chapter 4   Plants and Energy', 0.14 * W, 0.155 * H);
  g.fillRect(0.14 * W, 0.165 * H, 0.72 * W, 0.6);
  // 本文
  for (const l of linesOf('book')) fitText(g, l.text, l.box.x * W, (l.box.y + l.box.h * 0.78) * H, l.px, l.bold ? 'b' : '', SERIF, l.box.w * W, l.bold ? '#1d1b17' : '#2a2620');
  // 図（葉の断面の線画）とキャプション
  const fx = 0.16 * W, fy = 0.585 * H, fw = 0.68 * W, fh = 0.14 * H;
  g.strokeStyle = 'rgba(40,40,35,0.8)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(fx, fy + fh * 0.35); g.bezierCurveTo(fx + fw * 0.3, fy, fx + fw * 0.7, fy, fx + fw, fy + fh * 0.3); g.lineTo(fx + fw, fy + fh * 0.7); g.bezierCurveTo(fx + fw * 0.7, fy + fh * 0.95, fx + fw * 0.3, fy + fh * 0.95, fx, fy + fh * 0.7); g.closePath(); g.stroke();
  for (let i = 0; i < 16; i++) { const cx = fx + 14 + i * (fw - 28) / 15; g.beginPath(); g.ellipse(cx, fy + fh * 0.36, 7, 11, 0, 0, TAU); g.stroke(); g.fillStyle = 'rgba(60,110,50,0.55)'; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(cx - 2 + k * 2, fy + fh * 0.3 + k * 4, 1.6, 0, TAU); g.fill(); } }
  for (let i = 0; i < 9; i++) { const cx = fx + 24 + i * (fw - 48) / 8; g.beginPath(); g.ellipse(cx, fy + fh * 0.62, 12, 7, 0, 0, TAU); g.stroke(); }
  g.font = `italic 400 10.5px ${SERIF}`; g.fillStyle = 'rgba(40,36,30,0.85)';
  g.fillText('Fig. 4.3  Cross-section of a leaf', fx, fy + fh + 16);
  g.font = `400 10px ${SERIF}`; g.fillText('57', 0.84 * W, 0.86 * H);
  g.restore();
  // 指先（右下でページを押さえる）
  const fxp = 0.86 * W, fyp = 0.93 * H;
  g.save(); g.translate(fxp, fyp); g.rotate(-0.5);
  const sk = g.createLinearGradient(-20, 0, 20, 0); sk.addColorStop(0, '#c98d6c'); sk.addColorStop(0.5, '#e2ad8b'); sk.addColorStop(1, '#b9785a');
  g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 10; g.shadowOffsetX = -4; g.shadowOffsetY = 4;
  g.fillStyle = sk; g.beginPath(); g.roundRect(-19, -40, 38, 120, 18); g.fill();
  g.shadowColor = 'transparent';
  g.fillStyle = 'rgba(255,225,210,0.65)'; g.beginPath(); g.roundRect(-11, -34, 22, 26, 9); g.fill();
  g.restore();
}

// ================================================================ れんが壁と案内標識
function drawSign(g, rnd) {
  const w = W + 2 * M, h = H + 2 * M;
  g.save(); g.translate(-M, -M);
  g.fillStyle = '#8d8479'; g.fillRect(0, 0, w, h); // 目地
  const bw = 58, bh = 19;
  for (let r = 0, y = -4; y < h; r++, y += bh + 3) {
    for (let x = (r % 2 ? -bw / 2 : 0) - 6; x < w; x += bw + 3) {
      const tone = rnd();
      const c = tone < 0.15 ? [120, 58, 42] : tone < 0.3 ? [150, 82, 58] : tone < 0.9 ? [136, 68, 48] : [98, 50, 40];
      const v = (rnd() - 0.5) * 18;
      const bgc = g.createLinearGradient(0, y, 0, y + bh);
      bgc.addColorStop(0, `rgb(${c[0] + v + 10},${c[1] + v + 6},${c[2] + v + 4})`); bgc.addColorStop(1, `rgb(${c[0] + v - 12},${c[1] + v - 8},${c[2] + v - 6})`);
      g.fillStyle = bgc; g.beginPath(); g.roundRect(x, y, bw, bh, 2); g.fill();
      speckle(g, x, y, bw, bh, 26, rnd, ['rgba(40,20,10,0.35)', 'rgba(230,180,150,0.22)', 'rgba(20,10,5,0.25)']);
      if (rnd() < 0.08) { g.fillStyle = 'rgba(230,225,210,0.18)'; g.fillRect(x + rnd() * bw * 0.6, y + 2, bw * 0.4, bh - 4); } // 白華
    }
  }
  // 左の雨どい
  const pg = g.createLinearGradient(14, 0, 40, 0); pg.addColorStop(0, '#2c2f31'); pg.addColorStop(0.4, '#5b6064'); pg.addColorStop(1, '#202224');
  g.fillStyle = pg; g.fillRect(14, 0, 26, h);
  for (let y = 70; y < h; y += 210) { g.fillStyle = '#1c1e20'; g.fillRect(10, y, 34, 8); }
  // 上からの光
  const lg = g.createLinearGradient(0, 0, 0, h); lg.addColorStop(0, 'rgba(255,245,225,0.16)'); lg.addColorStop(0.6, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,0.32)');
  g.fillStyle = lg; g.fillRect(0, 0, w, h);
  g.restore();
  // 標識（world の看板の枠と傾き）
  const s = SCENES.sign, o = s.objects[0].box;
  const cx = (o.x + o.w / 2) * W, cy = (o.y + o.h / 2) * H;
  g.save(); g.translate(cx, cy); g.rotate((s.tilt * Math.PI) / 180); g.translate(-cx, -cy);
  const x = o.x * W, y = o.y * H, sw = o.w * W, sh = o.h * H;
  g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 16; g.shadowOffsetX = 6; g.shadowOffsetY = 9;
  g.fillStyle = '#e9ece6'; g.beginPath(); g.roundRect(x, y, sw, sh, 12); g.fill();
  g.shadowColor = 'transparent';
  const eg = g.createLinearGradient(x, y, x + sw, y + sh); eg.addColorStop(0, '#2a6249'); eg.addColorStop(0.5, '#1f4d3a'); eg.addColorStop(1, '#173a2c');
  g.fillStyle = eg; g.beginPath(); g.roundRect(x + 6, y + 6, sw - 12, sh - 12, 8); g.fill();
  // 文字
  for (const l of linesOf('sign')) fitText(g, l.text, l.box.x * W, (l.box.y + l.box.h * 0.8) * H, l.px, l.bold ? 'b' : '', SANS, l.box.w * W, l.block === 'l5' ? '#d7e2da' : '#ffffff');
  // 矢印（右）
  g.fillStyle = '#ffffff';
  const ax = x + sw - 68, ay = (0.318 + 0.017) * H;
  g.beginPath(); g.moveTo(ax, ay - 5); g.lineTo(ax + 28, ay - 5); g.lineTo(ax + 28, ay - 15); g.lineTo(ax + 48, ay); g.lineTo(ax + 28, ay + 15); g.lineTo(ax + 28, ay + 5); g.lineTo(ax, ay + 5); g.closePath(); g.fill();
  // 区切り線
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(x + 26, 0.425 * H, sw - 52, 1.6);
  // 汚れ・反射・ねじ
  const rg = g.createLinearGradient(x, y, x + sw * 0.7, y + sh); rg.addColorStop(0, 'rgba(255,255,255,0.16)'); rg.addColorStop(0.35, 'rgba(255,255,255,0.02)'); rg.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = rg; g.beginPath(); g.roundRect(x + 6, y + 6, sw - 12, sh - 12, 8); g.fill();
  speckle(g, x + 8, y + sh * 0.6, sw - 16, sh * 0.38, 260, rnd, ['rgba(60,45,30,0.18)', 'rgba(255,255,255,0.08)']);
  for (const [sx, sy] of [[x + 16, y + 16], [x + sw - 16, y + 16], [x + 16, y + sh - 16], [x + sw - 16, y + sh - 16]]) {
    const sg = g.createRadialGradient(sx - 1.5, sy - 1.5, 0.5, sx, sy, 5); sg.addColorStop(0, '#f2f2ee'); sg.addColorStop(1, '#7c7f7b');
    g.fillStyle = sg; g.beginPath(); g.arc(sx, sy, 4.6, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(40,40,40,0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(sx - 3, sy); g.lineTo(sx + 3, sy); g.stroke();
  }
  g.restore();
}

// ================================================================ 台所の箱
function drawPackage(g, rnd) {
  const w = W + 2 * M, h = H + 2 * M;
  g.save(); g.translate(-M, -M);
  // タイルの壁（上 45%）
  g.fillStyle = '#d9d6cf'; g.fillRect(0, 0, w, h * 0.5);
  for (let y = 0; y < h * 0.5; y += 34) for (let x = (y / 34) % 2 ? -34 : 0; x < w; x += 68) {
    const tg = g.createLinearGradient(x, y, x + 66, y + 32); tg.addColorStop(0, '#f1efea'); tg.addColorStop(1, '#dcd8cf');
    g.fillStyle = tg; g.beginPath(); g.roundRect(x + 1, y + 1, 66, 32, 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x + 4, y + 3, 40, 1.2);
  }
  // 天板（石）
  const cg = g.createLinearGradient(0, h * 0.5, 0, h); cg.addColorStop(0, '#cfc9bf'); cg.addColorStop(1, '#a9a297');
  g.fillStyle = cg; g.fillRect(0, h * 0.48, w, h * 0.52);
  speckle(g, 0, h * 0.48, w, h * 0.52, 2200, rnd, ['rgba(90,80,70,0.28)', 'rgba(255,255,255,0.35)', 'rgba(60,55,50,0.18)'], [0.5, 2]);
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, h * 0.48, w, 2);
  const lg = g.createLinearGradient(0, 0, w, 0); lg.addColorStop(0, 'rgba(255,240,215,0.12)'); lg.addColorStop(1, 'rgba(0,0,0,0.2)');
  g.fillStyle = lg; g.fillRect(0, 0, w, h);
  g.restore();
  const o = SCENES.package.objects[0].box;
  const x = o.x * W, y = o.y * H, bw = o.w * W, bh = o.h * H;
  // 影と側面
  softShadow(g, x + bw * 0.55, y + bh + 6, bw * 0.62, 18, 0.5);
  g.fillStyle = '#7c2c19'; g.beginPath(); g.moveTo(x + bw, y); g.lineTo(x + bw + 20, y + 12); g.lineTo(x + bw + 20, y + bh - 6); g.lineTo(x + bw, y + bh); g.closePath(); g.fill();
  g.fillStyle = '#c6543a'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 18, y - 10); g.lineTo(x + bw + 20, y - 10 + 22); g.lineTo(x + bw, y); g.closePath(); g.fill();
  // 正面
  const fg = g.createLinearGradient(x, y, x + bw, y + bh); fg.addColorStop(0, '#c9573a'); fg.addColorStop(0.6, '#b6462b'); fg.addColorStop(1, '#9e3a22');
  g.fillStyle = fg; g.fillRect(x, y, bw, bh);
  // 器のグラノーラ（写真風の絵）
  const bx = x + bw * 0.5, by = y + bh * 0.62, br = bw * 0.36;
  softShadow(g, bx + 6, by + br * 0.34, br * 1.05, br * 0.22, 0.45);
  g.fillStyle = '#f4efe6'; g.beginPath(); g.ellipse(bx, by, br, br * 0.3, 0, 0, Math.PI); g.lineTo(bx - br, by); g.ellipse(bx, by, br, br * 0.3, 0, Math.PI, 0); g.fill();
  const bwg = g.createLinearGradient(bx - br, 0, bx + br, 0); bwg.addColorStop(0, '#d6cfc3'); bwg.addColorStop(0.4, '#fbf8f2'); bwg.addColorStop(1, '#c2b9ab');
  g.fillStyle = bwg; g.beginPath(); g.moveTo(bx - br, by); g.bezierCurveTo(bx - br * 0.95, by + br * 0.75, bx + br * 0.95, by + br * 0.75, bx + br, by); g.ellipse(bx, by, br, br * 0.3, 0, 0, Math.PI); g.fill();
  for (let i = 0; i < 140; i++) {
    const a = rnd() * TAU, d = Math.sqrt(rnd()) * br * 0.92;
    const gx = bx + Math.cos(a) * d, gy = by - 6 + Math.sin(a) * d * 0.28 - rnd() * 12;
    const tone = rnd();
    g.fillStyle = tone < 0.12 ? '#f1e3c8' : tone < 0.25 ? '#7a4a24' : tone < 0.6 ? '#c4893f' : '#a8692c';
    g.beginPath(); g.ellipse(gx, gy, 2.5 + rnd() * 4, 2 + rnd() * 2.6, rnd() * 3, 0, TAU); g.fill();
  }
  for (let i = 0; i < 7; i++) { const gx = bx - br * 0.5 + rnd() * br; const gy = by - 12 - rnd() * 6; g.fillStyle = '#e9d8b4'; g.beginPath(); g.ellipse(gx, gy, 7, 3.8, rnd() * 3, 0, TAU); g.fill(); g.fillStyle = 'rgba(120,80,40,0.4)'; g.fillRect(gx - 4, gy - 0.5, 8, 1); }
  // 文字
  for (const l of linesOf('package')) fitText(g, l.text, l.box.x * W, (l.box.y + l.box.h * 0.8) * H, l.px, l.bold ? 'b' : '', SANS, l.box.w * W, '#fff6e8');
  g.fillStyle = 'rgba(255,246,232,0.8)'; g.fillRect(0.2 * W, 0.258 * H, 0.32 * W, 1.4);
  // 値札シールとバーコード
  const c = SCENES.package.objects[1].box;
  const lx = c.x * W, ly = c.y * H, lw = c.w * W, lh = c.h * H;
  g.save(); g.translate(lx + lw / 2, ly + lh / 2); g.rotate(0.012); g.translate(-lx - lw / 2, -ly - lh / 2);
  g.shadowColor = 'rgba(0,0,0,0.25)'; g.shadowBlur = 4; g.shadowOffsetY = 1;
  g.fillStyle = '#fbfbf8'; g.beginPath(); g.roundRect(lx, ly, lw, lh, 3); g.fill();
  g.shadowColor = 'transparent';
  drawEan13(g, '4901234567894', lx + 9, ly + 7, lw - 18, lh - 24);
  g.restore();
  // 光の反射（箱の上の方）
  const sh = g.createLinearGradient(x, y, x + bw * 0.6, y + bh * 0.4); sh.addColorStop(0, 'rgba(255,255,255,0.18)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sh; g.fillRect(x, y, bw, bh * 0.5);
}
// EAN-13 の本物の符号（左の A/B は先頭桁で決まる）
const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN_P = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
function drawEan13(g, code, x, y, w, h) {
  const d = code.split('').map(Number);
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (EAN_P[d[0]][i - 1] === 'L' ? EAN_L : EAN_G)[d[i]];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += EAN_R[d[i]];
  bits += '101';
  const m = w / bits.length;
  g.fillStyle = '#111';
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] !== '1') continue;
    const guard = i < 3 || (i >= 45 && i < 50) || i >= 92;
    g.fillRect(x + i * m, y, m + 0.05, h + (guard ? 5 : 0));
  }
  g.font = `400 ${Math.max(8, m * 6.5)}px ${SANS}`; g.textBaseline = 'top';
  g.fillText(code[0], x - m * 7, y + h + 1);
  g.fillText(code.slice(1, 7), x + m * 5, y + h + 1);
  g.fillText(code.slice(7), x + m * 50, y + h + 1);
  g.textBaseline = 'alphabetic';
}

// ================================================================ 固定カメラ（壁と机。マグカップは毎フレーム）
function drawFixedBg(g, rnd) {
  const w = W + 2 * M, h = H + 2 * M;
  g.save(); g.translate(-M, -M);
  const wg = g.createLinearGradient(0, 0, 0, h * 0.56); wg.addColorStop(0, '#cfc8bd'); wg.addColorStop(1, '#e4ded4');
  g.fillStyle = wg; g.fillRect(0, 0, w, h * 0.56);
  speckle(g, 0, 0, w, h * 0.56, 1400, rnd, ['rgba(120,110,95,0.12)', 'rgba(255,255,255,0.25)']);
  // 窓の光の四角（右上）
  g.fillStyle = 'rgba(255,248,230,0.32)'; g.beginPath(); g.moveTo(w * 0.62, h * 0.06); g.lineTo(w * 0.98, h * 0.03); g.lineTo(w * 0.98, h * 0.34); g.lineTo(w * 0.62, h * 0.36); g.closePath(); g.fill();
  g.restore();
  // 机（手前へ広がる）
  g.save(); g.translate(-M, H * 0.56);
  wood(g, W + 2 * M, H * 0.44 + M, rnd, { base: ['#c79d72', '#a77b52'], plank: 70 });
  const sg = g.createLinearGradient(0, 0, 0, 40); sg.addColorStop(0, 'rgba(40,20,5,0.4)'); sg.addColorStop(1, 'rgba(40,20,5,0)');
  g.fillStyle = sg; g.fillRect(0, 0, W + 2 * M, 40);
  g.restore();
}

// ================================================================ 機材の備品ラベル（QR）
// 研究室の測定器の側面（粉体塗装の灰色の鉄板）に貼った白いラベル。QR は 29×29（型番 3 の形: 位置検出・位置合わせ・タイミング）
function qrModules(seed) {
  const n = 29, m = Array.from({ length: n }, () => Array(n).fill(0)), fixed = Array.from({ length: n }, () => Array(n).fill(false));
  const finder = (r0, c0) => { for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) { const y = r0 + r, x = c0 + c; if (y < 0 || x < 0 || y >= n || x >= n) continue; const d = Math.max(Math.abs(r - 3), Math.abs(c - 3)); m[y][x] = d === 3 || d <= 1 ? 1 : 0; fixed[y][x] = true; } };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
  for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) { const d = Math.max(Math.abs(r), Math.abs(c)); m[22 + r][22 + c] = d === 1 ? 0 : 1; fixed[22 + r][22 + c] = true; }
  for (let i = 8; i < n - 8; i++) { m[6][i] = m[i][6] = i % 2 ? 0 : 1; fixed[6][i] = fixed[i][6] = true; }
  for (let i = 0; i < 9; i++) { if (!fixed[8][i]) fixed[8][i] = true; if (!fixed[i][8]) fixed[i][8] = true; }
  m[n - 8][8] = 1; fixed[n - 8][8] = true;
  const rnd = mulberry32(seed);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x]) m[y][x] = rnd() < 0.5 ? 1 : 0;
  for (let i = 0; i < 9; i++) { if (i !== 6) { m[8][i] = rnd() < 0.5 ? 1 : 0; m[i][8] = rnd() < 0.5 ? 1 : 0; } }
  return m;
}
function drawQr(g, x, y, size, seed) {
  const m = qrModules(seed), n = m.length, q = size / (n + 2); // 静かな余白 1 マス
  g.fillStyle = '#16181c';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) g.fillRect(x + (c + 1) * q, y + (r + 1) * q, q + 0.25, q + 0.25);
}
function drawLabel(g, rnd) {
  const w = W + 2 * M, h = H + 2 * M;
  g.save(); g.translate(-M, -M);
  // 粉体塗装の鉄板（上から下へ少し暗く）＋細かい凹凸
  const bg = g.createLinearGradient(0, 0, w * 0.4, h); bg.addColorStop(0, '#9aa0a3'); bg.addColorStop(0.55, '#868c90'); bg.addColorStop(1, '#6c7276');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  speckle(g, 0, 0, w, h, 5200, rnd, ['rgba(255,255,255,0.10)', 'rgba(30,34,38,0.12)', 'rgba(255,255,255,0.05)'], [0.4, 1.1]);
  // 放熱の切り込み（上）
  for (let i = 0; i < 9; i++) {
    const vx = 52 + i * 36, vy = 46;
    g.fillStyle = '#2a2e31'; g.beginPath(); g.roundRect(vx, vy, 22, 92, 11); g.fill();
    const lg = g.createLinearGradient(vx, 0, vx + 22, 0); lg.addColorStop(0, 'rgba(0,0,0,0.5)'); lg.addColorStop(1, 'rgba(255,255,255,0.08)');
    g.fillStyle = lg; g.beginPath(); g.roundRect(vx + 1, vy + 1, 20, 90, 10); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1; g.beginPath(); g.roundRect(vx - 0.5, vy - 0.5, 23, 93, 11.5); g.stroke();
  }
  // 板の継ぎ目とリベット
  g.fillStyle = 'rgba(30,34,38,0.55)'; g.fillRect(0, h * 0.7, w, 2); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, h * 0.7 + 2, w, 1);
  for (const rx of [30, w - 30]) for (const ry of [30, h * 0.7 - 22, h * 0.7 + 24]) {
    const sg = g.createRadialGradient(rx - 1.5, ry - 1.5, 0.5, rx, ry, 6); sg.addColorStop(0, '#d9dcde'); sg.addColorStop(1, '#5d6366');
    g.fillStyle = sg; g.beginPath(); g.arc(rx, ry, 5.5, 0, TAU); g.fill();
  }
  // 下の机（作業台のゴム板）と這うケーブル
  g.fillStyle = '#2f3a36'; g.fillRect(0, h * 0.86, w, h * 0.14);
  speckle(g, 0, h * 0.86, w, h * 0.14, 900, rnd, ['rgba(255,255,255,0.06)', 'rgba(0,0,0,0.2)']);
  g.strokeStyle = '#141619'; g.lineWidth = 9; g.lineCap = 'round';
  g.beginPath(); g.moveTo(w * 0.72, h * 0.7); g.bezierCurveTo(w * 0.78, h * 0.8, w * 0.6, h * 0.86, w * 0.36, h * 0.93); g.lineTo(-10, h * 0.95); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(w * 0.72 - 3, h * 0.7); g.bezierCurveTo(w * 0.78 - 3, h * 0.8 - 2, w * 0.6, h * 0.86 - 3, w * 0.36, h * 0.93 - 3); g.lineTo(-10, h * 0.95 - 3); g.stroke();
  // 左上からの光
  const lg = g.createRadialGradient(w * 0.2, h * 0.12, 40, w * 0.3, h * 0.3, h * 0.8); lg.addColorStop(0, 'rgba(255,250,235,0.16)'); lg.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = lg; g.fillRect(0, 0, w, h);
  g.restore();
  // ラベル（白い樹脂のシール。角は丸く、少し傾く）
  const q = SCENES.label.objects[0].box;
  const lx = 0.115 * W, ly = 0.268 * H, lw = 0.77 * W, lh = 0.222 * H;
  g.save(); g.translate(lx + lw / 2, ly + lh / 2); g.rotate(-0.006); g.translate(-lx - lw / 2, -ly - lh / 2);
  g.shadowColor = 'rgba(0,0,0,0.28)'; g.shadowBlur = 5; g.shadowOffsetY = 1.5;
  g.fillStyle = '#f7f6f1'; g.beginPath(); g.roundRect(lx, ly, lw, lh, 10); g.fill();
  g.shadowColor = 'transparent';
  // 上端の色帯（研究室の色）
  g.save(); g.beginPath(); g.roundRect(lx, ly, lw, lh, 10); g.clip();
  g.fillStyle = '#1f5f8b'; g.fillRect(lx, ly, lw, 9);
  const shine = g.createLinearGradient(lx, ly, lx + lw, ly + lh); shine.addColorStop(0, 'rgba(255,255,255,0.0)'); shine.addColorStop(0.45, 'rgba(255,255,255,0.22)'); shine.addColorStop(0.55, 'rgba(255,255,255,0.0)');
  g.restore();
  // QR（world の枠いっぱい。正方形）
  const qs = Math.min(q.w * W, q.h * H);
  drawQr(g, q.x * W + (q.w * W - qs) / 2, q.y * H + (q.h * H - qs) / 2, qs, 2481);
  // 文字
  for (const l of linesOf('label')) fitText(g, l.text, l.box.x * W, (l.box.y + l.box.h * 0.8) * H, l.px, l.bold ? 'b' : '', SANS, l.box.w * W, l.block === 't2' || l.block === 't4' ? '#5a5e66' : '#1b1d22');
  // 区切り線と、端の小さな印字
  g.fillStyle = 'rgba(27,29,34,0.25)'; g.fillRect(0.56 * W, 0.425 * H, 0.27 * W, 1);
  g.fillStyle = shine; g.beginPath(); g.roundRect(lx, ly, lw, lh, 10); g.fill();
  // すれと汚れ
  speckle(g, lx + 4, ly + lh * 0.55, lw - 8, lh * 0.42, 160, rnd, ['rgba(60,55,45,0.10)', 'rgba(255,255,255,0.4)']);
  g.restore();
}

// ================================================================ 公開
const BUILDERS = { desk: drawDesk, book: drawBook, sign: drawSign, package: drawPackage, label: drawLabel, mug_fixed: drawFixedBg };
// 写真の素材（fixtures/img/visual_lens/。絵の余白 M を含めた (W+2M)×(H+2M) の 2 倍の大きさ）。
// 読み込めるまでは手続きの絵で代わりに描く。物の位置は world.js の表をこの写真に合わせてある
const PHOTOS = { desk: 'desk.webp' };
const photo = {};
if (typeof Image !== 'undefined') {
  for (const [sc, file] of Object.entries(PHOTOS)) {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => { photo[sc] = im; for (const k of [...cache.keys()]) if (k.startsWith(`p07:${sc}:`)) cache.delete(k); };
    im.src = new URL(`../../../fixtures/img/visual_lens/${file}`, import.meta.url).href;
  }
}
function staticLayer(scene, dpr) {
  const ph = photo[scene];
  return cacheGet(`p07:${scene}:${dpr}:${ph ? 'photo' : 'draw'}`, () => {
    const c = mkCanvas((W + 2 * M) * dpr, (H + 2 * M) * dpr);
    const g = c.getContext('2d');
    if (ph) { g.drawImage(ph, 0, 0, c.width, c.height); return c; }
    g.scale(dpr, dpr); g.translate(M, M);
    (BUILDERS[scene] || drawDesk)(g, mulberry32(scene.length * 7919 + 13));
    return c;
  });
}
function grainTile(dpr) {
  return cacheGet(`p07:grain:${dpr}`, () => {
    const s = 160, c = mkCanvas(s, s), g = c.getContext('2d'), img = g.createImageData(s, s), rnd = mulberry32(99);
    for (let i = 0; i < s * s; i++) { const v = (rnd() * 255) | 0; img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    g.putImageData(img, 0, 0); return c;
  });
}

/** 1 枚描く。scene: 場面、t: 録画の時刻（ms）、angle: mug_fixed の向き、prev/mix: 切り替わりの途中（前の場面と混ぜる 0..1） */
export function drawLensScene(ctx, { width = W, height = H, scene = 'desk', t = 0, angle = 0, brightness = 0.55, prev = null, mix = 1, grain = true, still = false } = {}) {
  const dpr = Math.min(3, Math.ceil(getDpr(ctx) * 2) / 2);
  ctx.save();
  ctx.scale(width / W, height / H);
  const one = (sc, alpha, dx = 0) => {
    const o = still ? { x: 0, y: 0, r: 0 } : sway(t, sc);
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.translate(W / 2 + o.x + dx, H / 2 + o.y); ctx.rotate(o.r); ctx.translate(-W / 2, -H / 2);
    ctx.drawImage(staticLayer(sc, dpr), -M, -M, W + 2 * M, H + 2 * M);
    if (sc === 'mug_fixed') {
      const b = SCENES.mug_fixed.objects[0].box;
      const rnd = mulberry32(5);
      drawMug(ctx, (b.x + b.w / 2) * W, (b.y + 0.04) * H, 0.13 * W, 0.15 * H, angle, rnd, { top: 0.3 });
    }
    ctx.restore();
  };
  if (prev && mix < 1) { one(prev, 1, -mix * 60); one(scene, mix, (1 - mix) * 50); }
  else one(scene, 1);
  // 露出（録画の明るさ）・周辺減光・粒子
  const ex = clamp((brightness - 0.55) * 1.6, -0.5, 0.5);
  if (ex < 0) { ctx.fillStyle = `rgba(0,0,0,${-ex})`; ctx.fillRect(0, 0, W, H); }
  else if (ex > 0) { ctx.fillStyle = `rgba(255,250,240,${ex * 0.5})`; ctx.fillRect(0, 0, W, H); }
  const vg = ctx.createRadialGradient(W / 2, H * 0.46, H * 0.28, W / 2, H * 0.5, H * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (grain) {
    const gt = grainTile(dpr);
    const k = (Math.floor(t / 33) * 7919) % 160;
    ctx.save(); ctx.globalAlpha = 0.045; ctx.globalCompositeOperation = 'overlay';
    for (let y = -k; y < H; y += 160) for (let x = -((k * 3) % 160); x < W; x += 160) ctx.drawImage(gt, x, y);
    ctx.restore();
  }
  ctx.restore();
}

/** 切り抜き（結果カード・履歴の縮小）。box は 0..1。出力は canvas */
export function cropScene({ scene, box, size = 96, angle = 0, t = 0 }) {
  let c;
  if (typeof document !== 'undefined') { c = document.createElement('canvas'); c.width = size * 2; c.height = size * 2; } else c = mkCanvas(size * 2, size * 2);
  const g = c.getContext('2d');
  const b = box || { x: 0.1, y: 0.15, w: 0.8, h: 0.6 };
  const side = Math.max(b.w * W, b.h * H);
  const cx = (b.x + b.w / 2) * W, cy = (b.y + b.h / 2) * H;
  const k = (size * 2) / side;
  g.scale(k, k); g.translate(-(cx - side / 2), -(cy - side / 2));
  g.scale(1, 1);
  drawLensScene(g, { scene, t, angle, grain: false, still: true });
  return c;
}
