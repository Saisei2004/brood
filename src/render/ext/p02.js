// ペルソナ 02「道帳」の街のデータ。DOM を使わない（舞台・試験・フィクスチャ作りで同じ物を使う）。
// 街は src/render/map.js の createCity(7)。ここで足す物:
//   店（作り物の名前）・住所・営業時間 / 道のグラフ / 手段ごとの経路と候補 3 本 / 曲がり角の指示 / 電車（早緑線）の乗り継ぎ。
// 座標は街の m（x は右＝東、y は下＝南）。時刻は壁時計の ms。
import { createCity } from '../map.js';

export const CATEGORIES = {
  food: { label: '食事', icon: 'fork.knife', words: ['ごはん', 'ランチ', '食堂', 'レストラン', '定食', 'そば', 'うどん', 'ラーメン', '中華', '洋食'] },
  cafe: { label: 'カフェ', icon: 'cup.and.saucer', words: ['喫茶', 'コーヒー', '珈琲', '茶房', '甘味'] },
  conveni: { label: 'コンビニ', icon: 'storefront', words: ['コンビニ', 'ATM'] },
  station: { label: '駅', icon: 'tram.fill', words: ['駅', '電車', '早緑線'] },
  parking: { label: '駐車場', icon: 'parkingsign', words: ['駐車', 'パーキング', '車'] },
  bakery: { label: 'パン', icon: 'birthday.cake', words: ['パン', 'ベーカリー'] },
  pharmacy: { label: '薬局', icon: 'pills', words: ['薬', 'ドラッグ'] },
  shop: { label: '買い物', icon: 'basket', words: ['店', '買い物', 'スーパー'] },
  book: { label: '書店', icon: 'book', words: ['本', '書店', '本屋'] },
  park: { label: '公園', icon: 'tree', words: ['公園', '緑地', '散歩'] },
  hospital: { label: '病院', icon: 'cross.case', words: ['病院', 'クリニック', '医院'] },
  school: { label: '学校', icon: 'graduationcap', words: ['学校', '小学校', '中学校', '高校'] },
  shrine: { label: '神社', icon: 'building.columns', words: ['神社', 'お参り'] },
  gym: { label: '運動', icon: 'dumbbell', words: ['体育館', 'ジム', 'フィットネス'] },
};

// 作り物の店。anchor の近くの道沿いに置く（同じ種なら同じ所）
const EXTRA = [
  ['conveni', 'ミドリマート 中央駅南口店', 'central', 160], ['conveni', 'デイリーかもめ 中央通り店', 'central', 420],
  ['conveni', 'ミドリマート 富士見台店', 'fujimi', 260], ['conveni', 'デイリーかもめ 弥生町駅前店', 'yayoi', 180],
  ['conveni', 'ミドリマート 若葉台店', 'wakaba', 300], ['conveni', 'デイリーかもめ 野中店', 'nonaka', 260],
  ['food', 'そば処 一松', 'central', 260], ['food', '定食 こまち', 'central', 380], ['food', 'らーめん 浅葱', 'central', 520],
  ['food', '洋食 ひのき亭', 'fujimi', 300], ['food', 'うどん 白妙', 'yayoi', 260], ['food', 'とんかつ 弓張', 'wakaba', 320],
  ['food', 'おむすび 結や', 'central', 300], ['food', '中華 青柳軒', 'nonaka', 300],
  ['bakery', 'パン工房 こむぎ', 'central', 340], ['bakery', 'ベーカリー 朝凪', 'yayoi', 300],
  ['parking', '中央駅南 駐車場', 'central', 200], ['parking', '富士見台 第2駐車場', 'fujimi', 280],
  ['parking', '弥生町駅前 駐車場', 'yayoi', 200], ['parking', '若葉台 駐車場', 'wakaba', 260],
  ['pharmacy', 'すずらん薬局', 'central', 300], ['pharmacy', 'あおば薬局', 'fujimi', 320],
  ['book', '書店 ふみの', 'central', 360],
];
const ANCHORS = { central: { x: -131.9, y: 801.8 }, fujimi: { x: -530, y: 634 }, yayoi: { x: -682, y: -596 }, wakaba: { x: 500, y: 556 }, nonaka: { x: -316, y: 1236 } };

