// 実行系（ランタイム）。アプリ定義を受け取り、nodes を `from` でつないだデータフローとして動かす。
// 式の評価・規則（rules）・動作（go/sheet/speak/...）・画面の遷移の状態・SQLite の表を持つ。
// DOM に依存しない。画面の描画は外（src/app/view.js）が 'nav' や 'effect' を聞いて行う。
// 時間は「模擬の時計」（ms）。ブラウザは requestAnimationFrame で、試験の実行器はループで advance() を呼ぶ。

import { interpolate, evaluate, resolveDeep, truthy } from './expr.js';
import { AppDB } from './db.js';
import { getBlock } from './registry.js';

export class Emitter {
  constructor() { this._h = new Map(); }
  on(evt, fn) { if (!this._h.has(evt)) this._h.set(evt, new Set()); this._h.get(evt).add(fn); return () => this._h.get(evt)?.delete(fn); }
  emitLocal(evt, ...a) { for (const fn of [...(this._h.get(evt) || [])]) fn(...a); for (const fn of [...(this._h.get('*') || [])]) fn(evt, ...a); }
}

const STEP_MS = 1000 / 30;

export class Runtime extends Emitter {
  /**
   * @param {object} o
   *   def: アプリ定義（読み込み済みの物）
   *   SQL: sql.js のモジュール
   *   platform: { loadPack(path) -> Promise<obj>, script: {run(name, code, input) -> out|Promise}, log? }
   *   replay: { streams: {topic: {samples}} } 入力部品が再生する録画（dodai-rec/1）
   *   perms: 権限の状態 {camera: true, microphone: false, ...}
   *   startedAt: 模擬の時計の 0 に当たる実時刻（ms）
   */
  constructor({ def, SQL, platform = {}, replay = null, perms = {}, startedAt = Date.now(), settings = {} }) {
    super();
    this.def = def;
    this.SQL = SQL;
    this.platform = platform;
    this.replay = replay;
    this.t = 0;                         // 模擬の経過時間（ms）
    this.startedAt = startedAt;
    this.nodes = new Map();             // id -> { id, cfg, block, inst, out, enabled }
    this.order = [];
    this.perm = { ...defaultPerms(def), ...perms };
    this.settings = { ...settingDefaults(def.settings), ...settings };
    this.current = {};                  // 表ごとの「今の行」（data.write の fk を埋める）
    this.timers = [];
    this.nav = { stack: [], sheet: null, tab: null };
    this.ui = {};                       // 画面部品の状態（ui.<id>.value など）
    this.net = { offline: false, since: null };   // 電波の状態（舞台のオフラインの帯）。式では net.offline・net.since。変わると 'net' の出来事
    this.log = [];                      // 出来事の記録（試験・解説パネル用）
    this.effects = [];                  // speak / sound / haptic / toast などの記録
    this.warnings = [];
    this.packs = {};
    this.virtualScreens = {};           // レシピが作る画面
    this.frozen = false;                // 修正モードでは操作を止める
    this.permGate = null;               // (node, method, rerun) => 止めたか。舞台の権限の窓口（src/app/permissions.js）が入れる
  }

  // ---------- 起動 ----------
  async init() {
    const def = this.def;
    // 共有パック
    for (const [name, path] of Object.entries(def.data?.packs || {})) {
      try { this.packs[name] = await this.platform.loadPack?.(path); }
      catch (e) { this.warn(`共有パック ${path} を読めません: ${e.message}`); this.packs[name] = {}; }
    }
    // 表（crud_list が使う表には deleted_at）
    const crud = new Set(Object.values(def.nodes || {}).filter((n) => n.type === 'recipe.crud_list').map((n) => n.table));
    this.db = new AppDB(this.SQL, def, { crudTables: crud, now: () => this.now() });
    this.db.onChange((c) => { this.current[c.table] = c.row; this.emitLocal('data', c); this.fire(`data.${c.table}.${c.op}`, c.row); });
    // 初期の行
    for (const [table, src] of Object.entries(def.data?.seed || {})) {
      let rows = src;
      if (typeof src === 'string' && src.startsWith('pack:')) rows = this.packs[src.slice(5)]?.tables?.[table] || [];
      if (Array.isArray(rows) && this.db.has(table)) { for (const r of rows) this.db.insert(table, r); }
    }
    // 部品
    for (const [id, cfg] of Object.entries(def.nodes || {})) this.#createNode(id, cfg);
    this.order = topoOrder(this.nodes);
    // 規則
    for (const rule of def.rules || []) this.#bindRule(rule);
    this.emitLocal('ready');
  }

