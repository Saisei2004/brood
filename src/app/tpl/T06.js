// 型 T06 ダッシュボード（タイル）。DESIGN-SYSTEM §3.6・§4.14.11。担当: ペルソナ 10（p09 食事記録の「今日のまとめ」も使う）。
//
// 画面の body を上から見て、部品ごとに置き場所を決める:
//   ui.banner                     … そのまま上に
//   ui.choice                     … 見出しの下の切り替え（segment）。値は ui.<id>.value（変えると ui.<id>.change）
//   ui.card（kind: chip, source） … 場面チップの横並び。押すと確認なしで実行し、5 秒の「取り消す」トースト
//                                   （tap が call:<部品>.<動作> なら、取り消しは call:<部品>.undo）
//   タイルを作る部品              … 続けて並んだ物は 1 つの格子にまとめる（2 列。小 1×1・横長 2×1・大 2×2）
//       ui.device_card / ui.metric / ui.gauge / ui.chart（既定の作り方は下の DEFAULTS。defineTileAdapter で差し替え。app を付けるとそのアプリだけ）
//   ui.button（role: primary）    … 下端の主ボタン（T06 は本来主ボタンなし。p09 の「撮る」のように要る時だけ）
//   それ以外                      … そのまま（ui.list など）
// タイルの押し方: 押す = 最もよく使う 1 動作（tap）。長押し・右上の › = 詳細シート（detail）。
//   tap が無い・応答なし（unreachable）の時は、押すと詳細シート。送信中（sending）は押しても何もしない。
//   失敗（failed）は note の理由を赤字で出して揺れる（状態は部品の側で元に戻す）。
//
// タイルの記述（アダプターの tiles() が返す配列の 1 つ）:
//   { key, size: 's'|'w'|'l', group?, name, icon, state?, value?, unit?, on?, status?: 'idle'|'sending'|'failed'|'unreachable',
//     note?, tag?, a11y?, body?: () => Element, bodyKey?, tap?: () => void, detail?: (api) => Element, detailTitle?, detailDetent?: 'mid'|'high' }
//   detail の api: { c, view, live(fn), onData(fn), close(), refresh() }。live は開いている間だけ毎フレーム呼ばれる。
import { defineTemplate, navbar, bottomBar } from '../templates.js';
import { renderItem, partName } from '../context.js';
import { h, icon, pressable } from '../../ui/dom.js';
import { iconButton, segment, spinner, progressRing, emptyState } from '../../ui/kit.js';
import { openSheet, showToast } from '../../ui/overlays.js';
import { chart } from '../../ui/chart.js';
import { runQuery } from '../../blocks/ui/_shared.js';

const ADAPTERS = {};
/**
 * タイルの作り方を部品の種類ごとに差し替える。
 * @param type 'ui.device_card'・'ui.metric'・'ui.gauge'・'ui.chart'。'scene_toast' は場面チップのトーストの文（(row, c) => 文字 | null）
 * @param adapter (item, c, fallback) => タイルの記述[]（fallback は既定の作り方。同じ引数で呼べる）。
 *                または { tiles(item, c, fallback), empty?(item, c) => {icon, title, body} }（タイルが 1 枚も無い時の空の状態）
 * @param o.app  小アプリの id（meta.id）。付けるとそのアプリの時だけ使う（付けないと全アプリ共通）
 */
export function defineTileAdapter(type, adapter, { app = null } = {}) { ADAPTERS[app ? `${app}:${type}` : type] = adapter; }
/** 既定のタイルの作り方（アダプターから元の作り方に戻す時に使う） */
export const TILE_DEFAULTS = {};
function adapterFor(type, c) { return ADAPTERS[`${c.rt.def.meta?.id}:${type}`] || ADAPTERS[type] || null; }

const TILE_TYPES = ['ui.device_card', 'ui.metric', 'ui.gauge', 'ui.chart'];

