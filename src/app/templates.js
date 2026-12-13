// 画面の型（DESIGN-SYSTEM §3）。AI は型と部品を選ぶだけで、置き場所・余白・主操作の位置は型が決める。
// 型の ID が画面定義に無い時は、画面の種類と部品から推す（inferTemplate）。
import { h, icon, pressable, jpDate } from '../ui/dom.js';
import { iconButton, button, statusPill, holdToConfirm, banner } from '../ui/kit.js';
import { renderItem, makeCtx } from './context.js';

export function inferTemplate(sd) {
  if (sd.template) return sd.template;
  if (sd.type === 'camera') return 'T03';
  if (sd.type === 'map') return 'T02';
  if (sd.type === 'settings') return 'T09';
  if (sd.type === 'sheet') return 'T07';
  const types = (sd.body || []).map((b) => b.type);
  if (types.includes('ui.timer') || (types.includes('ui.card') && sd.body.find((b) => b.type === 'ui.card')?.kind === 'numbers')) return 'T11';
  if (types[0] === 'ui.chart') return 'T05';
  if (types.includes('ui.device_card')) return 'T06';
  if (types.includes('ui.form')) return 'T07';
  return 'T01';
}

const TEMPLATES = { T01: listTemplate, T02: mapTemplate, T03: cameraTemplate, T04: cameraTemplate, T05: listTemplate, T06: listTemplate, T07: formTemplate, T08: stepsTemplate, T09: settingsTemplate, T10: listTemplate, T11: focusTemplate, T12: listTemplate };

/**
 * 画面を 1 つ組み立てる。返り値の el._live / el._data に毎フレームの更新と表の変更の受け手が入る。
 * @param o.title 題名（タブの名前など）
 * @param o.canBack 戻るを出すか
 * @param o.inTabs タブの中か（下にタブバーの余白）
 */
export function buildScreen(view, entry, o = {}) {
  const sd = view.rt.screenDef(entry.screen);
  const tpl = inferTemplate(sd);
  const live = [], data = [];
  const c = makeCtx(view, { scope: entry.scope || {}, screen: sd, tpl, onMedia: tpl === 'T03' || tpl === 'T04', live, data });
  const el = (TEMPLATES[tpl] || listTemplate)(view, sd, c, { ...o, entry });
  el.dataset.screen = entry.screen;
  el.dataset.template = tpl;
  el._live = live; el._data = data;
  el._tpl = tpl;
  return el;
}

// ---------- 共通: ナビゲーションバー ----------
function navbar(view, { title, canBack, right = [], onMedia = false, inline = false }) {
  const bar = h('div', { class: `navbar ${onMedia ? 'on-media' : ''} ${inline ? 'inline' : ''}` });
  const left = h('div', { class: 'nav-side' });
  if (canBack) left.append(iconButton('chevron.left', { a11y: '戻る', onTap: () => view.rt.back(), cls: onMedia ? 'clear' : '' }));
  bar.append(left, h('div', { class: 'nav-title', 'aria-hidden': inline ? null : 'true' }, title || ''), h('div', { class: 'nav-side' }, right));
  return bar;
}
function toolbarButtons(view, sd, c) {
  return (sd.toolbar || []).map((t) => {
    if (t.icon === 'plus' || t.label === '追加') return iconButton('plus', { a11y: t.label || '追加', onTap: () => c.act(t) });
    const b = h('button', { class: 'nav-btn text glass' }, t.label);
    pressable(b, () => c.act(t)); return b;
  });
}
function watchScroll(scroll, bar) { scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 40), { passive: true }); }

function screenTitle(view, sd, c, o) {
  if (sd.title) return String(c.val(sd.title) ?? '');
  return o.title || '';
}

// ---------- T01 一覧・T05・T06・T10・T12（大見出し＋中身）----------
function listTemplate(view, sd, c, o) {
  const title = screenTitle(view, sd, c, o);
  const el = h('div', { class: `screen grouped ${o.inTabs ? 'has-tabbar' : ''}` });
  const scroll = h('div', { class: 'scroll' });
  const isDetail = !!sd.detail;
  const bar = navbar(view, { title, canBack: o.canBack, right: toolbarButtons(view, sd, c), inline: isDetail });
  if (!isDetail) scroll.append(h('h1', { class: 'large-title' }, title, o.sub ? h('span', { class: 'sub' }, o.sub) : null));
  else scroll.append(h('div', { class: 'inline-top' }));
  // 主でないボタンが続く所は「操作の行」にまとめる（iOS の一覧の操作行）。主ボタンは下端へ
  const body = sd.body || [];
  let group = null;
  const bottom = [];
  for (const item of body) {
    if (item.type === 'ui.button' && item.role !== 'primary') {
      if (!group) { group = h('div', { class: 'inset', role: 'list' }); scroll.append(h('section', { class: 'section' }, group)); }
      const row = renderItem(c.child({ _asRow: true }), { ...item, _asRow: true });
      if (row) group.append(row);
      continue;
    }
    group = null;
    if (item.type === 'ui.button' || item.type === 'ui.button_row') { bottom.push(item); continue; }
    const e = renderItem(c, item); if (e) scroll.append(e);
  }
  el.append(scroll, bar);
  if (bottom.length) { el.classList.add('has-bottom'); el.append(bottomBar(c, bottom)); }
  watchScroll(scroll, bar);
  return el;
}

