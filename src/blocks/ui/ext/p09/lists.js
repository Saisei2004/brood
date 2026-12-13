// 食事記録の一覧の部品: 今日の食事の区切り、判定した料理（量のスライダー・確認の印・候補）、手入力の検索結果、
// 食事の中身、よく食べた物、追加撮影の依頼、モデルの版。ほかに学習の流れ（ui.steps）と商品のカード（ui.card）。
import { claim } from '../../../ext/p09/claim.js';
import { h, icon, pressable } from '../../../../ui/dom.js';
import { list, listRow, section, slider, segment, emptyState, button, linearProgress, stepsList, spinner } from '../../../../ui/kit.js';
import { drawMealThumb } from '../../../../render/ext/p09.js';
import { normKana, amountText, nutrientsOf, lastSlotMeal, SLOT_LABEL } from '../../../ext/p09/food.js';
import { labelCard } from './days.js';

const comma = (n) => (n == null ? '—' : Math.round(n).toLocaleString('ja-JP'));
const md = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
// 模擬の断り（見本・架空の値）は画面に出さない（CRITIQUE-r2 U-14。模擬の印は撮影の枠で示す）
const NOTE = '';
// 判定の正しさは率（%）で出さない（§5.14）。10 回試した時の数で言う
const tenOf = (p) => `10回中${Math.round((p ?? 0) * 10)}回正しい`;

function thumb(scene, box, size = 56) {
  const d = Math.min(2, window.devicePixelRatio || 1);
  const cv = h('canvas', { width: size * d, height: size * d, class: 'p09-thumb', style: { width: `${size}px`, height: `${size}px` }, 'aria-hidden': 'true' });
  try { drawMealThumb(cv, scene, box); } catch { /* 描けない時は空 */ }
  return cv;
}
function glyph(name) { return h('span', { class: 'p09-glyph' }, icon(name)); }
function foodsMap(rt) { const m = {}; for (const f of rt.db.all('SELECT * FROM foods', [], 'foods')) m[f.code] = f; return m; }

claim('ui.list', {
  render(item, c, base) {
    const fn = { slots, dishes, found, items: mealItems, top_foods: topFoods, requests, versions, grow }[item.id];
    return fn ? fn(item, c) : base(item, c);
  },
});

// ---------- 今日: 食事の区切り（朝・昼・夕・間食）----------
// 撮る入口は下の大きな「撮る」1 つ。行を押すとその食事として撮る。右の「＋」は手入力（検索）で足す
const SLOT_ICON = { breakfast: 'sunrise', lunch: 'sun.max', dinner: 'moon', snack: 'cup.and.saucer' };
function slots(item, c) {
  const box = h('section', { class: 'section p09-slots' });
  let key = '';
  const apply = () => {
    const rows = c.rt.nodes.get('day')?.out.slots || [];
    const k = JSON.stringify(rows); if (k === key) return; key = k;
    const inset = h('div', { class: 'inset', role: 'list' });
    for (const r of rows) {
      const add = h('button', { class: 'p09-slot-add', 'aria-label': `${r.label}に手入力で足す` }, icon('plus'));
      add.addEventListener('pointerdown', (e) => e.stopPropagation());
      pressable(add, (e) => { e?.stopPropagation?.(); c.rt.ui.add_slot = { value: r.slot }; c.exec('sheet:add'); });
      if (r.empty) {
        const el = listRow({ title: r.label, lead: { thumb: glyph(SLOT_ICON[r.slot] || 'fork.knife') }, media: true, chevron: false, trailing: add, onTap: () => c.exec('call:meal.start', { slot: r.slot }), a11y: `${r.label}。押すと${r.label}として撮る` });
        el.classList.add('p09-empty');
        inset.append(el);
        continue;
      }
      const lead = r.scene ? thumb(r.scene, null, 56) : glyph(r.method === 'barcode' ? 'barcode.viewfinder' : 'square.and.pencil');
      inset.append(listRow({ title: r.title, subtitle: r.names, value: `${comma(r.kcal)} kcal`, lead: { thumb: lead }, media: true, onTap: () => c.act(item, { row: r }) }));
    }
    box.replaceChildren(h('h2', { class: 'section-h' }, item.title || '食事'), inset);
  };
  apply(); c.live(apply);
  return box;
}

