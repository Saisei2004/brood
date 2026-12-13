// 画面部品（ui.*）に渡す道具。部品は c.val() で式を解き、c.act() で操作を実行系へ渡し、
// c.live() で毎フレームの更新、c.onData() で表の変更に追従する。
import { getBlock } from '../core/registry.js';
import { h, icon } from '../ui/dom.js';

export function makeCtx(view, { scope = {}, screen, tpl, variant = null, onMedia = false, live, data }) {
  const rt = view.rt;
  const c = {
    rt, view, scope, screen, tpl, variant, onMedia,
    val(v, extra) { return rt.resolveSafe(v, extra ? { ...scope, ...extra } : scope); },
    test(when, extra) { if (when == null) return true; try { return rt.test(when, extra ? { ...scope, ...extra } : scope); } catch { return false; } },
    act(item, extra, kind = 'tap', value) { if (view.editMode?.active) return; rt.uiEvent(item, kind, extra ? { ...scope, ...extra } : scope, value); },
    exec(actions, extra) { if (view.editMode?.active) return; rt.exec(actions, extra ? { ...scope, ...extra } : scope); },
    live(fn) { live.push(fn); },
    onData(fn) { data.push(fn); },
    label(col) { return labelOf(rt, col); },
    unit(col) { for (const p of Object.values(rt.packs)) if (p?.units?.[col]) return p.units[col]; return fieldLabels(rt)[col]?.[1] || ''; },
    child(extraScope) { const k = makeCtx(view, { scope: { ...scope, ...extraScope }, screen, tpl, variant, onMedia, live, data }); if (c.footer) k.footer = c.footer; return k; },
  };
  return c;
}

export function labelOf(rt, col) {
  for (const p of Object.values(rt.packs)) if (p?.labels?.[col]) return p.labels[col];
  return fieldLabels(rt)[col]?.[0] || COMMON[col] || col;
}

/** 「身長（cm）」→ ['身長', 'cm']。（）が無ければ単位は '' */
export function splitUnit(label) {
  const m = /^(.*?)[（(]([^（）()]{1,8})[）)]\s*$/.exec(String(label ?? ''));
  return m ? [m[1].trim(), m[2].trim()] : [String(label ?? ''), ''];
}

/** 定義の中の欄の名前（recipe.crud_list の fields・ui.form の fields）から、列の名前と単位の表を作る（定義ごとに 1 回） */
const LABEL_CACHE = new WeakMap();
export function fieldLabels(rt) {
  const def = rt.def;
  if (LABEL_CACHE.has(def)) return LABEL_CACHE.get(def);
  const out = {};
  const add = (f) => { if (f && typeof f === 'object' && f.bind && f.label && !out[f.bind]) out[f.bind] = splitUnit(f.label); };
  for (const n of Object.values(def.nodes || {})) for (const f of Array.isArray(n.fields) ? n.fields : []) add(f);
  const walk = (body) => { for (const it of body || []) { if (Array.isArray(it.fields)) it.fields.forEach(add); } };
  for (const s of Object.values(def.screens || {})) walk(s.body);
  LABEL_CACHE.set(def, out);
  return out;
}
const COMMON = { name: '名前', title: '題名', body: '本文', created_at: '作成', updated_at: '更新', started_at: '開始', ended_at: '終了', last_used_at: '前回', sets: 'セット', reps: '回数', rest_s: '休憩（秒）', hold_s: '保持（秒）', pos: '順番', kind: '種類', status: '状態', mood: '気分', tags: 'タグ', kcal: 'kcal' };

/** 部品 1 つを描く。when があれば毎フレーム見え隠れを切り替える。部品が無ければ代わりの札を出す */
export function renderItem(c, item) {
  const block = getBlock(item.type, c.rt.def.meta?.id);
  let el;
  if (!block?.render) {
    c.rt.warnOnce(`画面部品${item.type}はまだ模擬にありません`);
    el = h('div', { class: 'section' }, h('div', { class: 'inset' }, h('div', { class: 'row' }, h('span', { class: 'lead sym', style: { background: 'var(--fill-quiet)', color: 'var(--label-secondary)' } }, icon('square.dashed')), h('span', { class: 'main' }, h('span', { class: 'title' }, item.label || item.type), h('span', { class: 'subtitle' }, 'この部品はまだ模擬にありません')))));
  } else {
    try { el = block.render(item, c); }
    catch (e) { c.rt.warnOnce(`${item.type}: ${e.message}`); console.error(e); el = h('div'); }
  }
  if (!el) return null;
  el.dataset.part = item.type;
  el.dataset.partLabel = partName(item);
  el._item = item;
  if (item.when != null) {
    const apply = () => { const on = c.test(item.when); if (el._shown !== on) { el._shown = on; el.style.display = on ? '' : 'none'; } };
    apply(); c.live(apply);
  }
  return el;
}

export function partName(item) {
  const kind = { 'ui.button': 'ボタン', 'ui.list': '一覧', 'ui.metric': '大きな数字', 'ui.gauge': '目盛り', 'ui.timer': 'タイマー', 'ui.text': '文字', 'ui.banner': '帯', 'ui.card': 'カード', 'ui.chart': 'グラフ', 'ui.camera_view': 'カメラ映像', 'ui.form': '入力欄', 'ui.button_row': 'ボタンの列', 'ui.map': '地図', 'ui.steps': '手順' }[item.type] || '部品';
  const name = item.label || item.title || (typeof item.text === 'string' && !item.text.includes('${') ? item.text : '') || '';
  return name ? `${kind}: ${String(name).slice(0, 14)}` : kind;
}
