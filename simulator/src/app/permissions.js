// 権限の求め方（DESIGN-SYSTEM §5.1・§3.8 T08）と、拒否された時の画面。全アプリ共通（土台）。
//
//   使う瞬間に、説明の 1 枚（T08: 記号＋「〇〇を使います」＋理由＋「続ける」「今はしない」）
//   →「続ける」で OS の許可ダイアログ（模擬）→「許可」「許可しない」
//   →「今はしない」なら機能の場所に「〇〇を使うには」＋「続ける」（同じ説明は 1 回の起動で 1 回まで）
//   →「許可しない」なら機能の場所に「〇〇へのアクセスがオフです」＋「設定を開く」＋権限なしでできること
//
// いつ求めるか:
//   ・画面に入った時: カメラの画面（type: camera・ui.camera_view・ui.ar_view）、現在地を追う地図（ui.map の follow: user|heading）
//   ・アプリを開いた時: meta.permissions の ask: onboarding の物
//   ・部品を動かす時: run:/start: で権限の要る部品（マイク・位置・動き・ヘルスケア…）を動かす直前（実行系の rt.permGate）
//   ・設定の行・設定の切り替え（通知・ヘルスケア）を押した時
// rt.perm[kind] は true（許可）・false（オフ）・undefined（まだ決めていない）。試験の実行器（Node）は全部 true のまま。
import { h, icon, pressable } from '../ui/dom.js';
import { button, toggle } from '../ui/kit.js';
import { openSheet } from '../ui/overlays.js';

/** 権限の名前・記号・OS の問いの形 */
export const PERM_INFO = {
  camera: { name: 'カメラ', icon: 'camera', off: 'camera-off', os: 'カメラへのアクセスを求めています' },
  microphone: { name: 'マイク', icon: 'mic', off: 'mic-off', os: 'マイクへのアクセスを求めています' },
  speech: { name: '音声認識', icon: 'waveform', off: 'mic-off', os: '音声認識へのアクセスを求めています' },
  location_when_in_use: { name: '位置情報', icon: 'location', off: 'map-pin-off', os: '位置情報の使用を求めています', location: true },
  location: { name: '位置情報', icon: 'location', off: 'map-pin-off', os: '位置情報の使用を求めています', location: true },
  location_always: { name: '位置情報（常に）', icon: 'location', off: 'map-pin-off', os: 'アプリを使っていない時も位置情報を使うことを求めています' },
  motion: { name: 'モーションとフィットネス', short: '体の動き', icon: 'figure.walk', off: 'eye-off', os: 'モーションとフィットネスのアクティビティへのアクセスを求めています' },
  notifications: { name: '通知', icon: 'bell', off: 'bell-off', os: '通知を送信します。よろしいですか？', notify: true },
  health_write: { name: 'ヘルスケア', icon: 'heart', off: 'heart-off', os: 'ヘルスケアのデータの書き込みを求めています' },
  health_read: { name: 'ヘルスケア（読み取り）', icon: 'heart', off: 'heart-off', os: 'ヘルスケアのデータの読み取りを求めています' },
  photos_add: { name: '写真（追加のみ）', icon: 'photo', off: 'image-off', os: '写真の追加を求めています' },
  photos: { name: '写真', icon: 'photo', off: 'image-off', os: '写真へのアクセスを求めています' },
  bluetooth: { name: 'Bluetooth', icon: 'bluetooth', off: 'bluetooth-off', os: 'Bluetoothの使用を求めています' },
  local_network: { name: 'ローカルネットワーク', icon: 'wifi', off: 'wifi-off', os: 'ローカルネットワーク上のデバイスの検出と接続を求めています' },
  homekit: { name: 'ホーム', icon: 'house', off: 'house', os: 'ホームのデータへのアクセスを求めています' },
  contacts_add: { name: '連絡先（追加のみ）', icon: 'person', off: 'person', os: '連絡先の追加を求めています' },
  calendar: { name: 'カレンダー', icon: 'calendar', off: 'calendar', os: 'カレンダーへのアクセスを求めています' },
  nfc: { name: 'NFC', icon: 'wave.3.right', off: 'wave.3.right', os: 'NFCの使用を求めています' },
  device_auth: { name: '本人確認（Face ID）', icon: 'faceid', off: 'faceid', os: 'Face IDの使用を求めています' },
};
export function permName(kind) { return PERM_INFO[kind]?.name || kind; }