function bottomBar(c, items, { onMedia = false } = {}) {
  const bb = h('div', { class: `bottom-bar ${onMedia ? 'on-media' : ''}` });
  for (const it of items) { const e = renderItem(c, it); if (e) bb.append(e); }
  return bb;
}

// ---------- T11 結果・まとめ / 集中（休憩タイマー）----------
function focusTemplate(view, sd, c, o) {
  const el = h('div', { class: 'screen' });
  const scroll = h('div', { class: 'scroll' });
  const bar = navbar(view, { title: screenTitle(view, sd, c, o), canBack: false, right: [iconButton('xmark', { a11y: '閉じる', onTap: () => c.exec(closeAction(view)) })] });
  const bottom = [];
  for (const item of sd.body || []) {
    if (item.type === 'ui.button' || item.type === 'ui.button_row') { bottom.push(item); continue; }
    const e = renderItem(c, item); if (e) scroll.append(e);
  }
  el.append(scroll, bar);
  if (bottom.length) { el.classList.add('has-bottom'); el.append(bottomBar(c.child({ _focus: true }), bottom)); }
  watchScroll(scroll, bar);
  return el;
}
function closeAction(view) {
  // 進行中のレシピがあれば止める。無ければ戻る
  const sp = [...view.rt.nodes.values()].find((n) => n.cfg.type === 'recipe.set_progress');
  return sp ? `stop:${sp.id}` : 'back';
}

// ---------- T07 フォーム（シートの中身）----------
function formTemplate(view, sd, c, o) {
  const el = h('div', { class: 'form-body' });
  for (const item of sd.body || []) { const e = renderItem(c, item); if (e) el.append(e); }
  el._title = screenTitle(view, sd, c, o) || '入力';
  return el;
}

// ---------- T08 手順（オンボーディング・教える）----------
function stepsTemplate(view, sd, c, o) {
  const el = h('div', { class: 'screen' });
  const scroll = h('div', { class: 'scroll' });
  scroll.append(h('div', { class: 'detail-head' }, h('div', { class: 'dh-title' }, screenTitle(view, sd, c, o))));
  const bottom = [];
  for (const item of sd.body || []) {
    if (item.type === 'ui.button') { bottom.push(item); continue; }
    const e = renderItem(c, item); if (e) scroll.append(e);
  }
  el.append(scroll, navbar(view, { title: '', canBack: o.canBack }));
  if (bottom.length) { el.classList.add('has-bottom'); el.append(bottomBar(c.child({ _focus: true }), bottom)); }
  return el;
}