// ---------- 判定の結果: 料理ごとの行 ----------
// 1 品 1 行（サムネイル・名前・量・kcal）。押すと開いて量のスライダーと「外す」。
// 候補から選んでほしい品だけ、候補のチップを横 1 列で出す。食事の区分（朝・昼・夕・間食）は上で切り替える
const SLOTS = [['breakfast', '朝食'], ['lunch', '昼食'], ['dinner', '夕食'], ['snack', '間食']];
function dishes(item, c) {
  const node = c.rt.nodes.get('meal');
  const box = h('div', { class: 'p09-dishes' });
  const slotBox = h('div', { class: 'p09-slotpick' });
  const head = h('div', { class: 'p09-total' });
  const rowsBox = h('div', { class: 'inset', role: 'list' });
  const foot = h('p', { class: 'section-f' });
  box.append(slotBox, head, rowsBox, foot);
  let shape = '', vals = '', slotKey = '';
  const open = new Set();
  const rowEls = [];
  const apply = () => {
    const o = node?.out || {};
    const items = o.items || [];
    if (o.slot !== slotKey) {
      slotKey = o.slot;
      slotBox.replaceChildren(segment(SLOTS.map((x) => x[1]), { value: SLOTS.find((x) => x[0] === o.slot)?.[1], a11y: '食事の区分', onChange: (_, i) => c.exec('call:meal.set_slot', { slot: SLOTS[i][0] }) }));
    }
    const s = JSON.stringify([items.map((it) => [it.food, it.level, it.cands?.length]), [...open]]);
    const v = JSON.stringify([items.map((it) => it.grams), o.total]);
    if (s !== shape) { shape = s; vals = ''; build(items); }
    if (v !== vals) { vals = v; refresh(o, items); }
  };
  function build(items) {
    rowsBox.replaceChildren(); rowEls.length = 0;
    const o = node.out;
    items.forEach((it, idx) => {
      const r = { it };
      const isOpen = open.has(idx);
      const conf = it.level === 'mid' ? h('span', { class: 'p09-conf' }, '確認してください') : it.level === 'low' ? h('span', { class: 'p09-conf' }, '候補から選んでください') : null;
      r.sub = h('span', { class: 'd-amt' });
      r.kcal = h('span', { class: 'd-kcal' });
      const line = h('button', { class: 'd-top', 'aria-expanded': String(isOpen), 'aria-label': `${it.name}。押すと量を直せます` },
        it.box ? thumb(o.scene, it.box, 44) : glyph('square.and.pencil'),
        h('span', { class: 'd-main' }, h('span', { class: 'd-name' }, it.name), h('span', { class: 'd-sub' }, conf || r.sub)),
        r.kcal, h('span', { class: 'chev' }, icon(isOpen ? 'chevron.up' : 'chevron.down')));
      pressable(line, () => { open.has(idx) ? open.delete(idx) : open.add(idx); apply(); });
      const row = h('div', { class: `p09-dish ${it.level} ${isOpen ? 'open' : ''}`, role: 'listitem' }, line);
      if (it.level === 'low' && it.cands?.length) {
        const chipsEl = h('div', { class: 'd-cands', role: 'group', 'aria-label': `${it.name}の候補` });
        for (const cd of it.cands.slice(0, 3)) {
          const b = h('button', { class: `chip ${cd.food === it.food ? 'on' : ''}`, 'aria-pressed': String(cd.food === it.food) }, cd.name);
          pressable(b, () => c.exec('call:meal.pick', { idx, food: cd.food }));
          chipsEl.append(b);
        }
        row.append(chipsEl);
      }
      if (isOpen) {
        const unitG = it.unit_g || 100;
        const max = Math.max(unitG * 2.5, (it.est_grams || it.grams) * 2);
        r.amount = h('span', { class: 'd-amt' });
        const sl = slider({ value: it.grams, min: 0, max, label: `${it.name}の量`, onChange: (g) => { const step = unitG >= 100 ? 5 : 1; c.exec('call:meal.set_grams', { idx, grams: Math.round(g / step) * step }); } });
        const del = h('button', { class: 'd-del' }, '外す');
        pressable(del, () => {
          const removed = { ...node.out.items[idx] };
          open.clear();
          c.exec('call:meal.remove', { idx });
          c.rt.effect({ type: 'toast', text: `${removed.name}を外しました`, icon: 'trash', undo: () => c.exec('call:meal.restore', { idx, item: removed }) });
        });
        const src = h('span', { class: 'd-src' }, it.source === 'cloud' ? 'クラウドで推定' : it.source === 'manual' ? '手入力' : '端末内で推定');
        row.append(h('div', { class: 'd-qty' }, h('span', { class: 'd-k' }, '量'), r.amount, sl, h('div', { class: 'd-foot' }, src, del)));
      }
      rowEls.push(r);
      rowsBox.append(row);
    });
    const addRow = listRow({ title: '料理を足す', lead: { icon: 'plus' }, action: true, onTap: () => c.exec('sheet:add') });
    addRow.classList.add('p09-add');
    rowsBox.append(addRow);
  }
  function refresh(o, items) {
    items.forEach((it, i) => {
      const r = rowEls[i]; if (!r) return;
      r.kcal.textContent = `${comma(it.kcal)} kcal`;
      r.sub.textContent = it.amount;
      if (r.amount) r.amount.textContent = it.amount;
    });
    const t = o.total || {};
    const nCheck = items.filter((it) => it.level !== 'high').length;
    head.replaceChildren(
      h('div', { class: 't-v' }, comma(t.kcal), h('small', {}, ' kcal')),
      h('div', { class: 't-pfc' }, `たんぱく質 ${Math.round(t.p ?? 0)} g・脂質 ${Math.round(t.f ?? 0)} g・炭水化物 ${Math.round(t.c ?? 0)} g`),
      nCheck ? h('div', { class: 't-note' }, `${nCheck}品は確かめると正確になります`) : null);
    foot.textContent = `${o.used_cloud ? '自信のない料理だけクラウドで確かめました（顔・位置情報は消して送信）。' : 'すべて端末内で判定しました。'}${NOTE}`;
  }
  apply(); c.live(apply);
  return box;
}