// 営業時間（分）。[開, 閉]。閉が 24*60 を越えるものは翌日まで
const HOURS = {
  conveni: [[0, 1440]], parking: [[0, 1440]], park: [[0, 1440]], shrine: [[0, 1440]],
  cafe: [[7 * 60, 19 * 60]], food: [[11 * 60, 15 * 60], [17 * 60, 21 * 60 + 30]], bakery: [[7 * 60, 18 * 60]],
  pharmacy: [[9 * 60, 19 * 60]], shop: [[10 * 60, 19 * 60]], book: [[10 * 60, 20 * 60]],
  hospital: [[9 * 60, 12 * 60], [14 * 60, 17 * 60]], gym: [[9 * 60, 21 * 60]], station: [[5 * 60, 24 * 60 + 30]], school: [],
};
const KIND = { station: 'station', park: 'park', school: 'school', shrine: 'shrine', hospital: 'hospital', gym: 'gym', shop: 'shop', cafe: 'cafe' };

// 歩く速さ（m/s）。日本の不動産表示の 80 m/分 に合わせる
export const SPEED = { walk: 80 / 60, cycle: 4, car_major: 30 / 3.6, car_minor: 18 / 3.6 };
const TRAIN = { every_min: 7, first_min: 5 * 60 + 2, ride_min: 3, fare: 160, line: '早緑線' };

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash(...xs) { let h = 2166136261; for (const x of xs) { h ^= Math.round(x * 10); h = Math.imul(h, 16777619); } return h >>> 0; }
const f1 = (v) => Math.round(v * 10) / 10;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const worlds = new Map();
/** 街と、その上の店・道のグラフ（種ごとに 1 つ作って使い回す） */
export function mapsWorld(seed = 7) {
  if (!worlds.has(seed)) worlds.set(seed, buildWorld(seed));
  return worlds.get(seed);
}

function buildWorld(seed) {
  const city = createCity(seed);
  const G = buildGraph(city);
  const rng = mulberry(hash(seed, 202));
  const places = city.places.map((p) => ({ id: p.id, name: p.name, category: KIND[p.kind] || 'shop', x: p.x, y: p.y }));
  // 名所の「店」を中身で分ける（豆腐店・惣菜は食事寄りでなく買い物のまま）
  let n = places.length;
  for (const [cat, name, anchor, r] of EXTRA) {
    const A = ANCHORS[anchor];
    let p = null;
    for (let k = 0; k < 400 && !p; k++) {
      const q = city.randomPointOnStreet(rng);
      if (dist(q, A) < r && dist(q, A) > 40 && !places.some((o) => dist(o, q) < 45)) p = q;
    }
    if (!p) continue;
    n += 1;
    places.push({ id: `pl${String(n).padStart(2, '0')}`, name, category: cat, x: f1(p.x), y: f1(p.y) });
  }
  for (const p of places) {
    const d = city.districts.slice().sort((a, b) => dist(a, p) - dist(b, p))[0];
    const h = hash(p.x, p.y);
    p.district = d.name;
    p.address = `${d.name}${1 + (h % 4)}丁目${3 + ((h >>> 3) % 26)}-${1 + ((h >>> 9) % 12)}`;
    p.hours = HOURS[p.category] || [];
    p.category_label = CATEGORIES[p.category]?.label || '場所';
    p.icon = CATEGORIES[p.category]?.icon || 'mappin';
    const slug = webSlug(p.name);
    p.web = slug && !['park', 'school', 'shrine', 'station', 'parking'].includes(p.category) ? `${slug}.example` : null;
    p.phone = ['conveni', 'food', 'cafe', 'bakery', 'pharmacy', 'hospital', 'book', 'gym', 'shop'].includes(p.category);
    p.search_text = toHira(`${p.name} ${p.category_label} ${(CATEGORIES[p.category]?.words || []).join(' ')} ${p.district}`);
  }
  const byId = new Map(places.map((p) => [p.id, p]));

  const world = {
    seed, city, graph: G, places, byId,
    place: (id) => byId.get(String(id)) || null,
    districtOf(p) { return city.districts.slice().sort((a, b) => dist(a, p) - dist(b, p))[0]?.name || ''; },
    /** 検索。q は名前・分類・町名のどれでも。near から近い順（一致の強さが同じなら） */
    search(q, near, { limit = 20, category = null } = {}) {
      const qq = toHira(String(q || '').trim());
      const cat = category || Object.entries(CATEGORIES).find(([, c]) => toHira(c.label) === qq)?.[0];
      const out = [];
      for (const p of places) {
        let score = 0;
        if (cat) score = p.category === cat ? 3 : 0;
        if (!score && qq) {
          const nm = toHira(p.name);
          if (nm.startsWith(qq)) score = 4; else if (nm.includes(qq)) score = 3; else if (p.search_text.includes(qq)) score = 2;
          else if (qq.length >= 2 && [...qq].every((ch) => nm.includes(ch))) score = 1;
        }
        if (score) out.push({ p, score, d: near ? dist(near, p) : 0 });
      }
      out.sort((a, b) => b.score - a.score || a.d - b.d);
      return out.slice(0, limit).map((o) => o.p);
    },
    openState: (p, wall) => openState(p, wall),
    /** 手段ごとの候補（最大 3 本）。now は壁時計の ms */
    plan(from, to, mode = 'walk', now = Date.now()) {
      if (mode === 'transit') return planTransit(world, from, to, now);
      return planRoad(world, from, to, mode, now);
    },
    /** 1 本の経路（徒歩）。指示つき */
    route(from, to, mode = 'walk') { const r = G.shortest(from, to, mode); return r ? finishPath(G, r, mode) : null; },
  };
  return world;
}

