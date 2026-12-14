// カメラ映像（§4.4）。模擬の映像（src/render/scene.js が描く部屋と人物）＋重ね描き（SVG）。
// 重ね描きの色は §2.1.4 の 3 色（primary 白・good 緑・fix 橙）＋ 1.5pt の黒 50% の縁取り。関節の点は直径 10pt、線は 3pt。
import { h, svg } from './dom.js';
import { drawPoseScene, drawFoodScene } from '../render/scene.js';

const BONES = [
  ['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'],
];
const JOINTS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];

/**
 * @param o.getFrame () => {person, brightness, scene, food?}  映像に描く物（生の姿勢）
 * @param o.getSkeleton () => kp | null  重ね描きの骨格（処理後の姿勢）
 * @param o.getStatus () => {knee:'fix'|'good', ...}
 * @param o.mirror 前カメラの鏡像
 * @param o.guide () => null | 'wait' | 'good'  人型の枠（準備中）
 * @param o.angle () => {joint:'knee', value}  関節角度の弧（任意）
 */
export function cameraView(o) {
  const W = 402, H = 874;
  const canvas = h('canvas', { width: W * dpr(), height: H * dpr(), 'aria-hidden': 'true' });
  const overlay = svg('svg', { class: 'overlay', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
  const el = h('div', { class: 'camera', role: 'img', 'aria-label': o.a11y || 'カメラの映像' }, canvas, overlay, h('div', { class: 'scrim-top' }), h('div', { class: 'scrim-bottom' }));
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr(), dpr());
  let lastKey = '';

  function draw(t) {
    const f = o.getFrame?.() || {};
    const dim = Math.max(0, Math.min(0.85, (0.5 - (f.brightness ?? 0.55)) * 2.2));
    if (f.scene === 'food') drawFoodScene(ctx, { width: W, height: H, dishes: f.dishes, t });
    else drawPoseScene(ctx, { width: W, height: H, person: f.person || null, t, mirror: !!o.mirror, dim });
    drawOverlay();
  }

  function drawOverlay() {
    const kp = o.getSkeleton?.();
    const status = o.getStatus?.() || {};
    const guide = o.guide?.();
    const key = JSON.stringify([kp && Object.values(kp).map((p) => [p.x.toFixed(3), p.y.toFixed(3)]), status, guide]);
    if (key === lastKey) return;
    lastKey = key;
    while (overlay.firstChild) overlay.firstChild.remove();
    if (guide) overlay.append(guideFrame(guide));
    // 準備中（枠の案内が出ている間）は骨格を描かない。体に合っていない線を見せない（CRITIQUE-r2 V-29）
    if (!kp || guide) return;
    const P = (p) => ({ x: (o.mirror ? 1 - p.x : p.x) * W, y: p.y * H });
    // 奥の側（確信度の低い側）は細く薄く
    const sides = ['r', 'l'].map((s) => ({ s, c: avgC(kp, s) })).sort((a, b) => a.c - b.c);
    for (const { s, c } of sides) {
      const near = c === sides[1].c;
      const g = svg('g', { opacity: near ? 1 : 0.55 });
      for (const [a, b] of BONES) {
        const A = kp[`${s}_${a}`], B = kp[`${s}_${b}`];
        if (!A || !B || A.c < 0.25 || B.c < 0.25) continue;
        const pa = P(A), pb = P(B);
        const col = status[b] === 'fix' || status[a] === 'fix' ? 'var(--overlay-fix)' : 'var(--overlay-primary)';
        g.append(svg('line', { x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, stroke: 'var(--overlay-outline)', 'stroke-width': near ? 6 : 4, 'stroke-linecap': 'round' }));
        g.append(svg('line', { x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, stroke: col, 'stroke-width': near ? 3 : 2, 'stroke-linecap': 'round' }));
      }
      for (const j of JOINTS) {
        const p = kp[`${s}_${j}`];
        if (!p || p.c < 0.25) continue;
        const q = P(p);
        const fix = status[j] === 'fix';
        g.append(svg('circle', { cx: q.x, cy: q.y, r: near ? 5 : 3.5, fill: fix ? 'var(--overlay-fix)' : 'var(--overlay-primary)', stroke: 'var(--overlay-outline)', 'stroke-width': 1.5 }));
        if (fix && near) {
          // 直すべき関節: 「!」の印（色だけで伝えない）
          const m = svg('g', { transform: `translate(${q.x + 16},${q.y - 16})` });
          m.append(svg('circle', { r: 11, fill: 'var(--overlay-fix)', stroke: 'var(--overlay-outline)', 'stroke-width': 1.5 }));
          const tx = svg('text', { 'text-anchor': 'middle', y: 5, 'font-size': 15, 'font-weight': 700, fill: '#000' }); tx.textContent = '!';
          m.append(tx); g.append(m);
        }
      }
      overlay.append(g);
    }
    // 頭（鼻と耳）
    if (kp.nose && kp.nose.c > 0.3 && kp.l_ear) { const a = P(kp.nose), b = P(kp.l_ear); overlay.append(svg('circle', { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, r: 4, fill: 'var(--overlay-primary)', stroke: 'var(--overlay-outline)', 'stroke-width': 1.5 })); }
    const ang = o.angle?.();
    if (ang && kp.l_knee) {
      const q = P(kp.l_knee);
      overlay.append(svg('circle', { cx: q.x, cy: q.y, r: 26, fill: 'none', stroke: 'var(--overlay-primary)', 'stroke-width': 2, 'stroke-dasharray': '4 4' }));
      const t = svg('text', { x: q.x - 40, y: q.y + 5, 'text-anchor': 'end', 'font-size': 15, 'font-weight': 600, fill: '#fff', stroke: 'rgba(0,0,0,.5)', 'stroke-width': 3, 'paint-order': 'stroke' });
      t.textContent = `${Math.round(ang.value)}°`; overlay.append(t);
    }
  }

  function guideFrame(state) {
    // 人型の枠ではなく、立つ場所を示す角括弧（§4.4 guide）。入ったら good の色
    const x0 = 64, x1 = 338, y0 = 250, y1 = 800, L = 34;
    const col = state === 'good' ? 'var(--overlay-good)' : 'var(--overlay-primary)';
    const g = svg('g', { fill: 'none', 'stroke-linecap': 'round' });
    const d = `M${x0},${y0 + L}V${y0}H${x0 + L} M${x1 - L},${y0}H${x1}V${y0 + L} M${x1},${y1 - L}V${y1}H${x1 - L} M${x0 + L},${y1}H${x0}V${y1 - L}`;
    g.append(svg('path', { d, stroke: 'var(--overlay-outline)', 'stroke-width': 7 }), svg('path', { d, stroke: col, 'stroke-width': 4 }));
    return g;
  }

  el.draw = draw;
  return el;
}

function avgC(kp, s) { let n = 0, c = 0; for (const [k, p] of Object.entries(kp)) if (k.startsWith(s + '_')) { n++; c += p.c; } return n ? c / n : 0; }
function dpr() { return Math.min(2, globalThis.devicePixelRatio || 1); }