defineTemplate('T06', (view, sd, c, o) => {
  injectStyle();
  const title = sd.title ? String(c.val(sd.title) ?? '') : o.title || '';
  const el = h('div', { class: `screen grouped t6 ${o.inTabs ? 'has-tabbar' : ''}` });
  const scroll = h('div', { class: 'scroll' });
  const right = (sd.toolbar || []).map((t) => (t.icon
    ? iconButton(t.icon, { a11y: t.label, onTap: () => c.act(t) })
    : pressable(h('button', { class: 'nav-btn text glass' }, t.label), () => c.act(t))));
  const bar = navbar(view, { title, canBack: o.canBack, right });
  // 大見出しの下の 1 行（定義の subtitle。式も可）。一覧の型（T01）と同じ形。無ければ出さない（日付の行を自前で持つアプリがある）
  const sub = sd.subtitle ? String(c.val(sd.subtitle) ?? '') : null;
  scroll.append(h('h1', { class: 'large-title' }, title, sub ? h('span', { class: 'sub' }, sub) : null));
  const bottom = [];
  let grid = null;
  for (const item of sd.body || []) {
    const t = item.type;
    if ((t === 'ui.button' && item.role === 'primary') || t === 'ui.button_row') { bottom.push(item); continue; }
    if (t === 'ui.choice') { scroll.append(mark(headerChoice(item, c), item, '切り替え')); grid = null; continue; }
    if (t === 'ui.card' && item.kind === 'chip' && item.source) { scroll.append(mark(sceneChips(item, c, view), item, '場面のボタン')); grid = null; continue; }
    if (TILE_TYPES.includes(t)) {
      if (!grid) { grid = tileGrid(view, c); scroll.append(grid.el); }
      grid.add(item);
      continue;
    }
    grid = null;
    const e = renderItem(c, item); if (e) scroll.append(e);
  }
  el.append(scroll, bar);
  if (bottom.length) { el.classList.add('has-bottom'); el.append(bottomBar(c, bottom)); }
  scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 40), { passive: true });
  return el;
});

/** 横にずらせる列: 右（左）に続きがある時だけ、端を 24pt ぼかす */
function edgeFade(el) {
  const upd = () => {
    const more = el.scrollWidth - el.clientWidth - el.scrollLeft > 2, back = el.scrollLeft > 2;
    el.classList.toggle('fade-r', more); el.classList.toggle('fade-l', back);
  };
  el.addEventListener('scroll', upd, { passive: true });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(upd).observe(el);
  requestAnimationFrame(upd);
}
function mark(el, item, label) { el.dataset.part = item.type; el.dataset.partLabel = item.title ? `${label}: ${item.title}` : label; el._item = item; return el; }

// ---------- 切り替え（部屋・日付の範囲など）----------
function headerChoice(item, c) {
  const opts = (Array.isArray(item.items) ? item.items : c.val(item.items) || item.options || []).map((x) => (typeof x === 'string' ? x : x.label));
  const value = c.rt.ui[item.id]?.value ?? opts[0];
  if (item.id && !c.rt.ui[item.id]) c.rt.ui[item.id] = { value };
  // 3 つまでは左右いっぱいの等幅の segment。4 つ以上は横にずらせるチップ（右端は続きがあるとぼかす）
  if (opts.length <= 3) {
    const seg = segment(opts, { value, a11y: item.title || '表示の切り替え', onChange: (v) => c.act(item, null, 'change', v) });
    return h('div', { class: 't6-head' }, seg);
  }
  const row = h('div', { class: 't6-filters', role: 'tablist', 'aria-label': item.title || '表示の切り替え' });
  const btns = opts.map((o) => {
    const b = h('button', { class: `t6-filter ${o === value ? 'on' : ''}`, role: 'tab', 'aria-selected': String(o === value) }, o);
    pressable(b, () => {
      btns.forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
      c.act(item, null, 'change', o);
    });
    return b;
  });
  row.append(...btns);
  edgeFade(row);
  return h('div', { class: 't6-head scroller' }, row);
}