// ---------- T09 設定（土台が自動で作る）----------
const SETTING_LABELS = { show_angles: ['関節の角度を表示', 'ruler'], haptics: ['振動', 'iphone.radiowaves.left.and.right'], health_write: ['ヘルスケアに記録', 'heart'], notify: ['通知', 'bell'], sound: ['音', 'speaker.wave.2'] };
const PERM_LABELS = { camera: ['カメラ', 'camera'], microphone: ['マイク', 'mic'], speech: ['音声認識', 'waveform'], health_write: ['ヘルスケア', 'heart'], notifications: ['通知', 'bell'], location: ['位置情報', 'location'], photos: ['写真', 'photo'] };
function settingsTemplate(view, sd, c, o) {
  const rt = view.rt;
  const el = h('div', { class: `screen grouped ${o.inTabs ? 'has-tabbar' : ''}` });
  const scroll = h('div', { class: 'scroll' });
  const bar = navbar(view, { title: '設定', canBack: o.canBack });
  scroll.append(h('h1', { class: 'large-title' }, o.title || '設定'));
  const { toggle } = view.kit;
  const rows = Object.entries(rt.def.settings || {}).map(([k, v]) => {
    const [label, ic] = SETTING_LABELS[k] || [typeof v === 'object' && v.label ? v.label : k, 'slider.horizontal.3'];
    const isBool = typeof rt.settings[k] === 'boolean';
    return { title: label, lead: { icon: ic }, trailing: isBool ? toggle({ checked: rt.settings[k], label, onChange: (on) => { rt.settings[k] = on; rt.emitLocal('settings', rt.settings); } }) : null, value: isBool ? null : String(rt.settings[k] ?? '') };
  });
  if (rows.length) scroll.append(view.kit.list(rows, { header: 'このアプリ' }));
  const perms = (rt.def.meta?.permissions || []).map((p) => (typeof p === 'string' ? { kind: p } : p));
  if (perms.length) scroll.append(view.kit.list(perms.map((p) => ({ title: (PERM_LABELS[p.kind] || [p.kind])[0], lead: { icon: (PERM_LABELS[p.kind] || [0, 'lock'])[1] }, subtitle: p.reason || null, value: rt.perm[p.kind] ? '許可' : p.optional ? '未設定' : 'なし' })), { header: '使っている権限', footer: '権限は端末の設定からいつでも変えられます。' }));
  scroll.append(view.kit.list([
    { title: '記録を書き出す', lead: { icon: 'square.and.arrow.up' }, onTap: () => rt.exec('export:all') },
    { title: '最近削除した項目', lead: { icon: 'trash' }, onTap: () => { const crud = [...rt.nodes.values()].find((n) => n.cfg.type === 'recipe.crud_list'); if (crud) rt.navigate(`${crud.id}.trash`); } },
  ], { header: 'データ' }));
  scroll.append(h('p', { class: 'section-f', style: { marginTop: 'var(--space-6)' } }, `${rt.def.meta?.name || ''}　版 ${rt.def.meta?.version ?? 1}`));
  el.append(scroll, bar);
  watchScroll(scroll, bar);
  return el;
}

// ---------- T02 地図＋下シート ----------
function mapTemplate(view, sd, c, o) {
  const el = h('div', { class: 'screen' });
  const body = sd.body || [];
  const mapItem = body.find((b) => b.type === 'ui.map');
  if (mapItem) { const m = renderItem(c, { ...mapItem, _full: true }); if (m) el.append(m); }
  el.append(navbar(view, { title: '', canBack: o.canBack, onMedia: true }));
  const rest = body.filter((b) => b !== mapItem);
  if (rest.length) {
    const sheet = h('div', { class: 'map-sheet glass' }, h('div', { class: 'grabber' }, h('i')));
    for (const item of rest) { const e = renderItem(c, item); if (e) sheet.append(e); }
    el.append(sheet);
  }
  return el;
}

