// カメラ映像の代わりに描く「写実寄りの絵」。依存なし・外部画像なし。
// drawPoseScene / drawRoomOnly / drawFoodScene を公開する。
// 座標: 人物の kp は 0..1（x 右・y 下）。ctx は呼び出し側で devicePixelRatio を scale 済み、width/height は CSS px。

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- 小道具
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
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const add = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const norm = (v) => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const mix = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });

function mkCanvas(w, h) {
  w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
function getDpr(ctx) {
  try { const m = ctx.getTransform(); return Math.max(0.25, Math.hypot(m.a, m.b)); } catch { return 1; }
}

// 閉じた滑らかな曲線（Catmull-Rom → ベジェ）
function smoothClosed(ctx, pts, k = 1) {
  const n = pts.length;
  if (n < 3) return;
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    ctx.bezierCurveTo(
      p1.x + (p2.x - p0.x) / 6 * k, p1.y + (p2.y - p0.y) / 6 * k,
      p2.x - (p3.x - p1.x) / 6 * k, p2.y - (p3.y - p1.y) / 6 * k,
      p2.x, p2.y);
  }
  ctx.closePath();
}
function smoothOpen(ctx, pts, k = 1) {
  const n = pts.length;
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    ctx.bezierCurveTo(
      p1.x + (p2.x - p0.x) / 6 * k, p1.y + (p2.y - p0.y) / 6 * k,
      p2.x - (p3.x - p1.x) / 6 * k, p2.y - (p3.y - p1.y) / 6 * k,
      p2.x, p2.y);
  }
}
function fillSmooth(ctx, pts, style) { ctx.beginPath(); smoothClosed(ctx, pts); ctx.fillStyle = style; ctx.fill(); }

// 骨 A→B に沿った肉付けの輪郭点。prof: [u, 前側の半幅, 後側の半幅]（身長 S に対する比）。
// 後側（背中・ふくらはぎ・太もも裏）は向き f から決める。
function limbPts(A, B, prof, f, S, capA = 'round', capB = 'round') {
  const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1;
  const d = { x: dx / len, y: dy / len };
  const n = { x: -f * d.y, y: f * d.x };
  const at = (u) => ({ x: A.x + dx * u, y: A.y + dy * u });
  const ant = [], post = [];
  for (const [u, wa, wp] of prof) {
    const c = at(u);
    ant.push({ x: c.x - n.x * wa * S, y: c.y - n.y * wa * S });
    post.push({ x: c.x + n.x * wp * S, y: c.y + n.y * wp * S });
  }
  const out = ant.slice();
  const cap = (u, wa, wp, dir, steps) => {
    const c0 = at(u);
    const c = { x: c0.x + n.x * (wp - wa) / 2 * S, y: c0.y + n.y * (wp - wa) / 2 * S };
    const r = (wa + wp) / 2 * S;
    const pts = [];
    for (let i = 1; i < steps; i++) {
      const th = Math.PI * i / steps;
      pts.push({ x: c.x + (-n.x * Math.cos(th) + d.x * Math.sin(th)) * r * dir * (dir > 0 ? 1 : 1),
        y: c.y + (-n.y * Math.cos(th) + d.y * Math.sin(th)) * r * dir });
    }
    return pts;
  };
  const last = prof[prof.length - 1], first = prof[0];
  if (capB === 'round') out.push(...cap(last[0], last[1], last[2], 1, 4));
  else if (capB === 'flat') { /* 角はそのまま */ }
  for (let i = post.length - 1; i >= 0; i--) out.push(post[i]);
  if (capA === 'round') {
    // A 側は d を逆にして +n → -n
    const c0 = at(first[0]);
    const c = { x: c0.x + n.x * (first[2] - first[1]) / 2 * S, y: c0.y + n.y * (first[2] - first[1]) / 2 * S };
    const r = (first[1] + first[2]) / 2 * S;
    for (let i = 1; i < 4; i++) {
      const th = Math.PI * i / 4;
      out.push({ x: c.x + (n.x * Math.cos(th) - d.x * Math.sin(th)) * r, y: c.y + (n.y * Math.cos(th) - d.y * Math.sin(th)) * r });
    }
  }
  return { pts: out, d, n, len, ant, post };
}

// 中心線＋幅のリボン（髪の束など）
function ribbonPts(center, widths) {
  const L = [], R = [];
  for (let i = 0; i < center.length; i++) {
    const a = center[Math.max(0, i - 1)], b = center[Math.min(center.length - 1, i + 1)];
    const d = norm(sub(b, a));
    const n = { x: -d.y, y: d.x };
    L.push(add(center[i], n, widths[i])); R.push(add(center[i], n, -widths[i]));
  }
  return L.concat(R.reverse());
}

// ---------------------------------------------------------------- キャッシュ
const cache = new Map();
function cacheGet(key, make) {
  if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
  const v = make();
  cache.set(key, v);
  while (cache.size > 8) cache.delete(cache.keys().next().value);
  return v;
}

// ---------------------------------------------------------------- 部屋
const ROOM = {
  wallY: 0.752,     // 壁と床の境
  vp: { x: 0.5, y: 0.40 },
};

function drawWall(g, W, H, rnd) {
  // 壁の地: 暖かいグレー、上と左（窓の外側）へ落ちる
  let gr = g.createLinearGradient(0, 0, 0, H * ROOM.wallY);
  gr.addColorStop(0, '#24211f'); gr.addColorStop(0.55, '#3a3531'); gr.addColorStop(1, '#433c36');
  g.fillStyle = gr; g.fillRect(0, 0, W, H * ROOM.wallY + 2);
  // ランプの暖かい光だまり（右）
  let rg = g.createRadialGradient(W * 0.86, H * 0.47, 0, W * 0.86, H * 0.47, H * 0.42);
  rg.addColorStop(0, 'rgba(255,196,130,0.42)'); rg.addColorStop(0.35, 'rgba(230,160,100,0.16)'); rg.addColorStop(1, 'rgba(230,160,100,0)');
  g.fillStyle = rg; g.fillRect(0, 0, W, H * ROOM.wallY + 2);
  // 窓の冷たい明かり（左）
  rg = g.createRadialGradient(W * 0.2, H * 0.40, 0, W * 0.2, H * 0.40, H * 0.38);
  rg.addColorStop(0, 'rgba(120,140,180,0.16)'); rg.addColorStop(1, 'rgba(120,140,180,0)');
  g.fillStyle = rg; g.fillRect(0, 0, W, H * ROOM.wallY + 2);
  // 天井の入り隅（上端の暗い帯）
  gr = g.createLinearGradient(0, 0, 0, H * 0.07);
  gr.addColorStop(0, 'rgba(10,9,8,0.75)'); gr.addColorStop(1, 'rgba(10,9,8,0)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H * 0.07);
  // 壁紙のわずかなムラ
  for (let i = 0; i < 40; i++) {
    const x = rnd() * W, y = rnd() * H * ROOM.wallY, r = (0.05 + rnd() * 0.15) * W;
    const q = g.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.025 * rnd();
    q.addColorStop(0, rnd() < 0.5 ? `rgba(255,240,220,${a})` : `rgba(0,0,0,${a * 1.4})`); q.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function drawWindow(g, W, H, rnd) {
  const x0 = -0.04 * W, x1 = 0.40 * W, y0 = 0.135 * H, y1 = 0.585 * H;
  // 外: 夕暮れの空
  let gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, '#1b2438'); gr.addColorStop(0.45, '#33405a'); gr.addColorStop(0.72, '#5f5a68'); gr.addColorStop(0.86, '#7a6566'); gr.addColorStop(1, '#4b4148');
  g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  // 遠くの建物
  g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
  let bx = x0;
  while (bx < x1) {
    const bw = (0.05 + rnd() * 0.09) * W, bh = (0.05 + rnd() * 0.13) * H;
    const top = y1 - bh;
    g.fillStyle = `rgb(${22 + rnd() * 8},${24 + rnd() * 8},${34 + rnd() * 8})`;
    g.fillRect(bx, top, bw + 1, bh);
    for (let wy = top + 0.012 * H; wy < y1 - 0.01 * H; wy += 0.016 * H) {
      for (let wx = bx + 0.012 * W; wx < bx + bw - 0.012 * W; wx += 0.025 * W) {
        if (rnd() < 0.22) { g.fillStyle = `rgba(255,${190 + rnd() * 40},${120 + rnd() * 50},${0.35 + rnd() * 0.4})`; g.fillRect(wx, wy, 0.009 * W, 0.006 * H); }
      }
    }
    bx += bw + rnd() * 0.02 * W;
  }
  g.restore();
  // 窓枠・桟
  g.fillStyle = '#1d1d20';
  const fw = 0.014 * W;
  g.fillRect(x0, y0 - fw, x1 - x0 + fw, fw * 1.4);
  g.fillRect(x1 - fw * 0.4, y0, fw * 1.2, y1 - y0);
  g.fillRect(0.18 * W, y0, fw * 0.9, y1 - y0);
  g.fillRect(x0, 0.365 * H, x1 - x0, fw * 0.7);
  // 窓台
  gr = g.createLinearGradient(0, y1, 0, y1 + 0.02 * H);
  gr.addColorStop(0, '#6a635b'); gr.addColorStop(1, '#3a3530');
  g.fillStyle = gr; g.fillRect(x0, y1, x1 - x0 + 0.02 * W, 0.016 * H);
  // カーテンレール
  g.fillStyle = '#18171a'; g.fillRect(-0.02 * W, 0.098 * H, 0.52 * W, 0.006 * H);
  // レースのカーテン（窓の右寄り半分）
  const cx0 = 0.2 * W, cx1 = 0.47 * W, cy0 = 0.104 * H, cy1 = 0.745 * H;
  for (let x = cx0; x < cx1; x += 0.012 * W) {
    const a = 0.10 + 0.08 * Math.sin((x - cx0) / W * 70) + 0.04 * rnd();
    g.fillStyle = `rgba(205,208,220,${a})`;
    g.fillRect(x, cy0, 0.012 * W + 0.5, cy1 - cy0);
  }
  gr = g.createLinearGradient(0, cy0, 0, cy1);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.fillStyle = gr; g.fillRect(cx0, cy0, cx1 - cx0, cy1 - cy0);
  // 厚手のカーテン（左端）
  const dx0 = -0.03 * W, dx1 = 0.12 * W;
  g.save();
  g.beginPath(); g.moveTo(dx0, cy0); g.lineTo(dx1, cy0); g.quadraticCurveTo(dx1 - 0.02 * W, 0.45 * H, dx1 + 0.015 * W, cy1); g.lineTo(dx0, cy1); g.closePath(); g.clip();
  g.fillStyle = '#3b3532'; g.fillRect(dx0, cy0, dx1 - dx0 + 0.03 * W, cy1 - cy0);
  for (let i = 0; i < 6; i++) {
    const x = dx0 + (i + 0.3) * (dx1 - dx0) / 5.5;
    const q = g.createLinearGradient(x - 0.02 * W, 0, x + 0.02 * W, 0);
    q.addColorStop(0, 'rgba(0,0,0,0.0)'); q.addColorStop(0.45, 'rgba(0,0,0,0.35)'); q.addColorStop(0.7, 'rgba(160,150,140,0.12)'); q.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = q; g.fillRect(x - 0.02 * W, cy0, 0.04 * W, cy1 - cy0);
  }
  g.restore();
}

function drawSideboard(g, W, H, rnd) {
  const x0 = 0.6 * W, x1 = 1.08 * W, top = 0.585 * H, bot = ROOM.wallY * H + 0.004 * H;
  // 天板
  let gr = g.createLinearGradient(0, top, 0, top + 0.012 * H);
  gr.addColorStop(0, '#6a5340'); gr.addColorStop(1, '#3d2f24');
  g.fillStyle = gr; g.fillRect(x0 - 0.01 * W, top - 0.004 * H, x1 - x0 + 0.02 * W, 0.014 * H);
  // 本体
  gr = g.createLinearGradient(0, top, 0, bot);
  gr.addColorStop(0, '#3e3027'); gr.addColorStop(1, '#2a211b');
  g.fillStyle = gr; g.fillRect(x0, top + 0.01 * H, x1 - x0, bot - top - 0.01 * H);
  // 扉の目地と取っ手
  g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = Math.max(1, 0.004 * W);
  for (const x of [0.76, 0.92]) { g.beginPath(); g.moveTo(x * W, top + 0.02 * H); g.lineTo(x * W, bot - 0.01 * H); g.stroke(); }
  g.fillStyle = 'rgba(190,160,120,0.5)';
  for (const x of [0.74, 0.78, 0.9, 0.94]) g.fillRect(x * W, top + 0.07 * H, 0.004 * W, 0.022 * H);
  // 脚の影
  g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x0, bot - 0.006 * H, x1 - x0, 0.006 * H);
  // 天板の上: 本と卓上ランプ
  let bx = 0.63 * W;
  const cols = ['#5b4a3e', '#3f4a55', '#6b5b4b', '#4a3f3a', '#55524a'];
  for (let i = 0; i < 6; i++) {
    const bw = (0.018 + rnd() * 0.014) * W, bh = (0.05 + rnd() * 0.03) * H;
    g.fillStyle = cols[i % cols.length]; g.fillRect(bx, top - bh, bw, bh);
    g.fillStyle = 'rgba(255,230,200,0.08)'; g.fillRect(bx, top - bh, bw * 0.3, bh);
    bx += bw + 0.002 * W;
  }
  // ランプ
  const lx = 0.89 * W;
  g.fillStyle = '#2b2622'; g.fillRect(lx - 0.006 * W, top - 0.07 * H, 0.012 * W, 0.07 * H);
  g.beginPath(); g.ellipse(lx, top - 0.002 * H, 0.04 * W, 0.006 * H, 0, 0, TAU); g.fill();
  const sh0 = top - 0.115 * H, sh1 = top - 0.068 * H;
  gr = g.createLinearGradient(lx - 0.07 * W, 0, lx + 0.07 * W, 0);
  gr.addColorStop(0, '#e8c79a'); gr.addColorStop(0.5, '#ffe2b5'); gr.addColorStop(1, '#c49c6e');
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(lx - 0.05 * W, sh0); g.lineTo(lx + 0.05 * W, sh0); g.lineTo(lx + 0.075 * W, sh1); g.lineTo(lx - 0.075 * W, sh1); g.closePath(); g.fill();
  const glow = g.createRadialGradient(lx, sh1, 0, lx, sh1, 0.3 * H);
  glow.addColorStop(0, 'rgba(255,200,130,0.35)'); glow.addColorStop(1, 'rgba(255,200,130,0)');
  g.fillStyle = glow; g.fillRect(lx - 0.3 * H, sh1 - 0.3 * H, 0.6 * H, 0.6 * H);
  // 額縁
  const fx0 = 0.64 * W, fx1 = 0.84 * W, fy0 = 0.27 * H, fy1 = 0.43 * H;
  g.fillStyle = '#1e1b19'; g.fillRect(fx0, fy0, fx1 - fx0, fy1 - fy0);
  gr = g.createLinearGradient(fx0, fy0, fx1, fy1);
  gr.addColorStop(0, '#5d6a6a'); gr.addColorStop(0.5, '#7b7466'); gr.addColorStop(1, '#4b4b52');
  g.fillStyle = gr; g.fillRect(fx0 + 0.012 * W, fy0 + 0.006 * H, fx1 - fx0 - 0.024 * W, fy1 - fy0 - 0.012 * H);
  g.fillStyle = 'rgba(30,35,40,0.35)';
  g.beginPath(); g.moveTo(fx0 + 0.012 * W, fy1 - 0.03 * H); g.quadraticCurveTo(0.72 * W, 0.37 * H, fx1 - 0.012 * W, fy1 - 0.05 * H); g.lineTo(fx1 - 0.012 * W, fy1 - 0.006 * H); g.lineTo(fx0 + 0.012 * W, fy1 - 0.006 * H); g.fill();
}

function drawPlant(g, W, H, rnd) {
  // 窓際の床に置いた鉢植え（左）
  const px = 0.1 * W, base = 0.785 * H;
  const potW = 0.17 * W, potH = 0.075 * H;
  let gr = g.createLinearGradient(px - potW / 2, 0, px + potW / 2, 0);
  gr.addColorStop(0, '#5f5850'); gr.addColorStop(0.4, '#7b7268'); gr.addColorStop(1, '#3b3631');
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(px - potW / 2, base - potH); g.lineTo(px + potW / 2, base - potH); g.lineTo(px + potW * 0.4, base); g.lineTo(px - potW * 0.4, base); g.closePath(); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px - potW / 2, base - potH, potW, 0.006 * H);
  // 茎と葉（モンステラ風の大きな葉）
  const leaves = 9;
  for (let i = 0; i < leaves; i++) {
    const ang = -Math.PI / 2 + (rnd() - 0.5) * 1.9;
    const len = (0.12 + rnd() * 0.14) * H;
    const sx = px + (rnd() - 0.5) * 0.04 * W, sy = base - potH;
    const ex = sx + Math.cos(ang) * len * 0.75, ey = sy + Math.sin(ang) * len;
    g.strokeStyle = '#2f3a26'; g.lineWidth = 0.005 * W;
    g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(sx + (ex - sx) * 0.2, ey + (sy - ey) * 0.4, ex, ey); g.stroke();
    const lw = (0.045 + rnd() * 0.03) * W, lh = lw * 2.6;
    const la = ang + Math.PI / 2 + (rnd() - 0.5) * 0.8;
    g.save(); g.translate(ex, ey); g.rotate(la);
    const l = 30 + rnd() * 20;
    const lg = g.createLinearGradient(-lw, 0, lw, 0);
    lg.addColorStop(0, `hsl(110, 18%, ${l * 0.45}%)`); lg.addColorStop(0.6, `hsl(105, 20%, ${l * 0.62}%)`); lg.addColorStop(1, `hsl(110, 18%, ${l * 0.4}%)`);
    g.fillStyle = lg;
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(lw * 1.1, -lh * 0.2, lw * 0.7, -lh * 0.75, 0, -lh); g.bezierCurveTo(-lw * 0.7, -lh * 0.75, -lw * 1.1, -lh * 0.2, 0, 0); g.fill();
    g.strokeStyle = 'rgba(20,25,15,0.5)'; g.lineWidth = 0.003 * W;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -lh * 0.95); g.stroke();
    g.restore();
  }
}

