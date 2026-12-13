// 食事記録の処理系の部品（DOM 非依存）。meal_log の時だけ動く（claim.js）。
//   recipe.capture_ask   撮る→判定（切り出し・端末内・クラウドで確認・量）→直す→記録する。画面は定義の shoot / result
//   input.image_classify 自作モデル（端末内）。今使っている版と正解率を出す
//   input.depth          深度（LiDAR）。量の推定に使う
//   proc.ask_ai          クラウドの画像の AI（模擬）。確信度の低い料理だけ確かめる
//   input.barcode        バーコード。3 フレーム続けて同じ番号なら確定。見本の商品表で引く
// 録画の再生（画面なしの試験）では、話題 camera の scene が食卓、話題 touch の target（start/shutter/save）が操作。
// 操作の時刻はアプリを開いてからの時間（ms）。ブラウザでは録画の操作は使わない（指で操作する）。
import { claim } from './claim.js';
import { SCENES, SLOT_LABEL, slotAt, ymd, nutrientsOf, sumOf, confLevel, rnd, seedSampleHistory, seedLearning, amountText, lastSlotMeal, rescale, LABEL_SAMPLES } from './food.js';

const headless = () => typeof document === 'undefined';
// 過去の日に足す時の時刻（区分ごとのふつうの時刻）
const SLOT_HM = { breakfast: [7, 30], lunch: [12, 15], dinner: [19, 0], snack: [15, 0] };
const mdText = (date) => { const [, m, d] = date.split('-').map(Number); return `${m}月${d}日`; };
const STAGES = ['切り出し', '端末内で判定', 'クラウドで確認', '量を推定'];

function foodsOf(db) {
  const m = {};
  for (const f of db.all('SELECT * FROM foods', [], 'foods')) m[f.code] = f;
  return m;
}
function sceneFor(food) { return ['karaage', 'cabbage', 'hijiki'].includes(food) ? 'karaage' : 'asa'; }