// ---------- 場面チップ ----------
function sceneChips(item, c, view) {
  const box = h('div', { class: 't6-scenes', role: 'group', 'aria-label': item.title || '場面' });
  edgeFade(box);
  const draw = () => {
    const rows = runQuery(c, item.source) || [];
    box.replaceChildren(...rows.map((row) => {
      const b = h('button', { class: 't6-scene', 'aria-label': `${row.name}を実行` }, row.icon ? icon(row.icon) : null, h('span', {}, row.name));
      pressable(b, () => {
        c.act(item, { row });
        c.exec('haptic:tap');
        b.classList.add('ran'); setTimeout(() => b.classList.remove('ran'), 900);
        const hook = adapterFor('scene_toast', c);
        const text = (typeof hook === 'function' ? hook(row, c) : null) || `「${row.name}」を実行しました`;
        const m = /^call:([a-z0-9_]+)\./.exec(typeof item.tap === 'string' ? item.tap : '');
        c.rt.effect({ type: 'toast', text, ...(m ? { undo: () => { c.act(item, { row }, 'undo'); c.exec(`call:${m[1]}.undo`); } } : {}) });
      });
      return b;
    }));
  };
  draw();
  c.onData((ch) => { if (!ch || String(item.source).startsWith(ch.table)) draw(); });
  return box;
}