function drawFloor(g, W, H, rnd) {
  const yb = ROOM.wallY * H;
  const vx = ROOM.vp.x * W, vy = ROOM.vp.y * H;
  // 床の地
  let gr = g.createLinearGradient(0, yb, 0, H);
  gr.addColorStop(0, '#3c2e24'); gr.addColorStop(0.4, '#4a392b'); gr.addColorStop(1, '#2e241c');
  g.fillStyle = gr; g.fillRect(0, yb, W, H - yb);
  // 板（消失点へ向かう縦の目地＋手前ほど間隔が広い横の目地）
  const k = H - vy, zw = k / (yb - vy);
  const yAt = (z) => vy + k / z;
  const xAt = (xb, y) => vx + (xb - vx) * (y - vy) / (H - vy);
  const boards = [];
  for (let xb = -1.6 * W; xb < 2.6 * W; xb += 0.24 * W) boards.push(xb);
  g.save(); g.beginPath(); g.rect(0, yb, W, H - yb); g.clip();
  for (let i = 0; i < boards.length - 1; i++) {
    const a = boards[i], b = boards[i + 1];
    let z = 1 + rnd() * 1.2;
    while (z < zw) {
      const z2 = Math.min(zw, z + 1.4 + rnd() * 1.6);
      const ya = yAt(z), yb2 = yAt(z2);
      const tone = (rnd() - 0.5) * 0.16;
      g.fillStyle = tone > 0 ? `rgba(255,220,180,${tone * 0.55})` : `rgba(0,0,0,${-tone})`;
      g.beginPath();
      g.moveTo(xAt(a, ya), ya); g.lineTo(xAt(b, ya), ya); g.lineTo(xAt(b, yb2), yb2); g.lineTo(xAt(a, yb2), yb2); g.closePath(); g.fill();
      // 木目
      g.strokeStyle = 'rgba(20,12,8,0.18)'; g.lineWidth = Math.max(0.6, 0.0015 * W);
      for (let s = 0; s < 4; s++) {
        const f = 0.15 + rnd() * 0.7;
        const xa = lerp(a, b, f);
        g.beginPath(); g.moveTo(xAt(xa, ya), ya); g.lineTo(xAt(xa + (rnd() - 0.5) * 0.02 * W, yb2), yb2); g.stroke();
      }
      g.strokeStyle = 'rgba(10,6,4,0.55)'; g.lineWidth = Math.max(0.8, 0.002 * W);
      g.beginPath(); g.moveTo(xAt(a, ya), ya); g.lineTo(xAt(b, ya), ya); g.stroke();
      z = z2;
    }
    g.strokeStyle = 'rgba(8,5,3,0.6)'; g.lineWidth = Math.max(0.8, 0.0025 * W);
    g.beginPath(); g.moveTo(xAt(a, yb), yb); g.lineTo(xAt(a, H), H); g.stroke();
  }
  // 窓とランプの映り込み
  let rg = g.createRadialGradient(0.2 * W, yb + 0.04 * H, 0, 0.2 * W, yb + 0.04 * H, 0.22 * H);
  rg.addColorStop(0, 'rgba(140,155,190,0.14)'); rg.addColorStop(1, 'rgba(140,155,190,0)');
  g.fillStyle = rg; g.fillRect(0, yb, W, H - yb);
  rg = g.createRadialGradient(0.85 * W, yb + 0.03 * H, 0, 0.85 * W, yb + 0.03 * H, 0.2 * H);
  rg.addColorStop(0, 'rgba(255,190,120,0.16)'); rg.addColorStop(1, 'rgba(255,190,120,0)');
  g.fillStyle = rg; g.fillRect(0, yb, W, H - yb);
  g.restore();
  // 幅木
  gr = g.createLinearGradient(0, yb - 0.014 * H, 0, yb);
  gr.addColorStop(0, '#5e5750'); gr.addColorStop(0.2, '#4a443e'); gr.addColorStop(1, '#2a2622');
  g.fillStyle = gr; g.fillRect(0, yb - 0.014 * H, W, 0.014 * H);
  g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, yb, W, 0.003 * H);
}

function drawMat(g, W, H) {
  // トレーニングマット（台形の遠近）
  const yF = 0.805 * H, yN = 0.935 * H;
  const xF0 = 0.24 * W, xF1 = 0.95 * W, xN0 = 0.10 * W, xN1 = 1.05 * W;
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.beginPath(); g.moveTo(xF0 - 2, yF + 3); g.lineTo(xF1 + 4, yF + 3); g.lineTo(xN1 + 6, yN + 7); g.lineTo(xN0 - 4, yN + 7); g.fill();
  let gr = g.createLinearGradient(0, yF, 0, yN);
  gr.addColorStop(0, '#3a4648'); gr.addColorStop(1, '#2c3638');
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(xF0, yF); g.lineTo(xF1, yF); g.lineTo(xN1, yN); g.lineTo(xN0, yN); g.closePath(); g.fill();
  // 光
  const rg = g.createRadialGradient(0.35 * W, 0.84 * H, 0, 0.35 * W, 0.84 * H, 0.35 * W);
  rg.addColorStop(0, 'rgba(160,180,200,0.10)'); rg.addColorStop(1, 'rgba(160,180,200,0)');
  g.fillStyle = rg; g.fill();
  // 厚みの側面
  g.fillStyle = '#1e2627';
  g.beginPath(); g.moveTo(xN0, yN); g.lineTo(xN1, yN); g.lineTo(xN1, yN + 0.006 * H); g.lineTo(xN0, yN + 0.006 * H); g.fill();
  g.strokeStyle = 'rgba(200,220,220,0.07)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(xF0, yF + 0.5); g.lineTo(xF1, yF + 0.5); g.stroke();
}

function buildRoom(W, H, dpr) {
  const rnd = mulberry32(20261213);
  const out = mkCanvas(W * dpr, H * dpr);
  const o = out.getContext('2d');
  // 壁・家具は粗い解像度で描いて拡大 → ぼけ（浅い被写界深度）
  const kw = 0.26;
  const wall = mkCanvas(W * kw, H * kw);
  const wg = wall.getContext('2d');
  wg.scale(kw, kw);
  drawWall(wg, W, H, rnd);
  drawWindow(wg, W, H, rnd);
  drawSideboard(wg, W, H, rnd);
  // 床は少しだけぼかす
  const kf = 0.5;
  const floor = mkCanvas(W * kf, H * kf);
  const fg = floor.getContext('2d');
  fg.scale(kf, kf);
  drawFloor(fg, W, H, rnd);
  const kp = 0.3;
  const plant = mkCanvas(W * kp, H * kp);
  const pg = plant.getContext('2d');
  pg.scale(kp, kp);
  drawPlant(pg, W, H, rnd);
  const km = 0.7;
  const mat = mkCanvas(W * km, H * km);
  const mg = mat.getContext('2d');
  mg.scale(km, km);
  drawMat(mg, W, H);
  o.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in o) o.imageSmoothingQuality = 'high';
  // 二段階拡大でなめらかに
  const up = (src, k) => {
    const mid = mkCanvas(W * Math.min(1, k * 2) * dpr, H * Math.min(1, k * 2) * dpr);
    const mgx = mid.getContext('2d');
    mgx.imageSmoothingEnabled = true; if ('imageSmoothingQuality' in mgx) mgx.imageSmoothingQuality = 'high';
    mgx.drawImage(src, 0, 0, mid.width, mid.height);
    o.drawImage(mid, 0, 0, W * dpr, H * dpr);
  };
  up(wall, kw);
  up(floor, kf);
  up(plant, kp);
  up(mat, km);
  // 全体の色調: 低彩度・暗め
  o.save();
  o.globalCompositeOperation = 'saturation';
  o.fillStyle = 'rgba(128,128,128,0.35)'; o.fillRect(0, 0, out.width, out.height);
  o.restore();
  o.fillStyle = 'rgba(8,8,12,0.18)'; o.fillRect(0, 0, out.width, out.height);
  return out;
}

