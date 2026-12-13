// 食事記録の計算（DOM 非依存）: 場面の正解、栄養の計算、食事の区切り、見本の履歴、かなの正規化。
// 栄養の値は共有パック shared/meal/foods_sample_v1 の「見本」の表（架空の値）から引く。

/** 場面（模擬の映像に描く食卓）。box は判定の枠 [x, y, w, h]（0..1）。描画は src/render/ext/p09.js が同じ枠で描く。
 *  grams: 本当の量、est: 量の推定のずれ（×）、conf: 自作モデルの確信度、alt: 1 位を取り違える時の候補 */
export const SCENES = {
  asa: {
    label: '朝の和定食',
    dishes: [
      { food: 'ohitashi', box: [0.12, 0.19, 0.27, 0.13], grams: 70, est: 1.1, conf: 0.52, demo_top1: 'goma_ae' },
      { food: 'tamagoyaki', box: [0.59, 0.185, 0.30, 0.14], grams: 60, est: 1.15, conf: 0.74 },
      { food: 'salmon', box: [0.16, 0.355, 0.68, 0.135], grams: 80, est: 0.95, conf: 0.93 },
      { food: 'rice', box: [0.09, 0.54, 0.38, 0.18], grams: 150, est: 1.13, conf: 0.97 },
      { food: 'miso', box: [0.53, 0.54, 0.38, 0.18], grams: 180, est: 1.0, conf: 0.95 },
    ],
  },
  karaage: {
    label: '唐揚げ定食',
    dishes: [
      { food: 'hijiki', box: [0.09, 0.18, 0.25, 0.12], grams: 60, est: 0.9, conf: 0.55, demo_top1: 'kiriboshi' },
      { food: 'cabbage', box: [0.25, 0.33, 0.27, 0.15], grams: 50, est: 1.2, conf: 0.66 },
      { food: 'karaage', box: [0.47, 0.32, 0.38, 0.17], grams: 140, est: 1.07, conf: 0.88, count: 4 },
      { food: 'rice', box: [0.09, 0.56, 0.38, 0.18], grams: 200, est: 0.95, conf: 0.97 },
      { food: 'miso', box: [0.53, 0.56, 0.38, 0.18], grams: 180, est: 1.0, conf: 0.95 },
    ],
  },
};