// ---------- 手入力: 検索→候補→量 ----------
function found(item, c) {
  const rt = c.rt;
  const box = h('div', { class: 'p09-found' });
  let key = '', open = null;
  const apply = () => {
    const q = normKana(rt.ui.q?.value || '');
    const k = `${q}|${open}|${rt.ui.add_slot?.value}`; if (k === key) return; key = k;
    const foods = rt.db.all('SELECT * FROM foods ORDER BY kana', [], 'foods');
    let rows, header;
    if (q) { rows = foods.filter((f) => normKana(f.name).includes(q) || normKana(f.kana).includes(q)).slice(0, 12); header = `「${rt.ui.q.value}」の候補`; }
    else {
      const freq = rt.db.all('SELECT food, COUNT(*) AS n FROM meal_items GROUP BY food ORDER BY n DESC LIMIT 8');
      const m = Object.fromEntries(foods.map((f) => [f.code, f]));
      rows = freq.map((r) => m[r.food]).filter(Boolean); header = 'よく記録する物';
    }
    if (!rows.length) { box.replaceChildren(emptyState({ iconName: 'magnifyingglass', title: '見つかりませんでした', body: 'ひらがなでも探せます（例: からあげ）' })); return; }
    // 前回と同じ（区切りの行の＋から開いた時だけ。1 回押すと前回の中身をまとめて足す）
    const slot = rt.ui.add_slot?.value, inResult = rt.nodes.get('meal')?.out.state === 'result';
    const last = !q && slot && !inResult ? lastSlotMeal(rt.db, slot, rt.nodes.get('day')?.out.date || '9999') : null;
    let again = null;
    if (last) {
      const names = last.items.map((i) => i.name.replace(/（.*?）/g, ''));
      const kcal = last.items.reduce((a, i) => a + i.kcal, 0);
      const [, mm, dd] = last.date.split('-').map(Number);
      again = section(h('div', { class: 'inset', role: 'list' }, listRow({ title: `前回の${SLOT_LABEL[slot]}と同じ`, subtitle: `${mm}月${dd}日・${names.length > 3 ? `${names.slice(0, 3).join('・')} ほか${names.length - 3}品` : names.join('・')}`, value: `${comma(kcal)} kcal`, lead: { icon: 'arrow.counterclockwise' }, chevron: false, a11y: `前回の${SLOT_LABEL[slot]}（${mm}月${dd}日）と同じ${names.length}品を追加`, onTap: () => c.exec('call:meal.copy_last', { slot }) })));
      again.classList.add('p09-again');
    }
    const inset = h('div', { class: 'inset', role: 'list' });
    for (const f of rows) {
      const n = nutrientsOf(f, f.unit_g);
      const el = listRow({ title: f.name, subtitle: `${f.unit}（${f.unit_g} g）`, value: `${comma(n.kcal)} kcal`, chevron: false, onTap: () => { open = open === f.code ? null : f.code; apply(); } });
      inset.append(el);
      if (open === f.code) { const q = qtyRow(f, c); inset.append(q); requestAnimationFrame(() => q.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); }
    }
    box.replaceChildren(again || '', section(inset, { header, footer: NOTE || null }));
  };
  apply(); c.live(apply);
  return box;
}
function qtyRow(f, c) {
  let mult = 1;
  const out = h('span', { class: 'q-out' });
  const show = () => { const g = Math.round(f.unit_g * mult); out.replaceChildren(h('strong', {}, amountText(f, g)), h('span', {}, `${nutrientsOf(f, g).kcal} kcal`)); };
  const step = (d) => { const b = h('button', { class: 'q-step', 'aria-label': d > 0 ? '増やす' : '減らす' }, icon(d > 0 ? 'plus' : 'minus')); pressable(b, () => { mult = Math.max(0.5, Math.min(4, mult + d)); show(); }); return b; };
  show();
  const add = button({ label: '追加', variant: 'primary', onTap: () => c.exec('call:meal.add_food', { food: f.code, grams: Math.round(f.unit_g * mult) }) });
  return h('div', { class: 'p09-qty' }, step(-0.5), out, step(0.5), add);
}

