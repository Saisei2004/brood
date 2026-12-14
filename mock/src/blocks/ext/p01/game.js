// p01 位置ゲームの遊びの決まり（DOM を使わない。画面部品と処理系の両方から呼ぶ）。
//   まゆ     歩いた距離で進む（かえると新しいノラリ＋その種類のかけら）
//   育成     つよくする = かけら 1・ほしつぶ 200 で つよさ +8〜12（種類の上限まで）
//   進化     かけら 25 か 50（species.evolve_cost）で次の段の種類へ。つよさは上限の比で伸びる
//   みちしるべ 回すと道具が 3〜4 個（あみだま 70%・おやつ 25%・まゆ 5%）。同じ場所は 5 分待つ。持ち物は 200 個まで
// 1 回の操作の書き込みは、続けて行う（本物は 1 つのトランザクション）。
export const SHARDS_PER_CATCH = 3;
export const GROW = { shards: 1, dust: 200 };
export const SPIN_WAIT_MS = 5 * 60 * 1000;
export const BAG_MAX = 200;
const HATCH = { 2000: { rarity: [1], shards: 10 }, 5000: { rarity: [1, 2], shards: 20 }, 10000: { rarity: [2, 3], shards: 30 } };

const one = (db, sql, p, t) => { try { return db.all(sql, p, t)[0] || null; } catch { return null; } };
export const item = (db, key) => one(db, 'SELECT * FROM items WHERE key = ?', [key], 'items');
export const species = (db, no) => one(db, 'SELECT * FROM species WHERE "no" = ?', [Number(no)], 'species');
export function addItem(db, key, n) {
  const it = item(db, key);
  if (it) db.update('items', it.id, { count: Math.max(0, Number(it.count || 0) + n) });
}
/** 袋の中の数（あみだま・おやつ。ほしつぶ・まゆは数えない） */
export function bagCount(db) {
  return (one(db, "SELECT SUM(count) AS n FROM items WHERE key IN ('amidama','snack')", [], 'items')?.n) || 0;
}
export function seeded(str) {
  let a = 0;
  for (const ch of String(str)) a = (Math.imul(a, 31) + ch.charCodeAt(0)) | 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- まゆ ----------
export function incubating(db) {
  try { return db.all('SELECT * FROM cocoons WHERE hatched_no IS NULL ORDER BY goal_m, id', [], 'cocoons'); } catch { return []; }
}
export function readyCocoons(db) { return incubating(db).filter((c) => Number(c.progress_m) >= Number(c.goal_m)); }
/** 歩いた m をまゆに足す（全部のまゆが同時に進む。満ちたら止まる） */
export function advanceCocoons(db, m) {
  if (!(m > 0)) return;
  for (const c of incubating(db)) {
    const g = Number(c.goal_m), p = Number(c.progress_m || 0);
    if (p >= g) continue;
    db.update('cocoons', c.id, { progress_m: Math.min(g, Math.round((p + m) * 10) / 10) });
  }
}
/** かえす。出る種類は距離で決まる（進化した後の姿は出ない）。結果 {creature, sp, shards} */
export function hatch(db, cocoon, { place = '' } = {}) {
  if (!cocoon || cocoon.hatched_no != null) return null;
  const rule = HATCH[cocoon.goal_m] || HATCH[2000];
  const all = db.all('SELECT * FROM species ORDER BY "no"', [], 'species');
  const evolved = new Set(all.map((s) => s.evolves_to).filter(Boolean));
  let pool = all.filter((s) => rule.rarity.includes(s.rarity) && !evolved.has(s.no) && s.biome !== 'night');
  // まだ捕まえていない種類を先に（ノラリ帳が埋まる楽しみ）
  const have = new Set(db.all('SELECT DISTINCT species_no FROM creatures', [], 'creatures').map((x) => x.species_no));
  if (pool.some((s) => !have.has(s.no))) pool = pool.filter((s) => !have.has(s.no));
  const r = seeded(`${cocoon.goal_m}_${cocoon.created_at}`);
  const sp = pool[Math.floor(r() * pool.length)] || all[0];
  const power = Math.round(sp.power_max * (0.3 + 0.2 * r()));
  const creature = db.insert('creatures', { species_no: sp.no, name: sp.name, power, place: place || `${cocoon.goal_m / 1000}kmのまゆ` });
  db.update('cocoons', cocoon.id, { hatched_no: sp.no });
  db.update('species', sp.id, { shards: Number(sp.shards || 0) + rule.shards });
  return { creature, sp, shards: rule.shards };
}

// ---------- 育成と進化 ----------
// かけらは「系統」（進化の前と後）で共通。表では各段の species.shards に分かれて入るので、足して数え、根から順に使う
export function family(db, no) {
  const all = db.all('SELECT * FROM species', [], 'species');
  const by = new Map(all.map((s) => [s.no, s]));
  let root = by.get(Number(no));
  for (let up = all.find((s) => s.evolves_to === root?.no); up; up = all.find((s) => s.evolves_to === root.no)) root = up;
  const chain = [];
  for (let s = root; s && chain.length < 5; s = s.evolves_to ? by.get(s.evolves_to) : null) chain.push(s);
  return chain;
}
export function familyShards(db, no) { return family(db, no).reduce((a, s) => a + Number(s.shards || 0), 0); }
function spendShards(db, no, n) {
  for (const s of family(db, no)) {
    if (n <= 0) break;
    const have = Number(s.shards || 0), use = Math.min(have, n);
    if (use) { db.update('species', s.id, { shards: have - use }); n -= use; }
  }
}
/** 今の持ち分と、つよくする・進化に足りない数 */
export function growthState(db, creature) {
  const sp = species(db, creature.species_no) || {};
  const shards = familyShards(db, creature.species_no), dust = Number(item(db, 'stardust')?.count || 0);
  const max = Number(sp.power_max || 0), power = Number(creature.power || 0);
  const to = sp.evolves_to ? species(db, sp.evolves_to) : null;
  return {
    sp, to, shards, dust, power, max,
    grow: power >= max ? { full: true } : { shardsShort: Math.max(0, GROW.shards - shards), dustShort: Math.max(0, GROW.dust - dust) },
    evolve: to ? { cost: Number(sp.evolve_cost || 25), short: Math.max(0, Number(sp.evolve_cost || 25) - shards) } : null,
  };
}
export function grow(db, creature, r = Math.random) {
  const s = growthState(db, creature);
  if (s.grow.full || s.grow.shardsShort || s.grow.dustShort) return { ok: false, state: s };
  const gain = Math.min(s.max - s.power, 8 + Math.floor(r() * 5));
  spendShards(db, creature.species_no, GROW.shards);
  addItem(db, 'stardust', -GROW.dust);
  const row = db.update('creatures', creature.id, { power: s.power + gain });
  return { ok: true, gain, row };
}
/** 進化。元に戻す関数 undo を返す（「取り消す」のトースト用） */
export function evolve(db, creature) {
  const s = growthState(db, creature);
  if (!s.evolve || s.evolve.short) return { ok: false, state: s };
  const before = { species_no: creature.species_no, name: creature.name, power: creature.power };
  const power = Math.min(s.to.power_max, Math.round(s.power * (s.to.power_max / Math.max(1, s.max))));
  spendShards(db, creature.species_no, s.evolve.cost);
  const row = db.update('creatures', creature.id, { species_no: s.to.no, name: creature.name === s.sp.name ? s.to.name : creature.name, power });
  const undo = () => {
    const root = family(db, s.sp.no)[0];
    db.update('species', root.id, { shards: Number(root.shards || 0) + s.evolve.cost });
    db.update('creatures', creature.id, before);
  };
  return { ok: true, from: s.sp, to: s.to, row, undo };
}

// ---------- みちしるべ ----------
export function lastSpin(db, stopName) {
  return one(db, 'SELECT * FROM spins WHERE stop = ? ORDER BY created_at DESC LIMIT 1', [stopName], 'spins');
}
export function spinWait(db, stopName, now) {
  const l = lastSpin(db, stopName);
  return l ? Math.max(0, Number(l.created_at) + SPIN_WAIT_MS - now) : 0;
}
export const LOOT_NAME = { amidama: 'あみだま', snack: 'おやつ', cocoon: 'まゆ' };
/** 回す。{got: [{key, n}]}・{full: true}・{wait: ms} */
export function spin(db, stop, now) {
  const w = spinWait(db, stop.name, now);
  if (w > 0) return { wait: w };
  const room = BAG_MAX - bagCount(db);
  db.insert('spins', { stop: stop.name });
  if (room <= 0) return { full: true, got: [] };
  const r = seeded(`loot|${stop.key || stop.name}|${Math.floor(now / SPIN_WAIT_MS)}`);
  const n = 3 + (r() < 0.35 ? 1 : 0), got = {};
  let left = room;
  for (let i = 0; i < n; i++) {
    const x = r(), k = x < 0.7 ? 'amidama' : x < 0.95 ? 'snack' : 'cocoon';
    if (k !== 'cocoon' && left <= 0) continue;
    if (k === 'cocoon' && (got.cocoon || incubating(db).length >= 3)) { got.amidama = (got.amidama || 0) + 1; left--; continue; }
    got[k] = (got[k] || 0) + 1;
    if (k !== 'cocoon') left--;
  }
  for (const [k, c] of Object.entries(got)) {
    if (k === 'cocoon') db.insert('cocoons', { goal_m: r() < 0.6 ? 2000 : 5000, progress_m: 0 });
    else addItem(db, k, c);
  }
  return { got: ['amidama', 'snack', 'cocoon'].filter((k) => got[k]).map((k) => ({ key: k, n: got[k] })) };
}

// ---------- 録画を始めた時の表（録画の before.tables。使い始めて 2 週間などの状態） ----------
export function applyBefore(db, tables, now) {
  for (const r of tables.species || []) { const sp = species(db, r.no); if (sp) db.update('species', sp.id, { shards: r.shards }); }
  for (const r of tables.items || []) { const it = item(db, r.key); if (it) db.update('items', it.id, { count: r.count }); }
  if (tables.cocoons) { for (const c of db.all('SELECT id FROM cocoons', [], 'cocoons')) db.remove('cocoons', c.id, { soft: false }); for (const c of tables.cocoons) db.insert('cocoons', c); }
  for (const t of ['encounters', 'creatures']) {
    for (const r of tables[t] || []) {
      const { ago_h, ...v } = r;
      const at = ago_h != null ? now - ago_h * 3600000 : now;
      db.insert(t, { ...v, created_at: at, updated_at: at });
    }
  }
}