/** 舞台の「許可済み」の既定で許可しておく権限（台本の場面で使う入力）。通知・ヘルスケア・常に位置などは「未設定」のまま */
export const GATED = new Set(['camera', 'microphone', 'speech', 'location_when_in_use', 'location', 'motion', 'photos', 'photos_add', 'local_network', 'device_auth']);

/** 部品の型 → 要る権限（候補の順。アプリが宣言している最初の物を使う） */
const LOC = ['location_when_in_use', 'location', 'location_always'];
const NODE_PERMS = {
  'input.camera': ['camera'], 'input.image_classify': ['camera'], 'input.barcode': ['camera'], 'input.text': ['camera'], 'input.depth': ['camera'],
  'recipe.capture_ask': ['camera'], 'recipe.teach': ['camera'],
  'input.mic': ['microphone'], 'input.song_recognize': ['microphone'], 'input.sound_classify': ['microphone'], 'recipe.voice_note': ['microphone'],
  'input.speech': ['microphone'],
  'input.location': LOC, 'proc.gps_clean': LOC, 'recipe.session_recorder': LOC,
  'input.pedometer': ['motion'], 'input.activity': ['motion'], 'input.motion': ['motion'],
  'output.health_write': ['health_write'], 'input.health': ['health_read'],
  'output.notify': ['notifications'], 'input.ble': ['bluetooth'],
};

/** アプリが宣言している権限 Map<kind, {kind, reason, optional, ask}> */
export function declared(def) {
  const m = new Map();
  for (const p of def?.meta?.permissions || []) { const x = typeof p === 'string' ? { kind: p } : p; m.set(x.kind, x); }
  return m;
}
function pick(def, cands) { const d = declared(def); return cands.find((k) => d.has(k)) || null; }

/** 権限の初めの状態。mode: granted（台本の既定。場面で使う入力は許可済み・ほかは未設定）| ask（初めて開いた時。全部未設定）| denied（全部オフ） */
export function presetPerms(def, mode = 'granted') {
  const p = {};
  for (const [k, x] of declared(def)) {
    if (mode === 'denied') p[k] = false;
    else if (mode === 'ask') p[k] = undefined;
    else p[k] = GATED.has(k) || !x.optional ? true : undefined;
  }
  return p;
}

/** 設定の項目が、どの権限を要るか（通知・ヘルスケア・場所）。宣言していない物は null */
export function settingPermKind(def, key, spec) {
  const label = typeof spec === 'object' ? String(spec.label || '') : '';
  let cands = null;
  if (/notif|notify|remind/.test(key) || /通知|知らせ/.test(label)) cands = ['notifications'];
  else if (/^health_write$/.test(key)) cands = ['health_write'];
  else if (/^health_read$/.test(key)) cands = ['health_read'];
  return cands ? pick(def, cands) : null;
}

/** 画面に入った時に要る権限（カメラの画面・現在地を追う地図） */
export function screenKinds(rt, sid, sd) {
  if (!sd) return [];
  const out = new Set();
  const body = sd.body || [];
  if (sd.type === 'camera' || body.some((b) => b.type === 'ui.camera_view' || b.type === 'ui.ar_view')) { const k = pick(rt.def, ['camera']); if (k) out.add(k); }
  const map = body.find((b) => b.type === 'ui.map');
  if (map) { const f = String(rt.resolveSafe(map.follow) ?? ''); if (/user|heading/.test(f)) { const k = pick(rt.def, LOC); if (k) out.add(k); } }
  return [...out];
}
/** 部品を動かす時に要る権限 */
export function nodeKinds(rt, node) {
  const c = NODE_PERMS[node?.cfg?.type];
  if (!c) return [];
  const k = pick(rt.def, c);
  return k ? [k] : [];
}