// ---------- 食事の中身（記録した後で直す）----------
// 上で区分を移す。1 品 1 行で、押すと開いて量のスライダーと「削除」。直した品には「直した」。
// 食事ごと消すのは定義の「食事を削除」（取り消しはトースト）
function mealItems(item, c) {
  const box = h('div', { class: 'p09-detail' });
  const row0 = c.scope.row || {};
  const slotBox = h('div', { class: 'p09-slotpick' });
  const head = h('div', { class: 'p09-detail-head' });
  const rowsBox = h('div', { class: 'inset', role: 'list' });
  box.append(slotBox, head, section(rowsBox, { footer: NOTE || null }));
  if (row0.slot) slotBox.append(segment(SLOTS.map((x) => x[1]), { value: SLOTS.find((x) => x[0] === row0.slot)?.[1], a11y: '食事の区分', onChange: (_, i) => c.exec('call:meal.move_slot', { row: row0, slot: SLOTS[i][0] }) }));
  const open = new Set();
  let shape = '', vals = '';
  const els = new Map();
  const load = () => {
    const meals = row0.date && row0.slot
      ? c.rt.db.all('SELECT * FROM meals WHERE date = ? AND slot = ? ORDER BY at', [row0.date, row0.slot], 'meals')
      : c.rt.db.all('SELECT * FROM meals WHERE id = ?', [row0.meal_id], 'meals');
    const ids = meals.map((m) => m.id);
    const rows = ids.length ? c.rt.db.all(`SELECT * FROM meal_items WHERE meal_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at`, ids, 'meal_items') : [];
    return { meals, rows };
  };
  const apply = () => {
    const { meals, rows } = load();
    const s = JSON.stringify([rows.map((r) => r.id), [...open]]);
    const v = JSON.stringify(rows.map((r) => [r.grams, r.kcal, r.corrected]));
    if (s !== shape) { shape = s; vals = ''; build(meals, rows); }
    if (v !== vals) { vals = v; refresh(meals, rows); }
  };
  const srcText = (r) => (r.source === 'cloud' ? 'クラウドで推定' : r.source === 'device' ? '端末内で推定' : r.source === 'barcode' ? 'バーコード' : '手入力');
  function build(meals, rows) {
    rowsBox.replaceChildren(); els.clear();
    const scene = meals.find((m) => m.scene)?.scene;
    const fm = foodsMap(c.rt);
    for (const r of rows) {
      const isOpen = open.has(r.id);
      const e = { sub: h('span', { class: 'd-amt' }), kcal: h('span', { class: 'd-kcal' }), fix: h('span', { class: 'p09-fixed' }, '直した') };
      // 写真から記録した品だけ切り抜きを出す（手入力・バーコードの品に飾りの記号は付けない）
      const lead = r.box && scene ? thumb(scene, r.box, 44) : null;
      const line = h('button', { class: 'd-top', 'aria-expanded': String(isOpen), 'aria-label': `${r.name}。押すと量を直せます` },
        lead,
        h('span', { class: 'd-main' }, h('span', { class: 'd-name' }, r.name), h('span', { class: 'd-sub' }, e.sub, e.fix)),
        e.kcal, h('span', { class: 'chev' }, icon(isOpen ? 'chevron.up' : 'chevron.down')));
      pressable(line, () => { open.has(r.id) ? open.delete(r.id) : open.add(r.id); apply(); });
      const el = h('div', { class: `p09-dish ${isOpen ? 'open' : ''} ${lead ? '' : 'nolead'}`, role: 'listitem' }, line);
      if (isOpen) {
        const f = fm[r.food], unitG = f?.unit_g || r.grams || 100;
        const max = Math.max(unitG * 2.5, r.grams * 2);
        e.amount = h('span', { class: 'd-amt' });
        const sl = slider({ value: r.grams, min: 0, max, label: `${r.name}の量`, onChange: (g) => { const step = unitG >= 100 ? 5 : 1; c.exec('call:meal.set_item', { id: r.id, grams: Math.max(step, Math.round(g / step) * step) }); } });
        const del = h('button', { class: 'd-del' }, '削除');
        pressable(del, () => { open.delete(r.id); c.exec('call:meal.remove_item', { id: r.id }); });
        el.append(h('div', { class: 'd-qty' }, h('span', { class: 'd-k' }, '量'), e.amount, sl, h('div', { class: 'd-foot' }, h('span', { class: 'd-src' }, srcText(r)), del)));
      }
      els.set(r.id, e);
      rowsBox.append(el);
    }
  }
  function refresh(meals, rows) {
    const fm = foodsMap(c.rt);
    for (const r of rows) {
      const e = els.get(r.id); if (!e) continue;
      const amt = fm[r.food] ? amountText(fm[r.food], r.grams) : `${Math.round(r.grams)} g`;
      e.kcal.textContent = `${comma(r.kcal)} kcal`;
      e.sub.textContent = amt;
      if (e.amount) e.amount.textContent = amt;
      e.fix.hidden = !r.corrected;
    }
    const t = rows.reduce((a, r) => ({ kcal: a.kcal + r.kcal, p: a.p + r.p, f: a.f + r.f, c: a.c + r.c }), { kcal: 0, p: 0, f: 0, c: 0 });
    const scene = meals.find((m) => m.scene)?.scene;
    head.replaceChildren(...[scene ? h('div', { class: 'p09-photo' }, thumb(scene, null, 96)) : null,
      h('div', {}, h('div', { class: 't-v' }, comma(t.kcal), h('small', {}, ' kcal')), h('div', { class: 't-pfc' }, `たんぱく質 ${Math.round(t.p)} g・脂質 ${Math.round(t.f)} g・炭水化物 ${Math.round(t.c)} g`), meals.some((m) => m.sample) ? h('div', { class: 't-pfc' }, '見本の記録です') : null)].filter(Boolean));
  }
  apply(); c.onData(() => apply());
  return box;
}