claim('recipe.capture_ask', {
  primary: 'items',
  create(api) {
    const rt = api.runtime, db = api.db;
    const foods = foodsOf(db);
    const pack = rt.packs.nut || {};
    seedSampleHistory(db, rt.now(), foods);
    seedLearning(db, rt.now());
    const o = api.out;
    Object.assign(o, { state: 'idle', scene: 'asa', slot: slotAt(rt.now()), slot_label: SLOT_LABEL[slotAt(rt.now())], items: [], regions: [], total: sumOf([]), stage: -1, stage_label: '', stages: STAGES,
      quality: 'wait', hint: '', request: null, request_text: '', title: '', used_cloud: false, saved_count: 0, saved_kcal: 0, last_items: 0, top1_rate: null, shot_no: 0, model: null });
    let tOpen = 0, tCap = 0, needCloud = false, preds = [], dishesN = 0, dishesOk = 0, lastTouch = -1;

    const setItems = (items) => { o.items = items.map((it, i) => ({ ...it, idx: i, n: i + 1, level: confLevel(it.conf), amount: amountText(foods[it.food], it.grams) })); o.total = sumOf(o.items); o.title = `${o.slot_label}・${o.items.length}品`; };
    const itemFor = (food, grams, extra = {}) => { const f = foods[food]; return { food, name: f?.name ?? food, unit: f?.unit, unit_g: f?.unit_g, grams, ...nutrientsOf(f || { kcal: 0, p: 0, f: 0, c: 0, salt: 0 }, grams), ...extra }; };

    // 記録する日: 今日の画面で見ている日（前の日を見ていればその日。時刻は区分のふつうの時刻）
    function target(slot) {
      const d = rt.nodes.get('day')?.out, now = rt.now();
      if (!d?.back) return { date: ymd(now), at: now, pre: '' };
      const [hh, mm] = SLOT_HM[slot] || [12, 0];
      return { date: d.date, at: d.view + (hh * 60 + mm) * 60000, pre: `${mdText(d.date)}の` };
    }
    // 食事の合計を中身から計算し直す。中身が無くなった食事は消す（消した行を返す）
    function retotal(mealId) {
      const items = db.all('SELECT * FROM meal_items WHERE meal_id = ?', [mealId], 'meal_items');
      if (items.length) { db.update('meals', mealId, sumOf(items)); return null; }
      const meal = db.get('meals', mealId);
      if (meal) db.remove('meals', mealId);
      return meal;
    }
    const slotMeals = (date, slot) => db.all('SELECT * FROM meals WHERE date = ? AND slot = ? ORDER BY at', [date, slot], 'meals');
    const itemsOf = (ids) => (ids.length ? db.all(`SELECT * FROM meal_items WHERE meal_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at`, ids, 'meal_items') : []);
    // 消した食事と中身を元に戻す（トーストの「取り消す」）
    const putBack = (meals, items) => { for (const m of meals) if (!db.get('meals', m.id)) db.insert('meals', m); for (const it of items) if (!db.get('meal_items', it.id)) db.insert('meal_items', it); for (const m of meals) retotal(m.id); };
    const toast = (text, undo, icon) => (rt.effect ? rt.effect({ type: 'toast', text, icon, undo }) : null);

    function start(scope = {}) {
      const req = scope.row && scope.row.food && scope.row.need ? scope.row : null;
      o.shot_no += 1;
      o.slot = scope.slot || slotAt(rt.now());
      o.slot_label = SLOT_LABEL[o.slot];
      o.request = req || db.all("SELECT * FROM data_requests WHERE status = 'open' ORDER BY created_at DESC LIMIT 1", [], 'data_requests')[0] || null;
      o.scene = req ? sceneFor(req.food) : o.slot === 'lunch' ? 'karaage' : 'asa';
      o.request_text = o.request && sceneFor(o.request.food) === o.scene ? `料理の見分けを良くするために、${o.request.name}の写真をあと${Math.max(0, o.request.need - o.request.got)}枚集めています` : '';
      Object.assign(o, { state: 'aiming', regions: [], items: [], stage: -1, stage_label: '', used_cloud: false, quality: 'wait' });
      tOpen = api.now();
      api.exec('go:shoot');
    }

    function capture() {
      if (o.state !== 'aiming') return;
      const sc = SCENES[o.scene] || SCENES.asa;
      const R = rnd(o.shot_no * 7919 + (o.scene === 'karaage' ? 13 : 0));
      const demo = !headless() && o.shot_no === 1;
      preds = sc.dishes.map((d, i) => {
        const jitter = demo ? 0 : (R() - 0.5) * 0.08;
        const conf = Math.max(0.3, Math.min(0.99, d.conf + jitter));
        const alts = (pack.confusions?.[d.food] || []).filter((x) => foods[x]);
        let top1 = d.food;
        if (demo && d.demo_top1) top1 = d.demo_top1;
        else if (!demo && R() > Math.min(0.99, conf + 0.3) && alts.length) top1 = alts[0];
        const grams = Math.round(d.grams * (demo ? d.est : d.est * (0.95 + R() * 0.1)));
        return { i, truth: d.food, top1, conf, cands: [...new Set([top1, d.food, ...alts])].slice(0, 3), grams, box: d.box, count: d.count };
      });
      dishesN += preds.length; dishesOk += preds.filter((p) => p.top1 === p.truth).length;
      o.top1_rate = Math.round((dishesOk / dishesN) * 1000) / 1000;
      needCloud = !!rt.settings.cloud_check && preds.some((p) => p.conf < 0.7);
      o.state = 'analyzing'; o.stage = 0; o.stage_label = STAGES[0]; tCap = api.now();
      o.regions = [];
      api.signal('captured', { n: preds.length });
      api.exec('haptic:capture');
    }

    function finishAnalysis() {
      // クラウドの答えと合わせる（確信度 0.7 未満の料理だけ）
      const vlm = rt.nodes.get(api.raw('ask'));
      const cloud = needCloud ? vlm?.inst.actions?.ask?.({ dishes: preds.filter((p) => p.conf < 0.7).map((p) => ({ i: p.i, truth: p.truth, top1: p.top1, cands: p.cands })), seed: o.shot_no }) || {} : {};
      o.used_cloud = needCloud;
      const items = preds.map((p) => {
        const c = cloud[p.i];
        let conf = p.conf, source = 'device', cands = p.cands;
        if (c) {
          source = 'cloud';
          if (c.food === p.top1) conf = Math.min(0.94, conf + 0.24);
          else { conf = Math.max(0.42, conf + 0.04); cands = [...new Set([p.top1, c.food, ...p.cands])].slice(0, 3); }
        }
        return itemFor(p.top1, p.grams, { est_grams: p.grams, conf: Math.round(conf * 100) / 100, source, box: p.box, cands: cands.map((f) => ({ food: f, name: foods[f]?.name ?? f })), truth: p.truth, count: p.count });
      });
      setItems(items);
      o.regions = o.items.map((it) => ({ n: it.n, box: it.box, label: it.name, level: it.level }));
      o.state = 'result'; o.stage = STAGES.length; o.stage_label = '';
      api.signal('result', { n: items.length });
      api.exec(['haptic:success', 'sheet:result']);
    }

    function editItem(idx, patch) {
      const items = o.items.map((it) => ({ ...it }));
      const it = items[idx]; if (!it) return;
      Object.assign(it, patch);
      Object.assign(it, nutrientsOf(foods[it.food], it.grams));
      setItems(items);
      o.regions = o.items.filter((x) => x.box).map((x) => ({ n: x.n, box: x.box, label: x.name, level: x.level }));
    }

    function addToSlot({ slot, method, items }) {
      const { date, at } = target(slot);
      let meal = db.all('SELECT * FROM meals WHERE date = ? AND slot = ? ORDER BY at DESC LIMIT 1', [date, slot], 'meals')[0];
      const fresh = !meal;
      if (!meal) meal = db.insert('meals', { date, slot, at, method, kcal: 0, p: 0, f: 0, c: 0, salt: 0 });
      const added = items.map((it) => db.insert('meal_items', { meal_id: meal.id, food: it.food, name: it.name, grams: it.grams, kcal: it.kcal, p: it.p, f: it.f, c: it.c, salt: it.salt, source: it.source, conf: it.conf ?? null }));
      retotal(meal.id);
      return { meal, fresh, added };
    }

    function save() {
      if (o.state !== 'result' || !o.items.length) return;
      const tg = target(o.slot);
      const meal = db.insert('meals', { date: tg.date, slot: o.slot, at: tg.at, method: 'photo', scene: o.scene, ...o.total });
      for (const it of o.items) {
        const corrected = !!it.corrected;
        db.insert('meal_items', { meal_id: meal.id, food: it.food, name: it.name, grams: it.grams, kcal: it.kcal, p: it.p, f: it.f, c: it.c, salt: it.salt, conf: it.conf, est_grams: it.est_grams ?? null, corrected, source: it.source, box: it.box || null });
      }
      // 追加撮影の依頼に当たる料理なら数える
      for (const rq of db.all("SELECT * FROM data_requests WHERE status = 'open'", [], 'data_requests')) {
        const hit = o.items.filter((it) => it.food === rq.food).length;
        if (hit) { const got = rq.got + hit; db.update('data_requests', rq.id, { got, status: got >= rq.need ? 'done' : 'open' }); }
      }
      o.saved_count += 1; o.saved_kcal = o.total.kcal; o.last_items = o.items.length;
      const label = `${tg.pre}${o.slot_label}`;
      o.state = 'saved';
      api.signal('saved', { meal_id: meal.id, items: o.items.map((it) => ({ food: it.food, corrected: !!it.corrected })) });
      api.exec(['close', 'back', `toast:${label}を記録しました`]);
    }

    return {
      update(t) {
        const tt = api.now();
        o.model = rt.nodes.get((api.fromRefs()[0] || '').split('.')[0])?.out.model || null;
        // 画面なしの試験: 録画の操作で進める
        if (headless() && api.replay('touch')) {
          const cam = api.replay('camera')?.samples || [];
          for (const s of api.replay('touch').samples) {
            if (s.t <= lastTouch || s.t > tt) continue;
            lastTouch = s.t;
            if (s.target === 'start') start({});
            if (s.target === 'shutter') { const c = [...cam].reverse().find((x) => x.t <= s.t); if (c?.scene && SCENES[c.scene]) o.scene = c.scene; capture(); }
            if (s.target === 'save') save();
          }
        }
        if (o.state === 'aiming') {
          const ok = tt - tOpen > 900;
          o.quality = ok ? 'ok' : 'wait';
          o.hint = ok ? '料理を真上から撮ってください' : '皿が全部入るように少し離してください';
        } else if (o.state === 'analyzing') {
          const dt = tt - tCap;
          const tCloud = needCloud ? 1500 : 0;
          const marks = [0, 380, 820, 820 + tCloud, 1120 + tCloud];
          let st = 0; for (let i = 0; i < 4; i++) if (dt >= marks[i]) st = i;
          if (!needCloud && st === 2) st = 3;
          o.stage = st; o.stage_label = STAGES[st];
          o.hint = st === 2 ? '自信のない料理をクラウドで確かめています' : `${STAGES[st]}しています`;
          // 枠は順に出る。判定が済んだ枠には料理名
          o.regions = preds.filter((p) => dt > 60 * p.i).map((p) => ({ n: p.i + 1, box: p.box, label: dt >= marks[1] + 80 * p.i ? foods[p.top1]?.name : null, level: dt >= marks[1] ? confLevel(p.conf) : 'scan', checking: st === 2 && p.conf < 0.7 }));
          if (dt >= marks[4]) finishAnalysis();
        } else if (o.state !== 'result') o.hint = '';
      },
      actions: {
        start, run: start, capture,
        stop() { const was = o.state; o.state = 'idle'; o.regions = []; if (was !== 'idle') api.exec(rt.nav.sheet ? ['close', 'back'] : 'back'); },
        retake() { Object.assign(o, { state: 'aiming', regions: [], items: [], stage: -1 }); tOpen = api.now(); api.exec('close'); },
        open_result() { if (o.state === 'result') api.exec('sheet:result'); },
        set_grams(s) { const it = o.items[s.idx]; if (!it) return; const g = Math.max(0, Math.round(Number(s.grams))); editItem(s.idx, { grams: g, corrected: it.corrected || Math.abs(g - (it.est_grams ?? g)) > (it.est_grams ?? g) * 0.05 }); },
        pick(s) { const it = o.items[s.idx]; if (!it || !foods[s.food]) return; const f = foods[s.food]; editItem(s.idx, { food: s.food, name: f.name, unit: f.unit, unit_g: f.unit_g, conf: 1, corrected: s.food !== it.food || it.corrected }); },
        remove(s) { const items = o.items.filter((_, i) => i !== s.idx); setItems(items); o.regions = o.items.filter((x) => x.box).map((x) => ({ n: x.n, box: x.box, label: x.name, level: x.level })); },
        // 外した品を元の場所に戻す（トーストの「取り消す」）
        restore(s) { if (!s?.item || o.state !== 'result') return; const items = o.items.map((x) => ({ ...x })); items.splice(Math.min(s.idx ?? items.length, items.length), 0, { ...s.item }); setItems(items); o.regions = o.items.filter((x) => x.box).map((x) => ({ n: x.n, box: x.box, label: x.name, level: x.level })); },
        // 食事の区分を変える（既定は撮った時刻から）
        set_slot(s) { if (!SLOT_LABEL[s?.slot]) return; o.slot = s.slot; o.slot_label = SLOT_LABEL[s.slot]; setItems(o.items); },
        add_food(s) {
          const f = foods[s.food]; if (!f) return;
          const grams = Math.round(Number(s.grams) || f.unit_g);
          if (o.state === 'result') { setItems([...o.items, itemFor(s.food, grams, { conf: 1, source: 'manual' })]); api.exec('sheet:result'); return; }
          const slot = s.slot || rt.ui?.add_slot?.value || slotAt(rt.now());
          if (rt.ui) delete rt.ui.add_slot;
          addToSlot({ slot, method: 'manual', items: [itemFor(s.food, grams, { source: 'manual' })] });
          api.exec(['close', `toast:${target(slot).pre}${SLOT_LABEL[slot]}に${f.name}を追加しました`]);
        },
        add_product(s = {}) {
          const code = rt.nodes.get('code')?.out;
          const p = s.product || code?.product; if (!p) return;
          const q = s.product ? 1 : { 半分: 0.5, '1個': 1, '2個': 2 }[rt.ui.qty?.value] ?? 1;
          const it = { food: `jan:${p.barcode}`, name: p.name, grams: Math.round(p.serving_g * q), kcal: Math.round(p.kcal * q), p: Math.round(p.p * q * 10) / 10, f: Math.round(p.f * q * 10) / 10, c: Math.round(p.c * q * 10) / 10, salt: Math.round(p.salt * q * 10) / 10, source: 'barcode' };
          const slot = slotAt(rt.now());
          addToSlot({ slot, method: 'barcode', items: [it] });
          api.exec(['close', 'back', `toast:${s.toast || `${target(slot).pre}${SLOT_LABEL[slot]}に追加しました`}`]);
        },
        // 前回と同じ: 同じ区分の前回の中身を、見ている日のその区分にまとめて足す（取り消せる）
        copy_last(s) {
          const slot = s?.slot || rt.ui?.add_slot?.value; if (!SLOT_LABEL[slot]) return;
          const tg = target(slot);
          const last = lastSlotMeal(db, slot, tg.date); if (!last) return;
          if (rt.ui) delete rt.ui.add_slot;
          const { meal, added } = addToSlot({ slot, method: 'manual', items: last.items.map((it) => ({ ...it, source: 'manual', conf: null })) });
          api.signal('copied', { slot, n: added.length });
          api.exec('close');
          toast(`${tg.pre}${SLOT_LABEL[slot]}に前回と同じ${added.length}品を追加`, () => { for (const it of added) db.remove('meal_items', it.id); retotal(meal.id); });
        },
        // ---- 記録した食事を直す（食事の中身のシート）。scope.row = 今日の区切りの行（date・slot）----
        set_item(s) {
          const it = db.get('meal_items', s?.id); if (!it) return;
          const g = Math.max(1, Math.round(Number(s.grams) || 0));
          if (g === Math.round(it.grams)) return;
          db.update('meal_items', it.id, { grams: g, ...rescale(it, foods[it.food], g), corrected: true });
          retotal(it.meal_id);
        },
        remove_item(s) {
          const it = db.get('meal_items', s?.id); if (!it) return;
          db.remove('meal_items', it.id);
          const gone = retotal(it.meal_id);
          if (gone && rt.nav.sheet) api.exec('close');
          toast(`${it.name.replace(/（.*?）/g, '')}を削除しました`, () => putBack(gone ? [gone] : [], [it]), 'trash');
        },
        delete_slot(s) {
          const row = s?.row; if (!row?.slot || !row.date) return;
          const meals = slotMeals(row.date, row.slot); if (!meals.length) return;
          const items = itemsOf(meals.map((m) => m.id));
          for (const it of items) db.remove('meal_items', it.id);
          for (const m of meals) db.remove('meals', m.id);
          api.signal('deleted', { slot: row.slot, n: items.length });
          api.exec('close');
          toast(`${SLOT_LABEL[row.slot]}を削除しました`, () => putBack(meals, items), 'trash');
        },
        move_slot(s) {
          const row = s?.row; if (!row?.slot || !SLOT_LABEL[s.slot] || s.slot === row.slot) return;
          const meals = slotMeals(row.date, row.slot);
          for (const m of meals) db.update('meals', m.id, { slot: s.slot });
          const from = row.slot;
          row.slot = s.slot;
          api.exec('close');
          toast(`${SLOT_LABEL[s.slot]}に移しました`, () => { for (const m of meals) db.update('meals', m.id, { slot: from }); row.slot = from; });
        },
        save,
      },
    };
  },
});

