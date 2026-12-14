// 画面の型（DESIGN-SYSTEM §3）。AI は型と部品を選ぶだけで、置き場所・余白・主操作の位置は型が決める。
// 型の ID が画面定義に無い時は、画面の種類と部品から推す（inferTemplate）。
import { h, icon, pressable, jpDate } from '../ui/dom.js';
import { iconButton, button, statusPill, holdToConfirm, banner, shutterButton } from '../ui/kit.js';
import { renderItem, makeCtx } from './context.js';
import { inferLayout, defineLayoutRule } from './infer.js';
import { getBlock } from '../core/registry.js';
import { settingPermKind } from './permissions.js';

/** 画面の型の ID（変種は inferLayout で）。型の決まり方は src/app/infer.js */
export function inferTemplate(sd, rt = null, id = null) { return inferLayout(sd, rt, id).template; }
export { inferLayout, defineLayoutRule };

const TEMPLATES = { T01: listTemplate, T02: mapTemplate, T03: cameraTemplate, T04: dashTemplate, T05: listTemplate, T06: listTemplate, T07: formTemplate, T08: stepsTemplate, T09: settingsTemplate, T10: listTemplate, T11: focusTemplate, T12: listTemplate };

/**
 * 画面を 1 つ組み立てる。返り値の el._live / el._data に毎フレームの更新と表の変更の受け手が入る。
 * @param o.title 題名（タブの名前など）
 * @param o.canBack 戻るを出すか
 * @param o.inTabs タブの中か（下にタブバーの余白）
 */
export function buildScreen(view, entry, o = {}) {
  const sd = view.rt.screenDef(entry.screen);
  const { template: tpl, variant } = inferLayout(sd, view.rt, entry.screen);
  const live = [], data = [];
  const media = tpl === 'T03' || (tpl === 'T04' && hasCamera(sd));
  const c = makeCtx(view, { scope: entry.scope || {}, screen: sd, tpl, variant, onMedia: media, live, data });
  const el = templateFor(tpl, variant, view.rt.def.meta?.id)(view, sd, c, { ...o, entry, variant });
  el.dataset.screen = entry.screen;
  el.dataset.template = tpl;
  if (variant) el.dataset.variant = variant;
  el._live = live; el._data = data;
  el._tpl = tpl; el._variant = variant;
  // 状態バーの文字を白くするか（写真・カメラ・暗い地の上）。型が el._onMedia を決めていなければカメラの型だけ白
  if (el._onMedia == null) el._onMedia = media;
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
    const e = renderItem(c, item); if (e) { e.dataset.t = item.type; scroll.append(e); }
  }
  // 主役（大見出し・大きな時計）で始まらない時は、上の帯の下から並べる（状態バーに重ねない）
  const firstType = (sd.body || []).find((b) => b.type !== 'ui.button' && b.type !== 'ui.button_row')?.type;
  // 大見出しがある時は、見出し自身が上の帯の下の余白を持つので足さない（足すと題名の上が 2 倍空く）
  if (isDetail && ['ui.choice', 'ui.text', 'ui.metric', 'ui.list', 'ui.form', 'ui.gauge'].includes(firstType)) scroll.classList.add('pad-top');
  if (isDetail) padTopLive(c, scroll, firstType);
  el.append(scroll, bar);
  if (bottom.length) { el.classList.add('has-bottom'); el.append(bottomBar(c, bottom)); }
  watchScroll(scroll, bar);
  return el;
}

/** 主役（大きな時計）で始まる画面で、when で主役が隠れた時だけ上の余白を足す（一覧が上の帯に重なっていた）。
 *  それ以外の画面は、最初に決めた余白のまま変えない（大見出しのある詳細で上が 2 倍空くため） */
const PAD_TYPES = new Set(['ui.choice', 'ui.text', 'ui.metric', 'ui.list', 'ui.form', 'ui.gauge', 'ui.banner', 'ui.card', 'ui.chart', 'ui.photo_grid', 'ui.map']);
function padTopLive(c, scroll, firstType) {
  if (!c.live || firstType !== 'ui.timer') return;
  c.live(() => {
    const first = [...scroll.children].find((x) => x.offsetHeight > 0);
    if (!first) return;
    scroll.classList.toggle('pad-top', first.dataset.t !== 'ui.timer' && PAD_TYPES.has(first.dataset.t));
  });
}