// ---------- T03 / T04 カメラ全画面（記録中のダッシュボードを重ねた形）----------
// 部品の置き場所は型が決める: カメラ映像＝全面、大きな数字＝右上、目盛り＝右端、一時の文字＝下の帯、
// 帯（banner）＝上、主ボタン＝下端。進行のレシピがあれば、状態の帯・一時停止・長押しで終了を土台が足す。
function cameraTemplate(view, sd, c, o) {
  const rt = view.rt;
  const el = h('div', { class: 'screen camera-screen', style: { background: '#000' } });
  const body = sd.body || [];
  const top = h('div', { class: 'cam-top' });
  const bottom = h('div', { class: 'cam-bottom' });
  const sp = [...rt.nodes.values()].find((n) => n.cfg.type === 'recipe.set_progress');
  const state = () => sp?.out.state;
  for (const item of body) {
    const t = item.type;
    if (t === 'ui.camera_view') { const e = renderItem(c, { ...item, _guide: !!sp }); if (e) el.append(e); continue; }
    if (t === 'ui.metric' && item.prominence === 'hero') { const e = renderItem(c, { ...item, _cam: true }); if (e) el.append(e); continue; }
    if (t === 'ui.gauge') { const e = renderItem(c, { ...item, _cam: true }); if (e) el.append(e); continue; }
    if (t === 'ui.text') { const e = renderItem(c, { ...item, _cam: true }); if (e) bottom.prepend(e); continue; }
    if (t === 'ui.banner') { const e = renderItem(c, { ...item, _cam: true }); if (e) top.append(e); continue; }
    if (t === 'ui.button' || t === 'ui.button_row') { const e = renderItem(c, { ...item, _cam: true }); if (e) bottom.append(e); continue; }
    if (t === 'ui.timer') { const e = renderItem(c, { ...item, _cam: true }); if (e) el.append(e); continue; }
    const e = renderItem(c, item); if (e) top.append(e);
  }
  if (sp) {
    // 状態の帯（左上）
    const pill = statusPill({ kind: 'paused', text: '', onMedia: true });
    const reason = banner({ text: '', tone: 'warning', onMedia: true });
    reason.style.margin = '0'; reason.style.display = 'none';
    top.append(reason);
    // 一時停止・再開・長押しで終了（下端）
    const ctl = h('div', { class: 'btn-row cam-ctl' });
    const pauseBtn = button({ label: '一時停止', iconName: 'pause.fill', variant: 'secondary', onTap: () => c.exec('emit:pause') });
    pauseBtn.classList.add('glass', 'clear', 'on-media-btn');
    const resumeBtn = button({ label: '再開', iconName: 'play.fill', variant: 'primary', onTap: () => c.exec('emit:resume') });
    const endBtn = holdToConfirm({ label: '長押しで終了', iconName: 'stop.fill', onConfirm: () => c.exec(`stop:${sp.id}`) });
    pauseBtn.classList.add('big'); resumeBtn.classList.add('big');
    ctl.append(pauseBtn, resumeBtn, endBtn);
    bottom.append(ctl);
    const shade = h('div', { class: 'cam-paused-shade', style: { opacity: '0' } });
    el.append(shade);
    const cd = h('div', { class: 'cam-countdown', 'aria-live': 'assertive' });
    el.append(cd);
    const close = iconButton('xmark', { a11y: 'やめる', onTap: () => c.exec(`stop:${sp.id}`), cls: 'clear' });
    top.prepend(h('div', { class: 'cam-top-row' }, close, pill));
    const guide = h('div', { class: 'cam-guide', role: 'status', style: { top: '46%', display: 'none' } });
    el.append(guide);
    let lastCd = null, lastKey = '';
    c.live(() => {
      const st = state();
      const out = sp.out;
      const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
      const elapsed = out.active_since != null ? rt.t - out.active_since : null;
      let kind = 'paused', text = '';
      if (st === 'ready') { kind = 'listening'; text = `${out.label || ''}　準備中`.trim(); }
      else if (st === 'countdown') { kind = 'listening'; text = `${out.label || ''}　まもなく開始`.trim(); }
      else if (st === 'active') { kind = 'recording'; text = `${out.label || '実施中'}${elapsed != null ? '　' + fmt(elapsed) : ''}`; }
      else if (st === 'paused') { kind = 'paused'; text = '一時停止中'; }
      const key = kind + text;
      if (key !== lastKey) { lastKey = key; pill.className = `pill ${kind} glass clear`; pill.querySelector('.txt').textContent = text; }
      const paused = st === 'paused';
      shade.style.opacity = paused ? '1' : '0';
      pauseBtn.style.display = st === 'active' ? '' : 'none';
      resumeBtn.style.display = paused ? '' : 'none';
      endBtn.style.display = st === 'active' || paused ? '' : 'none';
      close.style.display = st === 'ready' || st === 'countdown' ? '' : 'none';
      const inFrame = [...rt.nodes.values()].find((n) => n.cfg.type === 'proc.in_frame_check')?.out.in_frame;
      const gt = st === 'ready' ? (inFrame ? 'そのまま動かないでください' : '全身が入るように離れてください') : '';
      if (guide._t !== gt) { guide._t = gt; guide.textContent = gt; guide.style.display = gt ? '' : 'none'; }
      const reasonText = paused ? pauseText(out.pause_reason) : '';
      if (reason._t !== reasonText) { reason._t = reasonText; reason.style.display = reasonText ? '' : 'none'; reason.querySelector('.b-text').textContent = reasonText; }
      const n = st === 'countdown' ? out.countdown_left : null;
      if (n !== lastCd) { lastCd = n; cd.replaceChildren(); if (n) cd.append(h('span', { key: n }, String(n))); }
    });
  }
  el.append(top, bottom);
  return el;
}
function pauseText(r) {
  if (!r) return '';
  if (/frame|subject/.test(r)) return '体が枠から出ました。戻ると再開します';
  if (/quality/.test(r)) return '暗くて体が見えにくいです。明るい所へ';
  if (/voice/.test(r)) return '声で止めました。「スタート」で再開します';
  if (/guard/.test(r)) return '端末が動きました。置き直すと再開します';
  return '止めています。「再開」で続けます';
}

export { navbar, bottomBar, jpDate };

/** 型の差し替え（src/app/tpl/T0x.js から呼ぶ）。fn の引数は buildScreen 内で型関数に渡すものと同じ。 */
export function defineTemplate(id, fn) { TEMPLATES[id] = fn; }