claim('input.image_classify', {
  primary: 'model',
  create(api) {
    let v = -1;
    return {
      update() {
        const ver = api.db.versions.models;
        if (ver === v) return; v = ver;
        const m = api.db.all('SELECT * FROM models WHERE active = 1 ORDER BY created_at DESC LIMIT 1', [], 'models')[0];
        api.set('model', m ? { version: m.version, top1: m.top1 } : null);
        api.set('name', api.raw('model') || 'system');
      },
    };
  },
});

claim('input.depth', {
  primary: 'method',
  create(api) { return { update() { api.set('method', 'lidar'); api.set('available', true); } }; },
});

claim('proc.ask_ai', {
  primary: 'result',
  create(api) {
    api.set('calls', 0); api.set('bytes', 0);
    return {
      actions: {
        // dishes: [{i, truth, top1, cands}] → {i: {food, conf}}。顔・人・位置情報を消した縮小画像（約 150 KB）を送った扱い
        ask({ dishes = [], seed = 1 } = {}) {
          if (api.get('enabled') === false) return {};
          const R = rnd(seed * 31 + 7);
          const out = {};
          for (const d of dishes) out[d.i] = { food: R() < 0.82 ? d.truth : d.cands[1] || d.truth, conf: 0.7 };
          api.set('calls', (api.out.calls || 0) + 1); api.set('bytes', (api.out.bytes || 0) + 150 * 1024);
          api.set('result', out);
          return out;
        },
      },
    };
  },
});