export const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'];
export const SLOT_LABEL = { breakfast: '朝食', lunch: '昼食', dinner: '夕食', snack: '間食' };
/** 時刻から食事の区切り（4:00〜10:30 朝、〜15:00 昼、17:00〜23:00 夕、ほかは間食） */
export function slotAt(ms) {
  const d = new Date(ms), m = d.getHours() * 60 + d.getMinutes();
  if (m >= 240 && m < 630) return 'breakfast';
  if (m >= 630 && m < 900) return 'lunch';
  if (m >= 1020 && m < 1380) return 'dinner';
  return 'snack';
}
export function ymd(ms) { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

/** 目標（1 日）。エネルギーは設定、PFC はエネルギー比 15/25/60%、食塩相当量 7.5 g 未満 */
export function goalsOf(settings) {
  const kcal = Number(settings?.goal_kcal) || 1980;
  return { kcal, p: Math.round(kcal * 0.15 / 4), f: Math.round(kcal * 0.25 / 9), c: Math.round(kcal * 0.60 / 4), salt: 7.5 };
}

const r1 = (v) => Math.round(v * 10) / 10;
/** 食品の行と g → 栄養 */
export function nutrientsOf(food, grams) {
  const k = (Number(grams) || 0) / 100;
  return { kcal: Math.round(food.kcal * k), p: r1(food.p * k), f: r1(food.f * k), c: r1(food.c * k), salt: r1(food.salt * k) };
}
export function sumOf(rows) {
  const s = { kcal: 0, p: 0, f: 0, c: 0, salt: 0 };
  for (const r of rows) for (const k of Object.keys(s)) s[k] += Number(r[k]) || 0;
  return { kcal: Math.round(s.kcal), p: r1(s.p), f: r1(s.f), c: r1(s.c), salt: r1(s.salt) };
}
/** 量の言い方（茶碗 1.1 杯・2 切れ など）。単位が「1 杯」等なら倍数、ふつうは g だけ */
export function amountText(food, grams) {
  const g = Math.round(grams);
  if (!food?.unit || !food.unit_g) return `${g} g`;
  const n = grams / food.unit_g;
  const m = /^(.*?)([0-9/]+)(.*)$/.exec(food.unit);
  if (!m) return `${g} g`;
  const base = m[2].includes('/') ? 0.5 : Number(m[2]) || 1;
  const v = Math.round(n * base * 10) / 10;
  return `${m[1]}${Number.isInteger(v) ? v : v.toFixed(1)}${m[3]}（${g} g）`;
}

/** かなの正規化（カタカナ→ひらがな、全角英数→半角、空白を詰める） */
export function normKana(s) {
  return String(s ?? '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60)).replace(/\s+/g, '');
}

/** 決まった種からの乱数（試験で同じ結果になるように） */
export function rnd(seed) {
  let a = seed | 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 確信度の 3 段（§5.14）: 高 ≥0.85 印なし / 中 0.6〜0.85「確認してください」/ 低 <0.6 候補から選ぶ */
export const confLevel = (c) => (c == null ? 'high' : c >= 0.85 ? 'high' : c >= 0.6 ? 'mid' : 'low');

/** 見本の履歴（過去 6 日の食事と 3 週の体重）。「見本」の印（sample=1）を付けて入れる。今日は空のまま */
export function seedSampleHistory(db, now, foodsByCode) {
  if (db.count('meals') > 0) return;
  const R = rnd(4242);
  const plans = [
    [['breakfast', 'asa', ['rice', 'miso', 'salmon', 'tamagoyaki']], ['lunch', 'karaage', ['rice_l', 'karaage', 'cabbage', 'miso', 'hijiki']], ['dinner', null, ['ginger_pork', 'rice', 'salad', 'miso']]],
    [['breakfast', null, ['toast', 'yogurt', 'coffee']], ['lunch', null, ['soba', 'onigiri']], ['dinner', null, ['saba_miso', 'rice', 'ohitashi', 'miso']], ['snack', null, ['banana']]],
    [['breakfast', 'asa', ['rice', 'miso', 'natto', 'tamagoyaki']], ['lunch', 'karaage', ['rice', 'karaage', 'cabbage', 'miso']], ['dinner', null, ['curry', 'salad']]],
    [['breakfast', null, ['toast', 'yogurt', 'banana', 'coffee']], ['lunch', null, ['gyudon', 'miso']], ['dinner', null, ['hamburg', 'rice', 'salad', 'miso']], ['snack', null, ['edamame']]],
    [['breakfast', 'asa', ['rice', 'miso', 'salmon', 'ohitashi']], ['lunch', null, ['pasta', 'salad']], ['dinner', null, ['nikujaga', 'rice', 'tofu', 'miso']]],
    [['breakfast', null, ['toast', 'milk']], ['lunch', 'karaage', ['rice', 'karaage', 'cabbage', 'hijiki', 'miso']], ['dinner', null, ['ramen', 'edamame']], ['snack', null, ['apple']]],
  ];
  const HM = { breakfast: [7, 35], lunch: [12, 20], dinner: [19, 30], snack: [15, 10] };
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  plans.forEach((plan, i) => {
    const dayMs = day0.getTime() - (plans.length - i) * 86400000;
    for (const [slot, scene, codes] of plan) {
      const at = dayMs + (HM[slot][0] * 60 + HM[slot][1] + Math.round(R() * 20)) * 60000;
      const items = codes.map((code) => { const f = foodsByCode[code]; const grams = Math.round(f.unit_g * (0.9 + R() * 0.3)); return { food: code, name: f.name, grams, ...nutrientsOf(f, grams), source: scene ? 'device' : 'manual' }; });
      const tot = sumOf(items);
      const meal = db.insert('meals', { date: ymd(at), slot, at, method: scene ? 'photo' : 'manual', scene, ...tot, sample: true, created_at: at, updated_at: at });
      for (const it of items) db.insert('meal_items', { meal_id: meal.id, ...it, created_at: at, updated_at: at });
    }
  });
  // 体重（21 日、ゆるく下がる）
  if (db.count('weights') === 0) {
    for (let d = 21; d >= 1; d--) {
      const at = day0.getTime() - d * 86400000 + 7 * 3600000;
      const kg = Math.round((72.4 - (21 - d) * 0.035 + (R() - 0.5) * 0.6) * 10) / 10;
      db.insert('weights', { at, kg, sample: true, created_at: at, updated_at: at });
    }
  }
}

/** 自作モデルの版と学習用の写真・追加撮影の依頼の見本（初回だけ） */
export function seedLearning(db, now) {
  if (db.count('models') === 0) {
    db.insert('models', { version: 'base-v1', top1: 0.62, n: 0, active: false, deployed_at: now - 20 * 86400000, created_at: now - 20 * 86400000 });
    db.insert('models', { version: 'v2', top1: 0.81, n: 212, active: true, deployed_at: now - 6 * 86400000, created_at: now - 6 * 86400000 });
  }
  if (db.count('samples') === 0) {
    const kinds = ['rice', 'rice', 'miso', 'miso', 'salmon', 'tamagoyaki', 'karaage', 'cabbage', 'hijiki', 'ohitashi', 'natto', 'salad', 'toast', 'yogurt'];
    for (let i = 0; i < 38; i++) db.insert('samples', { food: kinds[i % kinds.length], corrected: i % 7 === 3, status: 'pending', created_at: now - (6 - Math.floor(i / 7)) * 86400000 });
  }
  if (db.count('data_requests') === 0) {
    db.insert('data_requests', { food: 'karaage', name: '鶏のから揚げ', need: 6, got: 0, status: 'open', created_at: now - 6 * 86400000 });
  }
}

/** 前回の同じ食事（date より前の日で、同じ区分の食事がある最後の日）。{date, items} か null */
export function lastSlotMeal(db, slot, beforeDate) {
  const m = db.all('SELECT date FROM meals WHERE slot = ? AND date < ? ORDER BY date DESC LIMIT 1', [slot, beforeDate])[0];
  if (!m) return null;
  const ids = db.all('SELECT id FROM meals WHERE slot = ? AND date = ? ORDER BY at', [slot, m.date]).map((r) => r.id);
  const items = db.all(`SELECT * FROM meal_items WHERE meal_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at`, ids, 'meal_items');
  return items.length ? { date: m.date, items } : null;
}
/** 栄養を g に合わせて直す。食品の表に無い物（バーコードの商品など）は元の行の比で */
export function rescale(row, food, grams) {
  if (food) return nutrientsOf(food, grams);
  const k = row.grams ? grams / row.grams : 1;
  return { kcal: Math.round(row.kcal * k), p: r1(row.p * k), f: r1(row.f * k), c: r1(row.c * k), salt: r1(row.salt * k) };
}

/** 見本の商品表に無い包装（栄養成分表示を撮って足す見本）。値は架空。描画（render/ext/p09.js）と読み取りが同じ値を見る */
export const LABEL_SAMPLES = {
  '2099990000014': { barcode: '2099990000014', name: '見本 ミルクプリン', short: '見本 ミルクプリン', serving: '1個', serving_g: 85, kcal: 112, p: 3.1, f: 4.2, c: 15.6, salt: 0.1, band: '#2f4f7a' },
};
/** 栄養成分表示の枠（包装の上の位置。0..1） */
export const LABEL_BOX = [0.155, 0.37, 0.385, 0.25];