function buildOverlay(W, H, dpr) {
  const out = mkCanvas(W * dpr, H * dpr);
  const o = out.getContext('2d');
  // 周辺減光
  const cx = out.width / 2, cy = out.height * 0.5;
  const r = Math.hypot(out.width, out.height) * 0.62;
  const vg = o.createRadialGradient(cx, cy, r * 0.35, cx, cy, r);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(0.6, 'rgba(0,0,0,0.18)'); vg.addColorStop(1, 'rgba(0,0,0,0.62)');
  o.fillStyle = vg; o.fillRect(0, 0, out.width, out.height);
  // 粒状ノイズ（seed 固定のタイル）
  const T = 192;
  const tile = mkCanvas(T, T);
  const tg = tile.getContext('2d');
  const img = tg.createImageData(T, T);
  const rnd = mulberry32(99173);
  for (let i = 0; i < T * T; i++) {
    const v = (rnd() + rnd() + rnd() - 1.5);
    const bright = v > 0;
    const a = Math.min(255, Math.abs(v) * 46);
    img.data[i * 4] = bright ? 235 : 0; img.data[i * 4 + 1] = bright ? 230 : 0; img.data[i * 4 + 2] = bright ? 225 : 6;
    img.data[i * 4 + 3] = a;
  }
  tg.putImageData(img, 0, 0);
  o.fillStyle = o.createPattern(tile, 'repeat');
  o.fillRect(0, 0, out.width, out.height);
  return out;
}

function roomAssets(W, H, dpr) {
  const key = `room|${W}|${H}|${dpr.toFixed(3)}`;
  return cacheGet(key, () => ({ bg: buildRoom(W, H, dpr), overlay: buildOverlay(W, H, dpr) }));
}

// ---------------------------------------------------------------- 人物
const COL = {
  skin: '#b98c72', skinFar: '#a07862',
  shirt: '#2f3b4b', shirtHem: '#27313f',
  shorts: '#1c1d22',
  sock: '#c9c5bd',
  shoe: '#7d8691', shoeDark: '#4a5058', sole: '#d9d6cf',
  hair: '#2a201b', hairHi: 'rgba(150,120,100,0.35)',
  lip: 'rgba(150,80,75,0.55)',
};
const LIGHT = norm({ x: -0.78, y: -0.5 });   // 窓（左上）へ向かう向き

const THIGH = [[0, .072, .062], [.22, .075, .064], [.5, .066, .058], [.78, .055, .048], [1, .046, .041]];
const THIGH_LOW = [[0, .072, .062], [.29, .066, .058], [.69, .055, .048], [1, .046, .041]];
const SHANK = [[0, .043, .041], [.14, .041, .051], [.3, .037, .058], [.48, .033, .052], [.7, .027, .037], [.88, .023, .027], [1, .022, .024]];
const SHORTS = [[0, .074, .066], [.25, .077, .064], [.47, .069, .060]];
const UPPER_ARM = [[0, .046, .046], [.22, .043, .045], [.5, .038, .041], [.8, .032, .034], [1, .029, .030]];
const SLEEVE = [[0, .050, .044], [.3, .048, .049], [.5, .046, .048]];
const FOREARM = [[0, .029, .030], [.22, .033, .031], [.55, .027, .023], [.85, .021, .018], [1, .019, .017]];
const HAND = [[0, .019, .017], [.3, .023, .017], [.65, .019, .013], [1, .011, .009]];

const TORSO_POST = [[-0.06, 0.040], [0.02, 0.068], [0.10, 0.072], [0.24, 0.062], [0.38, 0.052], [0.55, 0.058], [0.74, 0.069], [0.92, 0.067], [1.06, 0.048], [1.15, 0.030]];
const TORSO_ANT = [[1.17, -0.020], [1.06, -0.050], [0.93, -0.074], [0.79, -0.082], [0.65, -0.075], [0.48, -0.067], [0.30, -0.066], [0.14, -0.060], [0.02, -0.050], [-0.06, -0.020]];

// 頭の輪郭（p 前・q 上、身長比）。原点は耳。
const HEAD = [[0.000, 0.079], [0.040, 0.071], [0.064, 0.044], [0.072, 0.020], [0.068, 0.008], [0.072, 0.001], [0.083, -0.008], [0.092, -0.016],
  [0.085, -0.022], [0.083, -0.030], [0.078, -0.036], [0.081, -0.043], [0.074, -0.052], [0.077, -0.064], [0.063, -0.075], [0.035, -0.069], [0.012, -0.062],
  [-0.006, -0.044], [-0.024, -0.034], [-0.046, -0.030], [-0.062, 0.000], [-0.052, 0.050], [-0.024, 0.074]];
const HAIR = [[0.060, 0.048], [0.050, 0.073], [0.024, 0.089], [-0.012, 0.093], [-0.048, 0.078], [-0.070, 0.048], [-0.076, 0.012], [-0.068, -0.020], [-0.052, -0.038],
  [-0.036, -0.032], [-0.026, -0.012], [-0.020, 0.020], [-0.004, 0.032], [0.022, 0.036], [0.042, 0.036]];
const NOSE_TIP = [0.092, -0.014];

function shoePts(ankle, f, S) {
  const P = (p, q) => ({ x: ankle.x + f * p * S, y: ankle.y - q * S });
  // ランニングシューズの横顔（p 前・q 上、足首が原点、床は q=-0.040）
  const upper = [[-0.036, 0.017], [-0.046, 0.002], [-0.049, -0.016], [-0.044, -0.024], [0.06, -0.027], [0.118, -0.026], [0.121, -0.019], [0.112, -0.009],
    [0.088, -0.001], [0.06, 0.008], [0.036, 0.016], [0.020, 0.025], [0.008, 0.022], [-0.006, 0.010], [-0.022, 0.012]].map(([p, q]) => P(p, q));
  const sole = [[-0.047, -0.019], [-0.052, -0.027], [-0.049, -0.036], [-0.040, -0.0405], [0.090, -0.0405], [0.112, -0.037], [0.126, -0.028], [0.124, -0.022], [0.10, -0.026], [0.03, -0.027], [-0.02, -0.024]].map(([p, q]) => P(p, q));
  const outline = upper.concat(sole);
  return { outline, upper, sole, P };
}

// 頭部のローカル座標 → 画面
function headMap(ear, nose, f, S) {
  const tip0 = { x: f * NOSE_TIP[0], y: -NOSE_TIP[1] };
  const v = sub(nose, ear);
  const th = Math.atan2(v.y, v.x) - Math.atan2(tip0.y, tip0.x);
  const sc = clamp(Math.hypot(v.x, v.y) / Math.hypot(tip0.x, tip0.y), S * 0.85, S * 1.15);
  const c = Math.cos(th), s = Math.sin(th);
  const map = (p, q) => {
    const x = f * p * sc, y = -q * sc;
    return { x: ear.x + x * c - y * s, y: ear.y + x * s + y * c };
  };
  return { map, sc, th };
}

// 層（部位のまとまり）ごとに、平塗り → 内側の陰影 → 画面へ合成
class Layer {
  constructor() { this.c = null; this.sm = null; this.tm = null; }
  ensure(w, h, sw, sh, tw, th) {
    if (!this.c || this.c.width < w || this.c.height < h) {
      this.c = mkCanvas(Math.max(w, this.c ? this.c.width : 0), Math.max(h, this.c ? this.c.height : 0));
      this.g = this.c.getContext('2d');
    }
    if (!this.sm || this.sm.width < sw + 2 || this.sm.height < sh + 2) {
      const W = Math.max(sw, this.sm ? this.sm.width : 0) + 2, H = Math.max(sh, this.sm ? this.sm.height : 0) + 2;
      this.sm = mkCanvas(W, H); this.smg = this.sm.getContext('2d');   // 形の外側（小）
      this.ss = mkCanvas(W, H); this.ssg = this.ss.getContext('2d');   // 陰影（小）
    }
    if (!this.tm || this.tm.width < tw + 2 || this.tm.height < th + 2) {
      const W = Math.max(tw, this.tm ? this.tm.width : 0) + 2, H = Math.max(th, this.tm ? this.tm.height : 0) + 2;
      this.tm = mkCanvas(W, H); this.tmg = this.tm.getContext('2d');   // 形の外側（極小）
      this.ts = mkCanvas(W, H); this.tsg = this.ts.getContext('2d');   // 広い陰影（極小）
      this.td = mkCanvas(W, H); this.tdg = this.td.getContext('2d');   // 落ち影（極小）
    }
  }
}
const LAYER = new Layer();
const BIG = 20000;
function noShadow(c) { c.shadowColor = 'rgba(0,0,0,0)'; c.shadowBlur = 0; c.shadowOffsetX = 0; c.shadowOffsetY = 0; }

// 部位のまとまりを 1 枚に平塗りし、陰影は低い解像度で作って拡大して乗せる（ぼかしの負荷を下げる）。
function renderGroup(main, dpr, W, H, box, S, draw, opt = {}) {
  const x0 = Math.max(0, Math.floor(box.x0)), y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(W, Math.ceil(box.x1)), y1 = Math.min(H, Math.ceil(box.y1));
  if (x1 <= x0 || y1 <= y0) return;
  const bw = Math.ceil((x1 - x0) * dpr), bh = Math.ceil((y1 - y0) * dpr);
  const q = clamp(0.42 / dpr, 0.16, 0.4);       // 小: 輪郭・逆光
  const q2 = 0.16 / dpr;                        // 極小: 広い陰影・落ち影
  const sw = Math.ceil(bw * q), sh = Math.ceil(bh * q);
  const tw = Math.ceil(bw * q2), th = Math.ceil(bh * q2);
  LAYER.ensure(bw, bh, sw, sh, tw, th);
  const g = LAYER.g;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, bw + 2, bh + 2);
  g.setTransform(dpr, 0, 0, dpr, -x0 * dpr, -y0 * dpr);
  draw(g);
  g.setTransform(1, 0, 0, 1, 0, 0);
  // 反転マスク（小・極小）
  const mg = LAYER.smg, tg = LAYER.tmg;
  mg.setTransform(1, 0, 0, 1, 0, 0);
  mg.globalCompositeOperation = 'source-over';
  mg.clearRect(0, 0, sw + 2, sh + 2);
  mg.fillStyle = '#000'; mg.fillRect(0, 0, sw, sh);
  mg.globalCompositeOperation = 'destination-out';
  mg.drawImage(LAYER.c, 0, 0, bw, bh, 0, 0, sw, sh);
  if (opt.maskExtra) {
    // 隣の部位とつながる所は「内側」とみなし、境目に陰を付けない
    mg.setTransform(dpr * q, 0, 0, dpr * q, -x0 * dpr * q, -y0 * dpr * q);
    mg.fillStyle = '#000';
    opt.maskExtra(mg);
    mg.setTransform(1, 0, 0, 1, 0, 0);
  }
  mg.globalCompositeOperation = 'source-over';
  tg.setTransform(1, 0, 0, 1, 0, 0);
  tg.clearRect(0, 0, tw + 2, th + 2);
  tg.drawImage(LAYER.sm, 0, 0, sw, sh, 0, 0, tw, th);
  const fq = opt.far ? 0.8 : 1;
  // 広い陰影（極小）
  const ts = LAYER.tsg;
  ts.setTransform(1, 0, 0, 1, 0, 0);
  ts.clearRect(0, 0, tw + 2, th + 2);
  const k2 = S * dpr * q2;
  const innerT = (color, blur, ox, oy) => {
    ts.shadowColor = color; ts.shadowBlur = Math.max(0.6, blur * k2);
    ts.shadowOffsetX = ox * k2 + BIG; ts.shadowOffsetY = oy * k2;
    ts.drawImage(LAYER.tm, 0, 0, tw, th, -BIG, 0, tw, th);
  };
  innerT(`rgba(6,8,14,${0.62 * fq})`, 0.075, LIGHT.x * 0.05, LIGHT.y * 0.05);        // 光と反対側の陰
  innerT(`rgba(175,195,225,${0.20 * fq})`, 0.045, -LIGHT.x * 0.026, -LIGHT.y * 0.026); // 窓の光が当たる側
  noShadow(ts);
  if (opt.light) {
    // 面の丸みに沿った光の帯（極小で描く → 拡大でやわらかくなる）
    ts.setTransform(dpr * q2, 0, 0, dpr * q2, -x0 * dpr * q2, -y0 * dpr * q2);
    ts.lineCap = 'round'; ts.lineJoin = 'round';
    opt.light(ts);
    ts.setTransform(1, 0, 0, 1, 0, 0);
  }
  // 小: 拡大した広い陰影＋輪郭のなじみ＋逆光
  const sg = LAYER.ssg;
  sg.setTransform(1, 0, 0, 1, 0, 0);
  sg.clearRect(0, 0, sw + 2, sh + 2);
  sg.imageSmoothingEnabled = true;
  sg.drawImage(LAYER.ts, 0, 0, tw, th, 0, 0, sw, sh);
  const k = S * dpr * q;
  const inner = (color, blur, ox, oy) => {
    sg.shadowColor = color; sg.shadowBlur = Math.max(0.6, blur * k);
    sg.shadowOffsetX = ox * k + BIG; sg.shadowOffsetY = oy * k;
    sg.drawImage(LAYER.sm, 0, 0, sw, sh, -BIG, 0, sw, sh);
  };
  inner(`rgba(0,0,0,${0.30 * fq})`, 0.014, 0, 0);                         // 輪郭のなじみ
  if (!opt.far) inner('rgba(255,186,120,0.40)', 0.006, -0.0055, 0.0025);  // ランプの逆光（右の縁）
  noShadow(sg);
  // 上から下へのわずかな明暗・奥側の暗さ
  const gr = sg.createLinearGradient(0, 0, 0, sh);
  gr.addColorStop(0, 'rgba(255,235,215,0.05)'); gr.addColorStop(1, 'rgba(0,0,0,0.16)');
  sg.fillStyle = gr; sg.fillRect(0, 0, sw, sh);
  if (opt.far) { sg.fillStyle = 'rgba(10,12,18,0.40)'; sg.fillRect(0, 0, sw, sh); }
  g.globalCompositeOperation = 'source-atop';
  g.imageSmoothingEnabled = true;
  g.drawImage(LAYER.ss, 0, 0, sw, sh, 0, 0, bw, bh);
  g.globalCompositeOperation = 'source-over';
  // 落ち影（極小でぼかして下に敷く）
  if (opt.drop) {
    const dg = LAYER.tdg;
    dg.setTransform(1, 0, 0, 1, 0, 0);
    dg.clearRect(0, 0, tw + 2, th + 2);
    dg.shadowColor = opt.drop; dg.shadowBlur = Math.max(0.6, 0.022 * S * dpr * q2);
    dg.shadowOffsetX = BIG + 0.006 * S * dpr * q2; dg.shadowOffsetY = 0.004 * S * dpr * q2;
    dg.drawImage(LAYER.c, 0, 0, bw, bh, -BIG, 0, tw, th);
    noShadow(dg);
    main.drawImage(LAYER.td, 0, 0, tw, th, x0, y0, tw / (dpr * q2), th / (dpr * q2));
  }
  main.drawImage(LAYER.c, 0, 0, bw, bh, x0, y0, bw / dpr, bh / dpr);
}