// ---------- 振り返り: よく食べた物 ----------
function topFoods(item, c) {
  const box = h('div');
  let key = '';
  const apply = () => {
    const w = c.rt.nodes.get('week')?.out || {};
    const k = JSON.stringify(w.top); if (k === key) return; key = k;
    if (!w.top?.length) { box.replaceChildren(); return; }
    box.replaceChildren(list(w.top.map((r) => ({ title: r.name, subtitle: `合わせて ${comma(r.kcal)} kcal`, value: `${r.n}回` })), { header: 'この 7 日でよく食べた物' }));
  };
  apply(); c.live(apply);
  return box;
}

// ---------- まとめ: 料理の見分けを良くする画面への入口（主なタブには置かない）----------
function grow(item, c) {
  const box = h('div');
  const apply = () => {
    const m = c.rt.nodes.get('dish')?.out.model;
    const ask = c.rt.db.all("SELECT * FROM data_requests WHERE status = 'open' ORDER BY created_at DESC LIMIT 1", [], 'data_requests')[0];
    const sub = [m ? tenOf(m.top1) : null, ask ? `${ask.name}の写真を集めています` : null].filter(Boolean).join('・');
    box.replaceChildren(section(h('div', { class: 'inset', role: 'list' }, listRow({ title: item.title || '料理の見分けを良くする', subtitle: sub, lead: { icon: 'desktopcomputer' }, onTap: () => c.act(item) })), { footer: '自分の写真をPCで仕上げて、料理の判定を正しくします' }));
  };
  apply(); c.onData(apply);
  return box;
}