function bottomBar(c, items, { onMedia = false } = {}) {
  const bb = h('div', { class: `bottom-bar ${onMedia ? 'on-media' : ''}` });
  for (const it of items) { const e = renderItem(c, it); if (e) bb.append(e); }
  measureBottom(bb);
  return bb;
}
/** 下端の操作の高さを測り、画面の --bottom-h に入れる（中身の下の余白がそれに合う。when で増減しても追う） */
export function measureBottom(bb) {
  if (typeof ResizeObserver === 'undefined') return;
  const ro = new ResizeObserver(() => { const scr = bb.closest('.screen'); if (scr && bb.offsetHeight) scr.style.setProperty('--bottom-h', `${bb.offsetHeight}px`); });
  ro.observe(bb);
}

// ---------- T11 結果・まとめ / 集中（休憩タイマー）----------
function focusTemplate(view, sd, c, o) {
  const el = h('div', { class: `screen ${o.inTabs ? 'has-tabbar' : ''}` });
  const scroll = h('div', { class: 'scroll' });
  // 閉じる手段は 1 つ（§4.14.3）: 下端にボタンがあればそれで閉じる。無ければ右上に文字の「完了」
  const hasBottom = (sd.body || []).some((b) => b.type === 'ui.button' || b.type === 'ui.button_row');
  const done = h('button', { class: 'nav-btn text glass' }, '完了');
  pressable(done, () => c.exec(closeAction(view)));
  // 題名は小見出しとして常に上の段に出す（大きな時計・輪が主役でも、何の画面か分かるように。CRITIQUE-r2 V-19）
  const bar = navbar(view, { title: screenTitle(view, sd, c, o), canBack: false, right: hasBottom ? [] : [done], inline: true });
  const bottom = [];
  for (const item of sd.body || []) {
    if (item.type === 'ui.button' || item.type === 'ui.button_row') { bottom.push(item); continue; }
    const e = renderItem(c, item); if (e) { e.dataset.t = item.type; scroll.append(e); }
  }
  // 主役（大見出し・大きな時計）で始まらない時は、上の帯の下から並べる（状態バーに重ねない）
  const firstType = (sd.body || []).find((b) => b.type !== 'ui.button' && b.type !== 'ui.button_row')?.type;
  if (['ui.choice', 'ui.text', 'ui.metric', 'ui.list', 'ui.form', 'ui.gauge'].includes(firstType)) scroll.classList.add('pad-top');
  padTopLive(c, scroll, firstType);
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
  const footer = [];
  const cc = c.child({});
  cc.footer = footer;   // ui.form が保存のボタンをここへ入れる（シートの下端に固定）
  for (const item of sd.body || []) {
    const e = renderItem(cc, item);
    if (!e) continue;
    if (item.type === 'ui.button' && item.role === 'primary') { e.classList.add('block'); footer.push(e); } else el.append(e);
  }
  el._title = screenTitle(view, sd, c, o) || '入力';
  el._footer = footer;
  // 入力して保存するシートは、閉じる手段を左上の「キャンセル」1 つに
  el._cancel = footer.length > 0;
  return el;
}

// ---------- T07 の変種「長文」（書く画面。§3.7 の P06）----------
// [上] 戻る＋題名（小さく）／[中身] 文章の部品（大見出しなし）／[下] 道具の帯（部品が c.t07.tools に入れる）か下端のボタン。
function longFormTemplate(view, sd, c, o) {
  const title = screenTitle(view, sd, c, o);
  const el = h('div', { class: `screen t07 t07--long ${o.inTabs ? 'has-tabbar' : ''}` });
  const scroll = h('div', { class: 'scroll' });
  const tools = h('div', { class: 't07-tools' });
  const bar = navbar(view, { title, canBack: o.canBack, right: toolbarButtons(view, sd, c), inline: true });
  const cc = c.child({});
  cc.t07 = { el, scroll, tools };
  const bottom = [];
  for (const item of sd.body || []) {
    if (item.type === 'ui.button' || item.type === 'ui.button_row') { bottom.push(item); continue; }
    const e = renderItem(cc, item); if (e) scroll.append(e);
  }
  el.append(scroll, bar);
  if (tools.childElementCount) { el.classList.add('has-bottom', 'has-tools'); el.append(tools); }
  else if (bottom.length) { el.classList.add('has-bottom'); el.append(bottomBar(c, bottom)); }
  watchScroll(scroll, bar);
  return el;
}

