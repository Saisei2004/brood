// ノラリ 24 種の絵（SVG・依存なし）。p01 担当。
// 方針: 図形の寄せ集めにしない。体は 1 本の輪郭の曲線で描き、光は左上から（放射の段階で立体）、
// 下に地面からの照り返しの暗がり、輪郭は体の色を暗くした線、目は 2 つの映り込み。
// 座標は 200×200、地面は y=186、中心 x=100。creatureSVG(no, opts) が <svg> の文字列を返す。

let UID = 0;
const G = 186;

// ---------------------------------------------------------------- 色
function rgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function hex(r, g, b) { return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
export function mix(a, b, t) { const A = rgb(a), B = rgb(b); return hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
const lt = (c, t) => mix(c, '#ffffff', t);
const dk = (c, t) => mix(c, '#10141c', t);
const f = (v) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------- 描く道具
function kit(id) {
  const defs = [];
  const k = {
    defs,
    /** 体の塗り（左上の光→体の色→下の陰） */
    body(name, base, o = {}) {
      const gid = `${id}${name}`;
      const cx = o.cx ?? 0.36, cy = o.cy ?? 0.26, r = o.r ?? 0.86;
      defs.push(`<radialGradient id="${gid}" cx="${cx}" cy="${cy}" r="${r}"${o.user ? ` gradientUnits="userSpaceOnUse"` : ''}><stop offset="0" stop-color="${lt(base, o.hi ?? 0.42)}"/><stop offset="0.48" stop-color="${base}"/><stop offset="1" stop-color="${dk(base, o.lo ?? 0.3)}"/></radialGradient>`);
      return `url(#${gid})`;
    },
    /** 下からの陰（地面の照り返しを受けない所） */
    ao(name, base, o = {}) {
      const gid = `${id}${name}`;
      defs.push(`<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="${o.from ?? 0.55}" stop-color="${dk(base, 0.55)}" stop-opacity="0"/><stop offset="1" stop-color="${dk(base, 0.55)}" stop-opacity="${o.a ?? 0.42}"/></linearGradient>`);
      return `url(#${gid})`;
    },
    lin(name, stops, o = {}) {
      const gid = `${id}${name}`;
      defs.push(`<linearGradient id="${gid}" x1="${o.x1 ?? 0}" y1="${o.y1 ?? 0}" x2="${o.x2 ?? 0}" y2="${o.y2 ?? 1}">${stops.map(([t, c, a]) => `<stop offset="${t}" stop-color="${c}"${a != null ? ` stop-opacity="${a}"` : ''}/>`).join('')}</linearGradient>`);
      return `url(#${gid})`;
    },
    rad(name, stops, o = {}) {
      const gid = `${id}${name}`;
      defs.push(`<radialGradient id="${gid}" cx="${o.cx ?? 0.5}" cy="${o.cy ?? 0.5}" r="${o.r ?? 0.5}"${o.fx != null ? ` fx="${o.fx}" fy="${o.fy}"` : ''}>${stops.map(([t, c, a]) => `<stop offset="${t}" stop-color="${c}"${a != null ? ` stop-opacity="${a}"` : ''}/>`).join('')}</radialGradient>`);
      return `url(#${gid})`;
    },
    clip(name, d) { const gid = `${id}${name}`; defs.push(`<clipPath id="${gid}"><path d="${d}"/></clipPath>`); return `url(#${gid})`; },
    /** 照り（柔らかい白） */
    gloss(x, y, rx, ry, rot = -24, a = 0.55) {
      const gid = `${id}gl${defs.length}`;
      defs.push(`<radialGradient id="${gid}"><stop offset="0" stop-color="#fff" stop-opacity="${a}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`);
      return `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}" transform="rotate(${rot} ${f(x)} ${f(y)})" fill="url(#${gid})"/>`;
    },
  };
  return k;
}

// 目（白目なしの丸い黒目＋2 つの映り込み）。kind: round | sleepy | sharp | glow
function eye(x, y, r, kind = 'round', col = '#1B1F2B', glow = '#FFD15C') {
  if (kind === 'sleepy') return `<path d="M${f(x - r)} ${f(y)}Q${f(x)} ${f(y + r * 0.9)} ${f(x + r)} ${f(y)}" fill="none" stroke="${col}" stroke-width="${f(Math.max(2.4, r * 0.42))}" stroke-linecap="round"/>`;
  if (kind === 'glow') return `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(r * 0.78)}" ry="${f(r)}" fill="${glow}"/><ellipse cx="${f(x)}" cy="${f(y + r * 0.1)}" rx="${f(r * 0.26)}" ry="${f(r * 0.62)}" fill="${dk(glow, 0.7)}"/><circle cx="${f(x - r * 0.28)}" cy="${f(y - r * 0.42)}" r="${f(r * 0.2)}" fill="#fff" opacity="0.9"/>`;
  const ry = kind === 'sharp' ? r * 0.8 : r;
  return `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(r * 0.8)}" ry="${f(ry)}" fill="${col}"/>`
    + `<ellipse cx="${f(x)}" cy="${f(y + ry * 0.45)}" rx="${f(r * 0.5)}" ry="${f(ry * 0.32)}" fill="${lt(col, 0.28)}" opacity="0.7"/>`
    + `<circle cx="${f(x - r * 0.26)}" cy="${f(y - ry * 0.36)}" r="${f(r * 0.34)}" fill="#fff"/>`
    + `<circle cx="${f(x + r * 0.3)}" cy="${f(y + ry * 0.28)}" r="${f(r * 0.14)}" fill="#fff" opacity="0.85"/>`;
}
const eyes = (cx, y, gap, r, kind, col, glow) => eye(cx - gap, y, r, kind, col, glow) + eye(cx + gap, y, r, kind, col, glow);
const cheeks = (cx, y, gap, r = 7, c = '#FF7E93', a = 0.32) => `<ellipse cx="${f(cx - gap)}" cy="${f(y)}" rx="${f(r)}" ry="${f(r * 0.6)}" fill="${c}" opacity="${a}"/><ellipse cx="${f(cx + gap)}" cy="${f(y)}" rx="${f(r)}" ry="${f(r * 0.6)}" fill="${c}" opacity="${a}"/>`;
function mouth(x, y, w, kind = 'smile', col = '#3A2A2E') {
  if (kind === 'cat') return `<path d="M${f(x - w)} ${f(y)}q${f(w / 2)} ${f(w * 0.6)} ${f(w)} 0q${f(w / 2)} ${f(w * 0.6)} ${f(w)} 0" fill="none" stroke="${col}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (kind === 'o') return `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(w * 0.45)}" ry="${f(w * 0.55)}" fill="${col}"/><ellipse cx="${f(x)}" cy="${f(y + w * 0.2)}" rx="${f(w * 0.28)}" ry="${f(w * 0.2)}" fill="#E0707E"/>`;
  if (kind === 'wide') return `<path d="M${f(x - w)} ${f(y)}Q${f(x)} ${f(y + w * 0.42)} ${f(x + w)} ${f(y)}" fill="none" stroke="${col}" stroke-width="2.4" stroke-linecap="round"/>`;
  if (kind === 'flat') return `<path d="M${f(x - w / 2)} ${f(y)}h${f(w)}" stroke="${col}" stroke-width="2.2" stroke-linecap="round"/>`;
  return `<path d="M${f(x - w / 2)} ${f(y)}Q${f(x)} ${f(y + w * 0.55)} ${f(x + w / 2)} ${f(y)}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linecap="round"/>`;
}

// 体の輪郭（平らな底の餅形）
function mochi(cx, w, h, g = G, squash = 0) {
  const b = g, t = g - h;
  return `M${f(cx - w * 0.4)} ${b}C${f(cx - w * 0.6)} ${b} ${f(cx - w * 0.54)} ${f(b - h * 0.6)} ${f(cx - w * 0.34)} ${f(t + h * 0.14 + squash)}C${f(cx - w * 0.18)} ${f(t - 2)} ${f(cx + w * 0.18)} ${f(t - 2)} ${f(cx + w * 0.34)} ${f(t + h * 0.14 + squash)}C${f(cx + w * 0.54)} ${f(b - h * 0.6)} ${f(cx + w * 0.6)} ${b} ${f(cx + w * 0.4)} ${b}Q${f(cx)} ${f(b + 4)} ${f(cx - w * 0.4)} ${b}Z`;
}
// しずく形（上がとがる）
function drop(cx, w, h, g = G, tipBend = 0) {
  const t = g - h;
  return `M${f(cx + tipBend)} ${f(t)}C${f(cx + w * 0.1 + tipBend * 0.5)} ${f(t + h * 0.22)} ${f(cx + w * 0.52)} ${f(g - h * 0.56)} ${f(cx + w * 0.5)} ${f(g - h * 0.3)}C${f(cx + w * 0.49)} ${f(g - h * 0.04)} ${f(cx + w * 0.28)} ${g} ${cx} ${g}C${f(cx - w * 0.28)} ${g} ${f(cx - w * 0.49)} ${f(g - h * 0.04)} ${f(cx - w * 0.5)} ${f(g - h * 0.3)}C${f(cx - w * 0.52)} ${f(g - h * 0.56)} ${f(cx - w * 0.1 + tipBend * 0.5)} ${f(t + h * 0.22)} ${f(cx + tipBend)} ${f(t)}Z`;
}
// 丸（中心・半径）
function ellipseD(cx, cy, rx, ry) { return `M${f(cx - rx)} ${f(cy)}a${f(rx)} ${f(ry)} 0 1 0 ${f(rx * 2)} 0a${f(rx)} ${f(ry)} 0 1 0 ${f(-rx * 2)} 0Z`; }
// ふちがもこもこの丸（苔・雲の縁）
function fuzzy(cx, cy, rx, ry, n, amp, seed = 1) {
  let d = '';
  for (let i = 0; i <= n; i++) {
    const a0 = (i / n) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 0.5) / n) * Math.PI * 2 - Math.PI / 2;
    const jit = 1 + 0.18 * Math.sin(seed * 12.9 + i * 3.7);
    const p = [cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry];
    const q = [cx + Math.cos(a1) * (rx + amp * jit), cy + Math.sin(a1) * (ry + amp * jit)];
    d += i === 0 ? `M${f(p[0])} ${f(p[1])}` : `Q${f(qPrev[0])} ${f(qPrev[1])} ${f(p[0])} ${f(p[1])}`;
    var qPrev = q; // eslint-disable-line no-var
  }
  return d + 'Z';
}