// ---------- 料理の見分けを良くする: 追加撮影の依頼・これまでの判定 ----------
function requests(item, c) {
  const box = h('div');
  const apply = () => {
    const rows = c.rt.db.all("SELECT * FROM data_requests WHERE status = 'open' ORDER BY created_at DESC", [], 'data_requests');
    if (!rows.length) { box.replaceChildren(section(h('div', { class: 'inset' }, h('div', { class: 'p09-none' }, 'PCで覚えさせると、間違いが多かった料理がここに並びます')), { header: 'もう少し撮ってほしい料理' })); return; }
    const inset = h('div', { class: 'inset', role: 'list' });
    for (const r of rows) {
      const left = Math.max(0, r.need - r.got);
      const el = listRow({ title: `${r.name}をあと${left}枚`, subtitle: `間違いが多かった料理（${r.got}/${r.need}枚）`, lead: { icon: 'camera' }, onTap: () => c.act(item, { row: r }) });
      el.querySelector('.main').append(h('div', { class: 'p09-bar thin' }, h('i', { style: { width: `${(r.got / r.need) * 100}%` } })));
      inset.append(el);
    }
    box.replaceChildren(section(inset, { header: 'もう少し撮ってほしい料理', footer: '料理が合っていれば、育てる写真に数えます' }));
  };
  apply(); c.onData(apply);
  return box;
}
function versions(item, c) {
  const box = h('div');
  const apply = () => {
    const rows = c.rt.db.all('SELECT * FROM models ORDER BY created_at DESC', [], 'models');
    box.replaceChildren(list(rows.map((m) => ({
      title: m.version === 'base-v1' ? 'はじめの判定' : `${md(m.deployed_at || m.created_at)}に入れ替えた判定`,
      subtitle: `${tenOf(m.top1)}・${m.n ? `自分の写真${m.n}枚で育てた` : '一般の写真だけ'}`,
      trailing: m.active ? h('span', { class: 'p09-tag on' }, '使用中') : null,
    })), { header: 'これまでの判定', footer: '育てるのに使っていない自分の写真で、10回試して確かめた数です' }));
  };
  apply(); c.onData(apply);
  return box;
}

