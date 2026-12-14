// ペルソナ 09（食事記録）の模擬の映像。真上から撮った食卓の写実寄りの絵。依存なし・外部画像なし。
// scene.js の料理（ご飯・みそ汁・鮭）の描き方を下敷きに、定食 2 種（朝・昼）と市販品の包装（バーコード）を描く。
// 座標: 枠は W×H（CSS px）。料理の位置は 0..1 の比で持ち、判定の枠（regions）と同じ値を使う。
//   drawMealScene(ctx, {width, height, scene, t})       カメラ映像（手持ちの揺れつき）
//   mealSceneImage(scene, W, H, dpr)                       静止画（キャッシュ）。サムネイルの元
//   drawMealThumb(canvas, scene, region?)                  一覧のサムネイル（皿 1 つ、または食卓全体）
//   drawPackageScene(ctx, {width, height, t, product})     バーコードを読む画面の包装
//   MEAL_SCENES                                             場面ごとの料理と枠（判定の模擬が使う正解）

import { SCENES } from '../../blocks/ext/p09/food.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function rng(seed) {
  let a = seed | 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function mkCanvas(w, h) {
  w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
function getDpr(ctx) { try { const m = ctx.getTransform(); return Math.max(0.25, Math.hypot(m.a, m.b)); } catch { return 1; } }
function rr(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r); g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
function blob(g, pts) {
  const n = pts.length; g.beginPath(); g.moveTo((pts[n - 1].x + pts[0].x) / 2, (pts[n - 1].y + pts[0].y) / 2);
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; g.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2); }
  g.closePath();
}
function shadowed(g, s, fn, { blur = 0.05, dx = 0.014, dy = 0.02, a = 0.45 } = {}) {
  g.save(); g.shadowColor = `rgba(25,12,4,${a})`; g.shadowBlur = blur * s; g.shadowOffsetX = dx * s; g.shadowOffsetY = dy * s; fn(); g.restore();
}

// ---------------------------------------------------------------- 卓と盆
function drawTable(g, W, H, r) {
  g.fillStyle = '#6b4a31'; g.fillRect(0, 0, W, H);
  const bw = 0.36 * W;
  for (let x = -0.12 * W; x < W; x += bw) {
    const tone = (r() - 0.5) * 0.14;
    g.fillStyle = tone > 0 ? `rgba(255,214,170,${tone})` : `rgba(0,0,0,${-tone})`; g.fillRect(x, 0, bw, H);
    for (let s = 0; s < 30; s++) {
      const x0 = x + r() * bw, amp = (0.004 + r() * 0.012) * W, fr = 1.5 + r() * 4, ph = r() * TAU;
      g.strokeStyle = r() < 0.7 ? `rgba(45,25,12,${0.07 + r() * 0.14})` : `rgba(255,220,180,${0.04 + r() * 0.06})`;
      g.lineWidth = (0.6 + r() * 1.6) * W / 400; g.beginPath();
      for (let y = 0; y <= H; y += H / 70) { const xx = x0 + amp * Math.sin(y / H * fr * TAU + ph); y === 0 ? g.moveTo(xx, y) : g.lineTo(xx, y); }
      g.stroke();
    }
    g.fillStyle = 'rgba(18,9,4,0.65)'; g.fillRect(x - 0.002 * W, 0, 0.004 * W, H);
  }
  const gr = g.createLinearGradient(0, 0, W, H);
  gr.addColorStop(0, 'rgba(255,238,214,0.18)'); gr.addColorStop(0.55, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.38)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
}
/** 盆: kind = 'lacquer'（朝の家の盆）| 'canteen'（社員食堂の樹脂の盆） */
function drawTray(g, W, H, r, kind) {
  const x = 0.045 * W, y = 0.135 * H, w = 0.91 * W, h = 0.70 * H, rad = 0.05 * W;
  shadowed(g, W, () => { g.fillStyle = kind === 'canteen' ? '#cfc6b4' : '#3b1d14'; rr(g, x, y, w, h, rad); g.fill(); }, { blur: 0.06, a: 0.55 });
  g.save(); rr(g, x, y, w, h, rad); g.clip();
  if (kind === 'canteen') {
    let gr = g.createLinearGradient(x, y, x + w, y + h);
    gr.addColorStop(0, '#ddd5c4'); gr.addColorStop(1, '#b9ae99'); g.fillStyle = gr; g.fillRect(x, y, w, h);
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,250' : '110,100,80'},${0.05 + r() * 0.06})`; g.fillRect(x + r() * w, y + r() * h, 1.2, 1.2); }
    // 縁の立ち上がり
    g.lineWidth = 0.028 * W; g.strokeStyle = 'rgba(255,255,255,0.28)'; rr(g, x + 0.012 * W, y + 0.012 * W, w - 0.024 * W, h - 0.024 * W, rad * 0.8); g.stroke();
    g.lineWidth = 0.01 * W; g.strokeStyle = 'rgba(80,70,55,0.25)'; rr(g, x + 0.03 * W, y + 0.03 * W, w - 0.06 * W, h - 0.06 * W, rad * 0.6); g.stroke();
  } else {
    let gr = g.createLinearGradient(x, y, x + w, y + h);
    gr.addColorStop(0, '#5a2a1e'); gr.addColorStop(0.5, '#3a1a12'); gr.addColorStop(1, '#22100b'); g.fillStyle = gr; g.fillRect(x, y, w, h);
    // 漆の映り込み（窓の明かりの帯）
    gr = g.createLinearGradient(x, y, x + w * 0.6, y + h * 0.4);
    gr.addColorStop(0, 'rgba(255,225,200,0)'); gr.addColorStop(0.45, 'rgba(255,225,200,0.10)'); gr.addColorStop(0.55, 'rgba(255,225,200,0.0)');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.lineWidth = 0.02 * W; g.strokeStyle = 'rgba(255,200,170,0.10)'; rr(g, x + 0.01 * W, y + 0.01 * W, w - 0.02 * W, h - 0.02 * W, rad * 0.85); g.stroke();
  }
  g.restore();
}
function bowl(g, x, y, R, { outer, inner, rim = 0.88, pattern = null }) {
  shadowed(g, R * 4, () => { g.fillStyle = outer; g.beginPath(); g.arc(x, y, R, 0, TAU); g.fill(); });
  let gr = g.createLinearGradient(x - R, y - R, x + R, y + R);
  gr.addColorStop(0, 'rgba(255,255,255,0.38)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.34)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, R, 0, TAU); g.fill();
  if (pattern) { g.strokeStyle = pattern; g.lineWidth = R * 0.022; g.beginPath(); g.arc(x, y, R * 0.955, 0, TAU); g.stroke(); }
  g.fillStyle = inner; g.beginPath(); g.arc(x, y, R * rim, 0, TAU); g.fill();
  gr = g.createLinearGradient(x - R, y - R, x + R, y + R);
  gr.addColorStop(0, 'rgba(0,0,0,0.30)'); gr.addColorStop(0.55, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.16)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, R * rim, 0, TAU); g.fill();
}
function plate(g, x, y, rx, ry, col = '#ece8e0') {
  shadowed(g, rx * 3, () => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill(); });
  let gr = g.createLinearGradient(x - rx, y - ry, x + rx, y + ry);
  gr.addColorStop(0, 'rgba(255,255,255,0.45)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.20)');
  g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill();
  gr = g.createLinearGradient(x - rx, y - ry, x + rx, y + ry);
  gr.addColorStop(0, 'rgba(0,0,0,0.10)'); gr.addColorStop(1, 'rgba(255,255,255,0.14)');
  g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rx * 0.8, ry * 0.8, 0, 0, TAU); g.fill();
}

