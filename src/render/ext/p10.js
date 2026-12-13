// ペルソナ 10（家電操作）の模擬の映像: ローテーブルに置いたオーディオのリモコンを真上から撮る絵。依存なし・外部画像なし。
//   drawRemoteScene(ctx, {width, height, t, blur})  カメラ映像（手持ちの揺れつき）。blur 0..1 でリモコンの外をぼかす（送る前の加工）
//   REMOTE                                           枠の中のリモコンの位置（0..1 の比）。ボタンの枠（keys の x,y,w,h）はこの中の比
//   remoteKeyRect(k, W, H)                           ボタンの枠を画面の座標に
// 机の木目・マグカップ・雑誌の角・窓からの光（左上）と影で、平らな図ではなく写真に寄せる。

export const REMOTE = { x: 0.31, y: 0.2, w: 0.38, h: 0.58 };
const PRINT = [
  { label: 'POWER', x: 0.5, y: 0.11, w: 0.2, h: 0.07, round: true, red: true },
  { label: 'INPUT', x: 0.25, y: 0.25, w: 0.22, h: 0.06 }, { label: 'MUTE', x: 0.75, y: 0.25, w: 0.22, h: 0.06 },
  { label: 'VOL +', x: 0.5, y: 0.38, w: 0.26, h: 0.07 }, { label: 'VOL −', x: 0.5, y: 0.56, w: 0.26, h: 0.07 },
  { label: 'BACK', x: 0.25, y: 0.47, w: 0.2, h: 0.06 }, { label: 'ENTER', x: 0.75, y: 0.47, w: 0.2, h: 0.06 },
  { label: 'BASS', x: 0.3, y: 0.72, w: 0.22, h: 0.06 }, { label: 'TREBLE', x: 0.7, y: 0.72, w: 0.22, h: 0.06, worn: true },
];

function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function mk(w, h) { const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }); return c; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }

export function remoteKeyRect(k, W, H) {
  const rx = REMOTE.x * W, ry = REMOTE.y * H, rw = REMOTE.w * W, rh = REMOTE.h * H;
  return { x: rx + (k.x - k.w / 2) * rw, y: ry + (k.y - k.h / 2) * rh, w: k.w * rw, h: k.h * rh };
}

