// p06 ひび帳の「写真」の模擬。日記に貼る写真（夕焼け・川・喫茶店のカップ・机・夜の駅・落ち葉・本・神社・雨の窓・公園・霜の屋根・料理）を
// canvas に手続きで描く。同じ (scene, seed) なら同じ絵。安っぽい記号の絵にしないよう、光・影・粒子・周辺減光まで描く。
import { drawFoodScene } from '../scene.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const lerp = (a, b, t) => a + (b - a) * t;
function vgrad(ctx, h, stops) { const g = ctx.createLinearGradient(0, 0, 0, h); for (const [o, c] of stops) g.addColorStop(o, c); return g; }
function glow(ctx, x, y, r, color, a = 1) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.globalAlpha = a; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1; }
function finish(ctx, w, h, R, { grain = 0.05, vignette = 0.35 } = {}) {
  const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${vignette})`);
  ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
  const n = Math.round(w * h / 90);
  for (let i = 0; i < n; i++) { ctx.fillStyle = R() < 0.5 ? `rgba(255,255,255,${grain * R()})` : `rgba(0,0,0,${grain * R()})`; ctx.fillRect(R() * w, R() * h, 1, 1); }
}
function branch(ctx, x, y, ang, len, wd, R, depth) {
  if (depth <= 0 || len < 2) return;
  const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
  ctx.lineWidth = wd; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
  const n = 2 + (R() < 0.4 ? 1 : 0);
  for (let i = 0; i < n; i++) branch(ctx, x2, y2, ang + (R() - 0.5) * 1.1, len * (0.62 + R() * 0.18), wd * 0.66, R, depth - 1);
}

const SCENES = {
  sky(ctx, w, h, R) {
    ctx.fillStyle = vgrad(ctx, h, [[0, '#1E2B55'], [0.38, '#5B4C7A'], [0.62, '#E0866A'], [0.8, '#F6C27D'], [1, '#F8D9A0']]); ctx.fillRect(0, 0, w, h);
    glow(ctx, w * (0.3 + R() * 0.4), h * 0.78, w * 0.5, 'rgba(255,214,150,0.9)', 0.8);
    for (let i = 0; i < 7; i++) { const y = h * (0.2 + R() * 0.45), x = R() * w; ctx.fillStyle = `rgba(255,${170 + R() * 40 | 0},${150 + R() * 40 | 0},${0.12 + R() * 0.18})`; ctx.beginPath(); ctx.ellipse(x, y, w * (0.2 + R() * 0.3), h * 0.012 + R() * h * 0.015, -0.05, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#17141C';
    let x = -10; const base = h * 0.84;
    while (x < w) { const bw = w * (0.08 + R() * 0.12), bh = h * (0.05 + R() * 0.12); ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x, base - bh); if (R() < 0.5) { ctx.lineTo(x + bw / 2, base - bh - h * 0.04); } ctx.lineTo(x + bw, base - bh); ctx.lineTo(x + bw, base); ctx.fill(); x += bw; }
    ctx.fillRect(0, base, w, h - base);
    ctx.strokeStyle = '#17141C'; ctx.lineWidth = Math.max(2, w * 0.012);
    const px = w * (0.15 + R() * 0.2); ctx.beginPath(); ctx.moveTo(px, h); ctx.lineTo(px, h * 0.42); ctx.stroke();
    ctx.lineWidth = 1.2; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(px, h * (0.45 + i * 0.02)); ctx.quadraticCurveTo(w * 0.6, h * (0.52 + i * 0.03), w + 10, h * (0.47 + i * 0.025)); ctx.stroke(); }
    return { vignette: 0.3 };
  },
  river(ctx, w, h, R) {
    ctx.fillStyle = vgrad(ctx, h, [[0, '#9FB8CF'], [0.45, '#E6D9C3'], [0.55, '#C9B48E'], [1, '#6E6648']]); ctx.fillRect(0, 0, w, h);
    const hz = h * 0.5;
    for (let i = 0; i < 40; i++) { ctx.fillStyle = `rgba(${60 + R() * 30 | 0},${70 + R() * 30 | 0},${50 + R() * 20 | 0},0.5)`; ctx.beginPath(); ctx.ellipse(R() * w, hz - R() * h * 0.06, w * 0.06, h * 0.035, 0, 0, Math.PI * 2); ctx.fill(); }
    const wg = ctx.createLinearGradient(0, hz, 0, h * 0.8); wg.addColorStop(0, '#8FA6B8'); wg.addColorStop(1, '#4F6676');
    ctx.fillStyle = wg; ctx.beginPath(); ctx.moveTo(0, hz + h * 0.02); ctx.lineTo(w, hz + h * 0.015); ctx.lineTo(w, h * 0.72); ctx.quadraticCurveTo(w * 0.5, h * 0.82, 0, h * 0.8); ctx.fill();
    for (let i = 0; i < 26; i++) { const y = lerp(hz + 8, h * 0.76, R()); ctx.strokeStyle = `rgba(255,255,255,${0.15 + R() * 0.25})`; ctx.lineWidth = 1; ctx.beginPath(); const x = R() * w; ctx.moveTo(x, y); ctx.lineTo(x + w * (0.05 + R() * 0.12), y); ctx.stroke(); }
    ctx.fillStyle = '#7A6B45'; ctx.beginPath(); ctx.moveTo(0, h * 0.8); ctx.quadraticCurveTo(w * 0.5, h * 0.83, w, h * 0.72); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fill();
    for (let i = 0; i < 160; i++) { ctx.fillStyle = `rgba(${200 + R() * 40 | 0},${160 + R() * 40 | 0},${40 + R() * 30 | 0},${0.5 + R() * 0.4})`; ctx.fillRect(R() * w, h * 0.8 + R() * h * 0.2, 2.5, 1.5); }
    ctx.strokeStyle = 'rgba(40,32,26,0.92)';
    for (let k = 0; k < 2; k++) { const tx = k === 0 ? w * (0.12 + R() * 0.1) : w * (0.72 + R() * 0.14); branch(ctx, tx, h * 0.92, -Math.PI / 2 + (R() - 0.5) * 0.2, h * 0.22, w * 0.03, R, 7); }
    return { vignette: 0.28 };
  },
  cafe(ctx, w, h, R) {
    ctx.fillStyle = vgrad(ctx, h, [[0, '#7A5236'], [1, '#4E321F']]); ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { ctx.strokeStyle = `rgba(30,18,10,${0.1 + R() * 0.2})`; ctx.lineWidth = 1 + R() * 2; const y = R() * h; ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(w * 0.3, y + (R() - 0.5) * 10, w * 0.7, y + (R() - 0.5) * 10, w, y + (R() - 0.5) * 6); ctx.stroke(); }
    glow(ctx, w * 0.2, h * 0.1, w * 0.8, 'rgba(255,220,170,0.35)');
    const cx = w * (0.46 + (R() - 0.5) * 0.08), cy = h * 0.54, r = Math.min(w, h) * 0.3;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = r * 0.35; ctx.shadowOffsetX = r * 0.12; ctx.shadowOffsetY = r * 0.14;
    ctx.fillStyle = '#EDE7DE'; ctx.beginPath(); ctx.arc(cx, cy, r * 1.32, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.08)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, r * 1.1, 0, Math.PI * 2); ctx.stroke();
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = r * 0.15; ctx.shadowOffsetX = r * 0.06; ctx.shadowOffsetY = r * 0.08;
    ctx.fillStyle = '#F7F3EC'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#F7F3EC'; ctx.beginPath(); ctx.ellipse(cx + r * 1.08, cy + r * 0.1, r * 0.3, r * 0.14, 0.15, 0, Math.PI * 2); ctx.fill();
    const cg = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.2, r * 0.1, cx, cy, r * 0.84);
    cg.addColorStop(0, '#9A6A43'); cg.addColorStop(0.7, '#6B4325'); cg.addColorStop(1, '#3E2412');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(248,236,215,0.92)'; ctx.beginPath();
    const s = r * 0.42; ctx.moveTo(cx, cy + s * 0.75); ctx.bezierCurveTo(cx - s * 1.3, cy - s * 0.1, cx - s * 0.55, cy - s * 1.05, cx, cy - s * 0.38); ctx.bezierCurveTo(cx + s * 0.55, cy - s * 1.05, cx + s * 1.3, cy - s * 0.1, cx, cy + s * 0.75); ctx.fill();
    ctx.strokeStyle = 'rgba(107,67,37,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx, cy - s * 0.38); ctx.lineTo(cx, cy + s * 0.75); ctx.stroke();
    glow(ctx, cx - r * 0.35, cy - r * 0.4, r * 0.3, 'rgba(255,255,255,0.35)');
    ctx.fillStyle = '#B9B1A6'; ctx.save(); ctx.translate(cx - r * 1.15, cy + r * 0.55); ctx.rotate(-0.6); ctx.beginPath(); ctx.ellipse(0, 0, r * 0.12, r * 0.07, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(0, -r * 0.025, r * 0.75, r * 0.05); ctx.restore();
    return { vignette: 0.4 };
  },
  desk(ctx, w, h, R) {
    ctx.fillStyle = vgrad(ctx, h, [[0, '#C9C2B6'], [1, '#A39A8C']]); ctx.fillRect(0, 0, w, h);
    glow(ctx, w * 0.8, h * 0.15, w * 0.7, 'rgba(255,250,235,0.45)');
    const shadow = (fn, b = 18) => { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = b; ctx.shadowOffsetX = 6; ctx.shadowOffsetY = 8; fn(); ctx.restore(); };
    ctx.save(); ctx.translate(w * 0.36, h * 0.42); ctx.rotate(-0.12 + (R() - 0.5) * 0.08);
    shadow(() => { ctx.fillStyle = '#2E3238'; ctx.fillRect(-w * 0.3, -h * 0.2, w * 0.6, h * 0.4); });
    ctx.fillStyle = '#20374F'; ctx.fillRect(-w * 0.27, -h * 0.17, w * 0.54, h * 0.25);
    for (let i = 0; i < 6; i++) { ctx.fillStyle = `rgba(200,225,255,${0.2 + R() * 0.3})`; ctx.fillRect(-w * 0.24, -h * 0.14 + i * h * 0.035, w * (0.18 + R() * 0.25), h * 0.012); }
    ctx.fillStyle = '#3C4148'; ctx.fillRect(-w * 0.27, h * 0.1, w * 0.54, h * 0.08);
    ctx.restore();
    ctx.save(); ctx.translate(w * 0.75, h * 0.72); ctx.rotate(0.2);
    shadow(() => { ctx.fillStyle = '#F4F1EA'; ctx.fillRect(-w * 0.17, -h * 0.17, w * 0.34, h * 0.34); });
    ctx.strokeStyle = 'rgba(80,110,160,0.35)'; ctx.lineWidth = 1; for (let i = 1; i < 9; i++) { ctx.beginPath(); ctx.moveTo(-w * 0.15, -h * 0.17 + i * h * 0.037); ctx.lineTo(w * 0.15, -h * 0.17 + i * h * 0.037); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(40,40,50,0.6)'; ctx.lineWidth = 1.3; for (let i = 1; i < 6; i++) { ctx.beginPath(); let x = -w * 0.14; ctx.moveTo(x, -h * 0.17 + i * h * 0.037 - 3); while (x < w * (0.02 + R() * 0.1)) { x += 4; ctx.lineTo(x, -h * 0.17 + i * h * 0.037 - 3 - R() * 4); } ctx.stroke(); }
    ctx.restore();
    ctx.save(); ctx.translate(w * 0.82, h * 0.2); shadow(() => { ctx.fillStyle = '#E9E4DA'; ctx.beginPath(); ctx.arc(0, 0, w * 0.08, 0, Math.PI * 2); ctx.fill(); }, 12);
    ctx.fillStyle = '#5A3A22'; ctx.beginPath(); ctx.arc(0, 0, w * 0.062, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.save(); ctx.translate(w * 0.5, h * 0.86); ctx.rotate(-0.4); ctx.fillStyle = '#1F3A5F'; ctx.fillRect(0, 0, w * 0.22, h * 0.018); ctx.fillStyle = '#C9A35A'; ctx.fillRect(w * 0.2, 0, w * 0.03, h * 0.018); ctx.restore();
    return { vignette: 0.3 };
  },
  night(ctx, w, h, R) {
    ctx.fillStyle = vgrad(ctx, h, [[0, '#0B1024'], [0.6, '#1C1E3A'], [1, '#2A2230']]); ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) { const bx = R() * w, bw = w * (0.15 + R() * 0.2), bh = h * (0.3 + R() * 0.4); ctx.fillStyle = '#121326'; ctx.fillRect(bx, h - bh, bw, bh); for (let y = h - bh + 8; y < h - 10; y += 9) for (let x = bx + 5; x < bx + bw - 5; x += 8) if (R() < 0.35) { ctx.fillStyle = `rgba(255,${200 + R() * 40 | 0},${120 + R() * 60 | 0},${0.4 + R() * 0.5})`; ctx.fillRect(x, y, 4, 5); } }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 46; i++) { const x = R() * w, y = h * (0.15 + R() * 0.6), r = 4 + R() * w * 0.05; const warm = R() < 0.7; glow(ctx, x, y, r, warm ? `rgba(255,${190 + R() * 50 | 0},${110 + R() * 60 | 0},0.55)` : 'rgba(170,210,255,0.45)'); }
    for (let k = 0; k < 2; k++) { ctx.strokeStyle = 'rgba(255,230,170,0.25)'; ctx.lineWidth = 1; ctx.beginPath(); const y0 = h * (0.2 + k * 0.2); ctx.moveTo(0, y0); ctx.quadraticCurveTo(w / 2, y0 + h * 0.12, w, y0); ctx.stroke(); for (let i = 0; i <= 24; i++) { const t = i / 24, x = t * w, y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * (y0 + h * 0.12) + t * t * y0; glow(ctx, x, y, 5, 'rgba(255,236,190,0.9)'); } }
    ctx.globalCompositeOperation = 'source-over';
    return { vignette: 0.45, grain: 0.08 };
  },
  food(ctx, w, h, R) { ctx.save(); ctx.scale(w / 402, h / 402); drawFoodScene(ctx, { width: 402, height: 402, t: R() * 9, dishes: ['rice', 'miso', 'salmon', 'salad'] }); ctx.restore(); return { vignette: 0.2, grain: 0.03 }; },
  leaves(ctx, w, h, R) {
    ctx.fillStyle = '#6F5A3A'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 140; i++) {
      const x = R() * w, y = R() * h, s = w * (0.05 + R() * 0.05), a = R() * Math.PI * 2;
      const col = R() < 0.8 ? `hsl(${44 + R() * 10},${78 + R() * 15}%,${48 + R() * 16}%)` : `hsl(${30 + R() * 10},60%,${38 + R() * 10}%)`;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 2;
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-s * 0.9, -s * 0.8); ctx.quadraticCurveTo(-s * 0.2, -s * 1.35, 0, -s * 1.05); ctx.quadraticCurveTo(s * 0.2, -s * 1.35, s * 0.9, -s * 0.8); ctx.closePath(); ctx.fill();
      ctx.shadowColor = 'transparent'; ctx.strokeStyle = 'rgba(120,90,20,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, s * 0.45); ctx.stroke();
      ctx.restore();
    }
    glow(ctx, w * 0.7, h * 0.2, w * 0.6, 'rgba(255,240,200,0.25)');
    return { vignette: 0.35 };
  },
  book(ctx, w, h, R) {
    ctx.fillStyle = '#8C8A86'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 6) for (let x = (y / 6) % 2 ? 0 : 4; x < w; x += 8) { ctx.fillStyle = `rgba(255,255,255,${0.05 + R() * 0.05})`; ctx.beginPath(); ctx.ellipse(x, y, 3, 2.2, 0.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.save(); ctx.translate(w / 2, h * 0.52); ctx.rotate(-0.08 + (R() - 0.5) * 0.1);
    ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10;
    for (const sgn of [-1, 1]) { ctx.fillStyle = '#F5EFE2'; ctx.beginPath(); ctx.moveTo(0, -h * 0.3); ctx.quadraticCurveTo(sgn * w * 0.2, -h * 0.34, sgn * w * 0.4, -h * 0.3); ctx.lineTo(sgn * w * 0.4, h * 0.3); ctx.quadraticCurveTo(sgn * w * 0.2, h * 0.26, 0, h * 0.3); ctx.fill(); }
    ctx.shadowColor = 'transparent';
    const gg = ctx.createLinearGradient(-w * 0.06, 0, w * 0.06, 0); gg.addColorStop(0, 'rgba(0,0,0,0)'); gg.addColorStop(0.5, 'rgba(0,0,0,0.22)'); gg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = gg; ctx.fillRect(-w * 0.06, -h * 0.3, w * 0.12, h * 0.6);
    for (const sgn of [-1, 1]) for (let col = 0; col < 9; col++) { const x = sgn * (w * 0.06 + col * w * 0.035); ctx.fillStyle = 'rgba(60,55,50,0.45)'; for (let y = -h * 0.24; y < h * 0.22; y += 6) if (R() < 0.92) ctx.fillRect(x, y, 2.2, 3.4); }
    ctx.restore();
    return { vignette: 0.4 };
  },
  shrine(ctx, w, h, R) {
    ctx.fillStyle = vgrad(ctx, h, [[0, '#A9C7E3'], [0.7, '#E8EEF0'], [1, '#D8D2C2']]); ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) { const x = R() * w, y = h * (0.15 + R() * 0.4); ctx.fillStyle = R() < 0.5 ? `hsla(${45 + R() * 8},80%,${50 + R() * 12}%,0.85)` : `hsla(${110 + R() * 30},25%,${28 + R() * 10}%,0.85)`; ctx.beginPath(); ctx.arc(x, y, w * (0.04 + R() * 0.05), 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = vgrad(ctx, h, [[0.6, '#B7AE9C'], [1, '#8D846F']]); ctx.beginPath(); ctx.moveTo(w * 0.42, h * 0.62); ctx.lineTo(w * 0.58, h * 0.62); ctx.lineTo(w * 0.9, h); ctx.lineTo(w * 0.1, h); ctx.fill();
    const c = '#C8442E', cd = '#8E2A1B';
    ctx.fillStyle = c; ctx.fillRect(w * 0.26, h * 0.26, w * 0.045, h * 0.4); ctx.fillRect(w * 0.695, h * 0.26, w * 0.045, h * 0.4);
    ctx.fillStyle = cd; ctx.fillRect(w * 0.26, h * 0.62, w * 0.045, h * 0.04); ctx.fillRect(w * 0.695, h * 0.62, w * 0.045, h * 0.04);
    ctx.fillStyle = c; ctx.fillRect(w * 0.22, h * 0.33, w * 0.56, h * 0.03);
    ctx.fillStyle = '#2A2422'; ctx.beginPath(); ctx.moveTo(w * 0.14, h * 0.24); ctx.quadraticCurveTo(w * 0.5, h * 0.27, w * 0.86, h * 0.24); ctx.lineTo(w * 0.84, h * 0.215); ctx.quadraticCurveTo(w * 0.5, h * 0.24, w * 0.16, h * 0.215); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(w * 0.15, h * 0.26); ctx.quadraticCurveTo(w * 0.5, h * 0.285, w * 0.85, h * 0.26); ctx.lineTo(w * 0.85, h * 0.24); ctx.quadraticCurveTo(w * 0.5, h * 0.265, w * 0.15, h * 0.24); ctx.fill();
    for (let i = 0; i < 80; i++) { ctx.fillStyle = `hsla(${46 + R() * 8},85%,${55 + R() * 10}%,0.9)`; ctx.fillRect(w * 0.1 + R() * w * 0.8, h * (0.66 + R() * 0.34), 3, 2); }
    return { vignette: 0.25 };
  },
  rainwin(ctx, w, h, R) {
    ctx.fillStyle = vgrad(ctx, h, [[0, '#26324A'], [1, '#3D4556']]); ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 40; i++) glow(ctx, R() * w, h * (0.35 + R() * 0.5), 6 + R() * w * 0.08, R() < 0.6 ? 'rgba(255,200,130,0.35)' : 'rgba(150,200,255,0.3)');
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(200,215,235,0.08)'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 110; i++) {
      const x = R() * w, y = R() * h, r = 1 + R() * R() * w * 0.022;
      if (R() < 0.25) { ctx.strokeStyle = 'rgba(220,235,255,0.25)'; ctx.lineWidth = r * 0.6; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (R() - 0.5) * 4, y + r * 8); ctx.stroke(); }
      ctx.fillStyle = 'rgba(30,40,60,0.45)'; ctx.beginPath(); ctx.arc(x, y + r * 0.3, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(230,240,255,0.55)'; ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#1A1E28'; ctx.fillRect(w * 0.48, 0, w * 0.025, h);
    return { vignette: 0.4, grain: 0.06 };
  },
  park(ctx, w, h, R) {
    ctx.fillStyle = vgrad(ctx, h, [[0, '#BFD8EE'], [0.5, '#EEF0E4'], [0.56, '#A9B57F'], [1, '#6E7A45']]); ctx.fillRect(0, 0, w, h);
    for (let k = 0; k < 5; k++) { const tx = R() * w, ty = h * 0.55; ctx.fillStyle = '#4A3A2C'; ctx.fillRect(tx - 3, ty - h * 0.15, 6, h * 0.15); for (let i = 0; i < 14; i++) { ctx.fillStyle = `hsla(${[18, 32, 45, 90][(R() * 4) | 0]},${55 + R() * 20}%,${42 + R() * 14}%,0.9)`; ctx.beginPath(); ctx.arc(tx + (R() - 0.5) * w * 0.14, ty - h * (0.16 + R() * 0.14), w * (0.03 + R() * 0.03), 0, Math.PI * 2); ctx.fill(); } }
    ctx.fillStyle = 'rgba(40,50,30,0.25)'; ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.86, w * 0.4, h * 0.04, -0.1, 0, Math.PI * 2); ctx.fill();
    const by = h * 0.72; ctx.fillStyle = '#7B5A3C';
    for (let i = 0; i < 3; i++) ctx.fillRect(w * 0.2, by + i * h * 0.025, w * 0.6, h * 0.016);
    ctx.fillStyle = '#3E3A36'; ctx.fillRect(w * 0.24, by, w * 0.02, h * 0.14); ctx.fillRect(w * 0.74, by, w * 0.02, h * 0.14);
    for (let i = 0; i < 3; i++) ctx.fillRect(w * 0.2, by - h * 0.07 + i * h * 0.022, w * 0.6, h * 0.012);
    glow(ctx, w * 0.9, h * 0.1, w * 0.6, 'rgba(255,245,210,0.55)');
    return { vignette: 0.25 };
  },
  snow(ctx, w, h, R) {
    ctx.fillStyle = vgrad(ctx, h, [[0, '#C9DDF0'], [0.6, '#F1EEE8'], [1, '#D9D6CF']]); ctx.fillRect(0, 0, w, h);
    glow(ctx, w * 0.82, h * 0.18, w * 0.45, 'rgba(255,240,210,0.8)');
    let x = -w * 0.05;
    while (x < w) {
      const bw = w * (0.22 + R() * 0.16), top = h * (0.42 + R() * 0.16);
      ctx.fillStyle = `hsl(${200 + R() * 30},${8 + R() * 10}%,${36 + R() * 14}%)`; ctx.fillRect(x, top + h * 0.08, bw, h);
      ctx.fillStyle = '#F4F6F8'; ctx.beginPath(); ctx.moveTo(x - 6, top + h * 0.09); ctx.lineTo(x + bw / 2, top); ctx.lineTo(x + bw + 6, top + h * 0.09); ctx.fill();
      ctx.fillStyle = 'rgba(140,160,185,0.35)'; ctx.beginPath(); ctx.moveTo(x + bw / 2, top); ctx.lineTo(x + bw + 6, top + h * 0.09); ctx.lineTo(x + bw / 2, top + h * 0.09); ctx.fill();
      for (let y = top + h * 0.14; y < h; y += h * 0.08) { ctx.fillStyle = R() < 0.3 ? 'rgba(255,220,160,0.8)' : 'rgba(40,50,60,0.5)'; ctx.fillRect(x + bw * 0.25, y, bw * 0.14, h * 0.035); ctx.fillRect(x + bw * 0.6, y, bw * 0.14, h * 0.035); }
      x += bw + w * 0.02;
    }
    return { vignette: 0.2 };
  },
};
export const PHOTO_SCENES = Object.keys(SCENES);

/** 写真を 1 枚描く。scene が知らない名前なら sky */
export function drawJournalPhoto(ctx, { width: w, height: h, scene = 'sky', seed = 1 }) {
  const R = rng(seed * 2654435761 + scene.length * 97);
  ctx.save();
  const opt = (SCENES[scene] || SCENES.sky)(ctx, w, h, R) || {};
  ctx.restore();
  finish(ctx, w, h, R, opt);
}

const cache = new Map();
/** "sim://photo/<scene>/<seed>" → 画像の URL（描いた絵をしまっておく） */
export function photoURL(file, size = 240, ratio = 1) {
  const m = /^sim:\/\/photo\/([a-z]+)\/(\d+)/.exec(String(file || '')) || [0, 'sky', '1'];
  const w = Math.round(size), h = Math.round(size * ratio);
  const key = `${m[1]}/${m[2]}/${w}x${h}`;
  if (!cache.has(key)) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    drawJournalPhoto(cv.getContext('2d'), { width: w, height: h, scene: m[1], seed: Number(m[2]) });
    cache.set(key, cv.toDataURL('image/jpeg', 0.86));
  }
  return cache.get(key);
}