// ---------- T04 記録中ダッシュボード（カメラの無い形。§3.4）----------
// [上] 状態の帯・帯（banner）／[中身] 主数字（ui.metric の hero）・副数字・地図やグラフ／[下] 操作（ボタン）。
// 部品は c.t04 = {el, top, main, bottom} を受け取り、自分で帯や操作を置いてもよい（slot: 'media' の部品は画面いっぱい）。
// 本文に ui.camera_view があればカメラ映像と重ねた形（T03 と同じ描き方。P04）。
function dashTemplate(view, sd, c, o) {
  if (hasCamera(sd)) return cameraTemplate(view, sd, c, o);
  const el = h('div', { class: 'screen t04' });
  const top = h('div', { class: 't04-top' }), main = h('div', { class: 't04-main' }), bottom = h('div', { class: 't04-bottom btn-row' });
  const cc = c.child({});
  cc.t04 = { el, top, main, bottom };
  const app = view.rt.def.meta?.id;
  for (const item of sd.body || []) {
    const t = item.type;
    const e = renderItem(cc, t === 'ui.metric' && item.prominence === 'hero' ? { ...item, _t04: 'hero' } : item);
    if (!e) continue;
    if (getBlock(t, app)?.slot === 'media') el.append(e);
    else if (t === 'ui.banner') top.append(e);
    else if (t === 'ui.button' || t === 'ui.button_row') bottom.append(e);
    else main.append(e);
  }
  el.prepend(top); el.append(main, bottom);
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
// 「このアプリ」の行には記号を付けない（iOS の設定と同じ。記号は「使っている権限」の行だけ）。
// 名前は日本語に（定義の label が無い時の言い換え）。通知・ヘルスケアの切り替えは、権限が許可されるまでオフで出し、オンにする時に権限を求める。
const SETTING_LABELS = {
  show_angles: '関節の角度を表示', haptics: '振動', health_write: 'ヘルスケアに記録', notify: '通知', sound: '音',
  ar: 'カメラに重ねて表示（AR）', voice_guide: '声で案内', avoid_major: '大きな道を避ける', sport: '種目', autopause: '止まったら自動で一時停止',
  voice: '声で知らせる', autolap_m: '自動で区切る距離', mode: '開いた時の使い方', keep_history: '履歴を残す',
  goal_kcal: '1日の目標', target_kg: '目標の体重', cloud_check: '写真をネットで詳しく調べる',
};
const SETTING_VALUES = { run: 'ランニング', walk: 'ウォーキング', ride: 'サイクリング', look: '調べる', text: '文字', translate: '訳す' };
function settingValue(k, v, spec) {
  if (v == null) return '';
  if (SETTING_VALUES[v]) return SETTING_VALUES[v];
  if (k === 'autolap_m') return `${(Number(v) / 1000).toLocaleString('ja-JP')} km`;
  if (k === 'goal_kcal') return `${Number(v).toLocaleString('ja-JP')} kcal`;
  if (k === 'target_kg') return `${v} kg`;
  // 0〜1 の値（感度・しきい値）は数字で出さない（§5.14-2）。3 段階の言葉で
  if (typeof v === 'number' && v > 0 && v < 1) return v >= 0.8 ? '確かな時だけ' : v >= 0.6 ? 'ふつう' : '早めに知らせる';
  return String(v);
}
// 権限の日本語名と記号（スキーマの permission の kind をすべて）
const PERM_LABELS = {
  camera: ['カメラ', 'camera'], microphone: ['マイク', 'mic'], speech: ['音声認識', 'waveform'],
  location_when_in_use: ['位置情報（使用中のみ）', 'location'], location_always: ['位置情報（常に）', 'location'],
  motion: ['モーションとフィットネス', 'figure.walk'], health_read: ['ヘルスケア（読み取り）', 'heart'], health_write: ['ヘルスケア', 'heart'],
  photos_add: ['写真（追加のみ）', 'photo'], bluetooth: ['Bluetooth', 'bluetooth'], notifications: ['通知', 'bell'],
  local_network: ['ローカルネットワーク', 'wifi'], contacts_add: ['連絡先（追加のみ）', 'person'], homekit: ['ホーム', 'house'],
  calendar: ['カレンダー', 'calendar'], nfc: ['NFC', 'wave.3.right'], device_auth: ['本人確認（Face ID）', 'faceid'],
  location: ['位置情報', 'location'], photos: ['写真', 'photo'],   // 古い名前
};
function settingsTemplate(view, sd, c, o) {
  const rt = view.rt, gate = view.perms;
  const el = h('div', { class: `screen grouped ${o.inTabs ? 'has-tabbar' : ''}` });
  el._permDeps = true;   // 権限が変わったら描き直す
  const scroll = h('div', { class: 'scroll' });
  const bar = navbar(view, { title: '設定', canBack: o.canBack });
  scroll.append(h('h1', { class: 'large-title' }, o.title || '設定'));
  const { toggle } = view.kit;
  const set = (k, on) => { rt.settings[k] = on; rt.emitLocal('settings', rt.settings); };
  const rows = Object.entries(rt.def.settings || {}).map(([k, v]) => {
    const label = typeof v === 'object' && v.label ? v.label : SETTING_LABELS[k] || k;
    const isBool = typeof rt.settings[k] === 'boolean';
    if (!isBool) return { title: label, value: settingValue(k, rt.settings[k], v) };
    const kind = settingPermKind(rt.def, k, v);
    const allowed = !kind || rt.perm[kind] === true;
    const sub = kind && !allowed && rt.settings[k] ? (rt.perm[kind] === false ? `${(PERM_LABELS[kind] || [kind])[0]}がオフのため止まっています` : `オンにすると${(PERM_LABELS[kind] || [kind])[0]}の許可を求めます`) : null;
    const t = toggle({ checked: !!rt.settings[k] && allowed, label, onChange: (on) => {
      if (on && kind && !allowed && gate) { t.setAttribute('aria-checked', 'false'); gate.request(kind, { after: () => set(k, true) }); return; }
      set(k, on);
    } });
    return { title: label, subtitle: sub, trailing: t };
  });
  if (rows.length) scroll.append(view.kit.list(rows, { header: 'このアプリ' }));
  const perms = (rt.def.meta?.permissions || []).map((p) => (typeof p === 'string' ? { kind: p } : p));
  const permValue = (k) => (rt.perm[k] === true ? '許可' : rt.perm[k] === false ? 'オフ' : '未設定');
  if (perms.length) scroll.append(view.kit.list(perms.map((p) => ({
    title: (PERM_LABELS[p.kind] || [p.kind])[0], lead: { icon: (PERM_LABELS[p.kind] || [0, 'lock'])[1] }, subtitle: p.reason || null, value: permValue(p.kind),
    onTap: gate ? () => (rt.perm[p.kind] === undefined ? gate.request(p.kind) : gate.openSettings(p.kind)) : null,
  })), { header: '使っている権限', footer: '許可した物は、端末の設定からいつでもオフにできます。' }));
  const crud = [...rt.nodes.values()].find((n) => n.cfg.type === 'recipe.crud_list');
  scroll.append(view.kit.list([
    { title: '記録を書き出す', lead: { icon: 'square.and.arrow.up' }, onTap: () => rt.exec('export:all') },
    crud ? { title: '最近削除した項目', lead: { icon: 'trash' }, onTap: () => rt.navigate(`${crud.id}.trash`) } : null,
  ].filter(Boolean), { header: 'データ' }));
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
// 部品の置き場所は型が決める: カメラ映像（ui.camera_view・ui.ar_view・slot: 'media' の部品）＝全面、大きな数字＝右上、
// 目盛り＝右端、一時の文字＝下の帯、帯（banner）＝上、選択（ui.choice）＝下のモードの段、主ボタン＝下端。
// 下端のシャッターの段（§3.3: 左＝写真から・中央＝シャッター・右＝履歴）は、部品が c.t03.left / center / right に入れる。
// 進行のレシピがあれば、状態の帯・一時停止・長押しで終了を土台が足す。
function cameraTemplate(view, sd, c, o) {
  const rt = view.rt;
  // タブの中に置かれたら、下端の操作をタブバーの上へ上げる（CRITIQUE-r2 V-06: 主ボタンがタブバーの下に隠れた）
  const el = h('div', { class: `screen camera-screen ${o.inTabs ? 'has-tabbar' : ''}`, style: { background: '#000' } });
  el._onMedia = true;
  const body = sd.body || [];
  const top = h('div', { class: 'cam-top' });
  const bottom = h('div', { class: 'cam-bottom' });
  const modes = h('div', { class: 'cam-modes' });
  const left = h('div', { class: 'cam-cell left' }), center = h('div', { class: 'cam-cell center' }), right = h('div', { class: 'cam-cell right' });
  const shutterRow = h('div', { class: 'cam-shutter-row' }, left, center, right);
  const cc = c.child({});
  cc.t03 = { el, top, bottom, modes, left, center, right };
  const app = rt.def.meta?.id;
  const sp = [...rt.nodes.values()].find((n) => n.cfg.type === 'recipe.set_progress');
  const state = () => sp?.out.state;
  let autoGuide = false;
  // 小アプリ独自のカメラ・ボタン（食事記録など）があれば、そちらがシャッターを持つので土台は出さない
  const ownCam = ['ui.camera_view', 'ui.button'].some((t) => getBlock(t, app) !== getBlock(t));
  for (const item of body) {
    const t = item.type;
    if (t === 'ui.camera_view') { const e = renderItem(cc, { ...item, _guide: !!sp }); if (e) el.append(e); continue; }
    if (t === 'ui.ar_view' || getBlock(t, app)?.slot === 'media') { const e = renderItem(cc, item); if (e) el.append(e); continue; }
    if (t === 'ui.metric' && item.prominence === 'hero') { const e = renderItem(cc, { ...item, _cam: true }); if (e) el.append(e); continue; }
    if (t === 'ui.gauge') { const e = renderItem(cc, { ...item, _cam: true }); if (e) el.append(e); continue; }
    if (t === 'ui.text') { const e = renderItem(cc, { ...item, _cam: true }); if (e) bottom.prepend(e); continue; }
    if (t === 'ui.banner') { const e = renderItem(cc, { ...item, _cam: true }); if (e) top.append(e); continue; }
    if (t === 'ui.choice') { const e = renderItem(cc, { ...item, _cam: true }); if (e) modes.append(e); continue; }
    // 撮って読み取る画面（進行のレシピなし）の主ボタンは、下端中央のシャッターにする（動詞は「撮る」。CRITIQUE-r2 U-19）
    if (t === 'ui.button' && item.role === 'primary' && !sp && !center.firstChild && !ownCam && /^(run|call):/.test(String([item.tap].flat()[0] ?? ''))) {
      const sh = shutterButton({ onTap: () => cc.act(item) });
      sh.setAttribute('aria-label', String(cc.val(item.label) || '撮る'));
      if (item.when) cc.live(() => { const on = cc.test(item.when); sh.classList.toggle('busy', !on); sh.disabled = !on; });
      center.append(sh);
      autoGuide = true;
      continue;
    }
    if (t === 'ui.button' || t === 'ui.button_row') { const e = renderItem(cc, { ...item, _cam: true }); if (e) bottom.append(e); continue; }
    if (t === 'ui.timer') { const e = renderItem(cc, { ...item, _cam: true }); if (e) el.append(e); continue; }
    const e = renderItem(cc, item); if (e) top.append(e);
  }
  // 撮る物の枠と案内（定義に案内の文が無い時は土台が出す）。名刺・書類のような物を想定して横長の枠
  if (autoGuide) {
    const hint = sd.hint ? String(c.val(sd.hint)) : '撮りたい物を枠に入れてください';
    if (!body.some((b) => b.type === 'ui.text' && !b.when)) { const hn = h('div', { class: 'cam-hint' }, hint); bottom.prepend(hn); const busy = body.find((b) => b.type === 'ui.text' && b.when); if (busy) c.live(() => { hn.style.display = c.test(busy.when) ? 'none' : ''; }); }
    el.append(h('div', { class: 'cam-frame', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')));
  }
  // モードの段とシャッターの段は、中身がある時だけ置く（下の帯は暗幕つきの全幅になる）
  const hasShutter = !!(left.firstChild || center.firstChild || right.firstChild);
  if (modes.firstChild) bottom.append(modes);
  if (hasShutter) bottom.append(shutterRow);
  if (hasShutter || modes.firstChild) bottom.classList.add('wide');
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

/**
 * 型の実装を登録する（src/app/tpl/T0x.js や各アプリの画面部品から呼ぶ）。fn(view, sd, c, o) は画面の要素を返す。
 * o.variant: 変種の名前（inferLayout が決める。例 T02 の heading、T07 の long、T11 の result）だけに効く実装にする
 * o.app: その小アプリ（meta.id）だけに効く実装にする
 * 引く順: 型＋変種＋アプリ → 型＋変種 → 型＋アプリ → 型。
 * 要素の el._onMedia（真偽か、毎フレーム呼ぶ関数）で状態バーの文字を白くできる。
 */
export function defineTemplate(id, fn, { variant = null, app = null } = {}) {
  if (!variant && !app) { TEMPLATES[id] = fn; return; }
  VARIANTS.set(`${id}|${variant || ''}|${app || ''}`, fn);
}
const VARIANTS = new Map();
function templateFor(id, variant, app) {
  return (variant && app && VARIANTS.get(`${id}|${variant}|${app}`)) || (variant && VARIANTS.get(`${id}|${variant}|`))
    || (app && VARIANTS.get(`${id}||${app}`)) || TEMPLATES[id] || listTemplate;
}
function hasCamera(sd) { return (sd.body || []).some((b) => b.type === 'ui.camera_view' || b.type === 'ui.ar_view') || sd.type === 'camera'; }

defineTemplate('T07', longFormTemplate, { variant: 'long' });