// ---------- 学習の流れ: 撮りためる→PC に送る→学習→端末に配置 ----------
claim('ui.steps', {
  render(item, c) {
    const box = h('section', { class: 'section p09-pipe' });
    let key = '';
    const apply = () => {
      const pc = c.rt.nodes.get('pc')?.out || {};
      const lc = c.rt.nodes.get('learn')?.out || {};
      const model = c.rt.nodes.get('dish')?.out.model;
      const k = JSON.stringify([pc.stage, pc.state, Math.round((pc.progress || 0) * 50), pc.epoch, lc.pending, lc.corrected, model]); if (k === key) return; key = k;
      const running = ['sending', 'training', 'deploying'].includes(pc.state);
      const cur = pc.state === 'done' ? 4 : running ? pc.stage : 0;
      const card = h('div', { class: 'inset p09-pipe-card' });
      card.append(h('div', { class: 'pp-head' },
        h('div', {}, h('div', { class: 'pp-k' }, '今の判定の正しさ'), h('div', { class: 'pp-v' }, model ? `10回中${Math.round(model.top1 * 10)}回` : '—')),
        h('div', {}, h('div', { class: 'pp-k' }, '送る前の写真'), h('div', { class: 'pp-v' }, `${lc.pending ?? 0}`, h('small', {}, `枚・直した物 ${lc.corrected ?? 0}`)))));
      card.append(stepsList((item.steps || []).map((s) => ({ label: s.label })), cur));
      if (running) {
        card.append(h('div', { class: 'pp-run' }, h('div', { class: 'pp-line' }, spinner(14), h('span', {}, pc.detail || '')), linearProgress(pc.progress || 0)));
      } else if (pc.state === 'done') {
        card.append(h('div', { class: 'pp-done' }, icon('checkmark.circle'), h('span', {}, `${pc.detail}。${tenOf(pc.acc)}`)));
      } else {
        card.append(h('div', { class: 'pp-note' }, '自宅のPCと同じWi-Fiの時だけ送ります。写真はPCの中だけで使い、クラウドには上げません'));
      }
      box.replaceChildren(h('p', { class: 'p09-text' }, '自分の写真で、料理の判定を育てます'), card);
    };
    apply(); c.live(apply);
    return box;
  },
});

// ---------- バーコードで読んだ商品 ----------
claim('ui.card', {
  render(item, c, base) {
    if (item.id === 'label') return labelCard(item, c);
    if (item.kind !== 'numbers') return base(item, c);
    const box = h('div', { class: 'p09-product' });
    let key = '';
    const apply = () => {
      const o = c.rt.nodes.get('code')?.out || {};
      const q = { 半分: 0.5, '1個': 1, '2個': 2 }[c.rt.ui.qty?.value] ?? 1;
      const k = `${o.value}|${o.state}|${q}`; if (k === key) return; key = k;
      const p = o.product;
      if (!p) {
        box.replaceChildren(emptyState({ iconName: 'barcode.viewfinder', title: '見本の商品表にありませんでした', body: `番号 ${o.value || '—'}。成分表示を撮ると数字を読み取って足せます` }));
        return;
      }
      const cell = (k2, v, u) => h('div', { class: 'cell' }, h('span', { class: 'k' }, k2), h('span', { class: 'v' }, v, h('small', {}, u)));
      box.replaceChildren(h('div', { class: 'inset pr-card' },
        h('div', { class: 'pr-head' }, h('div', { class: 'pr-name' }, p.name)),
        h('div', { class: 'pr-sub' }, `${p.serving}（${p.serving_g} g）当たり・番号 ${p.barcode}`),
        h('div', { class: 'pr-kcal' }, comma(p.kcal * q), h('small', {}, ' kcal')),
        h('div', { class: 'pr-grid' }, cell('たんぱく質', (p.p * q).toFixed(1), ' g'), cell('脂質', (p.f * q).toFixed(1), ' g'), cell('炭水化物', (p.c * q).toFixed(1), ' g'), cell('食塩相当量', (p.salt * q).toFixed(1), ' g'))));
    };
    apply(); c.live(apply);
    return box;
  },
});