// ------------------------------------------------------------ 画面とダイアログ

/**
 * アプリ 1 つ分の権限の窓口。AppView が持つ。
 *   update()       毎フレーム: 今の画面に要る権限が決まっていなければ、画面の上に説明・拒否の面を出す
 *   gateAction()   実行系の rt.permGate（run:/start: の直前）
 *   request(kind)  説明の 1 枚 → OS のダイアログ
 *   openSettings() 端末の「設定」（模擬）
 */
export class PermissionGate {
  constructor(view, { overlay }) {
    this.view = view; this.rt = view.rt; this.overlay = overlay;
    this.asked = new Set();           // 「今はしない」を選んだ権限（同じ説明はこの起動でもう出さない）
    this.waiting = new Map();         // kind → [許可された後にやる事]
    this.busy = null;                 // 説明か OS のダイアログを出している権限
    this.onboarded = false;
    this.rt.permGate = (node, method, rerun) => this.gateAction(node, method, rerun);
  }
  dispose() { if (this.rt.permGate) this.rt.permGate = null; }

  state(kind) { const v = this.rt.perm[kind]; return v === true ? 'granted' : v === false ? 'denied' : this.asked.has(kind) ? 'later' : 'ask'; }
  appName() { return this.rt.def.meta?.name || 'このアプリ'; }
  reason(kind) { const r = String(declared(this.rt.def).get(kind)?.reason || `${permName(kind)}を使うためです`).trim(); return /[。．！？]$/.test(r) ? r : `${r}。`; }
  optional(kind) { return !!declared(this.rt.def).get(kind)?.optional; }

  /** 今の画面に要る権限（開いた時は onboarding の物も） */
  needsFor(layer, sid) {
    const sd = this.rt.screenDef(sid);
    const ks = new Set(screenKinds(this.rt, sid, sd));
    if (layer === 0 && !this.onboarded) for (const [k, x] of declared(this.rt.def)) if (x.ask === 'onboarding' && this.rt.perm[k] === undefined && !this.asked.has(k)) ks.add(k);
    return [...ks];
  }

  /** 毎フレーム。画面の上の面（説明・「〇〇を使うには」・拒否）を出し入れする */
  update() {
    const v = this.view;
    const top = v.layers.at(-1);
    if (!top) return;
    const sid = top.isTabs ? v.rt.nav.tab : top.entry.screen;
    const el = v.visibleScreenEl();
    if (!el) return;
    const kinds = this.needsFor(v.layers.length - 1, sid);
    // 1 つずつ（説明の 1 枚に 1 つ）。まだ決めていない物を先に
    let kind = kinds.find((k) => this.state(k) === 'ask') || kinds.find((k) => this.state(k) !== 'granted' && !this.optional(k)) || null;
    const st = kind ? this.state(kind) : 'granted';
    if (kind && st !== 'ask' && this.optional(kind)) kind = null;   // 任意の権限が無くても画面は使える（アプリが代わりを出す）
    const key = kind ? `${sid}|${kind}|${st}` : '';
    if (el._gateKey === key) return;
    el._gateKey = key;
    el.querySelector(':scope > .perm-gate')?.remove();
    if (!kind) return;
    const nb = el.querySelector(':scope > .navbar');
    const hasBack = !!(nb && nb.offsetParent !== null && nb.querySelector('.icon-btn'));
    el.append(this.panel(kind, st, sid, { back: v.rt.nav.stack.length > 1 && !hasBack }));
  }

