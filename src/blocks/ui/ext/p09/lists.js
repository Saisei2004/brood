// 食事記録の一覧の部品: 今日の食事の区切り、判定した料理（量のスライダー・確認の印・候補）、手入力の検索結果、
// 食事の中身、よく食べた物、追加撮影の依頼、モデルの版。ほかに学習の流れ（ui.steps）と商品のカード（ui.card）。
import { claim } from '../../../ext/p09/claim.js';
import { h, icon, pressable } from '../../../../ui/dom.js';
import { list, listRow, section, slider, segment, emptyState, button, linearProgress, stepsList, spinner } from '../../../../ui/kit.js';
import { drawMealThumb } from '../../../../render/ext/p09.js';
import { normKana, amountText, nutrientsOf } from '../../../ext/p09/food.js';

const comma = (n) => (n == null ? '—' : Math.round(n).toLocaleString('ja-JP'));
const md = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
const NOTE = '栄養の値は見本の表（架空の値）から出しています';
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
    const k = `${q}|${open}`; if (k === key) return; key = k;
    const foods = rt.db.all('SELECT * FROM foods ORDER BY kana', [], 'foods');
    let rows, header;
    if (q) { rows = foods.filter((f) => normKana(f.name).includes(q) || normKana(f.kana).includes(q)).slice(0, 12); header = `「${rt.ui.q.value}」の候補`; }
    else {
      const freq = rt.db.all('SELECT food, COUNT(*) AS n FROM meal_items GROUP BY food ORDER BY n DESC LIMIT 8');
      const m = Object.fromEntries(foods.map((f) => [f.code, f]));
      rows = freq.map((r) => m[r.food]).filter(Boolean); header = 'よく記録する物';
    }
    if (!rows.length) { box.replaceChildren(emptyState({ iconName: 'magnifyingglass', title: '見つかりませんでした', body: 'ひらがなでも探せます（例: からあげ）' })); return; }
    const inset = h('div', { class: 'inset', role: 'list' });
    for (const f of rows) {
      const n = nutrientsOf(f, f.unit_g);
      const el = listRow({ title: f.name, subtitle: `${f.unit}（${f.unit_g} g）`, value: `${comma(n.kcal)} kcal`, chevron: false, onTap: () => { open = open === f.code ? null : f.code; apply(); } });
      inset.append(el);
      if (open === f.code) { const q = qtyRow(f, c); inset.append(q); requestAnimationFrame(() => q.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); }
    }
    box.replaceChildren(section(inset, { header, footer: NOTE }));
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

// ---------- 食事の中身 ----------
function mealItems(item, c) {
  const box = h('div', { class: 'p09-detail' });
  let key = '';
  const apply = () => {
    const id = c.scope.row?.meal_id;
    const rows = c.rt.db.all('SELECT * FROM meal_items WHERE meal_id = ? ORDER BY created_at', [id], 'meal_items');
    const meal = c.rt.db.all('SELECT * FROM meals WHERE id = ?', [id], 'meals')[0];
    const k = JSON.stringify(rows.map((r) => [r.id, r.grams])); if (k === key) return; key = k;
    const t = rows.reduce((a, r) => ({ kcal: a.kcal + r.kcal, p: a.p + r.p, f: a.f + r.f, c: a.c + r.c }), { kcal: 0, p: 0, f: 0, c: 0 });
    const photo = meal?.scene ? h('div', { class: 'p09-photo' }, thumb(meal.scene, null, 120)) : null;
    const inset = h('div', { class: 'inset', role: 'list' });
    for (const r of rows) inset.append(listRow({ title: r.name, subtitle: `${Math.round(r.grams)} g・${r.source === 'cloud' ? 'クラウドで推定' : r.source === 'device' ? '端末内で推定' : r.source === 'barcode' ? 'バーコード' : '手入力'}${r.corrected ? '・直した' : ''}`, value: `${comma(r.kcal)} kcal` }));
    box.replaceChildren(h('div', { class: 'p09-detail-head' }, photo, h('div', {}, h('div', { class: 't-v' }, comma(t.kcal), h('small', {}, ' kcal')), h('div', { class: 't-pfc' }, `たんぱく質 ${Math.round(t.p)} g・脂質 ${Math.round(t.f)} g・炭水化物 ${Math.round(t.c)} g`), meal?.sample ? h('div', { class: 't-pfc' }, '見本の記録です') : null)),
      section(inset, { footer: NOTE }));
  };
  apply(); c.onData(() => { key = ''; apply(); });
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

// ---------- まとめ: 判定を育てる画面への入口（主なタブには置かない）----------
function grow(item, c) {
  const box = h('div');
  const apply = () => {
    const m = c.rt.nodes.get('dish')?.out.model;
    const ask = c.rt.db.all("SELECT * FROM data_requests WHERE status = 'open' ORDER BY created_at DESC LIMIT 1", [], 'data_requests')[0];
    const sub = [m ? tenOf(m.top1) : null, ask ? `${ask.name}の写真を集めています` : null].filter(Boolean).join('・');
    box.replaceChildren(section(h('div', { class: 'inset', role: 'list' }, listRow({ title: item.title || '判定を育てる', subtitle: sub, lead: { icon: 'desktopcomputer' }, onTap: () => c.act(item) })), { footer: '自分の写真をPCで仕上げて、料理の判定を正しくします' }));
  };
  apply(); c.onData(apply);
  return box;
}

// ---------- 判定を育てる: 追加撮影の依頼・これまでの判定 ----------
function requests(item, c) {
  const box = h('div');
  const apply = () => {
    const rows = c.rt.db.all("SELECT * FROM data_requests WHERE status = 'open' ORDER BY created_at DESC", [], 'data_requests');
    if (!rows.length) { box.replaceChildren(section(h('div', { class: 'inset' }, h('div', { class: 'p09-none' }, 'PCで仕上げると、間違いが多かった料理がここに並びます')), { header: 'もう少し撮ってほしい料理' })); return; }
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
    if (item.kind !== 'numbers') return base(item, c);
    const box = h('div', { class: 'p09-product' });
    let key = '';
    const apply = () => {
      const o = c.rt.nodes.get('code')?.out || {};
      const q = { 半分: 0.5, '1個': 1, '2個': 2 }[c.rt.ui.qty?.value] ?? 1;
      const k = `${o.value}|${o.state}|${q}`; if (k === key) return; key = k;
      const p = o.product;
      if (!p) {
        box.replaceChildren(emptyState({ iconName: 'barcode.viewfinder', title: '見本の商品表にありませんでした', body: `番号 ${o.value || '—'}。手入力で料理を探して追加できます` }));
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