// ---------- タイルの格子 ----------
function tileGrid(view, c) {
  const el = h('div', { class: 't6-tiles' });
  const producers = [];
  const tiles = new Map();         // key -> {el, sig, bodyKey, d}
  let layoutSig = '', last = 0;
  el.dataset.part = 'ui.device_card'; el.dataset.partLabel = 'タイル';

  function collect() {
    const out = [];
    for (const item of producers) {
      const ad = adapterFor(item.type, c) || DEFAULTS[item.type];
      const fn = typeof ad === 'function' ? ad : ad?.tiles;
      let list = [];
      try { list = fn ? fn(item, c, DEFAULTS[item.type]) || [] : []; } catch (e) { c.rt.warnOnce(`T06 ${item.type}: ${e.message}`); }
      for (const d of list) out.push({ ...d, _item: item });
    }
    return out;
  }

  function refresh() {
    const ds = collect();
    const groups = [];
    for (const d of ds) { const g = d.group ?? ''; let gr = groups.find((x) => x.name === g); if (!gr) groups.push((gr = { name: g, list: [] })); gr.list.push(d); }
    const ls = JSON.stringify(groups.map((g) => [g.name, g.list.map((d) => `${d.key}:${d.size}`)]));
    for (const d of ds) {
      let t = tiles.get(d.key);
      if (!t) { t = { el: h('div', { class: 't6-tile' }), sig: '', bodyKey: null }; tiles.set(d.key, t); wire(t); }
      t.d = d;
      const sig = JSON.stringify([d.size, d.name, d.icon, d.state, d.value, d.unit, d.on, d.status, d.note, d.tag, !!d.detail, !!d.tap]);
      if (sig !== t.sig) { t.sig = sig; paint(t); }
      const bk = d.body ? String(d.bodyKey ?? 'x') : null;
      if (bk !== t.bodyKey) { t.bodyKey = bk; const slot = t.el.querySelector('.t6-body'); if (slot) slot.replaceChildren(d.body ? d.body() : ''); }
    }
    if (ls !== layoutSig) {
      layoutSig = ls;
      if (!ds.length) {
        const ad = producers.map((it) => adapterFor(it.type, c)).find((a) => a?.empty);
        const e = ad?.empty(producers[0], c) || {};
        el.replaceChildren(emptyState({ iconName: e.icon || 'square.grid.2x2', title: e.title || '表示する物はありません', body: e.body || null }));
        return;
      }
      el.replaceChildren(...groups.map((g) => h('section', { class: 't6-section' },
        g.name ? h('h2', { class: 'section-h t6-group' }, g.name) : null,
        h('div', { class: 't6-grid' }, g.list.map((d) => tiles.get(d.key).el)))));
      for (const [k] of tiles) if (!ds.some((d) => d.key === k)) tiles.delete(k);
    }
  }

  function paint(t) {
    const d = t.d, st = d.status || 'idle';
    t.el.className = `t6-tile ${d.size || 's'} ${d.on ? 'on' : ''} ${st !== 'idle' ? st : ''} ${d.detail ? 'has-more' : ''}`;
    t.el.dataset.key = d.key;
    const stateText = st === 'sending' ? [spinner(14), h('span', {}, '送信中')] : st === 'unreachable' ? [h('span', {}, '応答なし')] : st === 'failed' ? [icon('exclamationmark.triangle'), h('span', {}, d.note || '失敗しました')] : [h('span', {}, d.state ?? '')];
    const name = h('div', { class: 't6-name' }, d.name, d.tag ? h('span', { class: 't6-tag' }, d.tag) : null);
    const value = d.value != null ? h('div', { class: 't6-value num' }, String(d.value), d.unit ? h('small', {}, d.unit) : null) : null;
    const more = d.detail ? h('button', { class: 't6-more', 'aria-label': `${d.name}の詳細` }, icon('chevron.right')) : null;
    if (more) { more.addEventListener('pointerdown', (e) => e.stopPropagation()); pressable(more, (e) => { e?.stopPropagation?.(); openDetail(d); }); }
    const ico = d.icon ? h('span', { class: 't6-ico', 'aria-hidden': 'true' }, icon(d.icon)) : null;
    const text = h('div', { class: 't6-text' }, name, value, h('div', { class: 't6-state', role: 'status' }, stateText));
    const body = d.body ? h('div', { class: 't6-body' }) : null;
    if (d.size === 'w') t.el.replaceChildren(h('div', { class: 't6-left' }, ico, text), body || h('span'), more || h('span'));
    else if (d.size === 'l') t.el.replaceChildren(h('div', { class: 't6-top' }, ico, text), more || h('span'), body);
    else t.el.replaceChildren(ico || h('span'), more || h('span'), text, body || h('span'));
    if (body && t.bodyKey != null && d.body) body.append(d.body());
    const stLabel = st === 'sending' ? '送信中' : st === 'unreachable' ? '応答なし' : st === 'failed' ? d.note || '失敗' : d.value != null ? `${d.value}${d.unit || ''}` : d.state || '';
    t.el.setAttribute('aria-label', d.a11y || `${d.name}、${stLabel}${d.tap && st === 'idle' ? '。押して切り替え、長押しで詳細' : d.detail ? '。押して詳細' : ''}`);
    t.el.setAttribute('role', 'button');
    if (st === 'failed' && !t.shook) { t.shook = true; t.el.classList.add('shake'); setTimeout(() => t.el.classList.remove('shake'), 420); }
    if (st !== 'failed') t.shook = false;
  }

  function wire(t) {
    pressable(t.el, () => {
      const d = t.d; if (!d) return;
      const st = d.status || 'idle';
      if (st === 'sending') return;
      if (st === 'unreachable' || !d.tap) { if (d.detail) openDetail(d); return; }
      c.exec('haptic:tap');
      d.tap();
      refresh();
    }, { longPress: () => { if (t.d?.detail) { c.exec('haptic:tap'); openDetail(t.d); } } });
  }

  function openDetail(d) {
    let closed = false;
    const api = {
      c, view,
      live(fn) { c.live((now) => { if (!closed) fn(now); }); },
      onData(fn) { c.onData((ch) => { if (!closed) fn(ch); }); },
      close() { handle.close(); },
      refresh,
    };
    const content = h('div', { class: 't6-detail' }, d.detail(api));
    const handle = openSheet(view.overlay, { title: d.detailTitle || d.name, titleCenter: true, content, detents: ['mid', 'high'], detent: d.detailDetent || 'high', onClose: () => { closed = true; } });
  }

  c.live((now) => { if (now - last > 150) { last = now; refresh(); } });
  c.onData(() => refresh());
  return { el, add(item) { producers.push(item); refresh(); } };
}