  /** 画面の上の面。st: ask（説明の 1 枚）| later（〇〇を使うには）| denied（〇〇へのアクセスがオフです） */
  panel(kind, st, sid, { back = false } = {}) {
    const info = PERM_INFO[kind] || { name: kind, icon: 'lock', off: 'lock' };
    const head = h('div', { class: 'pg-head' }, back ? pressable(h('button', { class: 'icon-btn glass', 'aria-label': '戻る' }, icon('chevron.left')), () => this.rt.back()) : null);
    const body = h('div', { class: 'pg-body' });
    const bottom = h('div', { class: 'pg-bottom' });
    const el = h('div', { class: `perm-gate pg-${st} theme-${this.view.theme}`, role: 'region', 'aria-label': `${info.name}の許可` }, head, body, bottom);
    if (st === 'ask') {
      body.append(icon(info.icon, { cls: 'pg-icon' }), h('h2', { class: 'pg-title' }, `${info.short || info.name}を使います`), h('p', { class: 'pg-text' }, this.reason(kind)),
        h('p', { class: 'pg-note' }, '次に出る確認で選んでください。あとから設定で変えられます。'));
      bottom.append(button({ label: '続ける', variant: 'primary', block: true, onTap: () => this.osDialog(kind) }),
        button({ label: '今はしない', variant: 'tertiary', block: true, onTap: () => this.later(kind) }));
    } else if (st === 'later') {
      body.append(icon(info.icon, { cls: 'pg-icon' }), h('h2', { class: 'pg-title' }, `${info.short || info.name}を使うには`), h('p', { class: 'pg-text' }, `${this.reason(kind)}「続ける」を押すと、許可の確認が出ます。`));
      bottom.append(button({ label: '続ける', variant: 'primary', block: true, onTap: () => this.osDialog(kind) }));
      const w = this.without(kind, sid); if (w) body.append(w);
    } else {
      body.append(icon(info.off, { cls: 'pg-icon off' }), h('h2', { class: 'pg-title' }, `${info.name}へのアクセスがオフです`), h('p', { class: 'pg-text' }, `${this.reason(kind)}設定でオンにすると使えます。`));
      bottom.append(button({ label: '設定を開く', variant: 'primary', block: true, onTap: () => this.openSettings(kind) }));
      const w = this.without(kind, sid); if (w) body.append(w);
    }
    return el;
  }