claim('input.barcode', {
  primary: 'value',
  create(api) {
    const rt = api.runtime, o = api.out;
    const order = ['2012345000018', '2099990000014', '2012345000025'];
    Object.assign(o, { state: 'idle', value: null, product: null, frames: 0, hint: '', found_count: 0, scans: 0, label: null, mode: 'code' });
    let t0 = 0, target = null;
    return {
      update() {
        // 栄養成分表示を読む（商品表に無かった時）: 枠に入れる → 数字を読む → 確かめるシート
        if (o.state === 'label') {
          const dt = api.now() - t0;
          o.frames = dt < 900 ? 0 : Math.min(3, Math.floor((dt - 900) / 300) + 1);
          o.hint = dt < 900 ? '栄養成分表示を枠に入れてください' : '数字を読んでいます';
          if (dt >= 2200) {
            const src = LABEL_SAMPLES[o.value] || { barcode: o.value, name: '', serving: '1個', serving_g: 100, kcal: 0, p: 0, f: 0, c: 0, salt: 0 };
            o.label = { barcode: o.value, name: src.name, serving: src.serving, serving_g: src.serving_g, kcal: src.kcal, p: src.p, f: src.f, c: src.c, salt: src.salt };
            o.state = 'label_read'; o.hint = '読み取りました';
            api.signal('label_read', { value: o.value });
            api.exec(['haptic:success', 'sheet:label_in']);
          }
          return;
        }
        if (o.state !== 'scanning') return;
        const dt = api.now() - t0;
        o.frames = Math.min(Number(api.get('stable_frames')) || 3, Math.max(0, Math.floor((dt - 700) / 160)));
        o.hint = dt < 700 ? 'バーコードを枠に入れてください' : '読み取っています';
        if (o.frames >= (Number(api.get('stable_frames')) || 3)) {
          o.value = target;
          o.product = api.db.all('SELECT * FROM products WHERE barcode = ?', [target], 'products')[0] || null;
          o.state = o.product ? 'found' : 'missing';
          if (o.product) o.found_count += 1;
          o.hint = o.product ? '読み取りました' : '見つかりませんでした';
          api.signal('read', { value: target, found: !!o.product });
          api.exec('haptic:success');
        }
      },
      actions: {
        start(scope = {}) {
          target = scope.barcode || order[o.scans % order.length];
          o.scans += 1; o.target = target;
          Object.assign(o, { state: 'scanning', value: null, product: null, frames: 0, hint: 'バーコードを枠に入れてください' });
          t0 = api.now();
          api.exec('go:code_scan');
        },
        stop() { o.state = 'idle'; o.mode = 'code'; api.exec(rt.nav.sheet ? ['close', 'back'] : 'back'); },
        // 商品表に無い → 栄養成分表示を撮って読む
        read_label() {
          if (o.state !== 'missing' && o.state !== 'label_read') return;
          Object.assign(o, { state: 'label', mode: 'label', frames: 0, label: null, hint: '栄養成分表示を枠に入れてください' });
          t0 = api.now();
          if (rt.nav.sheet) api.exec('close');
        },
        // 読んだ数字を直す（シートの欄）
        set_label(s) { if (!o.label || !(s?.key in o.label)) return; o.label = { ...o.label, [s.key]: s.key === 'name' || s.key === 'serving' ? String(s.value) : Math.max(0, Number(s.value) || 0) }; },
        // 商品表に足して、今の食事に記録する（次からはバーコードだけで出る）
        save_label() {
          const L = o.label; if (!L) return;
          const name = (L.name || '').trim() || `商品 ${L.barcode.slice(-4)}`;
          const p = api.db.insert('products', { barcode: L.barcode, name, short: name, serving: L.serving, serving_g: L.serving_g, kcal: L.kcal, p: L.p, f: L.f, c: L.c, salt: L.salt });
          o.product = p; o.state = 'found'; o.mode = 'code';
          const meal = rt.nodes.get('meal');
          meal?.inst.actions?.add_product?.({ product: p, toast: `${name}を追加しました。次からはバーコードで出ます` });
          api.signal('label_saved', { barcode: L.barcode });
        },
        again() { Object.assign(o, { state: 'scanning', frames: 0 }); t0 = api.now(); target = order[o.scans++ % order.length]; o.target = target; api.exec('close'); },
      },
    };
  },
});