// ---------------------------------------------------------------- 素体ごとの絵
const S = {};

// 雲（シズクモ・アマグモリ）
S.cloud = (k, o) => {
  const c = o.base, w = o.w, lift = o.rain ? 34 : 14, GB = G - lift, cy = GB - o.h * 0.5;
  const puffs = [[-0.32, 0.1, 0.26], [0.32, 0.12, 0.25], [-0.14, -0.18, 0.3], [0.16, -0.16, 0.28], [0, 0.12, 0.36]].map(([x, y, r]) => [100 + x * w, cy + y * o.h, r * w]);
  const fill = k.body('b', c, { user: true, cx: 100 - w * 0.2, cy: cy - o.h * 0.45, r: w * 0.85 });
  const line = dk(c, 0.42);
  const base = `M${f(100 - w * 0.5)} ${f(cy + o.h * 0.22)}Q${f(100 - w * 0.5)} ${GB} ${f(100 - w * 0.2)} ${GB}H${f(100 + w * 0.2)}Q${f(100 + w * 0.5)} ${GB} ${f(100 + w * 0.5)} ${f(cy + o.h * 0.22)}Z`;
  let s = '';
  // 足元の水たまり／雨
  s += `<ellipse cx="100" cy="${G - 3}" rx="${f(w * 0.5)}" ry="8" fill="${k.rad('pd', [[0, '#9FD3F2', 0.75], [1, '#6FB2DE', 0.25]])}" stroke="#7CB6DA" stroke-width="1.4" stroke-opacity="0.6"/>`;
  if (o.rain) for (const [x, y] of [[-0.3, 10], [0.02, 24], [0.3, 12]]) s += `<path d="${drop(100 + x * w, 8, 13, GB + y + 13)}" fill="${lt(o.drop, 0.15)}" stroke="${dk(o.drop, 0.3)}" stroke-width="1.6"/>`;
  s += `<g stroke="${line}" stroke-width="5" fill="${line}">${puffs.map(([x, y, r]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/>`).join('')}<path d="${base}"/></g>`;
  s += `<g fill="${fill}">${puffs.map(([x, y, r]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/>`).join('')}<path d="${base}"/></g>`;
  s += `<path d="${base}" fill="${k.ao('a', c, { from: 0.1, a: 0.5 })}"/>`;
  s += k.gloss(100 - w * 0.18, cy - o.h * 0.34, w * 0.16, w * 0.09, -20, 0.75);
  const ey = cy + o.h * 0.06;
  s += eyes(100, ey, w * 0.15, o.eyeR, o.eye || 'round');
  s += cheeks(100, ey + o.eyeR * 1.35, w * 0.25, o.eyeR * 0.9);
  s += mouth(100, ey + o.eyeR * 1.2, 7, o.mouth || 'smile');
  return s;
};

// 泡（アワツブ）
S.bubble = (k, o) => {
  const c = o.base, r = o.w / 2, cy = G - r - 2;
  let s = '';
  for (const [x, y, rr] of [[44, cy - 50, 9], [156, cy - 34, 7], [150, cy + 30, 5], [36, cy + 10, 5]]) s += `<circle cx="${x}" cy="${y}" r="${rr}" fill="${lt(c, 0.6)}" fill-opacity="0.35" stroke="${dk(c, 0.2)}" stroke-opacity="0.6" stroke-width="1.6"/><path d="M${x - rr * 0.5} ${y - rr * 0.3}a${rr * 0.6} ${rr * 0.6} 0 0 1 ${rr * 0.5} -${rr * 0.4}" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  s += `<circle cx="100" cy="${cy}" r="${r}" fill="${k.rad('in', [[0, lt(c, 0.85), 0.5], [0.7, lt(c, 0.35), 0.55], [1, c, 0.85]], { cx: 0.5, cy: 0.55, r: 0.55 })}" stroke="${dk(c, 0.3)}" stroke-width="2.6"/>`;
  // 虹色ではなく、同じ色相の明暗の縁
  s += `<circle cx="100" cy="${cy}" r="${r - 5}" fill="none" stroke="${lt(c, 0.7)}" stroke-width="3" stroke-opacity="0.6"/>`;
  s += `<path d="M${100 - r * 0.62} ${cy - r * 0.3}A${r * 0.7} ${r * 0.7} 0 0 1 ${100 - r * 0.1} ${cy - r * 0.72}" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" opacity="0.9"/>`;
  s += `<circle cx="${100 + r * 0.5}" cy="${cy + r * 0.5}" r="4" fill="#fff" opacity="0.7"/>`;
  s += eyes(100, cy + 2, 15, 7.5, 'round', '#20324A');
  s += mouth(100, cy + 15, 6, 'o', '#20324A');
  return s;
};

// 蛙（ヨシカワズ・ヨシノオウ）
S.frog = (k, o) => {
  const c = o.base, w = o.w, h = o.h, t = G - h;
  const body = mochi(100, w, h * 0.78);
  const line = dk(c, 0.45);
  const fill = k.body('b', c);
  let s = '';
  // 後ろ足
  s += `<path d="M${f(100 - w * 0.44)} ${G}c-10 0 -18 -6 -14 -16c3 -8 14 -8 20 -2z M${f(100 + w * 0.44)} ${G}c10 0 18 -6 14 -16c-3 -8 -14 -8 -20 -2z" fill="${dk(c, 0.12)}" stroke="${line}" stroke-width="2.4" stroke-linejoin="round"/>`;
  // 目のこぶ
  const ex = w * 0.24, ey = t + h * 0.26, er = w * 0.16;
  s += `<g stroke="${line}" stroke-width="2.6"><circle cx="${f(100 - ex)}" cy="${f(ey)}" r="${f(er)}" fill="${fill}"/><circle cx="${f(100 + ex)}" cy="${f(ey)}" r="${f(er)}" fill="${fill}"/></g>`;
  s += `<path d="${body}" fill="${fill}" stroke="${line}" stroke-width="2.6"/>`;
  // こぶと体のつなぎ（線を消す）
  s += `<g fill="${fill}"><circle cx="${f(100 - ex)}" cy="${f(ey + 4)}" r="${f(er - 2.4)}"/><circle cx="${f(100 + ex)}" cy="${f(ey + 4)}" r="${f(er - 2.4)}"/></g>`;
  // お腹
  s += `<path d="${mochi(100, w * 0.56, h * 0.42)}" fill="${k.body('bel', o.belly, { hi: 0.3, lo: 0.12 })}"/>`;
  s += `<path d="${body}" fill="${k.ao('a', c)}"/>`;
  // 背中の斑
  for (const [x, y, r] of o.spots || []) s += `<ellipse cx="${100 + x}" cy="${G - h * 0.78 + y}" rx="${r}" ry="${r * 0.7}" fill="${dk(c, 0.22)}" opacity="0.55"/>`;
  s += k.gloss(100 - w * 0.2, G - h * 0.62, w * 0.14, w * 0.07, -18, 0.55);
  s += eye(100 - ex, ey + 1, er * 0.62, o.eye || 'round') + eye(100 + ex, ey + 1, er * 0.62, o.eye || 'round');
  s += mouth(100, t + h * 0.56, w * 0.22, 'wide', dk(c, 0.6));
  s += cheeks(100, t + h * 0.55, w * 0.32, 6);
  // 前足
  s += `<g fill="${lt(c, 0.06)}" stroke="${line}" stroke-width="2.2"><ellipse cx="${f(100 - w * 0.18)}" cy="${G - 3}" rx="9" ry="5"/><ellipse cx="${f(100 + w * 0.18)}" cy="${G - 3}" rx="9" ry="5"/></g>`;
  if (o.reed) s += `<path d="M${f(100 + ex + 6)} ${f(ey - er + 2)}C${f(100 + ex + 22)} ${f(ey - er - 30)} ${f(100 + ex + 4)} ${f(ey - er - 52)} ${f(100 + ex + 26)} ${f(ey - er - 70)}C${f(100 + ex + 18)} ${f(ey - er - 44)} ${f(100 + ex + 34)} ${f(ey - er - 30)} ${f(100 + ex + 10)} ${f(ey - er + 2)}Z" fill="${k.lin('reed', [[0, '#9CC46A'], [1, '#4E7A2E']])}" stroke="#3B5E22" stroke-width="1.8" stroke-linejoin="round"/>`;
  if (o.crown) {
    const cy0 = t - 6;
    s += `<g stroke="#5B4A1E" stroke-width="2" stroke-linejoin="round">${[-26, -9, 9, 26].map((x, i) => `<path d="M${100 + x - 5} ${cy0 + 22}C${100 + x - 8} ${cy0 + 2} ${100 + x - 2} ${cy0 - 14 - (i % 3 === 0 ? 0 : 8)} ${100 + x + (i < 2 ? -4 : 4)} ${cy0 - 22 - (i % 3 === 0 ? 0 : 8)}C${100 + x + 6} ${cy0 - 6} ${100 + x + 6} ${cy0 + 8} ${100 + x + 5} ${cy0 + 22}Z" fill="${k.lin('cr' + i, [[0, '#E8C766'], [1, '#9B7A2A']])}"/>`).join('')}</g>`;
    s += `<path d="M${f(100 - w * 0.42)} ${f(t + h * 0.62)}q-16 4 -24 -6 M${f(100 + w * 0.42)} ${f(t + h * 0.62)}q16 4 24 -6" stroke="${dk(c, 0.5)}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
  }
  return s;
};

// 鳥（ミナモドリ・ハシラドリ）
S.bird = (k, o) => {
  const c = o.base, w = o.w, h = o.h, line = dk(c, 0.45);
  const g = o.ripple ? G - 6 : G - 8;
  const body = drop(100, w, h, g, -6).replace(/Z$/, 'Z');
  let s = '';
  if (o.ripple) s += `<ellipse cx="100" cy="${G - 2}" rx="${w * 0.72}" ry="9" fill="none" stroke="${lt(o.water, 0.2)}" stroke-width="3" opacity="0.9"/><ellipse cx="100" cy="${G - 2}" rx="${w * 0.95}" ry="12" fill="none" stroke="${lt(o.water, 0.4)}" stroke-width="2" opacity="0.6"/>`;
  else s += `<g stroke="${dk(o.beak, 0.35)}" stroke-width="3" stroke-linecap="round"><path d="M92 ${g - 2}v10m-5 0h10M110 ${g - 2}v10m-5 0h10"/></g>`;
  // 尾
  s += `<path d="M${f(100 + w * 0.36)} ${f(g - h * 0.28)}l${f(w * 0.36)} ${f(-h * 0.2)}l${f(-w * 0.06)} ${f(h * 0.16)}l${f(w * 0.08)} ${f(h * 0.08)}z" fill="${dk(c, 0.18)}" stroke="${line}" stroke-width="2.4" stroke-linejoin="round"/>`;
  s += `<path d="${body}" fill="${k.body('b', c)}" stroke="${line}" stroke-width="2.6"/>`;
  s += `<path d="${mochi(100 - w * 0.06, w * 0.6, h * 0.5, g)}" fill="${k.body('bel', o.belly, { hi: 0.4, lo: 0.1 })}"/>`;
  if (o.stripe) s += `<path d="M${f(100 - w * 0.47)} ${f(g - h * 0.56)}Q100 ${f(g - h * 0.46)} ${f(100 + w * 0.47)} ${f(g - h * 0.56)}l0 9Q100 ${f(g - h * 0.36)} ${f(100 - w * 0.48)} ${f(g - h * 0.47)}z" fill="${o.stripe}" opacity="0.92"/>`;
  s += `<path d="${body}" fill="${k.ao('a', c)}"/>`;
  // 翼
  s += `<path d="M${f(100 + w * 0.08)} ${f(g - h * 0.5)}C${f(100 + w * 0.5)} ${f(g - h * 0.55)} ${f(100 + w * 0.56)} ${f(g - h * 0.12)} ${f(100 + w * 0.3)} ${f(g - h * 0.1)}C${f(100 + w * 0.22)} ${f(g - h * 0.2)} ${f(100 + w * 0.1)} ${f(g - h * 0.3)} ${f(100 + w * 0.08)} ${f(g - h * 0.5)}Z" fill="${k.body('wing', o.wing, { hi: 0.25 })}" stroke="${line}" stroke-width="2.2" stroke-linejoin="round"/>`;
  s += `<path d="M${f(100 + w * 0.2)} ${f(g - h * 0.38)}q${f(w * 0.12)} 4 ${f(w * 0.2)} 16M${f(100 + w * 0.16)} ${f(g - h * 0.3)}q${f(w * 0.1)} 4 ${f(w * 0.16)} 12" stroke="${dk(o.wing, 0.35)}" stroke-width="1.6" fill="none" stroke-linecap="round" opacity="0.7"/>`;
  if (o.crest) s += `<path d="M${f(94)} ${f(g - h + 6)}c-2 -14 4 -20 10 -24c-2 8 2 12 8 12c-6 2 -10 6 -12 12z" fill="${o.crest}" stroke="${line}" stroke-width="2" stroke-linejoin="round"/>`;
  s += k.gloss(100 - w * 0.2, g - h * 0.68, w * 0.14, w * 0.08, -30, 0.6);
  const ey = g - h * 0.58;
  s += eyes(100 - w * 0.08, ey, w * 0.15, 6.5);
  // くちばし
  s += `<path d="M${f(100 - w * 0.12)} ${f(ey + 8)}l-10 6l10 5q5 -5 0 -11z" fill="${k.lin('bk', [[0, lt(o.beak, 0.25)], [1, dk(o.beak, 0.15)]])}" stroke="${dk(o.beak, 0.45)}" stroke-width="1.8" stroke-linejoin="round"/>`;
  s += cheeks(100 - w * 0.08, ey + 11, w * 0.24, 5);
  return s;
};

// 苔玉（コケマル・コケヤマ）
S.moss = (k, o) => {
  const c = o.base, rx = o.w / 2, ry = o.h / 2, cy = G - ry;
  const d = fuzzy(100, cy + 2, rx - 4, ry - 4, 22, 6, o.no);
  let s = '';
  s += `<path d="${d}" fill="${k.body('b', c)}" stroke="${dk(c, 0.42)}" stroke-width="2.4" stroke-linejoin="round"/>`;
  // 苔の粒（明暗の 2 段）
  let dots = '';
  for (let i = 0; i < 26; i++) {
    const a = i * 2.39996, r = Math.sqrt((i + 0.5) / 26);
    const x = 100 + Math.cos(a) * r * (rx - 14), y = cy + Math.sin(a) * r * (ry - 14);
    dots += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(2.2 + (i % 3))}"/>`;
  }
  s += `<g fill="${lt(c, 0.28)}" opacity="0.5">${dots}</g>`;
  s += `<path d="${d}" fill="${k.ao('a', c, { from: 0.45, a: 0.55 })}"/>`;
  if (o.trees) {
    for (const [x, sc, col] of [[-22, 0.9, '#3E7A3A'], [6, 1.2, '#2F6A35'], [28, 0.75, '#4C8A3E']]) {
      const bx = 100 + x, by = cy - ry * 0.72 + Math.abs(x) * 0.28;
      s += `<path d="M${bx} ${by - 34 * sc}l${11 * sc} ${16 * sc}h${-5 * sc}l${9 * sc} ${14 * sc}h${-30 * sc}l${9 * sc} ${-14 * sc}h${-5 * sc}z" fill="${k.lin('t' + x, [[0, lt(col, 0.25)], [1, dk(col, 0.15)]])}" stroke="${dk(col, 0.45)}" stroke-width="1.8" stroke-linejoin="round"/><path d="M${bx} ${by - 4 * sc}v${6 * sc}" stroke="#6B4A2A" stroke-width="${3 * sc}" stroke-linecap="round"/>`;
    }
  }
  s += k.gloss(100 - rx * 0.36, cy - ry * 0.4, rx * 0.26, ry * 0.14, -22, 0.4);
  const ey = cy + ry * (o.trees ? 0.12 : 0.02);
  s += eyes(100, ey, rx * 0.3, 7, o.eye || 'round');
  s += cheeks(100, ey + 12, rx * 0.5, 7);
  s += mouth(100, ey + 11, 7);
  return s;
};

// どんぐり（ドングリン）
S.acorn = (k, o) => {
  const c = o.base, w = o.w, h = o.h;
  const bodyD = `M${f(100 - w * 0.46)} ${f(G - h * 0.62)}C${f(100 - w * 0.5)} ${f(G - h * 0.22)} ${f(100 - w * 0.2)} ${G} 100 ${G}C${f(100 + w * 0.2)} ${G} ${f(100 + w * 0.5)} ${f(G - h * 0.22)} ${f(100 + w * 0.46)} ${f(G - h * 0.62)}Z`;
  const capD = `M${f(100 - w * 0.56)} ${f(G - h * 0.6)}C${f(100 - w * 0.58)} ${f(G - h * 1.02)} ${f(100 + w * 0.58)} ${f(G - h * 1.02)} ${f(100 + w * 0.56)} ${f(G - h * 0.6)}Q100 ${f(G - h * 0.5)} ${f(100 - w * 0.56)} ${f(G - h * 0.6)}Z`;
  let s = '';
  s += `<path d="${bodyD}" fill="${k.body('b', c, { cy: 0.15 })}" stroke="${dk(c, 0.45)}" stroke-width="2.6"/>`;
  s += `<path d="${bodyD}" fill="${k.ao('a', c, { from: 0.4 })}"/>`;
  s += `<path d="M${f(100 + w * 0.1)} ${f(G - h * 0.5)}C${f(100 + w * 0.3)} ${f(G - h * 0.38)} ${f(100 + w * 0.32)} ${f(G - h * 0.18)} ${f(100 + w * 0.2)} ${f(G - h * 0.08)}" stroke="${lt(c, 0.3)}" stroke-width="3" fill="none" opacity="0.5" stroke-linecap="round"/>`;
  // 帽子（うろこの模様）
  const capFill = k.body('cap', o.cap, { cy: 0.2, hi: 0.3 });
  s += `<path d="${capD}" fill="${capFill}" stroke="${dk(o.cap, 0.45)}" stroke-width="2.6"/>`;
  const cl = k.clip('cc', capD);
  let sc = '';
  for (let r = 0; r < 4; r++) for (let i = -6; i <= 6; i++) { const x = 100 + i * 11 + (r % 2) * 5.5, y = G - h * 0.92 + r * 9; sc += `<path d="M${x - 6} ${y}q6 7 12 0" />`; }
  s += `<g clip-path="${cl}" fill="none" stroke="${dk(o.cap, 0.32)}" stroke-width="1.6" opacity="0.75">${sc}</g>`;
  s += `<path d="M100 ${f(G - h * 0.98)}c0 -8 2 -14 8 -16" stroke="${dk(o.cap, 0.4)}" stroke-width="4.5" fill="none" stroke-linecap="round"/>`;
  s += k.gloss(100 - w * 0.22, G - h * 0.86, w * 0.16, w * 0.06, -12, 0.5);
  const ey = G - h * 0.4;
  s += eyes(100, ey, w * 0.17, 6.5);
  s += cheeks(100, ey + 10, w * 0.3, 6);
  s += mouth(100, ey + 9, 6);
  return s;
};

// 木の精（カシノモリ）
S.tree = (k, o) => {
  const c = o.base, w = o.w, h = o.h;
  const trunk = `M${f(100 - w * 0.3)} ${G}C${f(100 - w * 0.26)} ${f(G - h * 0.3)} ${f(100 - w * 0.22)} ${f(G - h * 0.55)} ${f(100 - w * 0.24)} ${f(G - h * 0.62)}H${f(100 + w * 0.24)}C${f(100 + w * 0.22)} ${f(G - h * 0.55)} ${f(100 + w * 0.26)} ${f(G - h * 0.3)} ${f(100 + w * 0.3)} ${G}Q100 ${G + 4} ${f(100 - w * 0.3)} ${G}Z`;
  let s = '';
  // 根
  s += `<path d="M${f(100 - w * 0.3)} ${G}q-14 0 -20 -4M${f(100 + w * 0.3)} ${G}q14 0 20 -4" stroke="${dk(c, 0.35)}" stroke-width="6" stroke-linecap="round" fill="none"/>`;
  s += `<path d="${trunk}" fill="${k.body('b', c, { cx: 0.3, cy: 0.4 })}" stroke="${dk(c, 0.5)}" stroke-width="2.6"/>`;
  s += `<path d="M${f(100 - w * 0.12)} ${f(G - 10)}c2 -16 -4 -28 2 -44M${f(100 + w * 0.16)} ${f(G - 14)}c-3 -12 4 -22 0 -36" stroke="${dk(c, 0.3)}" stroke-width="2" fill="none" opacity="0.6" stroke-linecap="round"/>`;
  s += `<path d="${trunk}" fill="${k.ao('a', c)}"/>`;
  // 冠（葉の塊を 3 段）
  const leaf = o.leaf, ly = G - h * 0.72;
  const blobs = [[-0.36, 0.06, 0.3], [0.36, 0.06, 0.3], [-0.2, -0.22, 0.34], [0.22, -0.24, 0.32], [0, -0.42, 0.3], [0, -0.02, 0.36]].map(([x, y, r]) => [100 + x * w, ly + y * h * 0.5, r * w]);
  const lf = k.body('lf', leaf, { user: true, cx: 100 - w * 0.25, cy: ly - h * 0.3, r: w * 0.9 });
  s += `<g fill="${dk(leaf, 0.5)}">${blobs.map(([x, y, r]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r + 2.6)}"/>`).join('')}</g>`;
  s += `<g fill="${lf}">${blobs.map(([x, y, r]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/>`).join('')}</g>`;
  for (const [x, y, r] of blobs) s += `<path d="M${f(x - r * 0.5)} ${f(y - r * 0.2)}a${f(r * 0.6)} ${f(r * 0.6)} 0 0 1 ${f(r * 0.7)} ${f(-r * 0.45)}" stroke="${lt(leaf, 0.35)}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity="0.7"/>`;
  // どんぐりの実を 2 つ
  for (const [x, y] of [[-0.3, 0.1], [0.32, -0.12]]) s += `<g transform="translate(${f(100 + x * w)} ${f(ly + y * h * 0.5 + 10)})"><ellipse rx="5" ry="6" cy="4" fill="#A86B34" stroke="#5E3A18" stroke-width="1.4"/><path d="M-6 1q6 -8 12 0z" fill="#6B4A28" stroke="#4A3018" stroke-width="1.2"/></g>`;
  const ey = G - h * 0.38;
  s += eyes(100, ey, w * 0.11, 5.8, o.eye || 'round');
  s += mouth(100, ey + 12, 7, 'smile', dk(c, 0.7));
  s += cheeks(100, ey + 10, w * 0.2, 5, '#FF9A7A', 0.3);
  return s;
};

// 小さな獣（ハッパネ）— 葉の耳
S.fox = (k, o) => {
  const c = o.base, w = o.w, h = o.h, line = dk(c, 0.45);
  const body = mochi(100, w, h * 0.82);
  let s = '';
  // しっぽ（葉の形）
  s += `<path d="M${f(100 + w * 0.36)} ${G - 10}C${f(100 + w * 0.8)} ${G - 20} ${f(100 + w * 0.82)} ${f(G - h * 0.7)} ${f(100 + w * 0.6)} ${f(G - h * 0.86)}C${f(100 + w * 0.62)} ${f(G - h * 0.5)} ${f(100 + w * 0.5)} ${G - 26} ${f(100 + w * 0.3)} ${G - 20}Z" fill="${k.body('tl', o.leaf, { hi: 0.3 })}" stroke="${dk(o.leaf, 0.45)}" stroke-width="2.2" stroke-linejoin="round"/>`;
  s += `<path d="M${f(100 + w * 0.36)} ${G - 14}Q${f(100 + w * 0.66)} ${f(G - h * 0.4)} ${f(100 + w * 0.6)} ${f(G - h * 0.82)}" stroke="${dk(o.leaf, 0.35)}" stroke-width="1.6" fill="none"/>`;
  // 葉の耳
  const ear = (sx) => {
    const bx = 100 + sx * w * 0.24, by = G - h * 0.74;
    const tip = [100 + sx * w * 0.58, G - h * 1.22];
    return `<path d="M${f(bx - sx * 10)} ${f(by)}C${f(bx - sx * 6)} ${f(by - 34)} ${f(tip[0] - sx * 20)} ${f(tip[1] + 8)} ${f(tip[0])} ${f(tip[1])}C${f(tip[0] - sx * 2)} ${f(tip[1] + 30)} ${f(bx + sx * 22)} ${f(by - 6)} ${f(bx + sx * 12)} ${f(by + 6)}Z" fill="${k.body('ear' + sx, o.leaf, { hi: 0.32 })}" stroke="${dk(o.leaf, 0.45)}" stroke-width="2.2" stroke-linejoin="round"/><path d="M${f(bx)} ${f(by - 2)}Q${f(tip[0] - sx * 14)} ${f(tip[1] + 20)} ${f(tip[0] - sx * 1)} ${f(tip[1] + 2)}" stroke="${dk(o.leaf, 0.3)}" stroke-width="1.6" fill="none"/>`;
  };
  s += ear(-1) + ear(1);
  s += `<path d="${body}" fill="${k.body('b', c)}" stroke="${line}" stroke-width="2.6"/>`;
  s += `<path d="${mochi(100, w * 0.5, h * 0.4)}" fill="${lt(c, 0.55)}" opacity="0.9"/>`;
  s += `<path d="${body}" fill="${k.ao('a', c)}"/>`;
  s += k.gloss(100 - w * 0.22, G - h * 0.64, w * 0.14, w * 0.07, -22, 0.55);
  const ey = G - h * 0.5;
  s += eyes(100, ey, w * 0.17, 6.6);
  s += `<ellipse cx="100" cy="${f(ey + 9)}" rx="3.4" ry="2.4" fill="${dk(c, 0.7)}"/>`;
  s += mouth(100, ey + 13, 4.5, 'cat', dk(c, 0.7));
  s += cheeks(100, ey + 11, w * 0.3, 6);
  s += `<g fill="${lt(c, 0.2)}" stroke="${line}" stroke-width="2"><ellipse cx="${f(100 - w * 0.16)}" cy="${G - 2}" rx="8" ry="4.5"/><ellipse cx="${f(100 + w * 0.16)}" cy="${G - 2}" rx="8" ry="4.5"/></g>`;
  return s;
};

// つる（ツタノコ）
S.vine = (k, o) => {
  const c = o.base, w = o.w, h = o.h;
  const body = drop(100, w, h, G, 8);
  let s = '';
  s += `<path d="${body}" fill="${k.body('b', c)}" stroke="${dk(c, 0.45)}" stroke-width="2.6"/>`;
  s += `<path d="${body}" fill="${k.ao('a', c)}"/>`;
  // 巻きつくつる
  const vine = o.vine;
  s += `<path d="M${f(100 - w * 0.5)} ${f(G - h * 0.2)}C${f(100 - w * 0.1)} ${f(G - h * 0.05)} ${f(100 + w * 0.3)} ${f(G - h * 0.42)} ${f(100 + w * 0.48)} ${f(G - h * 0.3)}M${f(100 - w * 0.4)} ${f(G - h * 0.6)}C${f(100 - w * 0.1)} ${f(G - h * 0.5)} ${f(100 + w * 0.2)} ${f(G - h * 0.78)} ${f(100 + w * 0.08)} ${f(G - h * 1.02)}c-4 -8 4 -14 8 -8" stroke="${dk(vine, 0.2)}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
  for (const [x, y, r] of [[-0.3, 0.17, 20], [0.36, 0.36, -30], [-0.18, 0.56, 10], [0.16, 0.72, -40], [-0.46, 0.66, 30]]) {
    const lx = 100 + x * w, ly = G - h * y;
    s += `<path transform="rotate(${r} ${f(lx)} ${f(ly)})" d="M${f(lx)} ${f(ly)}c-4 -8 2 -16 10 -16c2 8 -2 16 -10 16z" fill="${k.body('lv' + r, vine, { hi: 0.35 })}" stroke="${dk(vine, 0.45)}" stroke-width="1.6"/>`;
  }
  s += k.gloss(100 - w * 0.2, G - h * 0.6, w * 0.12, w * 0.07, -24, 0.45);
  const ey = G - h * 0.38;
  s += eyes(100, ey, w * 0.16, 6.5, 'sleepy', dk(c, 0.75));
  s += cheeks(100, ey + 9, w * 0.3, 6);
  s += mouth(100, ey + 12, 5, 'o', dk(c, 0.75));
  // 寝息
  s += `<g fill="none" stroke="${dk(c, 0.3)}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"><path d="M${f(100 + w * 0.56)} ${f(G - h * 0.9)}h8l-8 8h8"/><path d="M${f(100 + w * 0.74)} ${f(G - h * 1.08)}h6l-6 6h6"/></g>`;
  return s;
};

// 猫（カンバンネコ・ネオンネコ）
S.cat = (k, o) => {
  const c = o.base, w = o.w, h = o.h, line = o.neon ? '#0B0E1A' : dk(c, 0.48);
  const body = mochi(100, w, h * 0.8);
  let s = '';
  // しっぽ
  s += `<path d="M${f(100 + w * 0.4)} ${G - 8}C${f(100 + w * 0.78)} ${G - 6} ${f(100 + w * 0.76)} ${f(G - h * 0.6)} ${f(100 + w * 0.56)} ${f(G - h * 0.7)}" stroke="${line}" stroke-width="14" fill="none" stroke-linecap="round"/><path d="M${f(100 + w * 0.4)} ${G - 8}C${f(100 + w * 0.78)} ${G - 6} ${f(100 + w * 0.76)} ${f(G - h * 0.6)} ${f(100 + w * 0.56)} ${f(G - h * 0.7)}" stroke="${o.tail || c}" stroke-width="9" fill="none" stroke-linecap="round"/>`;
  // 耳
  const ear = (sx) => {
    const x0 = 100 + sx * w * 0.14, x1 = 100 + sx * w * 0.44, top = [100 + sx * w * 0.38, G - h * 1.06];
    return `<path d="M${f(x0)} ${f(G - h * 0.74)}L${f(top[0])} ${f(top[1])}Q${f(x1 + sx * 4)} ${f(G - h * 0.9)} ${f(x1)} ${f(G - h * 0.58)}Z" fill="${o.ear || c}" stroke="${line}" stroke-width="2.6" stroke-linejoin="round"/><path d="M${f(x0 + sx * 8)} ${f(G - h * 0.76)}L${f(top[0] - sx * 3)} ${f(top[1] + 12)}L${f(x1 - sx * 6)} ${f(G - h * 0.66)}Z" fill="${o.neon ? '#FF4FA3' : '#F2A2A8'}" opacity="${o.neon ? 0.85 : 0.7}"/>`;
  };
  s += ear(-1) + ear(1);
  s += `<path d="${body}" fill="${k.body('b', c, { hi: o.neon ? 0.18 : 0.42 })}" stroke="${line}" stroke-width="2.6"/>`;
  if (o.patch) {
    const cl = k.clip('pc', body);
    s += `<g clip-path="${cl}"><path d="M${f(100 + w * 0.08)} ${f(G - h * 0.9)}C${f(100 + w * 0.36)} ${f(G - h * 0.84)} ${f(100 + w * 0.5)} ${f(G - h * 0.6)} ${f(100 + w * 0.62)} ${f(G - h * 0.5)}V${f(G - h * 0.98)}Z" fill="${o.patch}"/><ellipse cx="${f(100 - w * 0.42)}" cy="${f(G - h * 0.3)}" rx="${f(w * 0.2)}" ry="${f(h * 0.18)}" fill="${o.patch}"/></g>`;
  }
  if (o.neon) {
    const cl = k.clip('nc', body);
    s += `<g clip-path="${cl}" fill="none" stroke-linecap="round"><path d="M${f(100 - w * 0.5)} ${f(G - h * 0.36)}q${f(w * 0.2)} -12 ${f(w * 0.36)} 0M${f(100 + w * 0.14)} ${f(G - h * 0.36)}q${f(w * 0.2)} -12 ${f(w * 0.36)} 0" stroke="#FF4FA3" stroke-width="4"/><path d="M${f(100 - w * 0.46)} ${f(G - h * 0.22)}q${f(w * 0.2)} -10 ${f(w * 0.34)} 0M${f(100 + w * 0.12)} ${f(G - h * 0.22)}q${f(w * 0.2)} -10 ${f(w * 0.34)} 0" stroke="#4FE3FF" stroke-width="3"/></g>`;
  }
  s += `<path d="${body}" fill="${k.ao('a', c, { a: o.neon ? 0.5 : 0.38 })}"/>`;
  if (!o.neon) s += k.gloss(100 - w * 0.22, G - h * 0.64, w * 0.14, w * 0.07, -22, 0.55);
  else s += `<path d="M${f(100 - w * 0.3)} ${f(G - h * 0.7)}a${f(w * 0.3)} ${f(w * 0.3)} 0 0 1 ${f(w * 0.24)} -10" stroke="#7FA0FF" stroke-width="3" fill="none" stroke-linecap="round" opacity="0.7"/>`;
  const ey = G - h * 0.5;
  s += o.neon ? eyes(100, ey, w * 0.17, 7, 'glow', '#1B1F2B', '#4FE3FF') : eyes(100, ey, w * 0.17, 6.6);
  s += `<path d="M96.5 ${f(ey + 7)}h7l-3.5 3.5z" fill="${o.neon ? '#FF4FA3' : '#E2788A'}"/>`;
  s += mouth(100, ey + 11, 4.5, 'cat', o.neon ? '#9FB0FF' : dk(c, 0.7));
  // ひげ
  s += `<g stroke="${o.neon ? '#9FB0FF' : dk(c, 0.55)}" stroke-width="1.5" stroke-linecap="round" opacity="0.8"><path d="M${f(100 - w * 0.26)} ${f(ey + 8)}l-16 -3M${f(100 - w * 0.26)} ${f(ey + 12)}l-16 3M${f(100 + w * 0.26)} ${f(ey + 8)}l16 -3M${f(100 + w * 0.26)} ${f(ey + 12)}l16 3"/></g>`;
  if (!o.neon) s += cheeks(100, ey + 12, w * 0.3, 6);
  s += `<g fill="${o.paw || lt(c, 0.25)}" stroke="${line}" stroke-width="2"><ellipse cx="${f(100 - w * 0.17)}" cy="${G - 2}" rx="9" ry="5"/><ellipse cx="${f(100 + w * 0.17)}" cy="${G - 2}" rx="9" ry="5"/></g>`;
  if (o.sign) {
    // 首から下げた小さな札（文字は書かない。看板の縞）
    s += `<path d="M${f(100 - 14)} ${f(G - h * 0.36)}L100 ${f(G - h * 0.44)}L${f(100 + 14)} ${f(G - h * 0.36)}" stroke="${dk(c, 0.5)}" stroke-width="1.6" fill="none"/>`;
    s += `<rect x="${100 - 16}" y="${f(G - h * 0.36)}" width="32" height="20" rx="3" fill="#F7F2E4" stroke="#7A5A32" stroke-width="2"/><path d="M${100 - 10} ${f(G - h * 0.36 + 7)}h20M${100 - 10} ${f(G - h * 0.36 + 13)}h12" stroke="#C0563A" stroke-width="2.4" stroke-linecap="round"/>`;
  }
  return s;
};

// 亀（レンガメ）
S.turtle = (k, o) => {
  const c = o.base, w = o.w, h = o.h, line = dk(c, 0.45);
  const shellD = `M${f(100 - w * 0.5)} ${G - 14}C${f(100 - w * 0.52)} ${f(G - h * 1.0)} ${f(100 + w * 0.42)} ${f(G - h * 1.04)} ${f(100 + w * 0.5)} ${G - 14}Z`;
  let s = '';
  // 頭と足
  s += `<g fill="${k.body('sk', c)}" stroke="${line}" stroke-width="2.4"><ellipse cx="${f(100 - w * 0.36)}" cy="${G - 6}" rx="12" ry="8"/><ellipse cx="${f(100 + w * 0.34)}" cy="${G - 6}" rx="12" ry="8"/><path d="M${f(100 - w * 0.44)} ${G - 30}C${f(100 - w * 0.78)} ${G - 34} ${f(100 - w * 0.86)} ${G - 70} ${f(100 - w * 0.6)} ${G - 76}C${f(100 - w * 0.38)} ${G - 80} ${f(100 - w * 0.36)} ${G - 50} ${f(100 - w * 0.3)} ${G - 34}Z"/></g>`;
  const hx = 100 - w * 0.62, hy = G - 60;
  s += eye(hx - 4, hy, 5.5) + eye(hx + 12, hy + 1, 5);
  s += mouth(hx + 4, hy + 12, 6, 'smile', dk(c, 0.7));
  s += cheeks(hx + 4, hy + 10, 14, 4.5);
  // 甲羅（レンガ積み）
  const shellFill = k.body('sh', o.shell, { cx: 0.4, cy: 0.2 });
  s += `<path d="${shellD}" fill="${shellFill}" stroke="${dk(o.shell, 0.5)}" stroke-width="2.6"/>`;
  const cl = k.clip('scl', shellD);
  let bricks = '';
  for (let r = 0; r < 6; r++) {
    const y = G - 14 - (r + 1) * 12;
    bricks += `<path d="M${100 - w * 0.6} ${y}H${100 + w * 0.6}"/>`;
    for (let i = -5; i <= 5; i++) { const x = 100 + i * 18 + (r % 2) * 9; bricks += `<path d="M${x} ${y}v12"/>`; }
  }
  s += `<g clip-path="${cl}"><g stroke="${lt(o.mortar, 0.1)}" stroke-width="2.6" fill="none">${bricks}</g><path d="${shellD}" fill="${k.ao('sa', o.shell, { from: 0.3, a: 0.5 })}"/></g>`;
  s += `<path d="M${f(100 - w * 0.52)} ${G - 14}H${f(100 + w * 0.52)}" stroke="${dk(o.shell, 0.5)}" stroke-width="5" stroke-linecap="round"/>`;
  s += k.gloss(100 - w * 0.12, G - h * 0.78, w * 0.18, w * 0.07, -10, 0.45);
  return s;
};

// 郵便受け（ポストン・ポストオー）
S.mailbox = (k, o) => {
  const c = o.base, w = o.w, h = o.h, line = dk(c, 0.48);
  const top = G - h;
  const bodyD = `M${f(100 - w / 2)} ${G - 4}V${f(top + w * 0.5)}A${f(w / 2)} ${f(w * 0.5)} 0 0 1 ${f(100 + w / 2)} ${f(top + w * 0.5)}V${G - 4}Q${f(100 + w / 2)} ${G} ${f(100 + w / 2 - 6)} ${G}H${f(100 - w / 2 + 6)}Q${f(100 - w / 2)} ${G} ${f(100 - w / 2)} ${G - 4}Z`;
  let s = '';
  if (o.wings) for (const sx of [-1, 1]) s += `<path d="M${f(100 + sx * w * 0.46)} ${f(top + h * 0.42)}C${f(100 + sx * w * 0.84)} ${f(top + h * 0.22)} ${f(100 + sx * w * 0.94)} ${f(top + h * 0.5)} ${f(100 + sx * w * 0.8)} ${f(top + h * 0.6)}C${f(100 + sx * w * 0.88)} ${f(top + h * 0.66)} ${f(100 + sx * w * 0.76)} ${f(top + h * 0.76)} ${f(100 + sx * w * 0.48)} ${f(top + h * 0.66)}Z" fill="${k.body('w' + sx, '#F2F4F7', { hi: 0.2 })}" stroke="#7D8594" stroke-width="2.2" stroke-linejoin="round"/>`;
  s += `<path d="${bodyD}" fill="${k.body('b', c, { cx: 0.32, cy: 0.18 })}" stroke="${line}" stroke-width="2.6"/>`;
  s += `<path d="M${f(100 - w / 2)} ${f(top + w * 0.5)}H${f(100 + w / 2)}" stroke="${dk(c, 0.3)}" stroke-width="2" opacity="0.7"/>`;
  s += `<path d="${bodyD}" fill="${k.ao('a', c)}"/>`;
  // 投函口
  const sy = top + w * 0.38;
  s += `<rect x="${f(100 - w * 0.26)}" y="${f(sy)}" width="${f(w * 0.52)}" height="8" rx="4" fill="${dk(c, 0.7)}"/><path d="M${f(100 - w * 0.24)} ${f(sy + 1.5)}h${f(w * 0.48)}" stroke="${lt(c, 0.35)}" stroke-width="1.4" opacity="0.6"/>`;
  if (o.letter) s += `<g transform="translate(${f(100 - 12)} ${f(sy - 14)}) rotate(-8 12 9)"><rect width="24" height="17" rx="2" fill="#FFFDF6" stroke="#8C8576" stroke-width="1.6"/><path d="M1 2l11 8l11 -8" fill="none" stroke="#8C8576" stroke-width="1.6"/></g>`;
  // 旗
  s += `<path d="M${f(100 + w / 2)} ${f(top + h * 0.5)}h10V${f(top + h * 0.2)}" stroke="#6A6F78" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M${f(100 + w / 2 + 10)} ${f(top + h * 0.2)}h14l-4 6l4 6h-14z" fill="${o.flag}" stroke="${dk(o.flag, 0.4)}" stroke-width="1.6" stroke-linejoin="round"/>`;
  s += k.gloss(100 - w * 0.24, top + h * 0.3, w * 0.1, h * 0.22, -4, 0.5);
  const ey = top + h * 0.6;
  s += eyes(100, ey, w * 0.18, 6.4);
  s += cheeks(100, ey + 11, w * 0.32, 6, '#FFB0A8', 0.45);
  s += mouth(100, ey + 12, 6);
  s += `<g fill="${dk(c, 0.4)}" stroke="${line}" stroke-width="2"><rect x="${f(100 - w * 0.3)}" y="${G - 4}" width="14" height="6" rx="3"/><rect x="${f(100 + w * 0.3 - 14)}" y="${G - 4}" width="14" height="6" rx="3"/></g>`;
  return s;
};

// 灯（トモシビ・トモシビオ）
S.flame = (k, o) => {
  const c = o.base, w = o.w, h = o.h;
  const body = `M${f(100 + 6)} ${f(G - h)}C${f(100 + w * 0.06)} ${f(G - h * 0.84)} ${f(100 + w * 0.3)} ${f(G - h * 0.86)} ${f(100 + w * 0.26)} ${f(G - h * 0.7)}C${f(100 + w * 0.52)} ${f(G - h * 0.56)} ${f(100 + w * 0.52)} ${f(G - h * 0.18)} ${f(100 + w * 0.34)} ${G - 4}Q100 ${G + 4} ${f(100 - w * 0.34)} ${G - 4}C${f(100 - w * 0.52)} ${f(G - h * 0.2)} ${f(100 - w * 0.48)} ${f(G - h * 0.58)} ${f(100 - w * 0.2)} ${f(G - h * 0.78)}C${f(100 - w * 0.2)} ${f(G - h * 0.64)} ${f(100 - w * 0.08)} ${f(G - h * 0.62)} ${f(100 - w * 0.04)} ${f(G - h * 0.7)}C${f(100 - w * 0.1)} ${f(G - h * 0.84)} ${f(100 - 2)} ${f(G - h * 0.94)} ${f(100 + 6)} ${f(G - h)}Z`;
  let s = '';
  // ほのかな明かり（地面）
  s += `<ellipse cx="100" cy="${G - 2}" rx="${f(w * 0.9)}" ry="12" fill="${k.rad('glow', [[0, o.core, 0.55], [1, o.core, 0]])}"/>`;
  if (o.sats) for (const [x, y, sc] of [[-0.64, 0.6, 0.3], [0.68, 0.46, 0.27], [0.36, 0.98, 0.22]]) {
    const cx = 100 + x * w, cy = G - y * h, r = w * sc * 0.5;
    s += `<path d="${drop(cx, r * 2, r * 2.6, cy + r * 1.2, 2)}" fill="${k.rad('s' + x, [[0, '#FFF6D6'], [0.5, o.core], [1, c]], { cy: 0.62, r: 0.62 })}" stroke="${dk(c, 0.35)}" stroke-width="1.8"/><circle cx="${f(cx - r * 0.25)}" cy="${f(cy + r * 0.2)}" r="1.8" fill="#3A2412"/><circle cx="${f(cx + r * 0.25)}" cy="${f(cy + r * 0.2)}" r="1.8" fill="#3A2412"/>`;
  }
  s += `<path d="${body}" fill="${k.rad('b', [[0, '#FFF6D6'], [0.35, o.core], [0.8, c], [1, dk(c, 0.2)]], { cx: 0.5, cy: 0.68, r: 0.66 })}" stroke="${dk(c, 0.42)}" stroke-width="2.6" stroke-linejoin="round"/>`;
  // 内側の芯
  s += `<path d="${drop(100, w * 0.5, h * 0.5, G - 10, 4)}" fill="#FFF8E1" opacity="0.55"/>`;
  const ey = G - h * 0.36;
  s += eyes(100, ey, w * 0.15, 6, 'round', '#3A2412');
  s += cheeks(100, ey + 10, w * 0.28, 6, '#FF6A3D', 0.35);
  s += mouth(100, ey + 10, 6, 'smile', '#3A2412');
  return s;
};

// ふくろう（ヨミズク）
S.owl = (k, o) => {
  const c = o.base, w = o.w, h = o.h, line = dk(c, 0.5);
  const body = `M${f(100 - w * 0.42)} ${G - 2}C${f(100 - w * 0.56)} ${f(G - h * 0.5)} ${f(100 - w * 0.5)} ${f(G - h * 0.9)} ${f(100 - w * 0.4)} ${f(G - h * 1.04)}L${f(100 - w * 0.2)} ${f(G - h * 0.86)}Q100 ${f(G - h * 0.92)} ${f(100 + w * 0.2)} ${f(G - h * 0.86)}L${f(100 + w * 0.4)} ${f(G - h * 1.04)}C${f(100 + w * 0.5)} ${f(G - h * 0.9)} ${f(100 + w * 0.56)} ${f(G - h * 0.5)} ${f(100 + w * 0.42)} ${G - 2}Q100 ${G + 4} ${f(100 - w * 0.42)} ${G - 2}Z`;
  let s = '';
  s += `<path d="${body}" fill="${k.body('b', c, { hi: 0.32 })}" stroke="${line}" stroke-width="2.6" stroke-linejoin="round"/>`;
  s += `<path d="${mochi(100, w * 0.62, h * 0.52, G - 2)}" fill="${k.body('bel', o.belly, { hi: 0.3, lo: 0.15 })}"/>`;
  let v = '';
  for (let r = 0; r < 3; r++) for (let i = -2; i <= 2; i++) { const x = 100 + i * 12 + (r % 2) * 6, y = G - h * 0.4 + r * 12; if (Math.abs(x - 100) < w * 0.24) v += `<path d="M${x - 4} ${y}l4 4l4 -4"/>`; }
  s += `<g stroke="${dk(o.belly, 0.4)}" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="0.7">${v}</g>`;
  // 翼
  for (const sx of [-1, 1]) s += `<path d="M${f(100 + sx * w * 0.36)} ${f(G - h * 0.62)}C${f(100 + sx * w * 0.6)} ${f(G - h * 0.5)} ${f(100 + sx * w * 0.6)} ${f(G - h * 0.16)} ${f(100 + sx * w * 0.4)} ${G - 8}C${f(100 + sx * w * 0.36)} ${f(G - h * 0.3)} ${f(100 + sx * w * 0.32)} ${f(G - h * 0.5)} ${f(100 + sx * w * 0.36)} ${f(G - h * 0.62)}Z" fill="${dk(c, 0.18)}" stroke="${line}" stroke-width="2.2" stroke-linejoin="round"/>`;
  s += `<path d="${body}" fill="${k.ao('a', c)}"/>`;
  // 顔の皿
  const ey = G - h * 0.66;
  s += `<path d="M100 ${f(ey + 16)}C${f(100 - w * 0.12)} ${f(ey + 16)} ${f(100 - w * 0.4)} ${f(ey + 16)} ${f(100 - w * 0.4)} ${f(ey - 2)}C${f(100 - w * 0.4)} ${f(ey - 18)} ${f(100 - w * 0.12)} ${f(ey - 20)} 100 ${f(ey - 8)}C${f(100 + w * 0.12)} ${f(ey - 20)} ${f(100 + w * 0.4)} ${f(ey - 18)} ${f(100 + w * 0.4)} ${f(ey - 2)}C${f(100 + w * 0.4)} ${f(ey + 16)} ${f(100 + w * 0.12)} ${f(ey + 16)} 100 ${f(ey + 16)}Z" fill="${lt(c, 0.3)}" opacity="0.6"/>`;
  s += eyes(100, ey, w * 0.2, 9, 'glow', '#1B1F2B', o.eyeCol);
  s += `<path d="M95 ${f(ey + 8)}l5 9l5 -9z" fill="#E9A23B" stroke="#8C5A1A" stroke-width="1.4" stroke-linejoin="round"/>`;
  s += `<g fill="#C98A2C" stroke="#7A4E14" stroke-width="1.4"><path d="M86 ${G - 2}l3 -6l3 6zM92 ${G - 2}l3 -6l3 6zM102 ${G - 2}l3 -6l3 6zM108 ${G - 2}l3 -6l3 6z"/></g>`;
  // 月の欠片の模様（夜の印）
  s += `<path d="M${f(100 + w * 0.2)} ${f(G - h * 0.94)}a7 7 0 1 0 6 9a5.5 5.5 0 1 1 -6 -9z" fill="#F4E3A1" opacity="0.9"/>`;
  return s;
};

// 影（カゲボウシ・カゲノキミ）
S.shade = (k, o) => {
  const c = o.base, w = o.w, h = o.h;
  const tall = !!o.tall;
  const body = tall
    ? `M${f(100 - w * 0.5)} ${G}C${f(100 - w * 0.4)} ${f(G - h * 0.3)} ${f(100 - w * 0.42)} ${f(G - h * 0.7)} ${f(100 - w * 0.26)} ${f(G - h * 0.84)}H${f(100 + w * 0.26)}C${f(100 + w * 0.42)} ${f(G - h * 0.7)} ${f(100 + w * 0.4)} ${f(G - h * 0.3)} ${f(100 + w * 0.5)} ${G}q-8 -8 -16 0q-8 -8 -16 0q-8 -8 -16 0q-8 -8 -16 0q-8 -8 -16 0q-8 -8 -16 0q-8 -8 -16 0q-8 -8 -16 0Z`
    : `M${f(100 - w * 0.46)} ${G}C${f(100 - w * 0.56)} ${f(G - h * 0.5)} ${f(100 - w * 0.36)} ${f(G - h * 0.74)} 100 ${f(G - h * 0.76)}C${f(100 + w * 0.36)} ${f(G - h * 0.74)} ${f(100 + w * 0.56)} ${f(G - h * 0.5)} ${f(100 + w * 0.46)} ${G}q-9 -9 -18.4 0q-9 -9 -18.4 0q-9 -9 -18.4 0q-9 -9 -18.4 0q-9 -9 -18.4 0Z`;
  let s = '';
  s += `<path d="${body}" fill="${k.rad('b', [[0, lt(c, 0.25)], [0.6, c], [1, dk(c, 0.4)]], { cx: 0.4, cy: 0.3, r: 0.8 })}" stroke="${dk(c, 0.6)}" stroke-width="2.4" stroke-linejoin="round"/>`;
  if (o.cape) s += `<path d="M${f(100 - w * 0.3)} ${f(G - h * 0.82)}C${f(100 - w * 0.62)} ${f(G - h * 0.56)} ${f(100 - w * 0.66)} ${f(G - h * 0.2)} ${f(100 - w * 0.56)} ${G - 4}L${f(100 - w * 0.36)} ${f(G - h * 0.3)}ZM${f(100 + w * 0.3)} ${f(G - h * 0.82)}C${f(100 + w * 0.62)} ${f(G - h * 0.56)} ${f(100 + w * 0.66)} ${f(G - h * 0.2)} ${f(100 + w * 0.56)} ${G - 4}L${f(100 + w * 0.36)} ${f(G - h * 0.3)}Z" fill="${k.lin('cp', [[0, o.cape], [1, dk(o.cape, 0.5)]])}" stroke="${dk(o.cape, 0.6)}" stroke-width="2" stroke-linejoin="round"/>`;
  // 帽子
  const hy = tall ? G - h * 0.82 : G - h * 0.7;
  const hw = w * (tall ? 0.78 : 0.86);
  s += `<ellipse cx="100" cy="${f(hy)}" rx="${f(hw / 2)}" ry="${f(hw * 0.13)}" fill="${k.lin('hb', [[0, lt(o.hat, 0.15)], [1, dk(o.hat, 0.35)]])}" stroke="${dk(o.hat, 0.6)}" stroke-width="2.2"/>`;
  const crownH = tall ? h * 0.3 : h * 0.34;
  s += `<path d="M${f(100 - hw * 0.26)} ${f(hy)}C${f(100 - hw * 0.3)} ${f(hy - crownH * 0.6)} ${f(100 - hw * 0.18)} ${f(hy - crownH)} ${f(100 + hw * 0.06)} ${f(hy - crownH * 1.02)}C${f(100 + hw * 0.14)} ${f(hy - crownH * 0.7)} ${f(100 + hw * 0.3)} ${f(hy - crownH * 0.5)} ${f(100 + hw * 0.26)} ${f(hy)}Z" fill="${k.body('hc', o.hat, { hi: 0.22 })}" stroke="${dk(o.hat, 0.6)}" stroke-width="2.2" stroke-linejoin="round"/>`;
  s += `<path d="M${f(100 - hw * 0.27)} ${f(hy - 6)}Q100 ${f(hy - 1)} ${f(100 + hw * 0.27)} ${f(hy - 6)}" stroke="${o.band}" stroke-width="5" fill="none"/>`;
  const ey = tall ? G - h * 0.64 : G - h * 0.44;
  s += eyes(100, ey, w * 0.14, tall ? 6.4 : 7, 'glow', '#000', o.eyeCol);
  if (tall) s += `<path d="M${f(100 - w * 0.18)} ${f(ey - 11)}l${f(w * 0.12)} 4M${f(100 + w * 0.18)} ${f(ey - 11)}l${f(-w * 0.12)} 4" stroke="${o.eyeCol}" stroke-width="2.4" stroke-linecap="round" opacity="0.8"/>`;
  return s;
};

// 流れ星（ホシナガレ）
S.comet = (k, o) => {
  const c = o.base, r = o.w / 2, cx = 112, cy = G - r - 8;
  let s = '';
  // 尾（3 本の帯）
  s += `<path d="M${cx - r * 0.6} ${cy - r * 0.6}C${cx - r * 1.6} ${cy - r * 1.6} ${cx - r * 2.3} ${cy - r * 1.2} ${cx - r * 2.9} ${cy - r * 2.1}C${cx - r * 2.1} ${cy - r * 0.6} ${cx - r * 1.4} ${cy + r * 0.2} ${cx - r * 0.8} ${cy + r * 0.5}Z" fill="${k.lin('tl', [[0, o.tail, 0], [1, o.tail, 0.9]], { x1: 0, y1: 0, x2: 1, y2: 1 })}"/>`;
  s += `<path d="M${cx - r * 0.7} ${cy - r * 0.1}C${cx - r * 1.4} ${cy - r * 0.6} ${cx - r * 2} ${cy - r * 0.2} ${cx - r * 2.6} ${cy - r * 0.9}" stroke="${lt(o.tail, 0.5)}" stroke-width="3" fill="none" stroke-linecap="round" opacity="0.8"/>`;
  // 星の体（丸みのある 5 つ角）
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.72 : r * 1.08;
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    d += (i ? 'L' : 'M') + f(x) + ' ' + f(y);
  }
  d += 'Z';
  s += `<path d="${d}" fill="${k.rad('b', [[0, '#FFFBEA'], [0.45, lt(c, 0.2)], [1, dk(c, 0.15)]], { cx: 0.42, cy: 0.38, r: 0.62 })}" stroke="${dk(c, 0.45)}" stroke-width="4" stroke-linejoin="round"/>`;
  s += `<circle cx="${cx}" cy="${cy + 2}" r="${r * 0.62}" fill="${lt(c, 0.4)}" opacity="0.5"/>`;
  s += eyes(cx, cy + 2, r * 0.26, 6, 'round', '#2A2340');
  s += cheeks(cx, cy + 12, r * 0.44, 5, '#FF8A6A', 0.4);
  s += mouth(cx, cy + 12, 6, 'smile', '#2A2340');
  for (const [x, y, sz] of [[cx + r * 1.2, cy - r * 1.1, 5], [cx - r * 1.4, cy + r * 0.9, 4], [cx + r * 1.3, cy + r * 0.6, 3]]) s += `<path d="M${f(x)} ${f(y - sz)}L${f(x + sz * 0.3)} ${f(y - sz * 0.3)}L${f(x + sz)} ${f(y)}L${f(x + sz * 0.3)} ${f(y + sz * 0.3)}L${f(x)} ${f(y + sz)}L${f(x - sz * 0.3)} ${f(y + sz * 0.3)}L${f(x - sz)} ${f(y)}L${f(x - sz * 0.3)} ${f(y - sz * 0.3)}Z" fill="${lt(c, 0.5)}"/>`;
  return s;
};

// ---------------------------------------------------------------- 24 種の絵の指定
export const ART = {
  1: { s: 'cloud', base: '#CFE6F7', w: 120, h: 92, eyeR: 6.6 },
  2: { s: 'cloud', base: '#8FA4BD', w: 150, h: 112, eyeR: 7, eye: 'sleepy', rain: true, drop: '#7FC2EE', mouth: 'flat' },
  3: { s: 'frog', base: '#8DBE5A', belly: '#E9F0C8', w: 118, h: 96, reed: true, spots: [[-24, 20, 5], [18, 14, 4], [30, 28, 3]] },
  4: { s: 'frog', base: '#3D8C7C', belly: '#D9EFD6', w: 156, h: 124, crown: true, spots: [[-34, 26, 6], [26, 18, 5], [40, 36, 4], [-10, 14, 4]] },
  5: { s: 'bird', base: '#6FB7D1', belly: '#F3F7F2', wing: '#3E8FB0', beak: '#F0A33A', w: 104, h: 108, ripple: true, water: '#7FC2EE', crest: '#3E8FB0' },
  6: { s: 'bubble', base: '#9ED7EE', w: 100 },
  7: { s: 'moss', base: '#6AA84F', w: 112, h: 100 },
  8: { s: 'moss', base: '#5A9446', w: 150, h: 112, trees: true },
  9: { s: 'acorn', base: '#C98B4E', cap: '#7A5A36', w: 96, h: 118 },
  10: { s: 'tree', base: '#8A6440', leaf: '#4E9A48', w: 140, h: 150 },
  11: { s: 'fox', base: '#E2C38E', leaf: '#7DBB55', w: 100, h: 86 },
  12: { s: 'vine', base: '#9FCB9A', vine: '#4F9A4A', w: 104, h: 112 },
  13: { s: 'cat', base: '#F5E8D2', patch: '#E59A4E', tail: '#E59A4E', w: 116, h: 104, sign: true },
  14: { s: 'cat', base: '#2B2F52', ear: '#2B2F52', tail: '#2B2F52', paw: '#3A3F6A', w: 124, h: 112, neon: true },
  15: { s: 'turtle', base: '#9DB77A', shell: '#B65A3C', mortar: '#E8D9C4', w: 128, h: 80 },
  16: { s: 'mailbox', base: '#D64A3E', flag: '#F2C14E', w: 84, h: 116 },
  17: { s: 'mailbox', base: '#C23B33', flag: '#F2C14E', w: 92, h: 142, wings: true, letter: true },
  18: { s: 'bird', base: '#8B96A6', belly: '#EEF0F3', wing: '#5E6978', beak: '#E8B04A', w: 100, h: 112, stripe: '#4A5260' },
  19: { s: 'flame', base: '#F0913A', core: '#FFD66B', w: 96, h: 120 },
  20: { s: 'flame', base: '#E8722E', core: '#FFC94F', w: 118, h: 140, sats: true },
  21: { s: 'owl', base: '#5E4E8C', belly: '#CFC6E6', eyeCol: '#FFD15C', w: 118, h: 128 },
  22: { s: 'shade', base: '#3A3650', hat: '#26232F', band: '#8E6BBE', eyeCol: '#FFE37A', w: 112, h: 112 },
  23: { s: 'shade', base: '#2C2840', hat: '#1C1A24', band: '#C9A445', eyeCol: '#FFE37A', cape: '#4A2E66', w: 118, h: 158, tall: true },
  24: { s: 'comet', base: '#F6C945', tail: '#7FA8F0', w: 92 },
};

/**
 * ノラリの絵（SVG 文字列）。
 * @param no 番号 1..24
 * @param o.size 表示の大きさ（px。width/height に入る。既定 200）
 * @param o.ground 足元の影を入れるか（既定 true）
 * @param o.flip 左右反転
 * @param o.cls svg に付ける class
 */
export function creatureSVG(no, o = {}) {
  const a = ART[no] || ART[1];
  const id = `nr${no}_${++UID}_`;
  const k = kit(id);
  const inner = S[a.s](k, { ...a, no });
  const size = o.size ?? 200;
  const shadow = o.ground === false ? '' : `<ellipse cx="100" cy="${G + 1}" rx="${f(Math.min(80, (a.w || 100) * 0.5))}" ry="7" fill="#000" opacity="0.18"/>`;
  const body = o.flip ? `<g transform="translate(200 0) scale(-1 1)">${inner}</g>` : inner;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="${size}" height="${size}"${o.cls ? ` class="${o.cls}"` : ''} aria-hidden="true"><defs>${k.defs.join('')}</defs>${shadow}${body}</svg>`;
}

/** 絵の幅と高さ（地面からの高さ。AR の当たり判定と影の大きさに使う。200 の箱の中の値） */
export function artBox(no) {
  const a = ART[no] || ART[1];
  const h = a.s === 'bubble' ? a.w + 6 : a.s === 'comet' ? a.w * 1.1 + 10 : a.s === 'tree' ? a.h : a.s === 'mailbox' ? a.h : a.s === 'frog' ? a.h * 0.95 : a.s === 'cat' ? a.h * 1.06 : a.h || a.w;
  return { w: a.w || 100, h: Math.min(196, h) };
}

// ---------------------------------------------------------------- あみだま（投げる道具）
/** 網の目の玉。open（0..1）で上の口が開く */
export function ballSVG(o = {}) {
  const id = `ball${++UID}`;
  const size = o.size ?? 64;
  const net = '#2F7D4A', netD = '#1F5A33';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><defs>`
    + `<radialGradient id="${id}b" cx="0.36" cy="0.3" r="0.8"><stop offset="0" stop-color="#FFFDF4"/><stop offset="0.55" stop-color="#EDE6CF"/><stop offset="1" stop-color="#B9AE8C"/></radialGradient>`
    + `<clipPath id="${id}c"><circle cx="50" cy="52" r="40"/></clipPath>`
    + `<radialGradient id="${id}g"><stop offset="0" stop-color="#fff" stop-opacity="0.85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`
    + `<circle cx="50" cy="52" r="40" fill="url(#${id}b)" stroke="#6E6650" stroke-width="2.4"/>`
    + `<g clip-path="url(#${id}c)" fill="none" stroke="${net}" stroke-width="2.6" stroke-linecap="round">`
    + [-66, -44, -22, 0, 22, 44, 66].map((x) => `<path d="M${50 + x - 40} 4C${50 + x - 18} 30 ${50 + x + 2} 66 ${50 + x + 34} 100"/><path d="M${50 + x + 40} 4C${50 + x + 18} 30 ${50 + x - 2} 66 ${50 + x - 34} 100"/>`).join('')
    + `</g>`
    + `<g clip-path="url(#${id}c)"><circle cx="50" cy="52" r="40" fill="none" stroke="${netD}" stroke-width="9" stroke-opacity="0.18"/></g>`
    // 結び目と紐
    + `<path d="M50 12c-8 -10 -2 -16 4 -12c5 3 2 9 -4 12" fill="none" stroke="#8A5A2B" stroke-width="3.4" stroke-linecap="round"/>`
    + `<circle cx="50" cy="13" r="5" fill="#A86B34" stroke="#5E3A18" stroke-width="1.6"/>`
    + `<ellipse cx="36" cy="34" rx="12" ry="7" transform="rotate(-30 36 34)" fill="url(#${id}g)"/>`
    + `</svg>`;
}

/** おやつ（木の実）の小さな絵 */
export function snackSVG(size = 36) {
  const id = `snk${++UID}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true"><defs><radialGradient id="${id}" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="#FFB0B8"/><stop offset="0.5" stop-color="#E0445A"/><stop offset="1" stop-color="#8E1F33"/></radialGradient></defs>`
    + `<path d="M20 9c2 -5 7 -6 10 -5c-2 4 -6 6 -10 5z" fill="#5FA84A" stroke="#2F6A2A" stroke-width="1.2"/>`
    + `<circle cx="15" cy="24" r="9" fill="url(#${id})" stroke="#7A1A2C" stroke-width="1.4"/><circle cx="26" cy="23" r="8.5" fill="url(#${id})" stroke="#7A1A2C" stroke-width="1.4"/>`
    + `<path d="M20 10c-2 4 -4 6 -5 6M20 10c1 4 4 5 6 5" stroke="#4A6A2A" stroke-width="1.4" fill="none"/>`
    + `<circle cx="12" cy="21" r="2.2" fill="#fff" opacity="0.7"/><circle cx="23.5" cy="20" r="2" fill="#fff" opacity="0.7"/></svg>`;
}