  /** 権限なしでできること: タブ・この画面から行ける画面のうち、その権限の要らない物 */
  without(kind, sid) {
    const rt = this.rt, v = this.view;
    const items = [];
    const seen = new Set([sid]);
    const root = rt.nav.stack[0] && rt.screenDef(rt.nav.stack[0].screen);
    const add = (target, label, how) => {
      if (!target || seen.has(target) || !label) return;
      const sd = rt.screenDef(target); if (!sd) return;
      if (screenKinds(rt, target, sd).includes(kind)) return;
      seen.add(target);
      items.push({ label, go: () => (how === 'sheet' ? rt.exec(`sheet:${target}`) : rt.navigate(target)) });
    };
    for (const t of root?.tabs || []) add(t.screen, t.label, 'go');
    const sd = rt.screenDef(sid);
    const scan = (x) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach(scan); return; }
      for (const a of [x.tap].flat()) { const m = /^(go|sheet):([\w.]+)$/.exec(String(a ?? '')); if (m && x.label) add(m[2], String(rt.resolveSafe(x.label) ?? ''), m[1]); }
      for (const val of Object.values(x)) if (val && typeof val === 'object') scan(val);
    };
    scan(sd?.body); scan(sd?.toolbar);
    // 見つからなければ、題の決まった画面（履歴・設定など。行の中身を要る詳細は除く）
    if (!items.length) for (const [id, x] of Object.entries(rt.def.screens || {})) if (typeof x.title === 'string' && !x.title.includes('${') && !JSON.stringify(x.body || []).includes('${row')) add(id, x.title, 'go');
    if (rt.nav.stack.length > 1) items.push({ label: '前の画面に戻る', go: () => rt.back() });
    if (!items.length) return null;
    const box = h('div', { class: 'pg-without' }, h('div', { class: 'pg-wh' }, `${PERM_INFO[kind]?.short || permName(kind)}なしでできること`));
    const list = h('div', { class: 'inset', role: 'list' });
    for (const it of items.slice(0, 4)) {
      const r = h('button', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, it.label)), h('span', { class: 'chev' }, icon('chevron.right')));
      pressable(r, it.go);
      list.append(r);
    }
    box.append(list);
    return box;
  }

  later(kind) { this.asked.add(kind); this.onboardDone(); this.flush(kind, false); }
  onboardDone() { const pend = [...declared(this.rt.def)].some(([k, x]) => x.ask === 'onboarding' && this.rt.perm[k] === undefined && !this.asked.has(k)); if (!pend) this.onboarded = true; }

  /** 許可・拒否が決まった: 待っていた操作を流す */
  flush(kind, ok) {
    const list = this.waiting.get(kind) || [];
    this.waiting.delete(kind);
    if (ok) for (const f of list) { try { f(); } catch (e) { this.rt.warnOnce(String(e.message)); } }
    this.view.rerenderIfNeeded?.();
  }

  set(kind, v) {
    this.rt.perm[kind] = v;
    this.rt.fire(`perm.${kind}.${v ? 'granted' : 'denied'}`, {});
    this.rt.emitLocal('perm', this.rt.perm);
  }

  /** OS の許可ダイアログ（模擬）。位置は「1度だけ許可」「アプリの使用中は許可」「許可しない」 */
  osDialog(kind, { after } = {}) {
    if (after) this.wait(kind, after);
    if (this.busy === `os:${kind}`) return;
    this.busy = `os:${kind}`;
    const info = PERM_INFO[kind] || { name: kind, os: `${kind}へのアクセスを求めています` };
    const answer = (ok) => { close(); this.busy = null; this.set(kind, ok); this.onboardDone(); this.flush(kind, ok); };
    const mk = (label, ok, cls = '') => pressable(h('button', { class: `osa-btn ${cls}` }, label), () => answer(ok));
    const btns = info.location
      ? h('div', { class: 'osa-btns stack' }, mk('1度だけ許可', true), mk('アプリの使用中は許可', true), mk('許可しない', false))
      : h('div', { class: 'osa-btns' }, mk('許可しない', false), mk('許可', true, 'strong'));
    const box = h('div', { class: 'os-alert', role: 'alertdialog', 'aria-label': 'システムの確認' },
      h('div', { class: 'osa-title' }, `「${this.appName()}」が${info.os}`), h('div', { class: 'osa-msg' }, this.reason(kind)), btns);
    const scrim = h('div', { class: 'os-scrim', 'data-os': 'true' }, box);
    this.overlay.append(scrim);
    requestAnimationFrame(() => scrim.classList.add('show'));
    function close() { scrim.classList.remove('show'); setTimeout(() => scrim.remove(), 200); }
  }

  wait(kind, fn) { if (!this.waiting.has(kind)) this.waiting.set(kind, []); this.waiting.get(kind).push(fn); }

  /** 説明の 1 枚をシートで出す（部品を動かす時・設定の行を押した時）。after は許可された後にやる事 */
  request(kind, { after } = {}) {
    const st = this.state(kind);
    if (st === 'granted') { after?.(); return; }
    if (st === 'denied') { this.deniedSheet(kind); return; }
    if (after) this.wait(kind, after);
    if (this.busy) return;
    // 画面の上に説明の面が出ている（か、次のフレームで出る）なら、それに任せる（同じ説明を 2 枚出さない）
    if (this.view.visibleScreenEl()?.querySelector(':scope > .perm-gate.pg-ask, :scope > .perm-gate.pg-later')) return;
    const top = this.view.layers.at(-1);
    if (top && st === 'ask' && this.needsFor(this.view.layers.length - 1, top.isTabs ? this.rt.nav.tab : top.entry.screen).includes(kind)) return;
    const info = PERM_INFO[kind] || { name: kind, icon: 'lock' };
    this.busy = `sheet:${kind}`;
    let decided = false;
    const content = h('div', { class: 'perm-sheet' }, icon(info.icon, { cls: 'pg-icon' }), h('h2', { class: 'pg-title' }, `${info.short || info.name}を${st === 'later' ? '使うには' : '使います'}`), h('p', { class: 'pg-text' }, this.reason(kind)));
    const go = button({ label: '続ける', variant: 'primary', block: true, onTap: () => { decided = true; sheet.close(); this.busy = null; this.osDialog(kind); } });
    const no = button({ label: '今はしない', variant: 'tertiary', block: true, onTap: () => sheet.close() });
    const sheet = openSheet(this.overlay, { title: '', content, footer: [go, no], closeButton: false, detents: ['mid'], detent: 'mid', onClose: () => { if (!decided) { this.busy = null; this.later(kind); } } });
    sheet.el.classList.add('perm-sheet-wrap');
  }

  /** 拒否済みの物を使おうとした: 「〇〇へのアクセスがオフです」＋「設定を開く」 */
  deniedSheet(kind) {
    if (this.busy) return;
    const info = PERM_INFO[kind] || { name: kind, off: 'lock' };
    this.busy = `denied:${kind}`;
    const content = h('div', { class: 'perm-sheet' }, icon(info.off, { cls: 'pg-icon off' }), h('h2', { class: 'pg-title' }, `${info.name}へのアクセスがオフです`), h('p', { class: 'pg-text' }, `${this.reason(kind)}設定でオンにすると使えます。`));
    const go = button({ label: '設定を開く', variant: 'primary', block: true, onTap: () => { sheet.close(); this.openSettings(kind); } });
    const sheet = openSheet(this.overlay, { title: '', content, footer: [go], detents: ['mid'], detent: 'mid', onClose: () => { this.busy = null; } });
    sheet.el.classList.add('perm-sheet-wrap');
  }

  /** 実行系の rt.permGate: 権限の要る部品を run:/start: で動かす直前。止めたら true */
  gateAction(node, method, rerun) {
    if (!/^(run|start)$/.test(method) || node.enabled === false) return false;
    const kind = nodeKinds(this.rt, node).find((k) => this.rt.perm[k] !== true);
    if (!kind) return false;
    // 書き出し（ヘルスケア・通知）は流れの途中で聞かない。許可が無ければ黙って書かない（設定の切り替えで聞く）
    if (String(node.cfg.type).startsWith('output.')) return true;
    const st = this.state(kind);
    if (st === 'denied') { this.deniedSheet(kind); return true; }
    this.request(kind, { after: rerun });
    return true;
  }

  /** 端末の「設定」アプリ（模擬）: このアプリの権限の切り替え。切り替えると、その場で画面に反映する */
  openSettings(focus = null) {
    const rows = h('div', { class: 'inset', role: 'list' });
    for (const [k] of declared(this.rt.def)) {
      const info = PERM_INFO[k] || { name: k, icon: 'lock' };
      const t = toggle({ checked: this.rt.perm[k] === true, label: info.name, onChange: (on) => { this.set(k, on); if (on) this.flush(k, true); } });
      rows.append(h('div', { class: `row ${focus === k ? 'focus' : ''}`, role: 'listitem' }, h('span', { class: 'lead sym os-sym' }, icon(info.icon)), h('span', { class: 'main' }, h('span', { class: 'title' }, info.name)), t));
    }
    const content = h('div', { class: 'os-settings' },
      h('div', { class: 'oss-app' }, h('div', { class: 'oss-name' }, this.appName()), h('div', { class: 'oss-sub' }, '端末の「設定」（模擬）')),
      h('section', { class: 'section' }, h('h2', { class: 'section-h' }, `${this.appName()}にアクセスを許可`), rows));
    openSheet(this.overlay, { title: '設定', titleCenter: true, content, detents: ['high'], detent: 'high', onClose: () => this.view.rerenderIfNeeded?.(true) }).el.classList.add('os-settings-wrap');
  }
}
