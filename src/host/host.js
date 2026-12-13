// 土台（ホスト）の状態: 通知・リマインダー・アプリごとの通知の設定・アーカイブ・表示の固定。
// 舞台（src/stage/main.js）が 1 つ作り、ランチャーのベル・小アプリの効果 notify・台本の {host: …} をここへ渡す。
//
// 通知の配達（§5.8・iOS の通知の設定に合わせる）:
//   - アプリの通知がオフ → 積まない（解説パネルに「通知の設定でオフ」とだけ出す）
//   - 時間帯（朝・昼・夜）を決めてある → 時間帯の外で来た物は次の時間帯の始めまで保留
//   - まとめて受け取る → 8:00・18:00 にまとめて届ける（それまで保留）
//   - 「あとで」→ 決めた時刻にもう一度、未読で届く
import { h, icon, pressable } from '../ui/dom.js';
import { showToast } from '../ui/overlays.js';
import { appIcon } from '../shell/launcher.js';
import { SEED, atOn } from './seed.js';
import { parseLink, followLink, describeLink } from './link.js';
import { closeAllScreens, refreshScreens, topScreen } from './screen.js';
import { openInbox } from './inbox.js';
import { openReminders, nextFire, REMIND_SEED } from './remind.js';
import { openCommand } from './command.js';
import { openNotifySettings } from './settings.js';

export const SLOTS = { 朝: [5, 11], 昼: [11, 15], 夜: [17, 24] };
export const SUMMARY_TIMES = ['8:00', '18:00'];
const DAY = 86400000;

// 土台の見た目（host.css）は土台の部品と一緒に読み込む（index.html を書き換えない）
if (typeof document !== 'undefined' && !document.querySelector('link[data-host-css]')) {
  document.head.append(h('link', { rel: 'stylesheet', href: '/src/styles/host.css', 'data-host-css': '1' }));
}

export class Host {
  constructor(stage, { clock }) {
    this.stage = stage;
    this.t = clock();            // 土台の時計（ms）。小アプリを開いている間はその時計に合わせる
    this.items = [];             // 通知 {id, app, kind, text, t, link, read, gone, snooze, held}
    this.prefs = {};             // アプリごとの通知の設定 {on, slots: null|['昼','夜'], summary}
    this.reminders = REMIND_SEED.map((r) => ({ ...r }));
    this.archived = [];          // アーカイブした小アプリ（並びから外し、戻せる）
    this.appearance = {};        // アプリごとの表示の固定 {id: 'dark'}
    this.listeners = new Set();
    this.order = 'app';          // 通知の並べ方: app（アプリごとにまとめる）| time（時刻順）
    this.seq = 0;
    this.pendingSeed = SEED.map((s) => ({ ...s, due: atOn(this.t, s.at) }));
    for (const r of this.reminders) r.next = nextFire(r, this.t - 60000);
    this.deliverDue(true);
  }

  // ---------- 時計 ----------
  now() { return this.t; }
  tick(dt) {
    const v = this.stage.view;
    if (v) this.t = Math.max(this.t, v.rt.now());
    else this.t += dt * (this.stage.speed || 1);
    if (this.t - (this._lastCheck || 0) >= 1000) { this._lastCheck = this.t; this.deliverDue(false); }
  }
  /** 台本・解説パネルから時計を進める（'21:00' か ms） */
  setTime(v) {
    const t = typeof v === 'number' ? this.t + v : atOn(this.t, v);
    if (t <= this.t) return;
    this.t = t;
    if (this.stage.view) this.stage.view.rt.advance?.(0);
    this.deliverDue(false);
  }

  /** 時刻が来た物を届ける: 模擬の通知・リマインダー・保留していた物・「あとで」 */
  deliverDue(initial) {
    const now = this.t;
    for (const s of [...this.pendingSeed]) {
      if (s.due > now) continue;
      this.pendingSeed.splice(this.pendingSeed.indexOf(s), 1);
      // 初めに積む物は、届いた時刻のまま（夜の場面で開くと昼の通知はもう既読）
      const read = initial && now - s.due > 3 * 3600000;
      this.push({ app: s.app, kind: s.kind || 'app', text: s.text, link: s.link, t: s.due, read, seed: s.id, record: s.record }, { quiet: initial });
    }
    for (const r of this.reminders) {
      if (!r.on || r.done || r.place || r.next == null || r.next > now) continue;
      this.push({ app: r.app || 'host', kind: 'remind', text: r.title, link: r.link || 'dodai://host/reminders', t: r.next, remind: r.id }, { quiet: initial });
      r.last = r.next;
      r.next = r.repeat === 'none' ? null : nextFire(r, r.next);
      if (r.repeat === 'none') r.done = true;
    }
    let changed = false;
    for (const n of this.items) {
      if (n.held != null && n.held <= now) { n.held = null; n.t = now; changed = true; if (!initial) this.banner(n); }
      if (n.snooze != null && n.snooze <= now) { n.snooze = null; n.read = false; n.t = now; changed = true; if (!initial) this.banner(n); }
    }
    if (changed) this.changed();
  }