  #createNode(id, cfg) {
    const block = getBlock(cfg.type, this.def.meta?.id);
    const node = { id, cfg, block, out: {}, enabled: true, inst: null };
    this.nodes.set(id, node);
    if (!block || !block.create) {
      this.warn(`未実装の部品 ${cfg.type}（${id}）は空の部品で代わりに動かします`);
      node.inst = {};
      return;
    }
    node.inst = block.create(this.#api(node)) || {};
    for (const [name, s] of Object.entries(node.inst.screens?.() || {})) this.virtualScreens[name] = s;
  }

  // 部品に渡す道具
  #api(node) {
    const rt = this;
    return {
      id: node.id,
      cfg: node.cfg,
      runtime: rt,
      get db() { return rt.db; },
      packs: rt.packs,
      out: node.out,
      /** 設定値（式を解決した値）。scope で row/item などを足せる */
      get(key, scope) { return rt.resolve(node.cfg[key], scope); },
      raw(key) { return node.cfg[key]; },
      /** from でつないだ入力の値。複数なら配列、名前つきならオブジェクト */
      input(which) {
        const f = node.cfg.from;
        if (f == null) return undefined;
        if (typeof f === 'string') return rt.ref(f);
        if (Array.isArray(f)) return which == null ? f.map((r) => rt.ref(r)) : rt.ref(f[which]);
        if (typeof f === 'object') { if (which != null) return rt.ref(f[which]); const o = {}; for (const [k, r] of Object.entries(f)) o[k] = rt.ref(r); return o; }
      },
      fromRefs() { const f = node.cfg.from; return f == null ? [] : typeof f === 'string' ? [f] : Array.isArray(f) ? f : Object.values(f); },
      /** from の出来事を聞く（例 from: counter.rep） */
      onFrom(fn) { for (const r of this.fromRefs()) rt.on(r, (p) => fn(p, r)); },
      set(port, v) { node.out[port] = v; },
      emit(evt, payload) { node.out[evt] = payload; rt.fire(`${node.id}.${evt}`, payload); },
      /** 出口に値を残さずに出来事だけ出す（状態は set で持つ部品用） */
      signal(evt, payload) { rt.fire(`${node.id}.${evt}`, payload); },
      on(evt, fn) { return rt.on(evt, fn); },
      /** start_on: [a.b, c.d] のような出来事の列を聞く */
      onAny(refs, fn) { const list = refs == null ? [] : Array.isArray(refs) ? refs : [refs]; for (const r of list) rt.on(r, (p) => fn(r, p)); },
      exec(actions, scope) { return rt.exec(actions, scope); },
      now: () => rt.t,
      wall: () => rt.now(),
      warn: (m) => rt.warnOnce(`${node.id}: ${m}`),
      effect: (e) => rt.effect(e),
      after(ms, fn) { rt.timers.push({ at: rt.t + ms, fn }); },
      replay: (topic) => rt.replay?.streams?.[topic] || null,
      enabled: () => node.enabled,
    };
  }

  #bindRule(rule) {
    const whens = Array.isArray(rule.when) ? rule.when : [rule.when];
    for (const w of whens) {
      if (w && typeof w === 'object') { (this.timeRules ??= []).push({ rule, w, last: null, next: null }); continue; }   // 時刻の規則（at・days・every）は模擬の時計で見る
      if (typeof w !== 'string') continue;
      this.on(w, (payload) => {
        if (this.frozen) return;
        const scope = { ev: payload };
        if (rule.if && !truthy(this.eval(rule.if, scope))) return;
        this.exec(rule.do, scope);
      });
    }
  }

  // ---------- 時計 ----------
  now() { return Math.round(this.startedAt + this.t); }

  /** 模擬の時計を ms 進める（30fps の刻みで部品を更新） */
  advance(ms) {
    let left = ms;
    while (left > 0) {
      const dt = Math.min(STEP_MS, left);
      this.t += dt;
      left -= dt;
      this.#step(dt);
    }
    this.emitLocal('tick', this.t);
  }

  #step(dt) {
    // 時限の処理
    if (this.timers.length) {
      const due = this.timers.filter((x) => x.at <= this.t);
      if (due.length) { this.timers = this.timers.filter((x) => x.at > this.t); for (const d of due) d.fn(); }
    }
    this.#replayInputs();
    if (this.timeRules) this.#timeRules();
    for (const node of this.order) {
      const en = node.cfg.enabled;
      node.enabled = en === undefined ? true : truthy(this.resolveSafe(en));
      if (node.enabled && node.inst.update) {
        try { node.inst.update(this.t, dt); }
        catch (e) { this.warn(`${node.id}: ${e?.message ?? e}`); if (globalThis.process?.env?.DODAI_DEBUG) console.error(e); node.inst.update = null; }
      }
    }
  }

  /** 時刻の規則: when: {at: "08:00", days: [mon…]} は模擬の時計がその分に入った時に 1 日 1 回、{every: 30min} はその間隔ごと */
  #timeRules() {
    const d = new Date(this.now());
    const day = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const dn = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d.getDay()];
    for (const tr of this.timeRules) {
      const { w, rule } = tr;
      let hit = false;
      if (w.at) {
        let at = String(w.at);
        if (at.includes('${')) { try { at = String(this.resolve(at)); } catch { continue; } }
        if (/^\d:/.test(at)) at = '0' + at;
        if (hm === at && tr.last !== day && (!w.days || w.days.includes(dn))) { tr.last = day; hit = true; }
      } else if (w.every) {
        const m = /^([0-9.]+)(ms|s|min|h|d)$/.exec(String(w.every));
        const ms = m ? Number(m[1]) * { ms: 1, s: 1000, min: 60000, h: 3600000, d: 86400000 }[m[2]] : 0;
        if (ms > 0) { if (tr.next == null) tr.next = this.t + ms; else if (this.t >= tr.next) { tr.next += ms; hit = true; } }
      }
      if (!hit || this.frozen) continue;
      const scope = { ev: { at: hm } };
      if (rule.if && !truthy(this.eval(rule.if, scope))) continue;
      this.fire('time.rule', { at: hm, id: rule.id });
      this.exec(rule.do, scope);
    }
  }

  /** 録画（dodai-rec/1）の指（touch）と声（speech）の流れを、カメラの時計（カメラの画面に入ってからの時間）で
   *  replay.touch・replay.speech の出来事として流す。試験の実行器には画面も声の入口も無いので、部品はこれを聞く。
   *  touch の 1 件は {t, act, value, ...}、speech の 1 件は {t, text}。カメラの画面が無いアプリでは開いてからの時間。 */
  #replayInputs() {
    const streams = this.replay?.streams;
    if (!streams) return;
    const clock = Math.max(0, this.t - (this.cameraT0 ?? 0));
    this._replayIdx ??= {};
    for (const topic of ['touch', 'speech']) {
      const ss = streams[topic]?.samples;
      if (!ss?.length) continue;
      let i = this._replayIdx[topic] ?? 0;
      while (i < ss.length && ss[i].t <= clock) this.fire(`replay.${topic}`, ss[i++]);
      this._replayIdx[topic] = i;
    }
  }

  // ---------- 値の参照 ----------
  /** 'counter.count' のような参照の値 */
  ref(path) {
    if (path == null) return undefined;
    const parts = String(path).split('.');
    return this.resolvePath(parts);
  }

  resolvePath(parts, scope) {
    let v = this.#root(parts[0], scope);
    for (let i = 1; i < parts.length; i++) {
      if (v == null) return undefined;
      const k = parts[i];
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') return undefined;
      if (typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, k)) v = v[k];
      else if (typeof v === 'string' && k === 'length') v = v.length;
      else v = undefined;
    }
    // 部品そのもの（smooth）を値として引いたときは既定の出口（smooth.person）を返す
    if (parts.length === 1) {
      const n = this.nodes.get(parts[0]);
      if (n && !(scope && parts[0] in scope)) { const p = n.block?.primary; if (p) return n.out[p]; }
    }
    return v;
  }

  #root(name, scope) {
    if (scope && Object.prototype.hasOwnProperty.call(scope, name)) return scope[name];
    const n = this.nodes.get(name);
    if (n) return n.out;
    switch (name) {
      case 'settings': return this.settings;
      case 'perm': return this.perm;
      case 'ui': return this.ui;
      case 'net': return this.net;
      case 'today': return startOfDay(this.now());
      case 'month_start': { const d = new Date(this.now()); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
      case 'year_start': { const d = new Date(this.now()); return new Date(d.getFullYear(), 0, 1).getTime(); }
      case 'week_start': { const d = new Date(startOfDay(this.now())); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }
      case 'now': return this.now();
      case 'app': return { t: this.t, name: this.def.meta?.name };
      default: return undefined;
    }
  }

  /** 電波の状態を変える（舞台・録画の net）。部品は rt.net を読むか rt.on('net') で知る */
  setNet(offline, since = null) {
    const was = this.net.offline;
    this.net = { offline: !!offline, since: offline ? since : null };
    if (was !== this.net.offline) this.emitLocal('net', this.net);
  }

  ctx(scope) {
    return { resolve: (n) => this.#root(n, scope), resolvePath: (p) => this.resolvePath(p, scope) };
  }
  eval(expr, scope) { return evaluate(expr, this.ctx(scope)); }
  /** 設定値（${} を含みうる）を解決 */
  resolve(v, scope) { return resolveDeep(v, this.ctx(scope)); }
  resolveSafe(v, scope) { try { return this.resolve(v, scope); } catch (e) { this.warnOnce(String(e.message)); return undefined; } }
  /** 画面部品の when（${} なしの式） */
  test(when, scope) {
    if (when == null) return true;
    try { return truthy(String(when).includes('${') ? interpolate(when, this.ctx(scope)) : this.eval(when, scope)); }
    catch (e) { this.warnOnce(e.message); return false; }
  }

  // ---------- 出来事 ----------
  fire(evt, payload) {
    this.log.push({ t: this.t, evt, payload: summarize(payload) });
    if (this.log.length > 5000) this.log.splice(0, 1000);
    this.emitLocal(evt, payload);
    this.emitLocal('event', { t: this.t, evt, payload });
  }

  effect(e) {
    const rec = { t: this.t, ...e };
    this.effects.push(rec);
    this.emitLocal('effect', rec);
    this.fire(`${e.type}.start`, rec);
  }

  warn(msg) { this.warnings.push(msg); this.emitLocal('warning', msg); }
  warnOnce(msg) { if (!this.warnings.includes(msg)) this.warn(msg); }

  // ---------- 動作 ----------
  /** 動作（文字列 'go:x' / {go: x, if: c} / その配列）を順に行う */
  exec(actions, scope = {}) {
    if (actions == null) return;
    if (Array.isArray(actions)) { for (const a of actions) this.exec(a, scope); return; }
    let verb, arg;
    if (typeof actions === 'string') {
      const i = actions.indexOf(':');
      verb = i < 0 ? actions : actions.slice(0, i);
      arg = i < 0 ? undefined : actions.slice(i + 1);
    } else if (typeof actions === 'object') {
      if (actions.if && !truthy(this.eval(actions.if, scope))) return;
      verb = Object.keys(actions).find((k) => k !== 'if');
      arg = actions[verb];
    }
    if (typeof arg === 'string') arg = this.resolveSafe(arg, scope);
    this.fire('action', { verb, arg });
    const fn = VERBS[verb];
    if (!fn) { this.warn(`知らない動作 ${verb}`); return; }
    return fn.call(this, arg, scope);
  }

  // ---------- 画面 ----------
  screenDef(id) {
    if (!id) return null;
    return this.def.screens?.[id] || this.virtualScreens[id] || (id === 'settings' ? autoSettingsScreen(this.def) : null);
  }

  navigate(screen, { scope = {}, mode } = {}) {
    const sd = this.screenDef(screen);
    if (!sd) { this.warn(`画面がありません: ${screen}`); return; }
    const entry = { screen, scope: plainScope(scope), key: `${screen}:${this.t}:${Math.random().toString(36).slice(2, 6)}` };
    // タブの中の画面ならタブを切り替える
    const root = this.nav.stack[0] && this.screenDef(this.nav.stack[0].screen);
    if (root?.type === 'tabs' && root.tabs.some((t) => t.screen === screen) && !mode) {
      this.nav.tab = screen; this.nav.stack = [this.nav.stack[0]]; this.nav.sheet = null;
    } else if (sd.type === 'sheet' || mode === 'sheet') {
      this.nav.sheet = entry;
    } else if (mode === 'root') {
      this.nav.stack = [entry]; this.nav.sheet = null;
      if (sd.type === 'tabs') this.nav.tab = sd.tabs[0].screen;
    } else {
      this.nav.sheet = null;
      // 同じ画面が積まれていれば、そこまで戻す（記録の流れで画面が増え続けないように）
      const idx = this.nav.stack.findIndex((e) => e.screen === screen);
      if (idx >= 0) { this.nav.stack = this.nav.stack.slice(0, idx); }
      this.nav.stack.push(entry);
    }
    // カメラの画面に入ったら録画（入力の再生）の時計を 0 から（同じ画面に戻った時は続き）
    if (sd.type === 'camera' && this.cameraScreen !== entry.key && mode !== 'sheet') { this.cameraT0 = this.t; }
    if (sd.type === 'camera') this.cameraScreen = entry.key;
    this.emitLocal('nav', this.nav);
    const top = this.nav.sheet || this.nav.stack.at(-1);
    if (sd.on_open) this.exec(sd.on_open, top.scope);
  }

  back() {
    if (this.nav.sheet) this.nav.sheet = null;
    else if (this.nav.stack.length > 1) this.nav.stack.pop();
    this.emitLocal('nav', this.nav);
  }

  start() {
    const entry = this.def.meta?.entry || Object.keys(this.def.screens || {})[0];
    this.navigate(entry, { mode: 'root' });
    this.fire('app.open', {});
  }

  /** 画面部品の操作（押した・値を変えた）。id があれば ui.<id>.tap を出す */
  uiEvent(item, kind = 'tap', scope = {}, value) {
    if (this.frozen) return;
    if (item.id) {
      if (value !== undefined) { this.ui[item.id] = { ...(this.ui[item.id] || {}), value }; }
      this.fire(`ui.${item.id}.${kind}`, { value });
    }
    if (kind === 'tap' && item.tap) this.exec(item.tap, scope);
  }

  /** 声（模擬）。入力部品 input.speech が聞く */
  hear(text) { this.fire('sim.speech', { text }); }

  dispose() { for (const n of this.nodes.values()) n.inst.dispose?.(); this._h.clear(); }
}