// ---------------------------------------------------------------- 料理
function rice(g, x, y, R, r) {
  bowl(g, x, y, R, { outer: '#e9e4d8', inner: '#dad3c5', rim: 0.9, pattern: 'rgba(42,66,108,0.6)' });
  // 茶碗の縁の柄（藍の点）
  for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; g.fillStyle = 'rgba(42,66,108,0.45)'; g.beginPath(); g.arc(x + Math.cos(a) * R * 0.93, y + Math.sin(a) * R * 0.93, R * 0.012, 0, TAU); g.fill(); }
  const q = R * 0.8;
  let gr = g.createRadialGradient(x - q * 0.25, y - q * 0.3, q * 0.1, x, y, q);
  gr.addColorStop(0, '#fbf8f1'); gr.addColorStop(0.7, '#ebe5d8'); gr.addColorStop(1, '#b9b1a2');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, q, 0, TAU); g.fill();
  for (let i = 0; i < 950; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * q * 0.97, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    const sh = ((px - x) + (py - y)) / q * 0.7 + (d / q) * 0.4;
    g.save(); g.translate(px, py); g.rotate(r() * Math.PI);
    g.fillStyle = `rgba(110,100,85,${clamp(0.1 + sh * 0.22, 0.04, 0.4)})`; g.beginPath(); g.ellipse(q * 0.008, q * 0.01, q * 0.05, q * 0.022, 0, 0, TAU); g.fill();
    g.fillStyle = `rgba(252,250,244,${0.86 - clamp(sh, 0, 1) * 0.3})`; g.beginPath(); g.ellipse(0, 0, q * 0.048, q * 0.02, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(-q * 0.012, -q * 0.006, q * 0.022, q * 0.006, 0, 0, TAU); g.fill();
    g.restore();
  }
  gr = g.createRadialGradient(x - q * 0.3, y - q * 0.3, q * 0.2, x, y, q);
  gr.addColorStop(0, 'rgba(255,255,255,0.08)'); gr.addColorStop(0.7, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(60,50,40,0.3)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, q, 0, TAU); g.fill();
}
function miso(g, x, y, R, r) {
  bowl(g, x, y, R, { outer: '#2a0f0d', inner: '#5a1a14', rim: 0.86 });
  g.strokeStyle = 'rgba(255,220,200,0.35)'; g.lineWidth = R * 0.04; g.beginPath(); g.arc(x, y, R * 0.93, Math.PI * 1.05, Math.PI * 1.45); g.stroke();
  const s = R * 0.8;
  let gr = g.createRadialGradient(x - s * 0.2, y - s * 0.2, s * 0.1, x, y, s);
  gr.addColorStop(0, '#bb8e57'); gr.addColorStop(0.75, '#9a6c3c'); gr.addColorStop(1, '#6e4825');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill();
  g.save(); g.beginPath(); g.arc(x, y, s, 0, TAU); g.clip();
  for (let i = 0; i < 40; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * s, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d, cr = s * (0.1 + r() * 0.25);
    const cg = g.createRadialGradient(px, py, 0, px, py, cr);
    cg.addColorStop(0, r() < 0.5 ? 'rgba(220,180,120,0.22)' : 'rgba(90,55,25,0.22)'); cg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = cg; g.fillRect(px - cr, py - cr, cr * 2, cr * 2);
  }
  for (let i = 0; i < 6; i++) {
    const px = x + (r() - 0.5) * s * 1.2, py = y + (r() - 0.5) * s * 1.2;
    g.save(); g.translate(px, py); g.rotate(r() * TAU); g.fillStyle = 'rgba(28,45,20,0.85)';
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(s * 0.15, -s * 0.1, s * 0.25, s * 0.05, s * 0.3, -s * 0.02); g.bezierCurveTo(s * 0.2, s * 0.12, s * 0.08, s * 0.06, 0, 0); g.fill(); g.restore();
  }
  for (let i = 0; i < 6; i++) {
    const px = x + (r() - 0.5) * s * 1.1, py = y + (r() - 0.5) * s * 1.1, k = s * 0.17;
    g.save(); g.translate(px, py); g.rotate(r() * 0.6);
    g.fillStyle = 'rgba(80,50,25,0.35)'; rr(g, -k / 2 + k * 0.08, -k / 2 + k * 0.1, k, k, k * 0.15); g.fill();
    const tg = g.createLinearGradient(-k / 2, -k / 2, k / 2, k / 2); tg.addColorStop(0, '#fbf3df'); tg.addColorStop(1, '#d9c9a6');
    g.fillStyle = tg; rr(g, -k / 2, -k / 2, k, k, k * 0.15); g.fill(); g.restore();
  }
  for (let i = 0; i < 14; i++) {
    const px = x + (r() - 0.5) * s * 1.3, py = y + (r() - 0.5) * s * 1.3;
    if (Math.hypot(px - x, py - y) > s * 0.9) continue;
    const k = s * (0.04 + r() * 0.025);
    g.strokeStyle = 'rgba(90,140,60,0.95)'; g.lineWidth = k * 0.45; g.beginPath(); g.arc(px, py, k, 0, TAU); g.stroke();
    g.fillStyle = 'rgba(200,220,150,0.6)'; g.beginPath(); g.arc(px, py, k * 0.6, 0, TAU); g.fill();
  }
  const hx = x - s * 0.35, hy = y - s * 0.4, hg = g.createRadialGradient(hx, hy, 0, hx, hy, s * 0.35);
  hg.addColorStop(0, 'rgba(255,250,235,0.35)'); hg.addColorStop(1, 'rgba(255,250,235,0)'); g.fillStyle = hg; g.fillRect(hx - s * 0.4, hy - s * 0.4, s * 0.8, s * 0.8);
  g.restore();
}
function salmon(g, x, y, w, h, r) {
  shadowed(g, w, () => { g.fillStyle = '#ebe8e1'; rr(g, x - w / 2, y - h / 2, w, h, h * 0.2); g.fill(); });
  let gr = g.createLinearGradient(x - w / 2, y - h / 2, x + w / 2, y + h / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.4)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = gr; rr(g, x - w / 2, y - h / 2, w, h, h * 0.2); g.fill();
  const L = w * 0.6, T = h * 0.6;
  g.save(); g.translate(x - w * 0.06, y); g.rotate(-0.1);
  const shape = () => { g.beginPath(); g.moveTo(-L / 2, -T * 0.25); g.bezierCurveTo(-L * 0.3, -T * 0.62, L * 0.25, -T * 0.6, L / 2, -T * 0.32); g.bezierCurveTo(L * 0.56, 0, L * 0.45, T * 0.35, L * 0.25, T * 0.45); g.bezierCurveTo(0, T * 0.55, -L * 0.35, T * 0.5, -L * 0.52, T * 0.2); g.closePath(); };
  g.save(); g.shadowColor = 'rgba(60,20,5,0.45)'; g.shadowBlur = T * 0.15; g.shadowOffsetX = T * 0.05; g.shadowOffsetY = T * 0.08; g.fillStyle = '#d9774e'; shape(); g.fill(); g.restore();
  g.save(); shape(); g.clip();
  gr = g.createLinearGradient(0, -T * 0.6, 0, T * 0.5); gr.addColorStop(0, '#f0a070'); gr.addColorStop(0.5, '#e0825a'); gr.addColorStop(1, '#b85a3a');
  g.fillStyle = gr; g.fillRect(-L, -T, L * 2, T * 2);
  for (let i = 0; i < 160; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,200,160,0.12)' : 'rgba(150,60,30,0.10)'; g.beginPath(); g.ellipse((r() - 0.5) * L, (r() - 0.5) * T, T * (0.02 + r() * 0.05), T * 0.012, 1.2, 0, TAU); g.fill(); }
  for (let i = -3; i <= 3; i++) {
    const ox = i * L * 0.13; g.strokeStyle = `rgba(255,228,205,${0.12 + r() * 0.14})`; g.lineWidth = T * (0.01 + r() * 0.012);
    g.beginPath(); g.moveTo(ox - L * 0.03, -T * 0.6); g.bezierCurveTo(ox + L * 0.07, -T * 0.25, ox + L * 0.06, T * 0.05, ox - L * 0.01, T * 0.18); g.quadraticCurveTo(ox - L * 0.05, T * 0.35, ox - L * 0.02, T * 0.6); g.stroke();
  }
  g.lineWidth = T * 0.16; g.strokeStyle = 'rgba(120,45,15,0.35)'; shape(); g.stroke();
  for (let i = 0; i < 30; i++) { const px = (r() - 0.5) * L, py = (r() - 0.5) * T, cr = T * (0.05 + r() * 0.12); const cg = g.createRadialGradient(px, py, 0, px, py, cr); cg.addColorStop(0, `rgba(90,35,10,${0.2 + r() * 0.3})`); cg.addColorStop(1, 'rgba(90,35,10,0)'); g.fillStyle = cg; g.fillRect(px - cr, py - cr, cr * 2, cr * 2); }
  g.fillStyle = '#5b5653'; g.beginPath(); g.moveTo(-L, -T); g.lineTo(L, -T); g.lineTo(L, -T * 0.42); g.bezierCurveTo(L * 0.2, -T * 0.52, -L * 0.3, -T * 0.52, -L, -T * 0.22); g.closePath(); g.fill();
  const hg = g.createRadialGradient(-L * 0.15, -T * 0.15, 0, -L * 0.15, -T * 0.15, L * 0.3); hg.addColorStop(0, 'rgba(255,240,220,0.35)'); hg.addColorStop(1, 'rgba(255,240,220,0)'); g.fillStyle = hg; g.fillRect(-L, -T, L * 2, T * 2);
  g.restore(); g.restore();
  // 大根おろし
  const dx = x + w * 0.33, dy = y + h * 0.04;
  const og = g.createRadialGradient(dx - h * 0.04, dy - h * 0.04, 0, dx, dy, h * 0.17); og.addColorStop(0, '#fbfaf6'); og.addColorStop(1, '#cbc6bb');
  g.fillStyle = og; g.beginPath(); g.ellipse(dx, dy, h * 0.17, h * 0.15, 0, 0, TAU); g.fill();
  for (let i = 0; i < 50; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '160,155,140'},0.5)`; g.fillRect(dx + (r() - 0.5) * h * 0.25, dy + (r() - 0.5) * h * 0.2, h * 0.012, h * 0.012); }
}
function tamagoyaki(g, x, y, R, r) {
  plate(g, x, y, R, R * 0.92, '#f1ede6');
  g.strokeStyle = 'rgba(40,70,120,0.5)'; g.lineWidth = R * 0.03; g.beginPath(); g.ellipse(x, y, R * 0.86, R * 0.79, 0, 0, TAU); g.stroke();
  for (let k = 0; k < 2; k++) {
    const cx = x + (k ? R * 0.26 : -R * 0.26), cy = y + (k ? R * 0.06 : -R * 0.04), w = R * 0.44, h = R * 0.72;
    g.save(); g.translate(cx, cy); g.rotate(k ? 0.12 : -0.08);
    shadowed(g, R * 2, () => { g.fillStyle = '#e8b93b'; rr(g, -w / 2, -h / 2, w, h, w * 0.3); g.fill(); }, { blur: 0.08, a: 0.35 });
    g.save(); rr(g, -w / 2, -h / 2, w, h, w * 0.3); g.clip();
    let gr = g.createLinearGradient(-w / 2, 0, w / 2, 0); gr.addColorStop(0, '#f6d465'); gr.addColorStop(0.6, '#efc24a'); gr.addColorStop(1, '#c99526'); g.fillStyle = gr; g.fillRect(-w, -h, w * 2, h * 2);
    // 断面の巻き（上面が切り口）
    g.strokeStyle = 'rgba(190,140,40,0.55)'; g.lineWidth = w * 0.035;
    for (let s = 0; s < 4; s++) { g.beginPath(); g.ellipse(-w * 0.05 + s * w * 0.03, -h * 0.05, w * (0.4 - s * 0.09), h * (0.42 - s * 0.09), 0, 0.3, TAU - 0.4); g.stroke(); }
    for (let i = 0; i < 22; i++) { const px = (r() - 0.5) * w, py = (r() - 0.5) * h, cr = w * (0.04 + r() * 0.1); const cg = g.createRadialGradient(px, py, 0, px, py, cr); cg.addColorStop(0, `rgba(150,90,20,${0.15 + r() * 0.2})`); cg.addColorStop(1, 'rgba(150,90,20,0)'); g.fillStyle = cg; g.fillRect(px - cr, py - cr, cr * 2, cr * 2); }
    gr = g.createRadialGradient(-w * 0.2, -h * 0.25, 0, -w * 0.2, -h * 0.25, w * 0.5); gr.addColorStop(0, 'rgba(255,250,220,0.45)'); gr.addColorStop(1, 'rgba(255,250,220,0)'); g.fillStyle = gr; g.fillRect(-w, -h, w * 2, h * 2);
    g.restore(); g.restore();
  }
}
function ohitashi(g, x, y, R, r) {
  bowl(g, x, y, R, { outer: '#3c4a5c', inner: '#cfd3d6', rim: 0.84 });
  const s = R * 0.62;
  // 束ねたほうれん草（縦の葉と茎）
  for (let i = 0; i < 46; i++) {
    const px = x + (r() - 0.5) * s * 1.1, py = y + (r() - 0.5) * s * 0.9, len = s * (0.5 + r() * 0.5), a = -Math.PI / 2 + (r() - 0.5) * 0.5;
    const hue = 100 + r() * 25, lig = 16 + r() * 16;
    g.strokeStyle = `hsla(${hue},55%,${lig}%,0.95)`; g.lineWidth = s * (0.06 + r() * 0.08); g.lineCap = 'round';
    g.beginPath(); g.moveTo(px, py + len / 2); g.quadraticCurveTo(px + (r() - 0.5) * s * 0.2, py, px + Math.cos(a) * len * 0.5, py + Math.sin(a) * len * 0.5); g.stroke();
  }
  for (let i = 0; i < 10; i++) { g.strokeStyle = `rgba(${150 + r() * 40},${190 + r() * 30},110,0.6)`; g.lineWidth = s * 0.02; const px = x + (r() - 0.5) * s, py = y + (r() - 0.5) * s * 0.8; g.beginPath(); g.moveTo(px, py - s * 0.3); g.lineTo(px + (r() - 0.5) * s * 0.1, py + s * 0.3); g.stroke(); }
  g.lineCap = 'butt';
  // かつお節
  for (let i = 0; i < 26; i++) {
    const px = x + (r() - 0.5) * s * 0.8, py = y - s * 0.1 + (r() - 0.5) * s * 0.5, k = s * (0.06 + r() * 0.08);
    g.save(); g.translate(px, py); g.rotate(r() * TAU);
    g.fillStyle = `rgba(${200 + r() * 30},${140 + r() * 40},${110 + r() * 30},0.9)`; blob(g, [{ x: -k, y: 0 }, { x: 0, y: -k * 0.6 }, { x: k, y: -k * 0.1 }, { x: k * 0.4, y: k * 0.5 }, { x: -k * 0.5, y: k * 0.4 }]); g.fill();
    g.restore();
  }
}
function karaage(g, cx, cy, s, r) {
  // ごつごつした揚げ衣のかたまり。s は 1 個の半径
  const n = 18, pts = [];
  for (let i = 0; i < n; i++) { const a = i / n * TAU, d = s * (0.78 + 0.22 * Math.sin(a * 3 + r() * 6) * 0.6 + r() * 0.18); pts.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d * 0.86 }); }
  g.save(); g.shadowColor = 'rgba(40,18,4,0.55)'; g.shadowBlur = s * 0.35; g.shadowOffsetX = s * 0.1; g.shadowOffsetY = s * 0.16;
  g.fillStyle = '#8a4b19'; blob(g, pts); g.fill(); g.restore();
  g.save(); blob(g, pts); g.clip();
  let gr = g.createRadialGradient(cx - s * 0.3, cy - s * 0.35, s * 0.1, cx, cy, s * 1.1);
  gr.addColorStop(0, '#e0a24c'); gr.addColorStop(0.55, '#b86d27'); gr.addColorStop(1, '#6a3510');
  g.fillStyle = gr; g.fillRect(cx - s * 1.2, cy - s * 1.2, s * 2.4, s * 2.4);
  // 衣の凹凸（明るい粒と影の粒）
  for (let i = 0; i < 140; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * s, px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d * 0.86, k = s * (0.05 + r() * 0.12);
    const lit = ((cx - px) + (cy - py)) / s;
    g.fillStyle = r() < 0.5 ? `rgba(245,${185 + r() * 30},${100 + r() * 30},${0.18 + clamp(lit, 0, 1) * 0.3})` : `rgba(70,30,8,${0.16 + r() * 0.2})`;
    g.beginPath(); g.ellipse(px, py, k, k * (0.5 + r() * 0.4), r() * TAU, 0, TAU); g.fill();
  }
  for (let i = 0; i < 9; i++) { const px = cx + (r() - 0.6) * s * 1.1, py = cy + (r() - 0.6) * s; g.fillStyle = 'rgba(255,240,210,0.5)'; g.beginPath(); g.ellipse(px, py, s * 0.06, s * 0.03, r() * TAU, 0, TAU); g.fill(); }
  gr = g.createRadialGradient(cx + s * 0.3, cy + s * 0.35, s * 0.2, cx, cy, s * 1.05);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(40,15,3,0.45)'); g.fillStyle = gr; g.fillRect(cx - s * 1.2, cy - s * 1.2, s * 2.4, s * 2.4);
  g.restore();
}
function cabbage(g, x, y, R, r) {
  // 千切りキャベツの山（細い淡い緑の線を重ねる）
  let gr = g.createRadialGradient(x - R * 0.2, y - R * 0.2, 0, x, y, R);
  gr.addColorStop(0, 'rgba(235,245,205,0.95)'); gr.addColorStop(1, 'rgba(160,185,120,0.0)');
  g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, R, R * 0.9, 0, 0, TAU); g.fill();
  g.lineCap = 'round';
  for (let i = 0; i < 520; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * R * 0.95, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * 0.9;
    const ang = r() * Math.PI, len = R * (0.12 + r() * 0.2), lit = 1 - d / R;
    const gch = 200 + r() * 40, rch = 170 + r() * 50 * lit;
    g.strokeStyle = `rgba(${rch},${gch},${120 + r() * 50},${0.55 + lit * 0.4})`; g.lineWidth = R * (0.012 + r() * 0.012);
    g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + Math.cos(ang + 0.4) * len * 0.5, py + Math.sin(ang + 0.4) * len * 0.5, px + Math.cos(ang) * len, py + Math.sin(ang) * len); g.stroke();
  }
  g.lineCap = 'butt';
  // ミニトマトとパセリ
  const tx = x + R * 0.55, ty = y + R * 0.55, ts = R * 0.18;
  shadowed(g, ts * 4, () => { const tg = g.createRadialGradient(tx - ts * 0.3, ty - ts * 0.3, ts * 0.1, tx, ty, ts); tg.addColorStop(0, '#ff6b4f'); tg.addColorStop(0.7, '#d8261b'); tg.addColorStop(1, '#8e1009'); g.fillStyle = tg; g.beginPath(); g.arc(tx, ty, ts, 0, TAU); g.fill(); }, { blur: 0.1, a: 0.4 });
  g.fillStyle = 'rgba(255,255,255,0.65)'; g.beginPath(); g.ellipse(tx - ts * 0.35, ty - ts * 0.4, ts * 0.22, ts * 0.12, -0.6, 0, TAU); g.fill();
  g.strokeStyle = '#3d6b25'; g.lineWidth = ts * 0.12; for (let k = 0; k < 5; k++) { const a = k / 5 * TAU; g.beginPath(); g.moveTo(tx, ty); g.lineTo(tx + Math.cos(a) * ts * 0.35, ty + Math.sin(a) * ts * 0.35); g.stroke(); }
}
function hijiki(g, x, y, R, r) {
  bowl(g, x, y, R, { outer: '#6d4c35', inner: '#c8b49a', rim: 0.84 });
  const s = R * 0.66;
  g.save(); g.beginPath(); g.arc(x, y, s, 0, TAU); g.clip();
  g.fillStyle = '#2a211b'; g.beginPath(); g.arc(x, y, s * 0.92, 0, TAU); g.fill();
  g.lineCap = 'round';
  for (let i = 0; i < 260; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * s * 0.9, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d, ang = r() * TAU, len = s * (0.08 + r() * 0.16);
    g.strokeStyle = r() < 0.85 ? `rgba(${18 + r() * 20},${14 + r() * 14},${10 + r() * 10},0.95)` : 'rgba(120,100,80,0.6)'; g.lineWidth = s * (0.025 + r() * 0.02);
    g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); g.stroke();
  }
  for (let i = 0; i < 16; i++) { const px = x + (r() - 0.5) * s * 1.4, py = y + (r() - 0.5) * s * 1.4, ang = r() * TAU, len = s * (0.12 + r() * 0.1); g.strokeStyle = `rgba(${225 + r() * 20},${110 + r() * 30},40,0.95)`; g.lineWidth = s * 0.05; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); g.stroke(); }
  for (let i = 0; i < 9; i++) { const px = x + (r() - 0.5) * s * 1.3, py = y + (r() - 0.5) * s * 1.3, k = s * 0.09; const bg = g.createRadialGradient(px - k * 0.3, py - k * 0.3, 0, px, py, k); bg.addColorStop(0, '#f2deb0'); bg.addColorStop(1, '#b8945c'); g.fillStyle = bg; g.beginPath(); g.ellipse(px, py, k, k * 0.8, r() * 3, 0, TAU); g.fill(); }
  // 煮汁のつや
  const hg = g.createRadialGradient(x - s * 0.3, y - s * 0.35, 0, x - s * 0.3, y - s * 0.35, s * 0.5); hg.addColorStop(0, 'rgba(255,240,220,0.28)'); hg.addColorStop(1, 'rgba(255,240,220,0)'); g.fillStyle = hg; g.fillRect(x - s, y - s, s * 2, s * 2);
  g.lineCap = 'butt'; g.restore();
}
function chopsticks(g, W, H, y, x0 = 0.18, x1 = 0.88) {
  g.fillStyle = '#8a8f94'; rr(g, 0.73 * W, y * H - 0.006 * H, 0.06 * W, 0.022 * H, 0.008 * W); g.fill();
  for (const dy of [0, 0.013]) {
    g.save(); g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 0.012 * W; g.shadowOffsetX = 0.006 * W; g.shadowOffsetY = 0.008 * W;
    const yy = (y + dy) * H, gr = g.createLinearGradient(0, yy - 0.004 * H, 0, yy + 0.004 * H);
    gr.addColorStop(0, '#7a4f32'); gr.addColorStop(0.5, '#4a2c1a'); gr.addColorStop(1, '#2a180e'); g.fillStyle = gr;
    g.beginPath(); g.moveTo(x0 * W, yy - 0.002 * H); g.lineTo(x1 * W, yy - 0.0045 * H); g.lineTo(x1 * W, yy + 0.0045 * H); g.lineTo(x0 * W, yy + 0.002 * H); g.closePath(); g.fill(); g.restore();
  }
}

// ---------------------------------------------------------------- 場面
// 料理の位置（0..1）と判定の枠は src/blocks/ext/p09/food.js の SCENES と同じ物を使う（描く位置＝正解の枠）
export const MEAL_SCENES = {
  asa: { ...SCENES.asa, tray: 'lacquer' },
  karaage: { ...SCENES.karaage, tray: 'canteen' },
};

function buildScene(name, W, H, dpr) {
  const sc = MEAL_SCENES[name] || MEAL_SCENES.asa;
  const r = rng(name === 'karaage' ? 909 : 5150);
  const out = mkCanvas(W * dpr, H * dpr), g = out.getContext('2d');
  g.scale(dpr, dpr);
  drawTable(g, W, H, r);
  drawTray(g, W, H, r, sc.tray);
  const C = (b) => ({ x: (b[0] + b[2] / 2) * W, y: (b[1] + b[3] / 2) * H, w: b[2] * W, h: b[3] * H });
  for (const d of sc.dishes) {
    const c = C(d.box), R = Math.min(c.w, c.h) / 2;
    if (d.food === 'rice') rice(g, c.x, c.y, R * 0.98, r);
    else if (d.food === 'miso') miso(g, c.x, c.y, R * 0.98, r);
    else if (d.food === 'salmon') salmon(g, c.x, c.y, c.w * 0.98, c.h * 0.98, r);
    else if (d.food === 'tamagoyaki') tamagoyaki(g, c.x, c.y, R, r);
    else if (d.food === 'ohitashi') ohitashi(g, c.x, c.y, R * 0.98, r);
    else if (d.food === 'hijiki') hijiki(g, c.x, c.y, R * 0.98, r);
  }
  if (name === 'karaage') {
    // 大皿に千切りキャベツと唐揚げ 4 個
    const px = 0.53 * W, py = 0.405 * H;
    plate(g, px, py, 0.38 * W, 0.105 * H, '#f2efe9');
    const cb = C(sc.dishes[1].box); cabbage(g, cb.x, cb.y, Math.min(cb.w, cb.h) * 0.5, r);
    const kb = C(sc.dishes[2].box), s = kb.h * 0.27;
    for (const [dx, dy] of [[-0.55, -0.3], [0.35, -0.4], [-0.25, 0.45], [0.62, 0.32]]) karaage(g, kb.x + dx * s * 1.6, kb.y + dy * s * 1.3, s, r);
    // レモン
    const lx = kb.x + kb.w * 0.36, ly = kb.y - kb.h * 0.36;
    g.save(); g.translate(lx, ly); g.rotate(0.5);
    shadowed(g, s * 3, () => { g.fillStyle = '#f5d33a'; g.beginPath(); g.ellipse(0, 0, s * 0.62, s * 0.3, 0, Math.PI, TAU); g.closePath(); g.fill(); }, { blur: 0.08, a: 0.3 });
    g.fillStyle = '#fbeea0'; g.beginPath(); g.ellipse(0, -s * 0.02, s * 0.5, s * 0.22, 0, Math.PI, TAU); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(240,210,90,0.9)'; g.lineWidth = s * 0.03; for (let k = 1; k < 6; k++) { const a = Math.PI + k / 6 * Math.PI; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * s * 0.48, Math.sin(a) * s * 0.21); g.stroke(); }
    g.restore();
  }
  chopsticks(g, W, H, 0.785);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = 'rgba(255,196,140,0.05)'; g.fillRect(0, 0, out.width, out.height);
  // 周辺減光（レンズ）
  const vg = g.createRadialGradient(out.width / 2, out.height * 0.48, out.width * 0.3, out.width / 2, out.height * 0.48, out.height * 0.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.42)'); g.fillStyle = vg; g.fillRect(0, 0, out.width, out.height);
  photoFinish(g, out.width, out.height, name === 'karaage' ? 31 : 17);
  return out;
}

/** 写真の仕上げ: 撮像素子の粒状感（明るさのむら）と、わずかな色の偏り。描いた絵の平らさを消す */
function photoFinish(g, w, h, seed) {
  const r = rng(seed * 101 + 7);
  const N = 160, tile = mkCanvas(N, N), tc = tile.getContext('2d');
  const img = tc.createImageData(N, N);
  for (let i = 0; i < img.data.length; i += 4) { const v = 128 + (r() + r() + r() - 1.5) * 70; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  tc.putImageData(img, 0, 0);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.16;
  g.fillStyle = g.createPattern(tile, 'repeat'); g.fillRect(0, 0, w, h);
  // 低い周波数のむら（照明の濃淡）
  g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.22;
  for (let k = 0; k < 5; k++) { const x = r() * w, y = r() * h, rad = (0.3 + r() * 0.4) * w; const gr = g.createRadialGradient(x, y, 0, x, y, rad); const lit = r() < 0.5; gr.addColorStop(0, lit ? 'rgba(255,240,220,0.9)' : 'rgba(20,10,0,0.9)'); gr.addColorStop(1, 'rgba(128,128,128,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
  g.restore();
}

const cache = new Map();
function cached(key, make) {
  if (cache.has(key)) return cache.get(key);
  const v = make(); cache.set(key, v);
  while (cache.size > 10) cache.delete(cache.keys().next().value);
  return v;
}
export function mealSceneImage(scene, W = 402, H = 874, dpr = 1) { return cached(`${scene}|${W}|${H}|${dpr.toFixed(2)}`, () => buildScene(scene, W, H, dpr)); }

/** カメラ映像。frozen: 撮った後の静止画（揺れなし） */
export function drawMealScene(ctx, { width, height, scene = 'asa', t = 0, frozen = false, dim = 0 } = {}) {
  const W = width, H = height, dpr = getDpr(ctx);
  const img = mealSceneImage(scene, W, H, Math.min(dpr, 2));
  ctx.save();
  if (!frozen) {
    const sx = 0.8 * Math.sin(t * 1.3) + 0.4 * Math.sin(t * 3.1), sy = 0.8 * Math.cos(t * 1.1) + 0.4 * Math.sin(t * 2.3 + 1);
    ctx.translate(W / 2 + sx, H / 2 + sy); ctx.scale(1.012, 1.012); ctx.translate(-W / 2, -H / 2);
  }
  ctx.drawImage(img, 0, 0, W, H);
  // みそ汁の湯気（撮る前だけ）
  if (!frozen) {
    const m = (MEAL_SCENES[scene] || MEAL_SCENES.asa).dishes.find((d) => d.food === 'miso');
    if (m) {
      const mx = (m.box[0] + m.box[2] / 2) * W, my = (m.box[1] + m.box[3] / 2) * H;
      for (let i = 0; i < 3; i++) {
        const ph = t * 0.6 + i * 2.1, px = mx + Math.sin(ph) * 0.05 * W, py = my + Math.cos(ph * 0.8) * 0.04 * W, rad = 0.09 * W * (1 + 0.2 * Math.sin(ph * 1.7));
        const sg = ctx.createRadialGradient(px, py, 0, px, py, rad); sg.addColorStop(0, 'rgba(255,255,255,0.08)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg; ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
      }
    }
  }
  ctx.restore();
  if (dim > 0) { ctx.fillStyle = `rgba(0,0,0,${dim})`; ctx.fillRect(0, 0, W, H); }
}

/** 一覧のサムネイル。box があればその皿を、無ければ食卓の中央を切り出す。canvas は呼び出し側の大きさ（px） */
export function drawMealThumb(canvas, scene, box = null) {
  const g = canvas.getContext('2d');
  const W = 402, H = 874;
  const img = mealSceneImage(scene, W, H, 1.5);
  const b = box || [0.07, 0.16, 0.86, 0.62];
  const k = img.width / W;
  // 正方形に切る（短い辺に合わせ、中心をそろえる）
  const bw = b[2] * W, bh = b[3] * H, side = Math.max(bw, bh) * (box ? 1.06 : 1);
  const cx = (b[0] + b[2] / 2) * W, cy = (b[1] + b[3] / 2) * H;
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, (cx - side / 2) * k, (cy - side / 2) * k, side * k, side * k, 0, 0, canvas.width, canvas.height);
}

// ---------------------------------------------------------------- 市販品の包装（バーコード）
function packageImage(W, H, dpr, product) {
  const r = rng(77);
  const out = mkCanvas(W * dpr, H * dpr), g = out.getContext('2d');
  g.scale(dpr, dpr);
  // 包装に近づいて撮るので、奥の卓はぼける（被写界深度）。少し暗く、色も寄せる
  const bg = mkCanvas(W * dpr, H * dpr), bgc = bg.getContext('2d');
  bgc.scale(dpr, dpr); drawTable(bgc, W, H, r);
  g.save(); g.filter = `blur(${(5 * dpr).toFixed(1)}px) brightness(0.86)`; g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(bg, -12 * dpr, -12 * dpr, out.width + 24 * dpr, out.height + 24 * dpr); g.restore();
  // 手に持った細長い包装（裏面）。少し傾ける
  const pw = 0.74 * W, ph = 0.34 * H;
  g.save(); g.translate(W * 0.5, H * 0.47); g.rotate(-0.06);
  shadowed(g, W, () => { g.fillStyle = '#ece6da'; rr(g, -pw / 2, -ph / 2, pw, ph, 0.02 * W); g.fill(); }, { blur: 0.06, a: 0.5 });
  g.save(); rr(g, -pw / 2, -ph / 2, pw, ph, 0.02 * W); g.clip();
  let gr = g.createLinearGradient(-pw / 2, 0, pw / 2, 0);
  gr.addColorStop(0, '#d9d1c2'); gr.addColorStop(0.1, '#f4efe6'); gr.addColorStop(0.9, '#f1ebe0'); gr.addColorStop(1, '#cfc6b6');
  g.fillStyle = gr; g.fillRect(-pw / 2, -ph / 2, pw, ph);
  // 帯（商品の色）
  g.fillStyle = product?.band || '#5b3a29'; g.fillRect(-pw / 2, -ph / 2, pw, ph * 0.16);
  g.fillStyle = 'rgba(255,255,255,0.92)'; g.font = `600 ${0.042 * W}px "Noto Sans JP", sans-serif`; g.textBaseline = 'middle';
  g.fillText(product?.short || '見本 たんぱく質バー', -pw / 2 + 0.04 * W, -ph / 2 + ph * 0.08);
  // 栄養成分表示の枠
  const tx = -pw / 2 + 0.04 * W, ty = -ph / 2 + ph * 0.24, tw = pw * 0.48, th = ph * 0.66;
  g.strokeStyle = '#2b2b2b'; g.lineWidth = 1.2; g.strokeRect(tx, ty, tw, th);
  g.fillStyle = '#222'; g.font = `600 ${0.026 * W}px "Noto Sans JP", sans-serif`; g.fillText(`栄養成分表示（${product?.serving || '1本'}当たり）`, tx + 6, ty + th * 0.1);
  g.font = `400 ${0.024 * W}px "Noto Sans JP", sans-serif`;
  const rows = [['熱量', `${product?.kcal ?? 190}kcal`], ['たんぱく質', `${product?.p ?? 15}g`], ['脂質', `${product?.f ?? 8.5}g`], ['炭水化物', `${product?.c ?? 14}g`], ['食塩相当量', `${product?.salt ?? 0.3}g`]];
  rows.forEach(([k, v], i) => { const yy = ty + th * (0.27 + i * 0.15); g.fillText(k, tx + 6, yy); g.textAlign = 'right'; g.fillText(v, tx + tw - 6, yy); g.textAlign = 'left'; g.strokeStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.moveTo(tx + 4, yy + th * 0.07); g.lineTo(tx + tw - 4, yy + th * 0.07); g.stroke(); });
  // バーコード（店内用の範囲の番号。実在の商品と重ならない）
  const bx = pw * 0.06, by = -ph / 2 + ph * 0.3, bwid = pw * 0.38, bh = ph * 0.46;
  g.fillStyle = '#fff'; g.fillRect(bx - 6, by - 6, bwid + 12, bh + 26);
  const code = String(product?.barcode || '2012345000014');
  let xx = bx; const unit = bwid / 95;
  const bits = eanBits(code);
  for (let i = 0; i < bits.length; i++) { if (bits[i] === '1') { g.fillStyle = '#111'; g.fillRect(xx, by, unit + 0.15, bh); } xx += unit; }
  g.fillStyle = '#111'; g.font = `500 ${0.026 * W}px ui-monospace, Menlo, monospace`; g.textAlign = 'center'; g.fillText(code, bx + bwid / 2, by + bh + 12); g.textAlign = 'left';
  // 包装のしわとつや
  for (let i = 0; i < 6; i++) { const x0 = -pw / 2 + r() * pw; gr = g.createLinearGradient(x0 - 20, 0, x0 + 20, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${0.1 + r() * 0.15})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x0 - 20, -ph / 2, 40, ph); }
  g.restore(); g.restore();
  g.setTransform(1, 0, 0, 1, 0, 0);
  const vg = g.createRadialGradient(out.width / 2, out.height * 0.48, out.width * 0.3, out.width / 2, out.height * 0.48, out.height * 0.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)'); g.fillStyle = vg; g.fillRect(0, 0, out.width, out.height);
  photoFinish(g, out.width, out.height, 77);
  return out;
}
/** バーコードの枠（読み取り中の箱）: 包装の上のバーコードの位置（0..1） */
export const PACKAGE_CODE_BOX = [0.50, 0.385, 0.32, 0.17];

export function drawPackageScene(ctx, { width, height, t = 0, product = null } = {}) {
  const W = width, H = height, dpr = getDpr(ctx);
  const img = cached(`pkg|${W}|${H}|${Math.min(dpr, 2).toFixed(2)}|${product?.barcode || ''}`, () => packageImage(W, H, Math.min(dpr, 2), product));
  const sx = 1.2 * Math.sin(t * 1.4) + 0.5 * Math.sin(t * 3.3), sy = 1.0 * Math.cos(t * 1.2);
  ctx.save(); ctx.translate(W / 2 + sx, H / 2 + sy); ctx.scale(1.015, 1.015); ctx.translate(-W / 2, -H / 2);
  ctx.drawImage(img, 0, 0, W, H); ctx.restore();
}

// EAN-13 の縞（95 モジュール）
function eanBits(code) {
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
  const R = L.map((s) => s.replace(/./g, (c) => (c === '0' ? '1' : '0')));
  const P = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const d = code.padEnd(13, '0').slice(0, 13).split('').map(Number);
  let s = '101';
  const par = P[d[0]];
  for (let i = 1; i <= 6; i++) s += (par[i - 1] === 'L' ? L : G)[d[i]];
  s += '01010';
  for (let i = 7; i <= 12; i++) s += R[d[i]];
  return s + '101';
}