  // ---------- 通知 ----------
  pref(app) { return this.prefs[app] || (this.prefs[app] = { on: true, slots: null, summary: false }); }

  /** 次に受け取れる時刻（今受け取れるなら null） */
  holdUntil(app, t) {
    const p = this.pref(app);
    if (p.summary) {
      const cands = SUMMARY_TIMES.flatMap((s) => [atOn(t, s), atOn(t + DAY, s)]).filter((x) => x > t).sort((a, b) => a - b);
      return cands[0];
    }
    if (p.slots?.length) {
      const hr = new Date(t).getHours() + new Date(t).getMinutes() / 60;
      if (p.slots.some((s) => hr >= SLOTS[s][0] && hr < SLOTS[s][1])) return null;
      const starts = p.slots.flatMap((s) => [atOn(t, `${SLOTS[s][0]}:00`), atOn(t + DAY, `${SLOTS[s][0]}:00`)]).filter((x) => x > t).sort((a, b) => a - b);
      return starts[0];
    }
    return null;
  }

  /** 通知を積む。小アプリの効果 notify・模擬の通知・リマインダーが通る */
  push(n, { quiet = false } = {}) {
    const app = n.app;
    if (app !== 'host' && app !== 'budget_wip' && n.kind !== 'remind' && !this.pref(app).on) {
      this.stage.note?.(`通知: ${this.appName(app)}の通知は設定でオフのため届けません（${n.text}）`);
      return null;
    }
    const item = { id: `n${++this.seq}`, kind: 'app', read: false, gone: false, snooze: null, held: null, ...n, t: n.t ?? this.t };
    if (n.kind !== 'remind' && app !== 'host') {
      const until = this.holdUntil(app, item.t);
      if (until) { item.held = until; this.stage.note?.(`通知: ${this.appName(app)}の「${n.text}」を${hmStr(until)}まで保留（時間帯の設定）`); }
    }
    this.items.push(item);
    this.stage.log?.('notify', `通知　${this.appName(app)}: ${n.text}`, this.stage.view?.rt.t ?? 0);
    if (!quiet && item.held == null) this.banner(item);
    this.changed();
    return item;
  }

  /** 小アプリの効果 notify を受ける（開いている小アプリが出した物） */
  fromEffect(appId, e) {
    // 前面の小アプリが自分で出す知らせ（トースト・帯）はそのまま。土台の通知にも積み、押せばその画面へ
    const link = e.link || `dodai://${appId}/${this.stage.view?.currentScreen() || ''}`;
    this.push({ app: appId, kind: 'app', text: e.text || '', link }, { quiet: true });
  }

  visible() { return this.items.filter((n) => !n.gone && n.snooze == null && n.held == null); }
  unread() { return this.visible().filter((n) => !n.read).length; }
  snoozed() { return this.items.filter((n) => !n.gone && n.snooze != null); }
  held() { return this.items.filter((n) => !n.gone && n.held != null); }
  markRead(ids, read = true) { for (const n of this.items) if (ids.includes(n.id)) n.read = read; this.changed(); }
  markAllRead() { for (const n of this.visible()) n.read = true; this.changed(); }
  dismiss(ids) {
    const was = this.items.filter((n) => ids.includes(n.id)).map((n) => [n, n.gone]);
    for (const [n] of was) n.gone = true;
    this.changed();
    return () => { for (const [n, g] of was) n.gone = g; this.changed(); };
  }
  snooze(ids, until) {
    for (const n of this.items) if (ids.includes(n.id)) { n.snooze = until; n.read = true; }
    this.changed();
  }

  /** 通知に出す文。定義で内容を隠す小アプリ（privacy.notification_content: generic。日記など）は、開くまで中身を出さない */
  textOf(n) {
    const a = this.findApp(n.app);
    return a?.def?.meta?.privacy?.notification_content === 'generic' && n.kind !== 'remind' ? '通知があります。内容は開くと見られます' : n.text;
  }
  appName(id) {
    if (id === 'host') return 'リマインダー';
    const a = this.findApp(id);
    return a?.name || id;
  }
  findApp(id) { return (this.stage.allApps || []).find((a) => a.id === id) || this.stage.apps?.find((a) => a.id === id); }
  /** 通知の左に出すアイコン（小アプリはそのアイコン、土台の物は墨色の記号） */
  iconFor(n, size = 38) {
    const a = this.findApp(n.app);
    if (a && n.app !== 'host') return appIcon(a, { size, building: a.status === 'building' });
    return appIcon({ accent: 'graphite', icon: n.kind === 'remind' ? 'clock' : 'square.grid.2x2' }, { size });
  }