// ---- 動作の動詞（BLOCKS.md 4.3 の 26 個）----
const VERBS = {
  go(arg, scope) { this.navigate(String(arg), { scope }); },
  back() { this.back(); },
  sheet(arg, scope) { this.navigate(String(arg), { scope, mode: 'sheet' }); },
  close() { if (this.nav.sheet) { this.nav.sheet = null; this.emitLocal('nav', this.nav); } else this.back(); },
  run(arg, scope) { nodeAction(this, arg, 'run', scope); },
  start(arg, scope) { nodeAction(this, arg, 'start', scope); },
  stop(arg, scope) { nodeAction(this, arg, 'stop', scope); },
  call(arg, scope) { const [id, m] = String(arg).split('.'); nodeAction(this, id, m || 'run', scope); },
  toggle(arg) { const k = String(arg).replace(/^settings\./, ''); this.settings[k] = !this.settings[k]; this.emitLocal('settings', this.settings); },
  set(arg) {
    const m = /^([a-z_.]+)\s*=\s*(.*)$/.exec(String(arg));
    if (!m) return;
    const [path, val] = [m[1].replace(/^settings\./, ''), m[2]];
    let v; try { v = this.eval(val); } catch { v = val; }
    this.settings[path] = v; this.emitLocal('settings', this.settings);
  },
  emit(arg, scope) { this.fire(`ev.${arg}`, scope?.ev ?? {}); },
  write(arg, scope) { const t = String(arg); if (scope?.values && this.db.has(t)) { const id = scope.values.id; if (id) this.db.update(t, id, scope.values); else this.db.insert(t, scope.values); } },
  // 消して、トーストの「取り消す」で戻せるようにする（論理削除なら deleted_at を戻す・物理削除なら行を入れ直す）
  delete(arg, scope) {
    const t = String(arg); const row = scope?.row;
    if (!row?.id || !this.db.has(t)) return;
    const before = this.db.get(t, row.id);
    this.db.remove(t, row.id);
    const undo = () => { if (!before) return; if (this.db.get(t, row.id)) this.db.update(t, row.id, { deleted_at: null }); else this.db.insert(t, before); };
    this.effect({ type: 'toast', text: '削除しました', icon: 'trash', undo });
  },
  speak(arg) {
    const sp = [...this.nodes.values()].find((n) => n.cfg.type === 'output.speak');
    let text = String(arg ?? '');
    const phrases = sp ? this.packs[sp.cfg.phrases] || {} : {};
    const tmpl = phrases.phrases?.[text];
    if (tmpl) text = interpolate(tmpl, this.ctx({}));
    this.effect({ type: 'speak', text });
  },
  sound(arg) {
    const sn = [...this.nodes.values()].find((n) => n.cfg.type === 'output.sound');
    this.effect({ type: 'sound', name: String(arg ?? ''), clip: sn?.cfg.clips?.[arg] ?? arg });
  },
  haptic(arg) {
    const hn = [...this.nodes.values()].find((n) => n.cfg.type === 'output.haptic');
    if (hn && !hn.enabled) return;
    this.effect({ type: 'haptic', kind: arg || 'count' });
  },
  light(arg) { this.effect({ type: 'light', target: arg }); },
  // toast: 文字だけ、または {text, icon, undo}（undo は「取り消す」で行う動作。同じ scope で実行する）
  toast(arg, scope) {
    if (arg && typeof arg === 'object') {
      const text = this.resolveSafe(String(arg.text ?? ''), scope);
      const undo = arg.undo == null ? null : typeof arg.undo === 'function' ? arg.undo : () => this.exec(arg.undo, scope);
      this.effect({ type: 'toast', text, ...(arg.icon ? { icon: arg.icon } : {}), ...(undo ? { undo } : {}) });
    } else this.effect({ type: 'toast', text: String(arg) });
  },
  notify(arg) { this.effect({ type: 'notify', text: String(arg) }); },
  confirm(arg) { this.effect({ type: 'confirm', arg }); },
  enqueue(arg) { this.effect({ type: 'enqueue', arg }); },
  sync(arg) { this.effect({ type: 'sync', arg }); },
  open(arg) { this.effect({ type: 'open', arg }); },
  export(arg) { this.effect({ type: 'export', arg }); },
  share(arg) { this.effect({ type: 'share', arg }); },
  record(arg) { this.effect({ type: 'record', arg }); },
};