// ---------------------------------------------------------------- 営業時間
export function openState(p, wall) {
  const hours = p.hours || [];
  if (!hours.length) return { open: null, text: '' };
  if (hours.length === 1 && hours[0][0] === 0 && hours[0][1] >= 1440) return { open: true, text: p.category === 'park' || p.category === 'shrine' ? '終日' : '24時間営業' };
  const d = new Date(wall); const m = d.getHours() * 60 + d.getMinutes();
  for (const [a, b] of hours) {
    if (m >= a && m < b) return { open: true, text: `営業中・${hmOf(b)}まで`, closes_in: b - m };
    if (b > 1440 && m < b - 1440) return { open: true, text: `営業中・${hmOf(b - 1440)}まで`, closes_in: b - 1440 - m };
  }
  const next = hours.find(([a]) => a > m) || hours[0];
  return { open: false, text: `営業時間外・${hmOf(next[0])}から` };
}
export function hoursText(p) {
  const hs = p.hours || [];
  if (!hs.length) return '';
  if (hs.length === 1 && hs[0][0] === 0 && hs[0][1] >= 1440) return '24時間';
  return hs.map(([a, b]) => `${hmOf(a)}〜${hmOf(b % 1440 === 0 && b > 0 ? 1440 : b)}`).join('、');
}
export function hmOf(min) { min = ((Math.round(min) % 1440) + 1440) % 1440; return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`; }
export function hmWall(ms) { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; }

// ---------------------------------------------------------------- 道のグラフ
function buildGraph(city) {
  const Q = 2;
  const key = (p) => `${Math.round(p.x / Q)},${Math.round(p.y / Q)}`;
  const idx = new Map(), X = [], Y = [], adj = [];
  const E = []; // {a, b, len, cls, name}
  const node = (p) => { const k = key(p); let i = idx.get(k); if (i == null) { i = X.length; idx.set(k, i); X.push(p.x); Y.push(p.y); adj.push([]); } return i; };
  for (const s of city.streets) {
    for (let i = 1; i < s.points.length; i++) {
      const a = node(s.points[i - 1]), b = node(s.points[i]);
      if (a === b) continue;
      const e = E.length;
      E.push({ a, b, len: Math.hypot(X[a] - X[b], Y[a] - Y[b]), cls: s.cls, name: s.name || null });
      adj[a].push(e); adj[b].push(e);
    }
  }
  // 一番大きなつながりだけを使う（街の外れの切れた道に吸い付かないように）
  const comp = new Int32Array(X.length).fill(-1);
  let best = -1, bestN = 0;
  for (let s = 0, c = 0; s < X.length; s++) {
    if (comp[s] >= 0) continue;
    let cnt = 0; const st = [s]; comp[s] = c;
    while (st.length) { const v = st.pop(); cnt++; for (const e of adj[v]) { const o = E[e].a === v ? E[e].b : E[e].a; if (comp[o] < 0) { comp[o] = c; st.push(o); } } }
    if (cnt > bestN) { bestN = cnt; best = c; }
    c++;
  }
  const live = E.map((e) => comp[e.a] === best);
  // 線分の格子（近い道を探す）
  const CELL = 60, grid = new Map();
  const gk = (cx, cy) => cx * 100003 + cy;
  E.forEach((e, i) => {
    if (!live[i]) return;
    const x0 = Math.floor(Math.min(X[e.a], X[e.b]) / CELL), x1 = Math.floor(Math.max(X[e.a], X[e.b]) / CELL);
    const y0 = Math.floor(Math.min(Y[e.a], Y[e.b]) / CELL), y1 = Math.floor(Math.max(Y[e.a], Y[e.b]) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { const k = gk(cx, cy); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
  });
  function snap(p, mode) {
    let bestD = Infinity, out = null;
    for (let r = 0; r < 12 && !out; r++) {
      const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL);
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        for (const i of grid.get(gk(cx + dx, cy + dy)) || []) {
          const e = E[i];
          if (mode === 'car' && e.cls === 'path') continue;
          const ax = X[e.a], ay = Y[e.a], bx = X[e.b], by = Y[e.b];
          const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
          const t = Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / L2));
          const x = ax + (bx - ax) * t, y = ay + (by - ay) * t, d = Math.hypot(p.x - x, p.y - y);
          if (d < bestD) { bestD = d; out = { e: i, t, x, y, d }; }
        }
      }
      if (out && bestD > (r + 1) * CELL) out = null; // もっと外の輪に近い物があるかも
    }
    return out;
  }
  const cost = (e, mode) => {
    if (mode === 'car') { if (e.cls === 'path') return Infinity; return e.len / (e.cls === 'major' ? SPEED.car_major : SPEED.car_minor); }
    if (mode === 'cycle') return e.len / SPEED.cycle;
    return (e.len / SPEED.walk) * (e.cls === 'major' ? 1.06 : e.cls === 'path' ? 0.96 : 1);
  };
  /** 最短（penalty: 辺ごとの倍率の Map） */
  function shortest(from, to, mode = 'walk', penalty = null) {
    const A = snap(from, mode), B = snap(to, mode);
    if (!A || !B) return null;
    const N = X.length;
    const D = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), prevE = new Int32Array(N).fill(-1);
    const w = (i) => cost(E[i], mode) * (penalty?.get(i) || 1);
    const heap = [];
    const push = (v, d) => { heap.push([d, v]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    const ea = E[A.e], eb = E[B.e];
    if (A.e === B.e) {
      return { pts: [{ x: A.x, y: A.y }, { x: B.x, y: B.y }], edges: [A.e], from: A, to: B };
    }
    D[ea.a] = A.t * w(A.e); D[ea.b] = (1 - A.t) * w(A.e);
    push(ea.a, D[ea.a]); push(ea.b, D[ea.b]);
    const endA = B.t * w(B.e), endB = (1 - B.t) * w(B.e);
    let best = Infinity, bestEnd = -1;
    while (heap.length) {
      const [d, v] = pop();
      if (d > D[v]) continue;
      if (d >= best) break;
      if (v === eb.a && d + endA < best) { best = d + endA; bestEnd = v; }
      if (v === eb.b && d + endB < best) { best = d + endB; bestEnd = v; }
      for (const i of adj[v]) {
        if (!live[i]) continue;
        const e = E[i]; const o = e.a === v ? e.b : e.a;
        const nd = d + w(i);
        if (nd < D[o]) { D[o] = nd; prev[o] = v; prevE[o] = i; push(o, nd); }
      }
    }
    if (bestEnd < 0) return null;
    const chain = [], edges = [];
    for (let v = bestEnd; v >= 0; v = prev[v]) { chain.push(v); if (prevE[v] >= 0) edges.push(prevE[v]); }
    chain.reverse(); edges.reverse();
    const startEdge = A.e, endEdge = B.e;
    const pts = [{ x: A.x, y: A.y }, ...chain.map((v) => ({ x: X[v], y: Y[v] })), { x: B.x, y: B.y }];
    return { pts: dedupe(pts), edges: [startEdge, ...edges, endEdge], nodeEdges: edges, chain, from: A, to: B };
  }
  return { X, Y, E, adj, snap, shortest, cost };
}

function dedupe(pts) { const out = []; for (const p of pts) { const q = out[out.length - 1]; if (!q || Math.hypot(q.x - p.x, q.y - p.y) > 0.5) out.push({ x: f1(p.x), y: f1(p.y) }); } return out; }

/** 点列の累積距離 */
export function cumulative(pts) { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + dist(pts[i - 1], pts[i])); return c; }

/** p を線に投影: 進んだ距離・線からの離れ・区間。hint があればその前後だけを先に見る */
export function projectOn(pts, cum, p, hint = null) {
  let best = { off: Infinity, along: 0, seg: 0 };
  const scan = (i0, i1) => {
    for (let i = Math.max(1, i0); i <= Math.min(pts.length - 1, i1); i++) {
      const a = pts[i - 1], b = pts[i];
      const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1e-9;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2));
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      const off = Math.hypot(p.x - x, p.y - y);
      if (off < best.off - 0.01) best = { off, along: cum[i - 1] + Math.sqrt(L2) * t, seg: i, x, y };
    }
  };
  if (hint != null) scan(hint - 6, hint + 40);
  if (hint == null || best.off > 25) scan(1, pts.length - 1);
  return best;
}
/** 線の上で、始めから along m の点 */
export function pointAt(pts, cum, along) {
  if (!pts.length) return null;
  if (along <= 0) return pts[0];
  for (let i = 1; i < pts.length; i++) if (cum[i] >= along) { const t = (along - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }; }
  return pts[pts.length - 1];
}
const bearing = (a, b) => (Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI; // 北が 0、時計回り
const angDiff = (a, b) => { let d = b - a; while (d > 180) d -= 360; while (d < -180) d += 360; return d; };
const COMPASS = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
const compassOf = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/** 点列と使った辺から、曲がり角の指示を作る */
function finishPath(G, r, mode) {
  const pts = r.pts, cum = cumulative(pts), total = cum[cum.length - 1];
  // 各点の上にある道の名前（点 i から先の区間）
  const nameAt = (i) => {
    // 一番近い辺の名前（使った辺の中から）
    const a = pts[i], b = pts[Math.min(pts.length - 1, i + 1)];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    let bestN = null, bd = 6;
    for (const e of r.edges) {
      const E = G.E[e]; const ax = G.X[E.a], ay = G.Y[E.a], bx = G.X[E.b], by = G.Y[E.b];
      const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1; const t = Math.max(0, Math.min(1, ((mx - ax) * (bx - ax) + (my - ay) * (by - ay)) / L2));
      const d = Math.hypot(mx - (ax + (bx - ax) * t), my - (ay + (by - ay) * t));
      if (d < bd) { bd = d; bestN = E.name; }
    }
    return bestN;
  };
  const steps = [];
  const look = 14;
  const start = pointAt(pts, cum, Math.min(total, look));
  steps.push({ kind: 'depart', at_m: 0, x: pts[0].x, y: pts[0].y, icon: 'arrow.up', street: nameAt(0), text: `${nameAt(0) ? nameAt(0) + 'を' : ''}${compassOf(bearing(pts[0], start))}へ進む` });
  let lastTurn = -999;
  for (let i = 1; i < pts.length - 1; i++) {
    const at = cum[i];
    if (at < 18 || total - at < 12) continue;
    const pIn = pointAt(pts, cum, at - look), pOut = pointAt(pts, cum, at + look);
    const d = angDiff(bearing(pIn, pts[i]), bearing(pts[i], pOut));
    if (Math.abs(d) < 32) continue;
    if (at - lastTurn < 22) { // 近すぎる曲がりは強い方を残す
      const prev = steps[steps.length - 1];
      if (Math.abs(d) <= Math.abs(prev._d)) continue;
      steps.pop();
    }
    const right = d > 0, slight = Math.abs(d) < 60;
    const street = nameAt(i);
    const dirText = slight ? `斜め${right ? '右' : '左'}へ` : `${right ? '右' : '左'}に曲がる`;
    steps.push({
      kind: slight ? (right ? 'slight_right' : 'slight_left') : right ? 'right' : 'left', _d: d, at_m: Math.round(at), x: pts[i].x, y: pts[i].y,
      icon: slight ? (right ? 'arrow.up.right' : 'arrow.up.left') : right ? 'arrow.turn.up.right' : 'arrow.turn.up.left',
      street, text: street ? `${dirText.replace(/に曲がる$/, '折')}して${street}へ`.replace('斜め右へして', '斜め右に入って').replace('斜め左へして', '斜め左に入って') : dirText,
    });
    lastTurn = at;
  }
  const end = pts[pts.length - 1];
  steps.push({ kind: 'arrive', at_m: Math.round(total), x: end.x, y: end.y, icon: 'flag.checkered', street: null, text: '目的地に到着' });
  for (const s of steps) delete s._d;
  // 経由する名前つきの道（一番長く通る物）
  const byName = new Map();
  for (const e of r.edges) { const E = G.E[e]; if (E.name) byName.set(E.name, (byName.get(E.name) || 0) + E.len); }
  const via = [...byName.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  let sec = 0; for (const e of r.edges) sec += G.cost(G.E[e], mode === 'car' ? 'car' : mode === 'cycle' ? 'cycle' : 'walk');
  // 端の半端な辺の分を引く（始め・終わりの辺は全部は通らない）
  const walkSec = total / (mode === 'car' ? SPEED.car_minor : mode === 'cycle' ? SPEED.cycle : SPEED.walk);
  if (mode !== 'car') sec = walkSec; else sec = Math.max(walkSec * 0.6, Math.min(sec, walkSec)) + steps.length * 8; // 車は曲がり角・信号で 8 秒ずつ
  return { points: pts, cum, distance_m: Math.round(total), seconds: Math.round(sec), steps, via, edges: r.edges };
}

function overlap(a, b) {
  const sb = new Set(b.edges); let shared = 0, all = 0;
  return (() => { for (const e of a.edges) { all++; if (sb.has(e)) shared++; } return all ? shared / all : 1; })();
}

function planRoad(world, from, to, mode, now) {
  const G = world.graph;
  const first = G.shortest(from, to, mode);
  if (!first) return [];
  const base = finishPath(G, first, mode);
  const got = [base];
  const penalty = new Map();
  const bump = (r) => { for (const e of r.edges) penalty.set(e, (penalty.get(e) || 1) * 1.45); };
  bump(base);
  for (let k = 0; k < 9 && got.length < 3; k++) {
    const r = G.shortest(from, to, mode, penalty);
    if (!r) break;
    const c = finishPath(G, r, mode);
    bump(c);
    if (c.seconds > base.seconds * 1.5 + 60) continue;
    if (got.some((g) => overlap(c, g) > 0.72)) continue;
    got.push(c);
  }
  got.sort((a, b) => a.seconds - b.seconds);
  // 「〜経由」が重ならないように、2 本目からは他と違う道の名前を選ぶ
  const used = new Set();
  for (const c of got) {
    if (c.via && !used.has(c.via)) { used.add(c.via); continue; }
    const names = new Map();
    for (const e of c.edges) { const E = G.E[e]; if (E.name && !used.has(E.name)) names.set(E.name, (names.get(E.name) || 0) + E.len); }
    const alt = [...names.entries()].sort((a, b) => b[1] - a[1])[0];
    c.via = alt && alt[1] > 60 ? alt[0] : null;
    if (c.via) used.add(c.via);
  }
  return got.map((c, i) => decorate(world, c, mode, now, i));
}

function decorate(world, c, mode, now, i) {
  const minutes = Math.max(1, Math.round(c.seconds / 60));
  const arrive = now + c.seconds * 1000;
  const icon = mode === 'car' ? 'car.fill' : mode === 'cycle' ? 'bicycle' : 'figure.walk';
  const via = c.via ? `${c.via}経由` : `${world.districtOf(pointAt(c.points, c.cum, c.distance_m / 2))}を通る`;
  return {
    id: `${mode}-${i}`, mode, index: i, minutes, seconds: c.seconds, distance_m: c.distance_m, arrive_hm: hmWall(arrive), depart_hm: hmWall(now),
    points: c.points, steps: c.steps, via,
    title: `${minutes}分`,
    subtitle: `${hmWall(arrive)} 着・${fmtDist(c.distance_m)}・${via}`,
    chain: [{ icon, text: `${minutes}` }],
    legs: [{ mode, minutes, points: c.points }],
    note: i === 0 ? '最短' : '',
  };
}

function planTransit(world, from, to, now) {
  const st = world.city.railway.stations;
  const near = (p) => st.slice().sort((a, b) => dist(a, p) - dist(b, p))[0];
  const s1 = near(from), s2 = near(to);
  if (!s1 || !s2 || s1.name === s2.name) return [];
  const w1 = world.route(from, s1), w2 = world.route(s2, to);
  if (!w1 || !w2) return [];
  // 線路の点列（2 駅の間）
  const rp = world.city.railway.points;
  const ni = (s) => rp.reduce((bi, p, i) => (dist(p, s) < dist(rp[bi], s) ? i : bi), 0);
  let i1 = ni(s1), i2 = ni(s2);
  const ride = i1 <= i2 ? rp.slice(i1, i2 + 1) : rp.slice(i2, i1 + 1).reverse();
  const walk1 = Math.ceil(w1.distance_m / SPEED.walk / 60), walk2 = Math.ceil(w2.distance_m / SPEED.walk / 60);
  const d = new Date(now); const nowMin = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  const ready = nowMin + walk1 + 1; // ホームまで 1 分
  let dep = TRAIN.first_min + Math.ceil(Math.max(0, ready - TRAIN.first_min) / TRAIN.every_min) * TRAIN.every_min;
  const walkOnly = Math.round(dist(from, to) * 1.3 / SPEED.walk / 60);
  const out = [];
  for (let k = 0; k < 3; k++, dep += TRAIN.every_min) {
    const arrMin = dep + TRAIN.ride_min + walk2;
    const minutes = Math.round(arrMin - nowMin);
    const pts = [...w1.points, ...ride.map((p) => ({ x: f1(p.x), y: f1(p.y) })), ...w2.points];
    const arrive = now + (arrMin - nowMin) * 60000;
    out.push({
      id: `transit-${k}`, mode: 'transit', index: k, minutes, seconds: minutes * 60, distance_m: w1.distance_m + w2.distance_m + Math.round(cumulative(ride).at(-1)),
      arrive_hm: hmWall(arrive), depart_hm: hmOf(dep), points: pts, steps: w1.steps.slice(0, -1).concat([{ kind: 'board', at_m: w1.distance_m, x: s1.x, y: s1.y, icon: 'tram.fill', text: `${s1.name}から${TRAIN.line}に乗る（${hmOf(dep)} 発）` }]),
      via: `${s1.name}から${TRAIN.line}`,
      title: `${minutes}分`,
      subtitle: `${hmOf(dep)} 発 → ${hmWall(arrive)} 着・${TRAIN.fare}円`,
      chain: [{ icon: 'figure.walk', text: `${walk1}` }, { icon: 'tram.fill', text: `${TRAIN.line} ${TRAIN.ride_min}` }, { icon: 'figure.walk', text: `${walk2}` }],
      legs: [{ mode: 'walk', minutes: walk1, points: w1.points }, { mode: 'train', minutes: TRAIN.ride_min, points: ride, line: TRAIN.line, from: s1.name, to: s2.name, dep_hm: hmOf(dep) }, { mode: 'walk', minutes: walk2, points: w2.points }],
      note: k === 0 ? (minutes >= walkOnly ? '歩いたほうが早い' : '早い') : '',
      fare: TRAIN.fare,
    });
  }
  return out;
}

export function fmtDist(m) { if (m == null || !isFinite(m)) return ''; if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`; return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`; }

// ---------------------------------------------------------------- 文字
/** カタカナ → ひらがな、全角英数 → 半角、空白を詰める（検索の照合用） */
export function toHira(s) {
  return String(s).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).toLowerCase();
}
const ROMA = { あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko', さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho', ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', を: 'o', ん: 'n', が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo', だ: 'da', で: 'de', ど: 'do', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo', ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po' };
function webSlug(name) {
  const last = toHira(String(name).split(/\s+/).pop());
  if (!/^[ぁ-ん]+$/.test(last)) return null;
  let out = '';
  for (let i = 0; i < last.length; i++) {
    const c = last[i];
    if (c === 'っ') { const nx = ROMA[last[i + 1]]; out += nx ? nx[0] : ''; continue; }
    out += ROMA[c] ?? '';
  }
  return out.length >= 3 ? out : null;
}