const cache = new Map();
function still(W, H, dpr) {
  const key = `${W}x${H}@${dpr}`;
  if (cache.has(key)) return cache.get(key);
  const cv = mk(Math.ceil(W * dpr), Math.ceil(H * dpr));
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const r = rng(10);
  // 机（明るいオーク）。板 3 枚、木目は細い波線
  g.fillStyle = '#b48a5e'; g.fillRect(0, 0, W, H);
  const bw = W / 2.6;
  for (let x = -bw * 0.3; x < W; x += bw) {
    const tone = (r() - 0.5) * 0.12;
    g.fillStyle = tone > 0 ? `rgba(255,230,190,${tone})` : `rgba(60,30,10,${-tone})`; g.fillRect(x, 0, bw, H);
    for (let s = 0; s < 46; s++) {
      const x0 = x + r() * bw, amp = (2 + r() * 7), fr = 1 + r() * 3, ph = r() * 6.28;
      g.strokeStyle = r() < 0.75 ? `rgba(90,52,22,${0.06 + r() * 0.12})` : `rgba(255,236,205,${0.05 + r() * 0.06})`;
      g.lineWidth = 0.6 + r() * 1.4; g.beginPath();
      for (let y = 0; y <= H; y += 12) { const xx = x0 + amp * Math.sin((y / H) * fr * 6.28 + ph); y ? g.lineTo(xx, y) : g.moveTo(xx, y); }
      g.stroke();
    }
    g.fillStyle = 'rgba(50,25,8,0.55)'; g.fillRect(x - 1, 0, 2, H);
  }
  // 雑誌の角（左下）
  g.save(); g.translate(W * -0.06, H * 0.8); g.rotate(-0.16);
  g.shadowColor = 'rgba(40,20,5,0.35)'; g.shadowBlur = 18; g.shadowOffsetY = 6;
  g.fillStyle = '#ecebe6'; g.fillRect(0, 0, W * 0.5, H * 0.3); g.shadowColor = 'transparent';
  g.fillStyle = '#3c5872'; g.fillRect(W * 0.04, H * 0.03, W * 0.3, H * 0.08);
  g.fillStyle = 'rgba(60,60,60,0.35)'; for (let i = 0; i < 9; i++) g.fillRect(W * 0.04, H * (0.14 + i * 0.016), W * (0.34 - (i % 3) * 0.05), 2.2);
  g.restore();
  // マグカップ（右上、真上から）
  const mx = W * 0.92, my = H * 0.1, mr = W * 0.16;
  g.save(); g.shadowColor = 'rgba(40,20,5,0.45)'; g.shadowBlur = 22; g.shadowOffsetX = 8; g.shadowOffsetY = 12;
  g.fillStyle = '#e9e4da'; g.beginPath(); g.arc(mx, my, mr, 0, 6.29); g.fill(); g.restore();
  g.fillStyle = '#d9d2c4'; g.beginPath(); g.arc(mx, my, mr * 0.82, 0, 6.29); g.fill();
  const cof = g.createRadialGradient(mx - mr * 0.2, my - mr * 0.2, 2, mx, my, mr * 0.8);
  cof.addColorStop(0, '#6b3f22'); cof.addColorStop(1, '#2e180b');
  g.fillStyle = cof; g.beginPath(); g.arc(mx, my, mr * 0.78, 0, 6.29); g.fill();
  g.fillStyle = 'rgba(255,240,220,0.25)'; g.beginPath(); g.ellipse(mx - mr * 0.3, my - mr * 0.25, mr * 0.18, mr * 0.07, -0.6, 0, 6.29); g.fill();
  // リモコンの影と本体
  const rx = REMOTE.x * W, ry = REMOTE.y * H, rw = REMOTE.w * W, rh = REMOTE.h * H;
  g.save(); g.shadowColor = 'rgba(30,14,4,0.55)'; g.shadowBlur = 26; g.shadowOffsetX = 10; g.shadowOffsetY = 16;
  rr(g, rx, ry, rw, rh, rw * 0.22); g.fillStyle = '#26282c'; g.fill(); g.restore();
  const body = g.createLinearGradient(rx, ry, rx + rw, ry + rh);
  body.addColorStop(0, '#3b3e44'); body.addColorStop(0.45, '#2a2d32'); body.addColorStop(1, '#1d1f23');
  rr(g, rx, ry, rw, rh, rw * 0.22); g.fillStyle = body; g.fill();
  // 縁の光（左上の窓から）
  g.save(); rr(g, rx + 1.5, ry + 1.5, rw - 3, rh - 3, rw * 0.21); g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 2; g.stroke(); g.restore();
  // 赤外線の窓
  rr(g, rx + rw * 0.34, ry + rh * 0.015, rw * 0.32, rh * 0.025, 4); g.fillStyle = '#121316'; g.fill();
  // ボタンと印刷の文字
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  for (const k of PRINT) {
    const b = remoteKeyRect(k, W, H);
    if (k.round) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rad = Math.min(b.w, b.h) * 0.55;
      const gr = g.createRadialGradient(cx - rad * 0.3, cy - rad * 0.3, 1, cx, cy, rad);
      gr.addColorStop(0, '#e2664f'); gr.addColorStop(1, '#a8301f');
      g.save(); g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 4; g.shadowOffsetY = 2; g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, rad, 0, 6.29); g.fill(); g.restore();
    } else {
      const gr = g.createLinearGradient(0, b.y, 0, b.y + b.h);
      gr.addColorStop(0, '#5a5e65'); gr.addColorStop(1, '#41444a');
      g.save(); g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 4; g.shadowOffsetY = 2; rr(g, b.x, b.y, b.w, b.h, b.h * 0.45); g.fillStyle = gr; g.fill(); g.restore();
      g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1; rr(g, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, b.h * 0.45); g.stroke();
    }
    g.font = `600 ${Math.max(7, rw * 0.062)}px "Inter", "Helvetica Neue", Arial, sans-serif`;
    g.fillStyle = k.worn ? 'rgba(230,230,225,0.28)' : 'rgba(236,236,232,0.86)';
    g.fillText(k.label, b.x + b.w / 2, b.y - rh * 0.012);
  }
  // 下の飾りの文字
  g.font = `500 ${Math.max(6, rw * 0.05)}px "Inter", Arial, sans-serif`; g.fillStyle = 'rgba(230,230,225,0.45)';
  g.fillText('AUDIO SYSTEM', rx + rw / 2, ry + rh * 0.93);
  // 窓の光（左上から明るく、右下へ落ちる）と周辺減光
  const light = g.createLinearGradient(0, 0, W, H);
  light.addColorStop(0, 'rgba(255,246,228,0.22)'); light.addColorStop(0.5, 'rgba(255,246,228,0)'); light.addColorStop(1, 'rgba(20,8,0,0.25)');
  g.fillStyle = light; g.fillRect(0, 0, W, H);
  const vig = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.38)');
  g.fillStyle = vig; g.fillRect(0, 0, W, H);
  cache.set(key, cv);
  return cv;
}

/** カメラ映像。t は秒。blur は送る前の加工の強さ（0..1）。shake=false で止めた写真 */
export function drawRemoteScene(ctx, { width: W, height: H, t = 0, blur = 0, shake = true }) {
  const dpr = (() => { try { const m = ctx.getTransform(); return Math.max(1, Math.hypot(m.a, m.b)); } catch { return 1; } })();
  const img = still(W, H, Math.min(2, dpr));
  const dx = shake ? Math.sin(t * 1.3) * 3 + Math.sin(t * 3.1) * 1.2 : 0, dy = shake ? Math.cos(t * 1.1) * 3 + Math.sin(t * 2.3) * 1 : 0;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  if (blur > 0) {
    ctx.filter = `blur(${(blur * 14).toFixed(1)}px) saturate(${1 - blur * 0.35})`;
    ctx.drawImage(img, -12 + dx, -12 + dy, W + 24, H + 24);
    ctx.filter = 'none';
    // リモコンだけ元のまま
    const pad = 10;
    ctx.save(); rr(ctx, REMOTE.x * W - pad, REMOTE.y * H - pad, REMOTE.w * W + pad * 2, REMOTE.h * H + pad * 2, REMOTE.w * W * 0.25); ctx.clip();
    ctx.drawImage(img, dx - 0, dy - 0, W, H); ctx.restore();
  } else {
    ctx.drawImage(img, -8 + dx, -8 + dy, W + 16, H + 16);
  }
  ctx.restore();
}