function nodeAction(rt, id, method, scope) {
  const n = rt.nodes.get(String(id));
  if (!n) { rt.warn(`部品がありません: ${id}`); return; }
  // 権限の窓口（画面のある舞台だけ。試験の実行器では null）。止めたら、許可された後に同じ操作をやり直す
  if (rt.permGate && rt.permGate(n, method, () => nodeAction(rt, id, method, scope))) return;
  const fn = n.inst.actions?.[method];
  if (!fn) { rt.effect({ type: method, target: id }); return; }
  return fn(scope || {});
}

function topoOrder(nodes) {
  const seen = new Set(), out = [];
  const deps = (n) => {
    const f = n.cfg.from;
    const refs = f == null ? [] : typeof f === 'string' ? [f] : Array.isArray(f) ? f : Object.values(f);
    return refs.map((r) => String(r).split('.')[0]).filter((id) => nodes.has(id));
  };
  const visit = (n, stack = new Set()) => {
    if (seen.has(n.id) || stack.has(n.id)) return;
    stack.add(n.id);
    for (const d of deps(n)) visit(nodes.get(d), stack);
    seen.add(n.id); out.push(n);
  };
  for (const n of nodes.values()) visit(n);
  return out;
}

function defaultPerms(def) {
  const p = {};
  for (const x of def.meta?.permissions || []) { const k = typeof x === 'string' ? x : x.kind; p[k] = true; }
  return p;
}

export function settingDefaults(settings = {}) {
  const o = {};
  for (const [k, v] of Object.entries(settings)) {
    if (typeof v === 'string') {
      const m = /^([a-z]+(?:\([^)]*\)|<[^>]*>)?)(?:=(.*))?$/.exec(v);
      const type = m?.[1], d = m?.[2];
      o[k] = d === undefined ? null : type === 'bool' ? d === 'true' : (type === 'int' || type === 'num') ? Number(d) : d;
    } else o[k] = v.default ?? null;
  }
  return o;
}

function autoSettingsScreen(def) {
  return { type: 'settings', title: '設定', body: [], auto: true };
}

function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
function plainScope(s) { const o = {}; for (const [k, v] of Object.entries(s || {})) o[k] = v; return o; }
function summarize(p) {
  if (p == null || typeof p !== 'object') return p;
  try { const s = JSON.stringify(p); return s.length > 300 ? s.slice(0, 300) + '…' : JSON.parse(s); } catch { return '[object]'; }
}