// ---------- 既定のタイルの作り方（アプリ固有のアダプターが無い時）----------
const DEFAULTS = {
  'ui.device_card'(item, c) {
    return (runQuery(c, item.source) || []).map((row) => {
      const on = !!(row.on ?? row.power);
      return { key: `${item.id || 'dev'}:${row.id}`, size: row.tile || 's', name: row.name ?? '', icon: row.icon || 'powerplug', on, state: row.state_text ?? (on ? 'オン' : 'オフ'), tap: () => c.act(item, { row }) };
    });
  },
  'ui.metric'(item, c) {
    const one = (m, i) => ({ key: `${item.id || 'm'}:${i}`, size: item.prominence === 'hero' && i === 0 ? 'w' : 's', name: String(c.val(m.label) ?? item.title ?? ''), value: fmt(c.val(m.value), m.format || item.format), unit: m.unit, icon: m.icon });
    const items = Array.isArray(item.items) ? item.items : item.items ? c.val(item.items) || [] : [{ label: item.label || item.title, value: item.value, format: item.format }];
    return items.map(one);
  },
  'ui.gauge'(item, c) {
    const v = Number(c.val(item.value) ?? 0), lo = Number(c.val(item.min) ?? 0), hi = Number(c.val(item.max) ?? 1);
    const p = hi > lo ? (v - lo) / (hi - lo) : 0;
    const tgt = item.target ? c.val(item.target) : null;
    return [{ key: `${item.id || 'g'}`, size: 's', name: String(c.val(item.label) ?? item.title ?? ''), value: fmt(v), unit: tgt != null ? ` / ${fmt(tgt)}` : '', bodyKey: p.toFixed(3), body: () => progressRing({ value: p, size: 44, stroke: 6 }) }];
  },
  'ui.chart'(item, c) {
    const rows = runQuery(c, item.source) || [];
    const y = Array.isArray(item.y) ? item.y[0] : item.y;
    const data = rows.map((r) => ({ label: String(r[item.x] ?? ''), y: r[y] == null ? null : Number(r[y]) }));
    const key = JSON.stringify(data);
    const last = data.at(-1)?.y;
    return [{ key: `${item.id || 'chart'}`, size: 'l', name: item.title || c.label(y), value: last == null ? '—' : fmt(last), bodyKey: key, body: () => chart({ kind: item.kind || 'line', data, width: 330, height: 150 }) }];
  },
};
Object.assign(TILE_DEFAULTS, DEFAULTS);
function fmt(v, format) {
  if (v == null || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return format === 'num1' ? n.toFixed(1) : Math.round(n).toLocaleString('ja-JP');
}

// ---------- 見た目（トークンだけ）。型と一緒に持ち運べるよう、ここで 1 度だけ入れる ----------
let styled = false;
function injectStyle() {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  document.head.append(h('style', { id: 'tpl-t06' }, CSS));
}
const CSS = `
.t6 { --t6-lit: var(--accent); --t6-on-lit: var(--on-accent); }
/* 山吹（amber）のライトの値は文字のための暗い色。灯りの面はダークの明るい値で塗り、記号は黒（記号なので 3:1 で足りる） */
[data-accent="yellow"] .t6, [data-accent="amber"] .t6 { --t6-lit: var(--accent-d); --t6-on-lit: #000; }
.t6 .t6-head { padding: 0 var(--gutter); margin: 0 0 var(--space-4); }
.t6 .t6-head.scroller { padding: 0; }
.t6-filters { display: flex; gap: var(--space-2); overflow-x: auto; padding: 0 var(--gutter); scrollbar-width: none; }
.t6-filters::-webkit-scrollbar { display: none; }
.t6-filter { flex: none; height: 36px; padding: 0 var(--space-4); border-radius: var(--radius-full); background: var(--surface-card-on-grouped); color: var(--label-primary);
  font-size: var(--type-subhead); font-weight: var(--w-semibold); white-space: nowrap; }
.t6-filter.on { background: var(--label-primary); color: var(--bg-grouped); }
.t6-filters.fade-r, .t6 .t6-scenes.fade-r { -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent); }
.t6-filters.fade-l.fade-r, .t6 .t6-scenes.fade-l.fade-r { -webkit-mask-image: linear-gradient(to right, transparent, #000 28px, #000 calc(100% - 28px), transparent); mask-image: linear-gradient(to right, transparent, #000 28px, #000 calc(100% - 28px), transparent); }
.t6-filters.fade-l:not(.fade-r), .t6 .t6-scenes.fade-l:not(.fade-r) { -webkit-mask-image: linear-gradient(to right, transparent, #000 28px); mask-image: linear-gradient(to right, transparent, #000 28px); }
.t6 .t6-scenes { display: flex; gap: var(--space-3); overflow-x: auto; padding: 0 var(--gutter) var(--space-2); margin: 0 0 var(--space-3); scrollbar-width: none; }
.t6 .t6-scenes::-webkit-scrollbar { display: none; }
.t6-scene { flex: none; display: inline-flex; align-items: center; gap: var(--space-2); height: 44px; padding: 0 var(--space-5) 0 var(--space-4); border-radius: var(--radius-full);
  background: var(--surface-card-on-grouped); color: var(--label-primary); font-size: var(--type-subhead); font-weight: var(--w-semibold); white-space: nowrap; }
.t6-scene .icon { width: 18px; height: 18px; color: var(--accent); }
.t6-scene.ran { background: var(--accent-container); }
/* 場面は記号つきの大きめのタイル 2 列（部屋の絞り込みのピルと形で分ける。純正のホームの「場面」。CRITIQUE-r2 V-40） */
.t6 .t6-scenes { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--space-3); overflow: visible; -webkit-mask-image: none !important; mask-image: none !important; }
.t6 .t6-scene { height: 56px; border-radius: var(--radius-l); padding: 0 var(--space-4); gap: var(--space-3); justify-content: flex-start; font-size: var(--type-callout); }
.t6 .t6-scene .icon { width: 30px; height: 30px; padding: 6px; border-radius: 50%; background: var(--accent-container); box-sizing: border-box; flex: none; }
.t6-section { margin: 0 0 var(--space-5); }
.t6-group { margin: 0 0 var(--space-2); }
.t6-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); padding: 0 var(--gutter); grid-auto-flow: dense; }
.t6-tile { position: relative; display: grid; grid-template-columns: 1fr auto; grid-template-rows: auto 1fr; align-content: start; gap: 0; min-height: 112px;
  padding: var(--space-4); border-radius: var(--radius-l); background: var(--surface-card-on-grouped); color: var(--label-primary); text-align: left;
  transition: background-color var(--dur-fade-standard) var(--ease-fade-standard); -webkit-user-select: none; user-select: none; touch-action: manipulation; }
.t6-tile.pressable.is-pressed { transform: scale(0.97); }
.t6-tile .t6-text { grid-column: 1 / -1; align-self: end; margin-top: var(--space-3); min-width: 0; }
.t6-tile.s .t6-body { display: none; }
.t6-ico { position: relative; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--fill-quiet); color: var(--label-secondary);
  transition: background-color var(--dur-fade-standard), color var(--dur-fade-standard); }
.t6-ico .icon { width: 22px; height: 22px; }
/* 点いている: タイルの地はそのまま（黄ばませない）。記号の丸が灯り、状態の文字だけアクセント */
.t6-tile.on .t6-ico { background: var(--t6-lit); color: var(--t6-on-lit); }
.t6-tile.on .t6-state { color: var(--accent); font-weight: var(--w-semibold); }
/* 詳細の入口: 押すと家電が動くタイルの中で、ここだけは別の区画（44pt）。丸い地で「別のボタン」に見せる */
.t6-more { position: relative; width: 44px; height: 44px; margin: -10px -10px 0 0; border-radius: 50%; display: grid; place-items: center; color: var(--label-secondary); }
.t6-more::before { content: ''; position: absolute; inset: 7px; border-radius: 50%; background: var(--fill-quiet); }
.t6-more .icon { position: relative; width: 16px; height: 16px; }
.t6-name { font-size: var(--type-headline); line-height: var(--lh-headline); font-weight: var(--w-semibold); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.t6-tag { margin-left: var(--space-2); padding: 0 var(--space-2); border-radius: var(--radius-xs); background: var(--fill-quiet); color: var(--label-secondary);
  font-size: var(--type-caption); line-height: var(--lh-caption); font-weight: var(--w-regular); vertical-align: 2px; }
.t6-value { font-size: var(--type-metric-m); line-height: var(--lh-metric-m); font-weight: var(--w-semibold); font-variant-numeric: tabular-nums; margin-top: var(--space-1); }
.t6-value small { font-size: var(--type-subhead); font-weight: var(--w-regular); color: var(--label-secondary); margin-left: 2px; }
.t6-state { display: flex; align-items: center; gap: var(--space-2); min-height: var(--lh-subhead); font-size: var(--type-subhead); line-height: var(--lh-subhead); color: var(--label-secondary); font-variant-numeric: tabular-nums; }
.t6-state .icon { width: 15px; height: 15px; flex: none; }
.t6-state .spinner { flex: none; }
.t6-tile.sending .t6-ico { opacity: 0.72; }
.t6-tile.failed .t6-state { color: var(--state-danger); }
.t6-tile.unreachable { background: var(--surface-card-on-grouped); }
.t6-tile.unreachable .t6-ico { background: transparent; color: var(--label-tertiary); box-shadow: inset 0 0 0 1.5px var(--fill-quiet-2); }
.t6-tile.unreachable .t6-ico::after { content: ''; position: absolute; left: 50%; top: 50%; width: 2px; height: 30px; margin: -15px 0 0 -1px; border-radius: 1px;
  background: var(--label-tertiary); box-shadow: 0 0 0 1.5px var(--surface-card-on-grouped); transform: rotate(-45deg); }
.t6-tile.unreachable .t6-name { color: var(--label-secondary); }
.t6-tile.shake { animation: t6-shake 380ms var(--ease-fade-standard); }
@keyframes t6-shake { 0%, 100% { translate: 0; } 20% { translate: -5px; } 45% { translate: 4px; } 70% { translate: -2px; } }
.t6-tile.w { grid-column: span 2; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr) auto; grid-template-rows: 1fr; align-items: center; min-height: 96px; gap: var(--space-4); }
.t6-tile.w .t6-left { display: flex; flex-direction: column; justify-content: space-between; align-self: stretch; min-width: 0; }
.t6-tile.w .t6-text { margin-top: var(--space-3); align-self: stretch; }
.t6-tile.w .t6-more { align-self: start; }
.t6-tile.w .t6-body { align-self: stretch; display: flex; align-items: center; min-width: 0; }
.t6-tile.l { grid-column: span 2; grid-row: span 2; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto 1fr; min-height: 236px; }
.t6-tile.l .t6-top { display: flex; gap: var(--space-4); align-items: flex-start; min-width: 0; }
.t6-tile.l .t6-top .t6-text { margin-top: 0; }
.t6-tile.l .t6-body { grid-column: 1 / -1; margin-top: var(--space-4); min-width: 0; }
.t6-detail { padding-bottom: var(--space-8); }
@media (prefers-reduced-motion: reduce) { .t6-tile.shake { animation: none; } }
`;