// 骨に沿った光の帯（光の来る側へ寄せる）
function band(c, A, B, S, u0, u1, off, w, color) {
  const d = norm(sub(B, A));
  let n = { x: -d.y, y: d.x };
  if (n.x * LIGHT.x + n.y * LIGHT.y < 0) n = { x: -n.x, y: -n.y };
  const P0 = add(mix(A, B, u0), n, off * S), P1 = add(mix(A, B, u1), n, off * S);
  c.strokeStyle = color; c.lineWidth = w * S;
  c.beginPath(); c.moveTo(P0.x, P0.y); c.lineTo(P1.x, P1.y); c.stroke();
}
function boxOf(pts, m) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (!p) continue; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
}

function drawPerson(ctx, kp, W, H, dpr, t, mirrorSign) {
  const P = (k) => (kp[k] ? { x: kp[k].x * W, y: kp[k].y * H } : null);
  const need = ['l_hip', 'l_knee', 'l_ankle', 'l_shoulder', 'l_elbow', 'l_wrist', 'l_ear', 'nose'];
  for (const k of need) if (!kp[k]) return;
  const N = {
    hip: P('l_hip'), knee: P('l_knee'), ankle: P('l_ankle'), sh: P('l_shoulder'), el: P('l_elbow'), wr: P('l_wrist'),
  };
  const F = {
    hip: P('r_hip') || N.hip, knee: P('r_knee') || N.knee, ankle: P('r_ankle') || N.ankle,
    sh: P('r_shoulder') || N.sh, el: P('r_elbow') || N.el, wr: P('r_wrist') || N.wr,
  };
  const ear = P('l_ear'), nose = P('nose'), eye = P('l_eye');
  const S = (dist(N.hip, N.knee) + dist(N.knee, N.ankle) + dist(N.hip, N.sh)) / 0.779;
  if (!(S > 4)) return;
  const f = Math.sign(nose.x - ear.x) || -1;

  // --- 床の影（窓と反対側＝右へ伸びる柔らかい影＋足元の接地影）
  const groundY = Math.max(N.ankle.y, F.ankle.y) + 0.040 * S;
  const footX = (N.ankle.x + F.ankle.x) / 2 + f * 0.035 * S;
  const hipH = clamp((groundY - N.hip.y) / (0.53 * S), 0.3, 1.1);
  ctx.save();
  let rg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  rg.addColorStop(0, 'rgba(0,0,0,0.5)'); rg.addColorStop(0.5, 'rgba(0,0,0,0.25)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.translate((N.hip.x + footX) / 2 + 0.1 * S, groundY + 0.004 * S); ctx.scale(0.36 * S, 0.035 * S);
  ctx.globalAlpha = clamp(0.55 + (1 - hipH) * 0.5, 0, 1);
  ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(footX, groundY); ctx.scale(0.13 * S, 0.016 * S);
  rg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  rg.addColorStop(0, 'rgba(0,0,0,0.75)'); rg.addColorStop(0.6, 'rgba(0,0,0,0.35)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill();
  ctx.restore();

  const M = 0.14 * S;

  // ---------------- 腕
  const drawArm = (J, far) => (g) => {
    const skin = far ? COL.skinFar : COL.skin;
    const ua = limbPts(J.sh, J.el, UPPER_ARM, f, S);
    const fa = limbPts(J.el, J.wr, FOREARM, f, S);
    const hd = norm(sub(J.wr, J.el));
    const handEnd = add(J.wr, hd, 0.10 * S);
    const hand = limbPts(add(J.wr, hd, -0.005 * S), handEnd, HAND, f, S);
    fillSmooth(g, hand.pts, skin);
    // 親指（手の前側）
    const tb0 = add(add(J.wr, hd, 0.012 * S), hand.n, -0.010 * S);
    const tdir = norm(add(hd, hand.n, -0.22));
    fillSmooth(g, limbPts(tb0, add(tb0, tdir, 0.045 * S), [[0, .012, .010], [.6, .010, .008], [1, .007, .006]], f, S).pts, skin);
    g.strokeStyle = 'rgba(70,40,30,0.35)'; g.lineWidth = Math.max(0.6, 0.002 * S);
    const tl0 = add(tb0, tdir, 0.012 * S), tl1 = add(tb0, tdir, 0.04 * S);
    g.beginPath(); g.moveTo(add(tl0, hand.n, 0.008 * S).x, add(tl0, hand.n, 0.008 * S).y); g.lineTo(add(tl1, hand.n, 0.006 * S).x, add(tl1, hand.n, 0.006 * S).y); g.stroke();
    fillSmooth(g, fa.pts, skin);
    fillSmooth(g, ua.pts, skin);
    // 指の切れ目
    g.strokeStyle = 'rgba(60,35,25,0.35)'; g.lineWidth = Math.max(0.6, 0.0025 * S);
    for (const u of [0.62, 0.8]) {
      const c = add(J.wr, hd, u * 0.10 * S);
      g.beginPath(); g.moveTo(c.x - hand.n.x * 0.006 * S, c.y - hand.n.y * 0.006 * S); g.lineTo(c.x + hand.n.x * 0.004 * S, c.y + hand.n.y * 0.004 * S); g.stroke();
    }
    // 袖（肩を丸く包む）
    const sl = limbPts(J.sh, J.el, SLEEVE, f, S, 'round', 'flat');
    fillSmooth(g, sl.pts, COL.shirt);
    // 袖口の影
    const e0 = sl.ant[sl.ant.length - 1], e1 = sl.post[sl.post.length - 1];
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = Math.max(1, 0.005 * S);
    g.beginPath(); g.moveTo(e0.x, e0.y); g.lineTo(e1.x, e1.y); g.stroke();
    // 袖のしわ
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = Math.max(0.7, 0.003 * S);
    const sc = add(J.sh, ua.d, 0.25 * ua.len);
    g.beginPath(); g.moveTo(sc.x + sl.n.x * 0.03 * S, sc.y + sl.n.y * 0.03 * S);
    g.quadraticCurveTo(sc.x + ua.d.x * 0.03 * S, sc.y + ua.d.y * 0.03 * S, sc.x + ua.d.x * 0.05 * S + sl.n.x * 0.045 * S, sc.y + ua.d.y * 0.05 * S + sl.n.y * 0.045 * S);
    g.stroke();
  };
  const armBox = (J) => boxOf([J.sh, J.el, J.wr, add(J.wr, norm(sub(J.wr, J.el)), 0.11 * S)], M);

  // ---------------- 脚
  const drawLeg = (J, far) => (g) => {
    const skin = far ? COL.skinFar : COL.skin;
    const Sw = far ? S * 0.93 : S;                       // 奥の脚は少し細く（遠近）
    const th = limbPts(mix(J.hip, J.knee, 0.3), J.knee, THIGH_LOW, f, Sw, 'flat', 'round');   // 裾より上はパンツが覆う
    const sk = limbPts(J.knee, J.ankle, SHANK, f, Sw);
    fillSmooth(g, sk.pts, skin);
    fillSmooth(g, th.pts, skin);
    // 膝のまわりを丸く
    g.fillStyle = skin; g.beginPath();
    const kc = add(J.knee, th.n, 0.002 * S);
    g.arc(kc.x, kc.y, 0.043 * S, 0, TAU); g.fill();
    // ふくらはぎと太もも裏の接する線（深く曲げた時）
    const flex = Math.acos(clamp(-(th.d.x * sk.d.x + th.d.y * sk.d.y), -1, 1)) * 180 / Math.PI; // 膝の内角
    if (flex < 150) {
      g.save();
      g.beginPath(); smoothClosed(g, th.pts); g.clip();
      g.strokeStyle = `rgba(60,30,22,${clamp((150 - flex) / 70, 0, 1) * 0.22})`; g.lineWidth = Math.max(0.8, 0.004 * S);
      g.beginPath(); smoothOpen(g, sk.post.slice(1, 4)); g.stroke();
      g.restore();
      // 膝裏のくぼみ
      const kb = add(J.knee, th.n, 0.03 * S);
      const rr = g.createRadialGradient(kb.x, kb.y, 0, kb.x, kb.y, 0.035 * S);
      rr.addColorStop(0, `rgba(40,20,14,${clamp((150 - flex) / 80, 0, 1) * 0.45})`); rr.addColorStop(1, 'rgba(40,20,14,0)');
      g.fillStyle = rr; g.beginPath(); g.arc(kb.x, kb.y, 0.035 * S, 0, TAU); g.fill();
    }
    // 膝頭のハイライト
    const kp2 = add(J.knee, th.n, -0.03 * S);
    const hr = g.createRadialGradient(kp2.x, kp2.y, 0, kp2.x, kp2.y, 0.03 * S);
    hr.addColorStop(0, 'rgba(255,225,200,0.16)'); hr.addColorStop(1, 'rgba(255,225,200,0)');
    g.fillStyle = hr; g.beginPath(); g.arc(kp2.x, kp2.y, 0.03 * S, 0, TAU); g.fill();
    // すねの骨の稜線（前側の細いハイライト）
    g.strokeStyle = 'rgba(255,220,190,0.10)'; g.lineWidth = Math.max(0.8, 0.006 * S);
    g.beginPath(); smoothOpen(g, sk.ant.slice(1, 5).map((p) => add(p, sk.n, 0.008 * S))); g.stroke();
    // ショートパンツ
    const so = limbPts(J.hip, J.knee, SHORTS, f, Sw, 'round', 'flat');
    if (far) {
      fillSmooth(g, limbPts(mix(J.hip, J.knee, 0.2), J.knee, [[0, .066, .058], [.34, .070, .062]], f, Sw, 'round', 'flat').pts, COL.shorts);
    } else {
      // 骨盤（お尻）から太ももまでを一続きの輪郭にする
      const sp = limbPts(J.hip, J.knee, [[.14, .074, .070], [.3, .077, .069], [.47, .074, .068]], f, Sw);
      const o = sub(J.hip, N.hip), k = far ? 0.93 : 1;
      const T2 = (s2, n2) => add(TP(s2, n2 * k), o);
      const g0 = T2(-0.10, 0.075);
      const mid = mix(sp.post[0], g0, 0.5), rad = sub(mid, J.hip);
      const bend = clamp((165 - hipFlex) / 70, 0, 1);                   // 腰を曲げた時だけお尻の下の角を丸く張り出す
      const gm = add(J.hip, rad, 1 + 0.14 * bend);
      const pts = [T2(0.20, -0.068), T2(0.08, -0.060), sp.ant[0], sp.ant[1], sp.ant[2], sp.post[2], sp.post[1], sp.post[0],
        gm, g0, T2(-0.01, 0.088), T2(0.09, 0.085), T2(0.19, 0.066)];
      fillSmooth(g, pts, COL.shorts);
    }
    // 横の縫い目と股のしわ
    g.strokeStyle = 'rgba(120,125,135,0.22)'; g.lineWidth = Math.max(0.6, 0.0025 * S);
    g.beginPath(); smoothOpen(g, [add(mix(J.hip, J.knee, 0.0), so.n, 0.004 * S), add(mix(J.hip, J.knee, 0.25), so.n, 0.006 * S), add(mix(J.hip, J.knee, 0.46), so.n, 0.008 * S)]); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = Math.max(0.6, 0.003 * S);
    for (const [u, w] of [[0.12, 0.05], [0.2, 0.04]]) {
      const c = add(mix(J.hip, J.knee, u), so.n, -0.06 * S);
      const e = add(add(c, so.n, w * S), so.d, 0.02 * S);
      g.beginPath(); g.moveTo(c.x, c.y); g.quadraticCurveTo(add(c, so.n, w * 0.5 * S).x - so.d.x * 0.01 * S, add(c, so.n, w * 0.5 * S).y - so.d.y * 0.01 * S, e.x, e.y); g.stroke();
    }
    const h0 = so.ant[so.ant.length - 1], h1 = so.post[so.post.length - 1];
    g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = Math.max(0.8, 0.004 * S);
    g.beginPath(); g.moveTo(h0.x, h0.y); g.lineTo(h1.x, h1.y); g.stroke();
    // 股関節のしわ（腰を曲げたほど濃い）
    // 靴下と靴
    const sockA = add(J.ankle, sk.d, -0.035 * S);
    const sock = limbPts(sockA, add(J.ankle, sk.d, 0.012 * S), [[0, .025, .028], [1, .026, .029]], f, S, 'flat', 'round');
    fillSmooth(g, sock.pts, far ? '#a7a49d' : COL.sock);
    const sh = shoePts(J.ankle, f, S);
    const up = far ? '#5c636c' : COL.shoe, dark = far ? '#3a3f46' : COL.shoeDark;
    fillSmooth(g, sh.upper, up);
    g.save(); g.beginPath(); smoothClosed(g, sh.upper); g.clip();
    // かかとの補強・つま先の補強・甲のライン
    g.fillStyle = dark;
    g.beginPath(); smoothClosed(g, [sh.P(-0.06, 0.03), sh.P(-0.022, 0.012), sh.P(-0.012, -0.004), sh.P(-0.02, -0.03), sh.P(-0.06, -0.03)]); g.fill();
    g.beginPath(); smoothClosed(g, [sh.P(0.092, 0.0), sh.P(0.13, -0.012), sh.P(0.13, -0.03), sh.P(0.09, -0.03), sh.P(0.082, -0.018)]); g.fill();
    g.strokeStyle = far ? 'rgba(40,44,50,0.8)' : 'rgba(55,60,68,0.9)'; g.lineWidth = Math.max(0.8, 0.0055 * S);
    g.beginPath(); smoothOpen(g, [sh.P(0.0, -0.024), sh.P(0.022, -0.008), sh.P(0.05, 0.004)]); g.stroke();
    // 履き口のクッション
    g.strokeStyle = 'rgba(25,27,30,0.85)'; g.lineWidth = Math.max(0.8, 0.005 * S);
    g.beginPath(); smoothOpen(g, [sh.P(-0.036, 0.015), sh.P(-0.022, 0.011), sh.P(-0.006, 0.009), sh.P(0.008, 0.020)]); g.stroke();
    g.restore();
    // 靴ひも
    g.strokeStyle = far ? 'rgba(170,170,170,0.35)' : 'rgba(225,225,222,0.75)'; g.lineWidth = Math.max(0.6, 0.003 * S); g.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const a0 = sh.P(0.026 + i * 0.015, 0.018 - i * 0.0068), a1 = sh.P(0.034 + i * 0.015, 0.012 - i * 0.0068);
      g.beginPath(); g.moveTo(a0.x, a0.y); g.lineTo(a1.x, a1.y); g.stroke();
    }
    g.lineCap = 'butt';
    // ミッドソール（白）と接地のゴム
    fillSmooth(g, sh.sole, far ? '#a9a6a0' : COL.sole);
    g.save(); g.beginPath(); smoothClosed(g, sh.sole); g.clip();
    g.fillStyle = far ? '#3b3b3b' : '#4a4a4a';
    const o0 = sh.P(-0.06, -0.0365), o1 = sh.P(0.14, -0.0335);
    g.beginPath(); g.moveTo(o0.x, o0.y); g.lineTo(o1.x, o1.y); g.lineTo(o1.x, o1.y + 0.02 * S); g.lineTo(o0.x, o0.y + 0.02 * S); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = Math.max(0.6, 0.002 * S);
    g.beginPath(); smoothOpen(g, [sh.P(-0.04, -0.03), sh.P(0.03, -0.033), sh.P(0.1, -0.031)]); g.stroke();
    g.restore();
  };
  const legBox = (J) => boxOf([J.hip, J.knee, J.ankle, shoePts(J.ankle, f, S).P(0.13, -0.05), shoePts(J.ankle, f, S).P(-0.06, -0.05)], M);

  // ---------------- 胴体＋首
  const hm = headMap(ear, nose, f, S);
  const tLen = dist(N.hip, N.sh);
  const dDown = norm(sub(N.hip, N.sh));
  const a = { x: -dDown.x, y: -dDown.y };
  const tn = { x: -f * dDown.y, y: f * dDown.x };
  const TP = (s, nn) => ({ x: N.hip.x + a.x * s * tLen + tn.x * nn * S, y: N.hip.y + a.y * s * tLen + tn.y * nn * S });
  const torsoPts = TORSO_POST.map(([s, n]) => TP(s, n)).concat(TORSO_ANT.map(([s, n]) => TP(s, n)));
  // 体幹と大腿の角度（腰の曲がり）
  const thD = norm(sub(N.knee, N.hip));
  const hipFlex = Math.acos(clamp(thD.x * a.x + thD.y * a.y, -1, 1)) * 180 / Math.PI; // 180=直立
  const drawTorso = (g) => {
    // 首
    const neckTop = hm.map(-0.010, -0.040);
    const neckBase = TP(1.10, 0.004);
    const nk = limbPts(neckTop, neckBase, [[0, .036, .036], [0.6, .038, .040], [1, .046, .044]], f, S);
    fillSmooth(g, nk.pts, COL.skin);
    // 首の影（あごの下）
    const ch = hm.map(0.02, -0.075);
    const sr = g.createRadialGradient(ch.x, ch.y, 0, ch.x, ch.y, 0.05 * S);
    sr.addColorStop(0, 'rgba(40,20,15,0.6)'); sr.addColorStop(1, 'rgba(40,20,15,0)');
    g.save(); g.beginPath(); smoothClosed(g, nk.pts); g.clip(); g.fillStyle = sr; g.fillRect(ch.x - 0.06 * S, ch.y - 0.06 * S, 0.12 * S, 0.12 * S); g.restore();
    // 下半分（ショートパンツ）
    fillSmooth(g, torsoPts, COL.shorts);
    // ウエストのゴム
    // T シャツ（裾から上）
    const hem = 0.25;
    g.save();
    g.beginPath();
    const c0 = TP(hem + 0.03, -0.3), c1 = TP(hem - 0.02, 0.3), c2 = TP(1.6, 0.3), c3 = TP(1.6, -0.3);
    g.moveTo(c0.x, c0.y); g.lineTo(c1.x, c1.y); g.lineTo(c2.x, c2.y); g.lineTo(c3.x, c3.y); g.closePath(); g.clip();
    const loose = TORSO_POST.map(([s, n]) => TP(s, n * 1.06)).concat(TORSO_ANT.map(([s, n]) => TP(s, n * (s < 0.7 ? 1.12 : 1.04))));
    fillSmooth(g, loose, COL.shirt);
    // 腰を曲げた時の腹のしわ
    // 背中の布の張り（ハイライト）
    g.strokeStyle = 'rgba(160,180,210,0.10)'; g.lineWidth = Math.max(1, 0.012 * S);
    g.beginPath(); smoothOpen(g, [TP(0.55, 0.045), TP(0.75, 0.055), TP(0.92, 0.052)]); g.stroke();
    g.restore();
    // 裾
    const e0 = TP(hem + 0.03, -0.072), e1 = TP(hem - 0.02, 0.063);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = Math.max(1, 0.006 * S);
    g.beginPath(); g.moveTo(e0.x, e0.y); g.lineTo(e1.x, e1.y); g.stroke();
    // 襟ぐり
    const k0 = TP(1.13, -0.032), k1 = TP(1.16, 0.022), km = TP(1.10, -0.004);
    g.strokeStyle = 'rgba(15,20,28,0.9)'; g.lineWidth = Math.max(1, 0.008 * S);
    g.beginPath(); g.moveTo(k0.x, k0.y); g.quadraticCurveTo(km.x, km.y, k1.x, k1.y); g.stroke();
  };
  const torsoBox = boxOf(torsoPts.concat([hm.map(0, -0.05), TP(0, 0.12)]), M);

  // ---------------- 頭
  const drawHead = (g) => {
    const head = HEAD.map(([p, q]) => hm.map(p, q));
    fillSmooth(g, head, COL.skin);
    // 頬・あごの赤み
    const ck = hm.map(0.045, -0.03);
    let rr = g.createRadialGradient(ck.x, ck.y, 0, ck.x, ck.y, 0.03 * S);
    rr.addColorStop(0, 'rgba(190,90,80,0.12)'); rr.addColorStop(1, 'rgba(190,90,80,0)');
    g.fillStyle = rr; g.fillRect(ck.x - 0.04 * S, ck.y - 0.04 * S, 0.08 * S, 0.08 * S);
    // 耳
    const ec = hm.map(-0.004, 0.004);
    g.save(); g.translate(ec.x, ec.y); g.rotate(hm.th + (f < 0 ? -0.25 : 0.25));
    g.fillStyle = 'rgba(60,30,24,0.35)'; g.beginPath(); g.ellipse(-f * 0.002 * S, 0.002 * S, 0.016 * S, 0.027 * S, 0, 0, TAU); g.fill();
    g.fillStyle = '#b2846d'; g.beginPath(); g.ellipse(0, 0, 0.0145 * S, 0.025 * S, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(80,40,30,0.45)'; g.beginPath(); g.ellipse(f * 0.003 * S, 0.001 * S, 0.007 * S, 0.014 * S, 0, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,215,190,0.30)'; g.lineWidth = Math.max(0.7, 0.003 * S);
    g.beginPath(); g.ellipse(0, 0, 0.012 * S, 0.022 * S, 0, f < 0 ? -2.2 : 0.3, f < 0 ? -0.3 : 2.2 + 0.2); g.stroke();
    g.restore();
    // 髪
    const hair = HAIR.map(([p, q]) => hm.map(p, q));
    fillSmooth(g, hair, COL.hair);
    // ポニーテール（重力＋動きで揺れる）
    const sw = 0.18 * Math.sin(TAU * t / 1.3) + 0.12 * Math.sin(TAU * t / 0.53 + 1);
    const base = hm.map(-0.068, 0.040);
    const dn = { x: -f * Math.sin(0.35 + sw), y: Math.cos(0.35 + sw) };
    const c1 = add(add(base, { x: -f * 1, y: 0 }, 0.035 * S), dn, 0.02 * S);
    const c2 = add(base, dn, 0.075 * S);
    const c3 = add(add(base, dn, 0.125 * S), { x: -f, y: 0 }, -0.01 * S);
    const tail = [base, c1, c2, c3];
    const tailPts = ribbonPts(tail, [0.016 * S, 0.02 * S, 0.014 * S, 0.004 * S]);
    fillSmooth(g, tailPts, '#251c17');
    g.strokeStyle = 'rgba(150,120,100,0.22)'; g.lineWidth = Math.max(0.6, 0.002 * S);
    for (let i = -1; i <= 1; i++) {
      g.beginPath(); smoothOpen(g, tail.map((p, j) => add(p, { x: f * 0.003 * i * S, y: 0 }, 1 - j / 4))); g.stroke();
    }
    g.fillStyle = '#111'; const tie = hm.map(-0.07, 0.038);
    g.beginPath(); g.arc(tie.x, tie.y, 0.008 * S, 0, TAU); g.fill();
    // 髪の流れ
    g.save(); g.beginPath(); smoothClosed(g, hair); g.clip();
    g.lineWidth = Math.max(0.5, 0.0016 * S);
    for (let i = 0; i < 14; i++) {
      const q0 = 0.036 + i * 0.0042;
      g.strokeStyle = i % 3 === 0 ? 'rgba(150,120,100,0.16)' : 'rgba(10,6,4,0.18)';
      g.beginPath(); smoothOpen(g, [hm.map(0.058 - i * 0.0012, q0 - 0.002), hm.map(0.022, q0 + 0.036 - i * 0.0016), hm.map(-0.03, q0 + 0.022 - i * 0.003), hm.map(-0.066, 0.04)]); g.stroke();
    }
    const sh = hm.map(0.0, 0.085);
    rr = g.createRadialGradient(sh.x, sh.y, 0, sh.x, sh.y, 0.03 * S);
    rr.addColorStop(0, 'rgba(170,150,140,0.30)'); rr.addColorStop(1, 'rgba(170,150,140,0)');
    g.fillStyle = rr; g.fillRect(sh.x - 0.04 * S, sh.y - 0.04 * S, 0.08 * S, 0.08 * S);
    g.restore();
    // 目・眉・鼻孔・唇
    const ey = eye || hm.map(0.066, 0.01);
    const fw = { x: Math.cos(hm.th) * f, y: Math.sin(hm.th) * f };
    const up = { x: Math.sin(hm.th), y: -Math.cos(hm.th) };
    g.fillStyle = '#1b1210';
    g.beginPath();
    const e0 = add(add(ey, fw, -0.004 * S), up, 0.003 * S), e1 = add(ey, fw, 0.007 * S), e2 = add(add(ey, fw, -0.002 * S), up, -0.003 * S);
    g.moveTo(e0.x, e0.y); g.quadraticCurveTo(add(ey, up, 0.004 * S).x, add(ey, up, 0.004 * S).y, e1.x, e1.y); g.lineTo(e2.x, e2.y); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(30,20,16,0.85)'; g.lineWidth = Math.max(0.8, 0.0045 * S); g.lineCap = 'round';
    const b0 = add(add(ey, fw, -0.012 * S), up, 0.014 * S), b1 = add(add(ey, fw, 0.008 * S), up, 0.017 * S);
    g.beginPath(); g.moveTo(b0.x, b0.y); g.quadraticCurveTo(add(add(ey, fw, 0), up, 0.02 * S).x, add(add(ey, fw, 0), up, 0.02 * S).y, b1.x, b1.y); g.stroke();
    // 小鼻のふち（点ではなく弧）
    g.strokeStyle = 'rgba(90,45,35,0.45)'; g.lineWidth = Math.max(0.6, 0.0022 * S);
    g.beginPath(); smoothOpen(g, [hm.map(0.074, -0.008), hm.map(0.069, -0.014), hm.map(0.072, -0.020), hm.map(0.08, -0.021)]); g.stroke();
    const m0 = hm.map(0.079, -0.037), m1 = hm.map(0.068, -0.039);
    g.strokeStyle = 'rgba(80,35,32,0.7)'; g.lineWidth = Math.max(0.7, 0.0025 * S);
    g.beginPath(); g.moveTo(m0.x, m0.y); g.lineTo(m1.x, m1.y); g.stroke();
    const lp = hm.map(0.08, -0.033);
    g.fillStyle = COL.lip; g.beginPath(); g.arc(lp.x, lp.y, 0.005 * S, 0, TAU); g.fill();
    g.lineCap = 'butt';
  };
  const headBox = boxOf(HEAD.map(([p, q]) => hm.map(p, q)).concat([hm.map(-0.12, -0.12), hm.map(-0.1, 0.1)]), M * 0.6);

  // 奥 → 手前の順に描く
  const SKIN_HI = 'rgba(255,226,200,0.22)', CLOTH_HI = 'rgba(170,190,220,0.16)';
  const legLight = (J) => (c) => {
    band(c, J.knee, J.ankle, S, 0.1, 0.8, 0.012, 0.022, SKIN_HI);     // すね
    band(c, J.hip, J.knee, S, 0.5, 0.92, 0.02, 0.03, SKIN_HI);        // 太もも（裾より下）
    band(c, J.hip, J.knee, S, 0.05, 0.42, 0.02, 0.03, 'rgba(160,170,190,0.12)');
    const sk = limbPts(J.knee, J.ankle, SHANK, f, S);                 // ふくらはぎの丸み
    const th = limbPts(J.hip, J.knee, THIGH, f, S);
    const flex = Math.acos(clamp(-(th.d.x * sk.d.x + th.d.y * sk.d.y), -1, 1)) * 180 / Math.PI;
    if (flex < 150) {                                                  // ふくらはぎと太もも裏の境（やわらかい影）
      c.strokeStyle = `rgba(30,12,8,${clamp((150 - flex) / 70, 0, 1) * 0.5})`; c.lineWidth = 0.014 * S;
      c.beginPath(); smoothOpen(c, sk.post.slice(0, 4)); c.stroke();
    }
    c.strokeStyle = 'rgba(255,220,195,0.14)'; c.lineWidth = 0.016 * S;
    c.beginPath(); smoothOpen(c, sk.post.slice(1, 4).map((p) => add(p, sk.n, -0.02 * S))); c.stroke();
  };
  const armLight = (J) => (c) => {
    band(c, J.el, J.wr, S, 0.05, 0.9, 0.01, 0.018, SKIN_HI);
    band(c, J.sh, J.el, S, 0.55, 0.95, 0.01, 0.018, SKIN_HI);
    band(c, J.sh, J.el, S, 0.0, 0.4, 0.018, 0.03, CLOTH_HI);
  };
  const torsoLight = (c) => {
    const fold = clamp((165 - hipFlex) / 70, 0, 1);                    // 腰を曲げた時の腹のしわ（やわらかく）
    if (fold > 0) {
      c.strokeStyle = `rgba(0,0,0,${0.45 * fold})`; c.lineWidth = 0.008 * S;
      for (const [s, len] of [[0.36, 0.035], [0.5, 0.03]]) {
        const p0 = TP(s, -0.078), p1 = TP(s + 0.05, -0.078 + len), pm = TP(s + 0.005, -0.065);
        c.beginPath(); c.moveTo(p0.x, p0.y); c.quadraticCurveTo(pm.x, pm.y, p1.x, p1.y); c.stroke();
      }
    }
    c.strokeStyle = CLOTH_HI; c.lineWidth = 0.035 * S;
    c.beginPath(); smoothOpen(c, [TP(0.42, -0.035), TP(0.68, -0.05), TP(0.9, -0.045)]); c.stroke();
    c.strokeStyle = 'rgba(160,170,190,0.10)'; c.lineWidth = 0.04 * S;
    c.beginPath(); smoothOpen(c, [TP(-0.05, -0.02), TP(0.12, -0.03)]); c.stroke();
  };
  const headLight = (c) => {
    const a0 = hm.map(0.05, 0.035), a1 = hm.map(0.035, -0.04);
    c.strokeStyle = 'rgba(255,226,200,0.22)'; c.lineWidth = 0.028 * S;
    c.beginPath(); c.moveTo(a0.x, a0.y); c.lineTo(a1.x, a1.y); c.stroke();
    const e = hm.map(0.06, 0.012);                                      // 目のくぼみの影
    c.fillStyle = 'rgba(40,20,15,0.25)'; c.beginPath(); c.arc(e.x, e.y, 0.012 * S, 0, TAU); c.fill();
  };
  renderGroup(ctx, dpr, W, H, armBox(F), S, drawArm(F, true), { far: true });
  renderGroup(ctx, dpr, W, H, legBox(F), S, drawLeg(F, true), { far: true });
  renderGroup(ctx, dpr, W, H, torsoBox, S, drawTorso, { light: torsoLight });
  renderGroup(ctx, dpr, W, H, legBox(N), S, drawLeg(N, false), { light: legLight(N), maskExtra: (c) => { c.beginPath(); smoothClosed(c, torsoPts); c.fill(); } });
  renderGroup(ctx, dpr, W, H, headBox, S, drawHead, { drop: 'rgba(20,8,4,0.42)', light: headLight });
  renderGroup(ctx, dpr, W, H, armBox(N), S, drawArm(N, false), { drop: 'rgba(0,0,0,0.38)', light: armLight(N) });
}

// ---------------------------------------------------------------- 公開 API
export function drawRoomOnly(ctx, opts = {}) {
  const { width, height, mirror = false, dim = 0 } = opts;
  drawPoseScene(ctx, { width, height, person: null, mirror, dim, t: opts.t || 0 });
}

export function drawPoseScene(ctx, { width, height, person, t = 0, mirror = false, dim = 0 } = {}) {
  const W = width, H = height;
  const dpr = getDpr(ctx);
  const { bg, overlay } = roomAssets(W, H, dpr);
  ctx.save();
  if (mirror) { ctx.translate(W, 0); ctx.scale(-1, 1); }
  ctx.drawImage(bg, 0, 0, W, H);
  const kp = person && (person.kp || person);
  if (kp && kp.l_hip) drawPerson(ctx, kp, W, H, dpr, t, mirror ? -1 : 1);
  ctx.restore();
  // わずかな露出の揺らぎ（センサーらしさ）
  const fl = 0.012 * Math.sin(t * 1.7) + 0.008 * Math.sin(t * 5.3 + 1);
  if (fl > 0) { ctx.fillStyle = `rgba(255,240,225,${fl})`; ctx.fillRect(0, 0, W, H); }
  if (dim > 0) { ctx.fillStyle = `rgba(3,4,8,${clamp(dim, 0, 1) * 0.9})`; ctx.fillRect(0, 0, W, H); }
  ctx.drawImage(overlay, 0, 0, W, H);
  if (dim > 0.3) { ctx.globalAlpha = clamp((dim - 0.3) * 1.2, 0, 0.8); ctx.drawImage(overlay, 0, 0, W, H); ctx.globalAlpha = 1; }
}

// ---------------------------------------------------------------- 料理
function drawTable(g, W, H, rnd) {
  // 木のテーブル（板は縦に並ぶ）
  g.fillStyle = '#5a3f2b'; g.fillRect(0, 0, W, H);
  const bw = 0.34 * W;
  for (let x = -0.1 * W, i = 0; x < W; x += bw, i++) {
    const tone = (rnd() - 0.5) * 0.12;
    g.fillStyle = tone > 0 ? `rgba(255,210,160,${tone})` : `rgba(0,0,0,${-tone})`;
    g.fillRect(x, 0, bw, H);
    // 木目: ゆらぐ縦の線
    for (let s = 0; s < 26; s++) {
      const x0 = x + rnd() * bw;
      const amp = (0.004 + rnd() * 0.012) * W, fr = 2 + rnd() * 5, ph = rnd() * TAU;
      g.strokeStyle = rnd() < 0.7 ? `rgba(40,22,12,${0.08 + rnd() * 0.14})` : `rgba(255,215,170,${0.04 + rnd() * 0.06})`;
      g.lineWidth = (0.6 + rnd() * 1.6) * W / 400;
      g.beginPath();
      for (let y = 0; y <= H; y += H / 60) {
        const xx = x0 + amp * Math.sin(y / H * fr * TAU + ph) + amp * 0.4 * Math.sin(y / H * fr * 3.1 * TAU);
        if (y === 0) g.moveTo(xx, y); else g.lineTo(xx, y);
      }
      g.stroke();
    }
    // 節
    if (rnd() < 0.6) {
      const kx = x + bw * (0.2 + rnd() * 0.6), ky = rnd() * H;
      const kr = g.createRadialGradient(kx, ky, 0, kx, ky, 0.03 * W);
      kr.addColorStop(0, 'rgba(30,15,8,0.5)'); kr.addColorStop(1, 'rgba(30,15,8,0)');
      g.fillStyle = kr; g.beginPath(); g.ellipse(kx, ky, 0.02 * W, 0.05 * W, 0, 0, TAU); g.fill();
    }
    g.fillStyle = 'rgba(15,8,4,0.7)'; g.fillRect(x - 0.002 * W, 0, 0.004 * W, H);
  }
  // 照明（左上の窓から）とつや
  let gr = g.createLinearGradient(0, 0, W, H);
  gr.addColorStop(0, 'rgba(255,235,210,0.16)'); gr.addColorStop(0.6, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // ランチョンマット（麻）
  const mx = 0.04 * W, my = 0.09 * H, mw = 0.92 * W, mh = 0.80 * H;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 0.02 * W; g.shadowOffsetY = 0.004 * W;
  g.fillStyle = '#b9ab95'; roundRect(g, mx, my, mw, mh, 0.02 * W); g.fill();
  g.restore();
  g.save(); roundRect(g, mx, my, mw, mh, 0.02 * W); g.clip();
  for (let y = my; y < my + mh; y += 2.2 * W / 400) { g.fillStyle = `rgba(${rnd() < 0.5 ? '255,250,240' : '80,65,45'},${0.04 + rnd() * 0.06})`; g.fillRect(mx, y, mw, 1.1 * W / 400); }
  for (let x = mx; x < mx + mw; x += 2.6 * W / 400) { g.fillStyle = `rgba(${rnd() < 0.5 ? '255,250,240' : '80,65,45'},${0.03 + rnd() * 0.05})`; g.fillRect(x, my, 1.1 * W / 400, mh); }
  gr = g.createLinearGradient(mx, my, mx + mw, my + mh);
  gr.addColorStop(0, 'rgba(255,245,230,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = gr; g.fillRect(mx, my, mw, mh);
  g.restore();
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r); g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
function dropShadow(g, W, fn) {
  g.save(); g.shadowColor = 'rgba(20,10,5,0.5)'; g.shadowBlur = 0.035 * W; g.shadowOffsetX = 0.012 * W; g.shadowOffsetY = 0.016 * W; fn(); g.restore();
}
function bowlRim(g, x, y, r, inner, outerCol, innerCol) {
  dropShadow(g, r * 5, () => { g.fillStyle = outerCol; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); });
  // 縁の立体（左上が明るい）
  let gr = g.createLinearGradient(x - r, y - r, x + r, y + r);
  gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  g.fillStyle = innerCol; g.beginPath(); g.arc(x, y, r * inner, 0, TAU); g.fill();
  // 内側は逆に右下が明るい（器の内壁）
  gr = g.createLinearGradient(x - r, y - r, x + r, y + r);
  gr.addColorStop(0, 'rgba(0,0,0,0.30)'); gr.addColorStop(0.55, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.15)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * inner, 0, TAU); g.fill();
}
function drawRice(g, x, y, r, rnd) {
  bowlRim(g, x, y, r, 0.9, '#e7e2d6', '#d9d2c4');
  // 茶碗の柄（藍の線）
  g.strokeStyle = 'rgba(45,70,110,0.55)'; g.lineWidth = r * 0.02;
  g.beginPath(); g.arc(x, y, r * 0.955, 0, TAU); g.stroke();
  // ご飯の山
  const rr = r * 0.8;
  let gr = g.createRadialGradient(x - rr * 0.25, y - rr * 0.3, rr * 0.1, x, y, rr);
  gr.addColorStop(0, '#fbf8f1'); gr.addColorStop(0.7, '#ebe5d8'); gr.addColorStop(1, '#bdb5a6');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
  for (let i = 0; i < 900; i++) {
    const a = rnd() * TAU, d = Math.sqrt(rnd()) * rr * 0.97;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    const rot = rnd() * Math.PI;
    const shade = ((px - x) + (py - y)) / rr * 0.7 + (d / rr) * 0.4; // 右下と縁ほど暗い
    g.save(); g.translate(px, py); g.rotate(rot);
    g.fillStyle = `rgba(110,100,85,${clamp(0.10 + shade * 0.22, 0.04, 0.4)})`;
    g.beginPath(); g.ellipse(rr * 0.008, rr * 0.01, rr * 0.05, rr * 0.022, 0, 0, TAU); g.fill();
    g.fillStyle = `rgba(252,250,244,${0.85 - clamp(shade, 0, 1) * 0.3})`;
    g.beginPath(); g.ellipse(0, 0, rr * 0.048, rr * 0.02, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.beginPath(); g.ellipse(-rr * 0.012, -rr * 0.006, rr * 0.022, rr * 0.006, 0, 0, TAU); g.fill();
    g.restore();
  }
  const rs = g.createRadialGradient(x - rr * 0.3, y - rr * 0.3, rr * 0.2, x, y, rr);
  rs.addColorStop(0, 'rgba(255,255,255,0.08)'); rs.addColorStop(0.7, 'rgba(0,0,0,0)'); rs.addColorStop(1, 'rgba(60,50,40,0.3)');
  g.fillStyle = rs; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
}
function drawMiso(g, x, y, r, rnd, t) {
  bowlRim(g, x, y, r, 0.86, '#2a0f0d', '#5a1a14');
  // 漆のつや
  g.strokeStyle = 'rgba(255,220,200,0.35)'; g.lineWidth = r * 0.04;
  g.beginPath(); g.arc(x, y, r * 0.93, Math.PI * 1.05, Math.PI * 1.45); g.stroke();
  const sr = r * 0.8;
  let gr = g.createRadialGradient(x - sr * 0.2, y - sr * 0.2, sr * 0.1, x, y, sr);
  gr.addColorStop(0, '#b98c55'); gr.addColorStop(0.75, '#9a6c3c'); gr.addColorStop(1, '#6e4825');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, sr, 0, TAU); g.fill();
  g.save(); g.beginPath(); g.arc(x, y, sr, 0, TAU); g.clip();
  // 味噌の雲
  for (let i = 0; i < 40; i++) {
    const a = rnd() * TAU, d = Math.sqrt(rnd()) * sr;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d, cr = sr * (0.1 + rnd() * 0.25);
    const cg = g.createRadialGradient(px, py, 0, px, py, cr);
    cg.addColorStop(0, rnd() < 0.5 ? 'rgba(220,180,120,0.22)' : 'rgba(90,55,25,0.22)'); cg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = cg; g.fillRect(px - cr, py - cr, cr * 2, cr * 2);
  }
  // わかめ
  for (let i = 0; i < 5; i++) {
    const px = x + (rnd() - 0.5) * sr * 1.2, py = y + (rnd() - 0.5) * sr * 1.2;
    g.save(); g.translate(px, py); g.rotate(rnd() * TAU);
    g.fillStyle = 'rgba(28,45,20,0.85)';
    g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(sr * 0.15, -sr * 0.1, sr * 0.25, sr * 0.05, sr * 0.3, -sr * 0.02);
    g.bezierCurveTo(sr * 0.2, sr * 0.12, sr * 0.08, sr * 0.06, 0, 0.0); g.fill();
    g.restore();
  }
  // 豆腐
  for (let i = 0; i < 6; i++) {
    const px = x + (rnd() - 0.5) * sr * 1.1, py = y + (rnd() - 0.5) * sr * 1.1;
    g.save(); g.translate(px, py); g.rotate(rnd() * 0.6);
    const s = sr * 0.17;
    g.fillStyle = 'rgba(80,50,25,0.35)'; roundRect(g, -s / 2 + s * 0.08, -s / 2 + s * 0.1, s, s, s * 0.15); g.fill();
    const tg = g.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    tg.addColorStop(0, '#fbf3df'); tg.addColorStop(1, '#d9c9a6');
    g.fillStyle = tg; roundRect(g, -s / 2, -s / 2, s, s, s * 0.15); g.fill();
    g.restore();
  }
  // ねぎ
  for (let i = 0; i < 14; i++) {
    const px = x + (rnd() - 0.5) * sr * 1.3, py = y + (rnd() - 0.5) * sr * 1.3;
    if (Math.hypot(px - x, py - y) > sr * 0.9) continue;
    const s = sr * (0.04 + rnd() * 0.025);
    g.strokeStyle = 'rgba(90,140,60,0.95)'; g.lineWidth = s * 0.45;
    g.beginPath(); g.arc(px, py, s, 0, TAU); g.stroke();
    g.fillStyle = 'rgba(200,220,150,0.6)'; g.beginPath(); g.arc(px, py, s * 0.6, 0, TAU); g.fill();
  }
  // 表面の照り返し
  const hx = x - sr * 0.35, hy = y - sr * 0.4;
  const hg = g.createRadialGradient(hx, hy, 0, hx, hy, sr * 0.35);
  hg.addColorStop(0, 'rgba(255,250,235,0.35)'); hg.addColorStop(1, 'rgba(255,250,235,0)');
  g.fillStyle = hg; g.fillRect(hx - sr * 0.4, hy - sr * 0.4, sr * 0.8, sr * 0.8);
  g.restore();
}
function drawSalmon(g, x, y, w, h, rnd) {
  // 長角皿
  dropShadow(g, w, () => { g.fillStyle = '#e9e6de'; roundRect(g, x - w / 2, y - h / 2, w, h, h * 0.18); g.fill(); });
  let gr = g.createLinearGradient(x - w / 2, y - h / 2, x + w / 2, y + h / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.4)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = gr; roundRect(g, x - w / 2, y - h / 2, w, h, h * 0.18); g.fill();
  gr = g.createLinearGradient(x - w / 2, y - h / 2, x + w / 2, y + h / 2);
  gr.addColorStop(0, 'rgba(0,0,0,0.10)'); gr.addColorStop(1, 'rgba(255,255,255,0.12)');
  g.fillStyle = gr; roundRect(g, x - w / 2 + w * 0.05, y - h / 2 + h * 0.1, w * 0.9, h * 0.8, h * 0.12); g.fill();
  // 鮭の切り身
  const fx = x - w * 0.08, fy = y;
  const L = w * 0.56, T = h * 0.56;
  g.save(); g.translate(fx, fy); g.rotate(-0.12);
  const shape = () => {
    g.beginPath();
    g.moveTo(-L / 2, -T * 0.25);
    g.bezierCurveTo(-L * 0.3, -T * 0.62, L * 0.25, -T * 0.6, L / 2, -T * 0.32);
    g.bezierCurveTo(L * 0.56, 0, L * 0.45, T * 0.35, L * 0.25, T * 0.45);
    g.bezierCurveTo(0, T * 0.55, -L * 0.35, T * 0.5, -L * 0.52, T * 0.2);
    g.closePath();
  };
  g.save(); g.shadowColor = 'rgba(60,20,5,0.45)'; g.shadowBlur = T * 0.15; g.shadowOffsetX = T * 0.05; g.shadowOffsetY = T * 0.08;
  g.fillStyle = '#d9774e'; shape(); g.fill(); g.restore();
  g.save(); shape(); g.clip();
  gr = g.createLinearGradient(0, -T * 0.6, 0, T * 0.5);
  gr.addColorStop(0, '#f0a070'); gr.addColorStop(0.5, '#e0825a'); gr.addColorStop(1, '#b85a3a');
  g.fillStyle = gr; g.fillRect(-L, -T, L * 2, T * 2);
  // 身の筋（白い脂の層）
  // 身の質感（細かな繊維のむら）
  for (let i = 0; i < 160; i++) {
    const px = (rnd() - 0.5) * L, py = (rnd() - 0.5) * T;
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,200,160,0.12)' : 'rgba(150,60,30,0.10)';
    g.beginPath(); g.ellipse(px, py, T * (0.02 + rnd() * 0.05), T * 0.012, 1.2 + (rnd() - 0.5) * 0.4, 0, TAU); g.fill();
  }
  // 脂の筋（くの字に流れる細い線、まばら）
  for (let i = -3; i <= 3; i++) {
    const ox = i * L * 0.13 + (rnd() - 0.5) * L * 0.05;
    g.strokeStyle = `rgba(255,228,205,${0.12 + rnd() * 0.14})`; g.lineWidth = T * (0.01 + rnd() * 0.012);
    g.beginPath(); g.moveTo(ox - L * 0.03, -T * 0.6);
    g.bezierCurveTo(ox + L * 0.07, -T * 0.25, ox + L * 0.06, T * 0.05, ox - L * 0.01, T * 0.18);
    g.quadraticCurveTo(ox - L * 0.05, T * 0.35, ox - L * 0.02, T * 0.6); g.stroke();
  }
  // 焼けて色の濃い縁
  g.save(); g.lineWidth = T * 0.16; g.strokeStyle = 'rgba(120,45,15,0.35)'; shape(); g.stroke(); g.restore();
  // 焼き目
  for (let i = 0; i < 30; i++) {
    const px = (rnd() - 0.5) * L, py = (rnd() - 0.5) * T;
    const cr = T * (0.05 + rnd() * 0.12);
    const cg = g.createRadialGradient(px, py, 0, px, py, cr);
    cg.addColorStop(0, `rgba(90,35,10,${0.2 + rnd() * 0.3})`); cg.addColorStop(1, 'rgba(90,35,10,0)');
    g.fillStyle = cg; g.fillRect(px - cr, py - cr, cr * 2, cr * 2);
  }
  // 皮（銀灰色、焦げ）
  g.fillStyle = '#5b5653';
  g.beginPath(); g.moveTo(-L, -T); g.lineTo(L, -T); g.lineTo(L, -T * 0.42); g.bezierCurveTo(L * 0.2, -T * 0.52, -L * 0.3, -T * 0.52, -L, -T * 0.22); g.closePath(); g.fill();
  for (let i = 0; i < 18; i++) {
    const px = (rnd() - 0.5) * L, py = -T * (0.45 + rnd() * 0.12);
    g.fillStyle = `rgba(${rnd() < 0.5 ? '20,15,12' : '200,195,190'},${0.3 + rnd() * 0.3})`;
    g.beginPath(); g.ellipse(px, py, T * (0.03 + rnd() * 0.05), T * 0.02, 0, 0, TAU); g.fill();
  }
  // てり
  const hg = g.createRadialGradient(-L * 0.15, -T * 0.15, 0, -L * 0.15, -T * 0.15, L * 0.3);
  hg.addColorStop(0, 'rgba(255,240,220,0.35)'); hg.addColorStop(1, 'rgba(255,240,220,0)');
  g.fillStyle = hg; g.fillRect(-L, -T, L * 2, T * 2);
  g.restore(); g.restore();
  // 大根おろしと大葉
  const dx = x + w * 0.32, dy = y + h * 0.05;
  g.save(); g.translate(dx, dy); g.rotate(0.5);
  g.fillStyle = '#3f6a32'; g.beginPath(); g.ellipse(0, 0, h * 0.2, h * 0.3, 0, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(20,40,15,0.6)'; g.lineWidth = h * 0.012;
  g.beginPath(); g.moveTo(0, -h * 0.28); g.lineTo(0, h * 0.28); g.stroke();
  g.restore();
  const og = g.createRadialGradient(dx - h * 0.04, dy - h * 0.04, 0, dx, dy, h * 0.15);
  og.addColorStop(0, '#fbfaf6'); og.addColorStop(1, '#cfcac0');
  g.fillStyle = og; g.beginPath(); g.ellipse(dx, dy, h * 0.15, h * 0.13, 0, 0, TAU); g.fill();
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '160,155,140'},0.5)`;
    g.fillRect(dx + (rnd() - 0.5) * h * 0.22, dy + (rnd() - 0.5) * h * 0.18, h * 0.012, h * 0.012);
  }
}
function drawSalad(g, x, y, r, rnd) {
  bowlRim(g, x, y, r, 0.9, '#d8d4cc', '#c7c1b6');
  const sr = r * 0.86;
  g.save(); g.beginPath(); g.arc(x, y, sr, 0, TAU); g.clip();
  g.fillStyle = '#2f4520'; g.fillRect(x - sr, y - sr, sr * 2, sr * 2);
  // 葉（重なった不規則な形）
  for (let i = 0; i < 34; i++) {
    const a = rnd() * TAU, d = Math.sqrt(rnd()) * sr * 0.95;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    const s = sr * (0.22 + rnd() * 0.22);
    g.save(); g.translate(px, py); g.rotate(rnd() * TAU);
    const hue = 85 + rnd() * 30, lig = 30 + rnd() * 30;
    const lg = g.createLinearGradient(-s, 0, s, 0);
    lg.addColorStop(0, `hsl(${hue},45%,${lig * 0.7}%)`); lg.addColorStop(0.5, `hsl(${hue},50%,${lig}%)`); lg.addColorStop(1, `hsl(${hue},45%,${lig * 0.6}%)`);
    const n = 16, pts = [];
    for (let k = 0; k < n; k++) {
      const th = k / n * TAU, rr = s * (0.55 + 0.2 * Math.sin(th * 3 + i) + 0.12 * rnd());
      pts.push({ x: Math.cos(th) * rr, y: Math.sin(th) * rr * 0.72 });
    }
    g.save(); g.shadowColor = 'rgba(10,25,5,0.55)'; g.shadowBlur = s * 0.25; g.shadowOffsetX = s * 0.06; g.shadowOffsetY = s * 0.08;
    g.fillStyle = lg; g.beginPath(); smoothClosed(g, pts); g.fill(); g.restore();
    g.strokeStyle = `hsla(${hue},50%,${lig + 18}%,0.35)`; g.lineWidth = s * 0.03;
    g.beginPath(); smoothClosed(g, pts); g.stroke();
    g.strokeStyle = `hsla(${hue},40%,${lig + 25}%,0.5)`; g.lineWidth = s * 0.04;
    g.beginPath(); g.moveTo(-s * 0.5, 0); g.lineTo(s * 0.5, 0); g.stroke();
    g.restore();
  }
  // にんじんの千切り
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const px = x + (rnd() - 0.5) * sr * 1.4, py = y + (rnd() - 0.5) * sr * 1.4, a = rnd() * TAU, l = sr * (0.12 + rnd() * 0.12);
    g.strokeStyle = `rgba(${230 + rnd() * 20},${120 + rnd() * 30},40,0.95)`; g.lineWidth = sr * 0.025;
    g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke();
  }
  g.lineCap = 'butt';
  // きゅうり
  for (let i = 0; i < 5; i++) {
    const px = x + (rnd() - 0.5) * sr * 1.2, py = y + (rnd() - 0.5) * sr * 1.2, s = sr * 0.15;
    g.fillStyle = '#2f4a22'; g.beginPath(); g.arc(px, py, s, 0, TAU); g.fill();
    const cg = g.createRadialGradient(px, py, 0, px, py, s * 0.9);
    cg.addColorStop(0, '#e1ebc0'); cg.addColorStop(1, '#a9c47e');
    g.fillStyle = cg; g.beginPath(); g.arc(px, py, s * 0.85, 0, TAU); g.fill();
    g.fillStyle = 'rgba(200,210,160,0.9)';
    for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(px + Math.cos(k * 2.1) * s * 0.3, py + Math.sin(k * 2.1) * s * 0.3, s * 0.1, s * 0.05, k * 2.1, 0, TAU); g.fill(); }
  }
  // トマト
  for (let i = 0; i < 4; i++) {
    const px = x + (rnd() - 0.5) * sr * 1.1, py = y + (rnd() - 0.5) * sr * 1.1, s = sr * 0.2;
    g.save(); g.translate(px, py); g.rotate(rnd() * TAU);
    // くし形切り: 外の皮は弧、内側は種のゼリー
    const wedge = () => { g.beginPath(); g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * 1.15, s, 0); g.quadraticCurveTo(0, -s * 0.25, -s, 0); g.closePath(); };
    g.save(); g.translate(s * 0.08, s * 0.12); g.fillStyle = 'rgba(30,20,5,0.45)'; wedge(); g.fill(); g.restore();
    const tg = g.createLinearGradient(0, -s * 0.6, 0, 0);
    tg.addColorStop(0, '#c9302a'); tg.addColorStop(1, '#e0553b');
    g.fillStyle = tg; wedge(); g.fill();
    g.fillStyle = 'rgba(245,150,90,0.75)';
    g.beginPath(); g.moveTo(-s * 0.7, -s * 0.06); g.quadraticCurveTo(0, -s * 0.55, s * 0.7, -s * 0.06); g.quadraticCurveTo(0, -s * 0.22, -s * 0.7, -s * 0.06); g.fill();
    g.fillStyle = 'rgba(235,220,150,0.9)';
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.ellipse(k * s * 0.22, -s * 0.24 + Math.abs(k) * s * 0.04, s * 0.05, s * 0.03, 0, 0, TAU); g.fill(); }
    g.strokeStyle = 'rgba(255,230,220,0.55)'; g.lineWidth = s * 0.05;
    g.beginPath(); g.moveTo(-s * 0.5, -s * 0.42); g.quadraticCurveTo(-s * 0.1, -s * 0.6, s * 0.2, -s * 0.56); g.stroke();
    g.restore();
  }
  // ボウルの縁が落とす影
  const ig = g.createRadialGradient(x - sr * 0.15, y - sr * 0.15, sr * 0.6, x, y, sr);
  ig.addColorStop(0, 'rgba(0,0,0,0)'); ig.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = ig; g.fillRect(x - sr, y - sr, sr * 2, sr * 2);
  g.restore();
}
function drawGeneric(g, x, y, r, rnd) {
  bowlRim(g, x, y, r, 0.82, '#e5e1d8', '#d6d0c4');
  for (let i = 0; i < 8; i++) {
    const a = rnd() * TAU, d = rnd() * r * 0.45;
    g.fillStyle = `hsl(${20 + rnd() * 40},40%,${35 + rnd() * 20}%)`;
    g.beginPath(); g.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.18, r * 0.12, rnd() * 3, 0, TAU); g.fill();
  }
}
function drawChopsticks(g, W, H) {
  const y = 0.83 * H;
  // 箸置き
  g.fillStyle = '#8a8f94'; roundRect(g, 0.7 * W, y - 0.006 * H, 0.06 * W, 0.022 * H, 0.008 * W); g.fill();
  for (const dy of [0, 0.012]) {
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 0.012 * W; g.shadowOffsetX = 0.006 * W; g.shadowOffsetY = 0.008 * W;
    const gr = g.createLinearGradient(0, y + dy * H - 0.004 * H, 0, y + dy * H + 0.004 * H);
    gr.addColorStop(0, '#7a4f32'); gr.addColorStop(0.5, '#4a2c1a'); gr.addColorStop(1, '#2a180e');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(0.16 * W, y + dy * H - 0.002 * H); g.lineTo(0.86 * W, y + dy * H - 0.0045 * H); g.lineTo(0.86 * W, y + dy * H + 0.0045 * H); g.lineTo(0.16 * W, y + dy * H + 0.002 * H); g.closePath(); g.fill();
    g.restore();
  }
}
function buildFood(W, H, dpr, dishes, angle) {
  const rnd = mulberry32(5150);
  const out = mkCanvas(W * dpr, H * dpr);
  const g = out.getContext('2d');
  g.scale(dpr, dpr);
  drawTable(g, W, H, rnd);
  const slots = {
    salad: (gg) => drawSalad(gg, 0.5 * W, 0.235 * H, 0.27 * W, rnd),
    salmon: (gg) => drawSalmon(gg, 0.5 * W, 0.46 * H, 0.82 * W, 0.34 * W, rnd),
    rice: (gg) => drawRice(gg, 0.285 * W, 0.67 * H, 0.215 * W, rnd),
    miso: (gg) => drawMiso(gg, 0.72 * W, 0.665 * H, 0.215 * W, rnd),
  };
  const spare = [[0.25 * W, 0.12 * H], [0.75 * W, 0.12 * H], [0.5 * W, 0.92 * H]];
  let si = 0;
  if (angle !== 'top') { g.save(); g.translate(0, H * 0.06); g.scale(1, 0.88); }
  for (const name of dishes) {
    if (slots[name]) slots[name](g);
    else if (si < spare.length) { const [x, y] = spare[si++]; drawGeneric(g, x, y, 0.13 * W, rnd); }
  }
  drawChopsticks(g, W, H);
  if (angle !== 'top') g.restore();
  // 室内光の色かぶりと周辺減光
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = 'rgba(255,200,140,0.06)'; g.fillRect(0, 0, out.width, out.height);
  return out;
}

export function drawFoodScene(ctx, { width, height, dishes = ['rice', 'miso', 'salmon', 'salad'], t = 0, angle = 'top' } = {}) {
  const W = width, H = height;
  const dpr = getDpr(ctx);
  const img = cacheGet(`food|${W}|${H}|${dpr.toFixed(3)}|${dishes.join(',')}|${angle}`, () => buildFood(W, H, dpr, dishes, angle));
  const { overlay } = roomAssets(W, H, dpr);
  // 手持ちのわずかな揺れ
  const sx = 0.6 * Math.sin(t * 1.3) + 0.3 * Math.sin(t * 3.1), sy = 0.6 * Math.cos(t * 1.1) + 0.3 * Math.sin(t * 2.3 + 1);
  ctx.save();
  ctx.translate(W / 2 + sx, H / 2 + sy); ctx.scale(1.01, 1.01); ctx.translate(-W / 2, -H / 2);
  ctx.drawImage(img, 0, 0, W, H);
  // 味噌汁の湯気
  if (dishes.includes('miso')) {
    const mx = 0.72 * W, my = (angle === 'top' ? 0.665 * H : 0.06 * H + 0.665 * H * 0.88);
    for (let i = 0; i < 3; i++) {
      const ph = t * 0.6 + i * 2.1;
      const px = mx + Math.sin(ph) * 0.05 * W, py = my + Math.cos(ph * 0.8) * 0.04 * W;
      const r = 0.09 * W * (1 + 0.2 * Math.sin(ph * 1.7));
      const sg = ctx.createRadialGradient(px, py, 0, px, py, r);
      sg.addColorStop(0, 'rgba(255,255,255,0.07)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg; ctx.fillRect(px - r, py - r, r * 2, r * 2);
    }
  }
  ctx.restore();
  ctx.save(); ctx.globalAlpha = 0.6; ctx.drawImage(overlay, 0, 0, W, H); ctx.restore();
}