  // ---------- 変化の知らせ ----------
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  changed() { for (const fn of this.listeners) fn(); this.stage.launcher?.setBadge?.(this.unread()); }

  // ---------- 上の帯（バナー）----------
  banner(n) {
    if (topScreen()?.kind === 'inbox') { refreshScreens(); return; }
    const host = this.stage.phone.layers.overlay;
    host.querySelector('.h-banner')?.remove();
    const label = n.kind === 'pc' ? `${this.appName(n.app)}・PCから` : n.kind === 'remind' ? (n.app === 'host' ? 'リマインダー' : `${this.appName(n.app)}・リマインダー`) : this.appName(n.app);
    const el = h('button', { class: 'h-banner', 'aria-label': `${label}、${this.textOf(n)}` },
      this.iconFor(n, 38),
      h('span', { class: 'hb-main' }, h('span', { class: 'hb-head' }, h('b', {}, label), h('span', { class: 'hb-time' }, '今')), h('span', { class: `hb-text ${this.textOf(n) !== n.text ? 'hidden' : ''}` }, this.textOf(n))));
    pressable(el, () => { el.remove(); this.openItem(n); });
    host.append(el);
    requestAnimationFrame(() => el.classList.add('show'));
    this.stage.phone.haptic?.();
    clearTimeout(this._bannerT);
    this._bannerT = setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, 5200);
  }

  // ---------- 深いリンクで開く ----------
  async openItem(n) {
    n.read = true; this.changed();
    await this.open(n.link, n);
  }

  /** n: 押した通知。n.record（{table, values}）があれば、その出来事を記録として開いた先に出す */
  async open(link, n = null) {
    const p = parseLink(link);
    if (!p) return;
    const st = this.stage;
    if (p.app === 'host') {
      if (p.path[0] === 'building') {
        closeAllScreens(); if (st.view) st.closeApp(true);
        const a = st.apps.find((x) => x.id === p.path[1]);
        if (a) st.launcher.openBuilding(a);
        return;
      }
      if (st.view) st.closeApp(true);
      if (p.path[0] === 'reminders') { closeAllScreens(); openReminders(this); }
      else if (p.path[0] === 'settings') { closeAllScreens(); openNotifySettings(this); }
      else this.openInbox();
      return;
    }
    if (this.archived.includes(p.app)) { showToast(st.phone.layers.overlay, { text: `${this.appName(p.app)}はアーカイブしています`, iconName: 'archive' }); return; }
    const a = st.apps.find((x) => x.id === p.app);
    if (!a?.def) return;
    closeAllScreens();
    // 同じ小アプリが開いていれば、そのまま中で進む（開き直さない）
    if (st.app?.id !== a.id || !st.view) {
      const tile = st.launcher.tileFor(a.id)?.querySelector('.app-icon');
      await st.openApp(a, st.view ? null : tile);
    }
    // 通知の出来事（CRITIQUE-r2 U-20）: 小アプリの記録に無ければ足し、その行を目立たせる
    const rec = n?.record;
    if (rec && st.view.rt.db.has(rec.table)) {
      const rt = st.view.rt;
      // 同じ出来事が既にあれば（同じ id）それを、無ければ足す
      let row = rec.values.id ? rt.db.get(rec.table, rec.values.id) : null;
      if (!row) row = rt.db.insert(rec.table, rec.values);
      if (row) rt.ui._link_row = { table: rec.table, id: row.id };
    }
    const ok = followLink(st.view.rt, p, (m) => st.note(m, 'warn'));
    st.note(`通知から開きました: ${describeLink(p, st.allApps)}（${link}）`);
    st.renderPanel();
    return ok;
  }

  /** ランチャーの検索欄に書いた時、格子の上に出す行: 「〇〇」を頼む ＋ アーカイブした小アプリ（押すと戻す） */
  searchExtras(q) {
    const st = this.stage;
    const out = [];
    const ask = h('button', { class: 'l-ask', 'aria-label': `「${q}」を頼む` }, h('span', { class: 'l-ask-ic' }, icon('text-quote')), h('span', { class: 'l-ask-t' }, h('b', {}, `「${q}」を頼む`), h('small', {}, '並んでいる小アプリにまとめて頼みます')), icon('chevron.right'));
    pressable(ask, () => { st.launcher.clearSearch(); this.openCommand({ text: q }); });
    out.push(ask);
    for (const id of this.archived) {
      const a = this.findApp(id);
      if (!a || !(a.name.includes(q) || (a.about || '').includes(q))) continue;
      const r = h('button', { class: 'l-ask l-arch', 'aria-label': `${a.name}、アーカイブ中、戻す` }, appIcon(a, { size: 30 }), h('span', { class: 'l-ask-t' }, h('b', {}, a.name), h('small', {}, 'アーカイブ中')), h('span', { class: 'l-arch-back' }, '戻す'));
      pressable(r, () => { this.archived = this.archived.filter((x) => x !== id); st.apps.splice(st.apps.length - (st.apps.at(-1)?.status === 'building' ? 1 : 0), 0, a); st.launcher.clearSearch(); showToast(st.phone.layers.overlay, { text: `${a.name}をランチャーに戻しました`, iconName: 'arrow.uturn.backward' }); });
      out.push(r);
    }
    return out;
  }

  openInbox() { closeAllScreens(); return openInbox(this); }
  openReminders() { return openReminders(this); }
  openSettings(app) { return openNotifySettings(this, app); }
  openCommand(o) { return openCommand(this, o); }

  // ---------- 声（台本の say）----------
  get listening() { return !!this.hearFn; }
  async hear(text, s) { const fn = this.hearFn; if (fn) await fn(text, s); }

  // ---------- 台本の {host: …} ----------
  async step(s) {
    if (typeof s === 'string') s = { open: s };
    if (s.clock) this.setTime(s.clock);
    if (s.advance) this.setTime(Number(s.advance));
    if (s.open === 'inbox') this.openInbox();
    if (s.open === 'reminders') openReminders(this);
    if (s.open === 'settings') openNotifySettings(this, s.app);
    if (s.open === 'command') this.openCommand({ listen: s.listen !== false });
    if (s.notify) this.push({ app: s.notify.app, kind: s.notify.kind || 'app', text: s.notify.text, link: s.notify.link });
    if (s.arrive) this.arrive(s.arrive);
    if (s.search != null) { const i = this.stage.phone.phone.querySelector('.l-search input'); if (i) { i.value = s.search; i.dispatchEvent(new Event('input')); } }   // 検索欄に書く（台本用）
    if (s.order) { this.order = s.order; this.changed(); refreshScreens(); }
  }
  /** 場所に着いた（模擬）: 場所のリマインダーを鳴らす */
  arrive(place) {
    for (const r of this.reminders) {
      if (!r.on || r.done || r.place !== place) continue;
      this.push({ app: r.app || 'host', kind: 'remind', text: r.title, link: r.link || 'dodai://host/reminders', remind: r.id });
      if (r.repeat === 'none') r.done = true;
    }
  }
  check(expr) {
    const e = expr.trim();
    if (e === 'host.plan') return !!this.planReady;
    if (e === 'host.listening') return this.listening;
    const m = /^host\.unread\s*(==|>=|<=|>|<)\s*(\d+)$/.exec(e);
    if (m) { const u = this.unread(), n = Number(m[2]); return { '==': u === n, '>=': u >= n, '<=': u <= n, '>': u > n, '<': u < n }[m[1]]; }
    return false;
  }

  // ---------- まとめて頼むの取り消し ----------
  snapshot() {
    const st = this.stage;
    return {
      apps: [...st.apps], archived: [...this.archived], prefs: JSON.parse(JSON.stringify(this.prefs)),
      reminders: JSON.parse(JSON.stringify(this.reminders)), appearance: { ...this.appearance },
      accents: Object.fromEntries((st.allApps || []).map((a) => [a.id, [a.accent, a.def?.meta?.accent, a.def?.meta?.version]])),
    };
  }
  restore(s) {
    const st = this.stage;
    st.apps.splice(0, st.apps.length, ...s.apps);
    this.archived = s.archived; this.prefs = s.prefs; this.reminders = s.reminders; this.appearance = s.appearance;
    for (const a of st.allApps || []) { const v = s.accents[a.id]; if (!v) continue; a.accent = v[0]; if (a.def?.meta) { a.def.meta.accent = v[1]; a.def.meta.version = v[2]; } }
    st.launcher.redraw(); this.changed(); refreshScreens();
  }
}

export function hmStr(ms) { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; }

/** 通知の時刻の書き方（iOS の通知センター: 今・N分前・時刻・昨日） */
export function whenStr(t, now) {
  const d = now - t;
  if (d < 60000) return '今';
  if (d < 3600000) return `${Math.floor(d / 60000)}分前`;
  const a = new Date(t), b = new Date(now);
  if (a.toDateString() === b.toDateString()) return hmStr(t);
  if (new Date(now - DAY).toDateString() === a.toDateString()) return '昨日';
  return `${a.getMonth() + 1}月${a.getDate()}日`;
}
