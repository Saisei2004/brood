// 舞台: 端末を中央に置き、ランチャー・小アプリ・修正/録画モード・台本・解説パネルをまとめる。
// URL: ?app=<id>（直接開く） &scenario=<名前>（scenarios/<名前>.json を再生） &theme=dark &panel=0 &rec=<録画名> &speed=1
//      &perm=ask|granted|denied（権限の初めの状態） &offline=7:12（オフラインの帯）
//      &clock=<時刻>（アプリを開いた時の模擬の時刻。'19:30' か '2026-12-13T19:30'。台本の "clock" でも決められる。既定 2026-12-13 7:40）
import '../blocks/index.js';
import '../blocks/ui/index.js';
import { Runtime } from '../core/runtime.js';
import { parseDefinition, setSchema } from '../core/loader.js';
import { normalizeRec } from '../sim/recording.js';
import { loadSql, createBrowserPlatform } from '../platform/browser.js';
import { createPhone } from '../shell/phone.js';
import { createLauncher } from '../shell/launcher.js';
import { AppView } from '../app/view.js';
import '../app/tpl/index.js';
import { EditMode } from '../modes/edit-mode.js';
import { RecordMode } from '../modes/record-mode.js';
import { Director } from './director.js';
import { stripWake, wakeName } from '../host/assist.js';
import { MakeFlow } from '../shell/make-flow.js';
import { h } from '../ui/dom.js';
import { showToast, hideToast, openDialog } from '../ui/overlays.js';
import { presetPerms } from '../app/permissions.js';
import { lintDefinition } from '../core/lint.js';
import { Host } from '../host/host.js';
import { BundleView } from '../bundle/view.js';
import { openShareSheet } from '../bundle/share-sheet.js';
import { registerBlock } from '../core/registry.js';

/** 足した部品（brood-module/1）を読み込み、組み込みの部品と同じく登録する */
async function loadModules() {
  const list = await fetch('/modules/index.json').then((r) => (r.ok ? r.json() : { modules: [] })).catch(() => ({ modules: [] }));
  for (const m of list.modules || []) {
    try {
      const def = (await import(`/modules/${m.type}.js?v=${m.sha256 || m.deployed}`)).default;
      if (def?.format === 'brood-module/1' && def.type === m.type) registerBlock(def.type, def);
    } catch (e) { console.warn(`部品 ${m.type} を読めません`, e); }
  }
  return list.modules || [];
}

const q = new URLSearchParams(location.search);

class Stage {
  constructor() {
    this.theme = q.get('theme') === 'dark' ? 'dark' : 'light';
    this.speed = Number(q.get('speed') || 1);
    this.scriptSpeed = Number(q.get('script_speed') || 1);
    this.view = null; this.app = null;
    this.logLines = [];
    // 権限の初めの状態。ask＝初めて開いた時（説明→OS の確認）／granted＝台本の場面で使う入力は許可済み／denied＝全部オフ。
    // 手で開く時の既定は ask、台本と ?app= の既定は granted（台本の頭か {perm: …} で変えられる）
    this.permMode = q.get('perm') || (q.get('scenario') || q.get('app') || q.get('def') ? 'granted' : 'ask');
    this.permMemory = {};   // 一度決めた権限はアプリごとに覚える（閉じて開き直しても同じ）
    this.offline = q.get('offline') || null;
  }
  /** 権限の初めの状態を変える（開いているアプリにもすぐ反映） */
  setPermMode(mode) {
    this.permMode = mode; this.permMemory = {};
    if (this.view) { const rt = this.view.rt; for (const k of Object.keys(rt.perm)) delete rt.perm[k]; Object.assign(rt.perm, presetPerms(rt.def, mode)); this.permMemory[rt.def.meta.id] = rt.perm; this.view.perms.asked.clear(); this.view.perms.onboarded = false; this.view.rerender(); }
    this.renderPanel();
  }
  /** オフラインの帯（time: '7:12' など。false で消す） */
  setOffline(time) { this.offline = time || null; this.view?.setOffline(this.offline); this.renderPanel(); }

  async init() {
    document.body.classList.toggle('stage-dark', this.theme === 'dark');
    const showPanel = q.get('panel') !== '0';
    this.center = h('div', { class: 'stage-center' });
    this.panel = showPanel ? h('aside', { class: 'panel', 'aria-label': '解説' }) : null;
    this.captionEl = h('div', { class: 'caption-strip', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'who' }), h('span', { class: 'txt' }));
    document.body.append(h('div', { class: `stage-grid ${showPanel ? '' : 'no-panel'}` }, this.center, this.panel));
    this.center.append(this.captionEl);

    this.phone = createPhone({ theme: this.theme });
    this.scaler = h('div', { class: 'phone-scaler' }, this.phone.device);
    this.center.append(this.scaler);
    const fit = () => { const k = Math.min(1, (this.center.clientHeight - 90) / 900, (this.center.clientWidth - 40) / 428); this.scaler.style.transform = `scale(${k})`; };
    addEventListener('resize', fit); fit();

    this.editMode = new EditMode({ phone: this.phone, stage: this });
    this.recordMode = new RecordMode({ phone: this.phone, stage: this });
    this.director = new Director(this);
    this.makeFlow = new MakeFlow(this);

    const [schema, index, SQL, generated, bundleIndex] = await Promise.all([
      fetch('/spec/app-definition.schema.json').then((r) => r.json()),
      fetch('/apps/index.json').then((r) => r.json()),
      loadSql(),
      // 「作る」で作った小アプリ（apps/generated/index.json。PC の生成が書く）。?gen=replay の時は並べない（再生で同じ物を作るため）
      q.get('gen') === 'replay' ? { apps: [] } : fetch('/apps/generated/index.json').then((r) => (r.ok ? r.json() : { apps: [] })).catch(() => ({ apps: [] })),
      // コード小アプリ（brood-bundle/1。PC の Claude Code が作って配置した物と見本）。?bundles=0 で並べない（台本の再現用）
      q.get('bundles') === '0' ? { bundles: [] } : fetch('/bundles/index.json').then((r) => (r.ok ? r.json() : { bundles: [] })).catch(() => ({ bundles: [] })),
      // 足した部品（brood-module/1）を読み込んで登録する
      loadModules(),
    ]);
    // ?def=/gen/examples/water.yaml: その定義を 1 つだけ並べて開く（見本・生成物の確認用）
    if (q.get('def')) index.apps.push({ id: '_def', definition: q.get('def'), status: 'ready' });
    for (const g of generated.apps || []) if (!index.apps.some((a) => a.id === g.id)) index.apps.push({ ...g, generated: true });
    setSchema(schema);
    this.SQL = SQL;
    this.platform = createBrowserPlatform();
    this.apps = await Promise.all(index.apps.map(async (a) => {
      if (!a.definition) return { ...a };
      const text = await fetch(a.definition).then((r) => r.text());
      const res = parseDefinition(text);
      const m = res.def?.meta || {};
      return { ...a, text, def: res.def, valid: res.ok, errors: res.errors, name: a.name || m.name, icon: a.icon || m.icon, accent: a.accent || m.accent, about: a.about || m.description || aboutFrom(res.def) };
    }));
    for (const b of bundleIndex.bundles || []) {
      if (this.apps.some((a) => a.id === b.id)) continue;
      this.apps.push({ id: b.id, kind: 'bundle', status: 'ready', name: b.name, icon: b.icon || 'square.grid.2x2', accent: b.accent || 'gray', about: b.description || '', bundle: b, moment: !!b.moment });
    }
    this.allApps = [...this.apps];   // 隠した物も含む（「作る」の模擬が定義を借りる）
    // その場で使う物（moment）は、利用者が「アプリとして残す」と言うまでホームに並べない
    const kept = JSON.parse(localStorage.getItem('brood.kept') || '[]');
    this.apps = this.apps.filter((a) => !a.moment || kept.includes(a.id));
    this.launcher = createLauncher(this.phone.layers.launcher, this.phone.layers.overlay, {
      apps: this.apps,
      onOpen: (a, iconEl) => this.openApp(a, iconEl),
      onEdit: async (a) => { await this.openApp(a); this.setMode('edit'); },
      onRecord: async (a) => { await this.openApp(a); this.setMode('record'); },
      onDelete: (a) => { this.apps.splice(this.apps.indexOf(a), 1); this.launcher.redraw(); showToast(this.phone.layers.overlay, { text: `${a.name}を削除しました`, iconName: 'trash' }); },
      onMake: () => this.makeFlow.open(),
      onWarn: (m) => this.note(`並び: ${m}`, 'warn'),
      // 土台の通知・まとめて頼む・通知の設定（src/host/）
      onBell: () => this.host?.openInbox(),
      onAsk: () => this.host?.openCommand({ listen: true }),
      onNotify: (a) => this.host?.openSettings(a.id),
      onShare: (a) => openShareSheet(this.phone.layers.overlay, a),
      searchExtras: (qq) => this.host?.searchExtras(qq) || [],
    });
    this.renderPanel();
    this.loop();
    // ホームの横棒を押すとホームへ（実機の上に払う操作の代わり）
    this.phone.phone.querySelector('.home-indicator')?.addEventListener('click', () => this.goHome());
    this.phone.phone.addEventListener('disabled-reason', (e) => showToast(this.phone.layers.overlay, { text: e.detail, iconName: 'info.circle' }));

    if (q.get('def')) { const a = this.apps.find((x) => x.id === '_def'); if (a?.def) { a.id = a.def.meta.id; await this.openApp(a, null, { instant: true }); } }
    if (q.get('app')) { const a = this.apps.find((x) => x.id === q.get('app')); if (a) await this.openApp(a, null, { instant: true }); }
    if (q.get('scenario')) {
      const script = await fetch(`/scenarios/${q.get('scenario')}.json`).then((r) => r.json());
      // 台本の clock: 場面に合った時刻（URL の clock が優先）
      if (script.clock && !q.get('clock')) setClock(script.clock);
      if (script.perm && !q.get('perm')) this.permMode = script.perm;
      if (script.offline && !q.get('offline')) this.offline = script.offline;
      // rec: 録画名（"walk_evening"）か { アプリid: 録画名 }。URL の rec が優先
      if (script.rec && !q.get('rec')) this.scriptRec = script.rec;
      // hide: ランチャーに並べない小アプリ（「作る」で同じ物を作る場面など）。make: 「作る」の模擬でできる物 { app, name?, question? }
      if (script.hide) { for (const id of script.hide) { const i = this.apps.findIndex((a) => a.id === id); if (i >= 0) this.apps.splice(i, 1); } this.launcher.redraw(); }
      if (script.make) this.makeConfig = script.make;
      if (script.command) this.commandMode = script.command;
      // 初めて開いた場面: 見本の記録の表を空にして開く（"fresh": {"sound_id": ["song_matches"]}。設定の表は残す）
      if (script.fresh) this.scriptFresh = script.fresh;   // まとめて頼むの解釈: replay（録った物）| live | auto
      this.ensureHost();
      this.director.play(script.steps || script);
    }
    this.ensureHost();
    window.__stage = this;
    window.__ready = true;
  }

  // ---------- 小アプリを開く・閉じる ----------
  async openApp(a, iconEl = null, { instant = false } = {}) {
    if (a.kind === 'bundle') return this.openBundle(a, iconEl, { instant });
    if (!a.def) { this.launcher && showToast(this.phone.layers.overlay, { text: `${a.name}は並びの見本です（定義は未収録）`, iconName: 'info.circle' }); return; }
    this.closeApp(true);
    const def = JSON.parse(JSON.stringify(a.def));
    for (const t of this.scriptFresh?.[def.meta.id] || []) if (def.data?.seed) delete def.data.seed[t];
    let replay = null;
    const sr = typeof this.scriptRec === 'string' ? this.scriptRec : this.scriptRec?.[def.meta.id];
    const recName = q.get('rec') || sr || a.replay || firstRecording(def);
    if (!this.recIndex) this.recIndex = await fetch('/fixtures/rec/index.json').then((r) => r.json()).catch(() => ({}));
    if (recName && (recName.startsWith('/') || this.recIndex[def.meta.id]?.includes(recName))) {
      const url = recName.startsWith('/') ? recName : `/fixtures/rec/${def.meta.id}/${recName}.json`;
      replay = await fetch(url).then((r) => (r.ok ? r.json() : null)).then((d) => (d ? normalizeRec(d) : null)).catch(() => null);
    }
    const perms = this.permMemory[def.meta.id] || presetPerms(def, this.permMode);
    const rt = new Runtime({ def, SQL: this.SQL, platform: this.platform, replay, startedAt: this.host ? this.host.now() : demoClock(), perms });
    // 録画の再生でも台本でもない時は、AI の部品に本物の AI を使う（?ai=mock で模擬に戻す）
    rt.liveAi = !replay && !q.get('scenario') && q.get('ai') !== 'mock';
    this.permMemory[def.meta.id] = rt.perm;
    rt.on('warning', (m) => this.note(m, 'warn'));
    await rt.init();
    this.app = a;
    const win = h('div', { class: 'app-window', 'data-accent': def.meta?.accent || 'blue' });
    this.edgeBack(win);
    this.phone.phone.dataset.accent = def.meta?.accent || 'blue';
    if (iconEl && !instant) {
      const pr = this.phone.phone.getBoundingClientRect(), r = iconEl.getBoundingClientRect(), k = pr.width / 402;
      win.style.setProperty('--ox', `${(r.left + r.width / 2 - pr.left) / k}px`); win.style.setProperty('--oy', `${(r.top + r.height / 2 - pr.top) / k}px`);
      win.classList.add('opening');
    }
    this.phone.layers.app.append(win);
    this.win = win;
    // 土台の設定で表示を固定した小アプリ（まとめて頼むの「ダークに」）
    const theme = this.host?.appearance[def.meta.id] || this.theme;
    this.phone.setTheme(theme);
    this.view = new AppView({ rt, host: win, overlay: this.phone.layers.overlay, theme, offline: this.offline, onEffect: (e) => this.onEffect(e), onNav: () => this.renderPanel() });
    rt.start();
    this.renderPanel();
  }

  /** コード小アプリを開く（src/bundle/view.js）。定義の小アプリと同じ窓・同じ開き方 */
  async openBundle(a, iconEl = null, { instant = false, params = null } = {}) {
    this.closeApp(true);
    const win = h('div', { class: 'app-window bundle-window', 'data-accent': a.accent || 'gray' });
    this.edgeBack(win);
    this.phone.phone.dataset.accent = a.accent || 'gray';
    if (iconEl && !instant) {
      const pr = this.phone.phone.getBoundingClientRect(), r = iconEl.getBoundingClientRect(), k = pr.width / 402;
      win.style.setProperty('--ox', `${(r.left + r.width / 2 - pr.left) / k}px`); win.style.setProperty('--oy', `${(r.top + r.height / 2 - pr.top) / k}px`);
      win.classList.add('opening');
    }
    this.phone.layers.app.append(win);
    const theme = this.host?.appearance[a.id] || this.theme;
    this.phone.setTheme(theme);
    this.app = a; this.win = win;
    this.bundleView = new BundleView({ app: { id: a.id, name: a.name, version: a.bundle?.version, permissions: a.bundle?.permissions, services: a.bundle?.services }, host: win, overlay: this.phone.layers.overlay, SQL: this.SQL, theme, stage: this, params });
    this.renderPanel();
  }

  closeApp(instant = false) {
    if (this.editMode.active) this.editMode.exit();
    if (this.recordMode.active) this.recordMode.stop();
    if (this.bundleView) {
      const bv = this.bundleView, win = this.win, was = this.app;
      this.bundleView = null; this.win = null; this.app = null;
      // その場で使った物は、閉じた後に「アプリとして残しますか」と聞く（1 回だけ）
      if (was?.moment && !this.apps.includes(was)) setTimeout(() => this.offerKeep(was), instant ? 50 : 380);
      for (const el of [...this.phone.layers.overlay.children]) el.remove();
      const done = () => { bv.dispose(); win.remove(); };
      if (instant) done(); else { win.classList.add('closing'); setTimeout(done, 320); }
      this.phone.setTheme(this.theme);
      this.launcher.redraw();
      this.renderPanel();
      return;
    }
    if (!this.view) return;
    const view = this.view, win = this.win;
    this.app && (this.app.records = countRecords(view.rt));
    this.view = null; this.win = null;
    view.rt.dispose();
    for (const el of [...this.phone.layers.overlay.children]) el.remove();
    if (instant) { view.dispose(); win.remove(); }
    else { win.classList.add('closing'); setTimeout(() => { view.dispose(); win.remove(); }, 320); }
    this.phone.setOnMedia(false);
    this.phone.setTheme(this.theme);
    this.launcher.redraw();
    this.renderPanel();
  }
  /** 土台（通知・リマインダー・まとめて頼む）。台本の clock を決めた後に作る */
  ensureHost() {
    if (this.host) return this.host;
    this.host = new Host(this, { clock: demoClock });
    this.host.commandMode = q.get('cmd') || this.commandMode || 'auto';
    this.host.changed();
    return this.host;
  }
  goHome() { this.closeApp(false); }
  /** 呼び名が聞こえた: 呼び名の後ろの言葉で相棒の窓を開く。呼び名だけなら聞く状態で開く */
  wake(text) {
    const rest = stripWake(text);
    if (rest === text.trim() && !text.includes(wakeName())) { this.note(`呼び名（${wakeName()}）で始めてください`, 'warn'); return; }
    if (this.app) this.closeApp(true);
    this.host?.openCommand(rest ? { text: rest } : { listen: true });
  }
  toggleWake(SR) {
    if (this.wakeRec) { this.wakeRec.onend = null; this.wakeRec.stop(); this.wakeRec = null; this.renderPanel(); return; }
    const r = new SR(); r.lang = 'ja-JP'; r.continuous = true; r.interimResults = false;
    r.onresult = (e) => { const t = e.results[e.results.length - 1][0].transcript; if (t.includes(wakeName())) this.wake(t); };
    r.onend = () => { if (this.wakeRec === r) r.start(); };   // 前に出ている間は待ち続ける
    r.start(); this.wakeRec = r; this.renderPanel();
  }
  /** その場で使った物をホームに残すか聞く。残すとホームに並び、次からは相棒を通さず開ける */
  async offerKeep(a) {
    const asked = JSON.parse(localStorage.getItem('brood.keep-asked') || '[]');
    if (asked.includes(a.id)) return;
    localStorage.setItem('brood.keep-asked', JSON.stringify([...asked, a.id]));
    const ok = await new Promise((resolve) => openDialog(this.phone.layers.overlay, { title: `「${a.name}」をアプリとして残しますか？`, message: '残すとホームに並び、次からはすぐ開けます。いつでも長押しで消せます。', buttons: [{ label: '今はいい', role: 'cancel', onTap: () => resolve(false) }, { label: '残す', role: 'primary', onTap: () => resolve(true) }] }));
    if (!ok) return;
    const kept = JSON.parse(localStorage.getItem('brood.kept') || '[]');
    localStorage.setItem('brood.kept', JSON.stringify([...new Set([...kept, a.id])]));
    this.apps.push(a); this.launcher.redraw();
    showToast(this.phone.layers.overlay, { text: `「${a.name}」をホームに置きました`, iconName: 'checkmark.circle' });
  }
  /**
   * どの小アプリからでも Brood のホームへ戻る共通の手つき: 左の端から右へ引く（iOS の「戻る」と同じ）。
   * 端の細い帯は土台の層で、小アプリの枠より上にあるので、小アプリには消せない。実機の下からのスワイプは iOS のホームへ出る
   */
  edgeBack(win) {
    const strip = h('div', { class: 'edge-back', 'aria-hidden': 'true' });
    let x0 = null, dx = 0;
    strip.addEventListener('pointerdown', (e) => { x0 = e.clientX; dx = 0; strip.setPointerCapture(e.pointerId); win.style.transition = 'none'; });
    strip.addEventListener('pointermove', (e) => {
      if (x0 == null) return;
      const k = this.phone.phone.getBoundingClientRect().width / 402;
      dx = Math.max(0, (e.clientX - x0) / k);
      win.style.transform = `translateX(${dx}px)`;
      win.style.boxShadow = '-12px 0 30px rgba(0,0,0,.18)';
    });
    const end = () => {
      if (x0 == null) return; x0 = null;
      win.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
      if (dx > 110) { win.style.transform = 'translateX(402px)'; setTimeout(() => this.closeApp(true), 200); }
      else { win.style.transform = ''; win.style.boxShadow = ''; }
    };
    strip.addEventListener('pointerup', end); strip.addEventListener('pointercancel', end);
    win.append(strip);
  }

  onDefinitionChanged(def) { this.phone.phone.dataset.accent = def.meta?.accent; if (this.win) this.win.dataset.accent = def.meta?.accent; this.renderPanel(); }

  // ---------- 時計 ----------
  loop() {
    let last = performance.now(), panelT = 0;
    const tick = (now) => {
      const dt = Math.min(100, now - last); last = now;
      const v = this.view;
      if (v && !this.editMode.active && !this.ffBusy && !this.paused) v.rt.advance(dt * this.speed);
      if (v) {
        v.frame(now);
        this.phone.setTime(v.rt.now());
        const top = v.visibleScreenEl();
        // 状態バーの文字の色は画面の型が決める（el._onMedia: 真偽か関数。カメラ・編集中のエディタなど暗い地の上は白）
        const m = top?._onMedia;
        // 権限の説明・拒否の面が出ている間は、明るい地なので黒
        this.phone.setOnMedia(!!(typeof m === 'function' ? m() : m) && !v.rt.nav.sheet && !top?.querySelector(":scope > .perm-gate"));
      } else this.phone.setTime(this.host ? this.host.now() : demoClock() + performance.now());
      this.host?.tick(this.paused || this.ffBusy ? 0 : dt);
      this.recordMode.frame();
      if (now - panelT > 250) { panelT = now; this.updatePanelLive(); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** 模擬の時計だけ早送り。画面は 100ms ごとに描き直す（早送りの間も回数・字幕が見える） */
  async fastForward(ms) {
    const v = this.view; if (!v) return;
    this.ffBusy = true;
    if (ms >= 4000) hideToast();   // 早送りで模擬の時計が進んだら、出ていた知らせも時間切れ（土台-17）
    const chunk = 100;
    for (let done = 0; done < ms; done += chunk) {
      v.rt.advance(Math.min(chunk, ms - done));
      if ((done / chunk) % 4 === 0) { v.frame(performance.now()); await new Promise((r) => requestAnimationFrame(r)); }
    }
    v.frame(performance.now());
    this.ffBusy = false;
  }

  check(expr) {
    const v = this.view;
    const m = /^screen\s*==\s*'?([\w.]+)'?$/.exec(expr.trim());
    if (m) return v?.currentScreen() === m[1];
    if (expr.trim() === 'home') return !v;
    if (expr.trim().startsWith('host.')) return !!this.host?.check(expr);
    const mk = /^make\s*==\s*'?(\w+)'?$/.exec(expr.trim());
    if (mk) return this.makeFlow.state === mk[1];
    if (!v) return false;
    try { return v.rt.test(expr); } catch { return false; }
  }

  setMode(m) {
    if (m === 'edit') { if (this.recordMode.active) this.recordMode.stop(); this.editMode.enter(); }
    else if (m === 'record') { if (this.editMode.active) this.editMode.exit(); this.recordMode.enter(this.app); }
    else { if (this.editMode.active) this.editMode.exit(); if (this.recordMode.active) this.recordMode.finish(); }
    this.renderPanel();
  }

  setTheme(t) {
    this.theme = t; this.phone.setTheme(t); document.body.classList.toggle('stage-dark', t === 'dark');
    if (this.view) { this.view.theme = t; this.view.rerender(); }
  }

  // ---------- 効果・字幕 ----------
  onEffect(e) {
    if (e.type === 'speak') this.caption(e.text, 'アプリの声', Math.max(1200, 220 * [...String(e.text)].length));
    if (e.type === 'haptic') this.phone.haptic();
    if (e.type === 'notify' && this.app) this.host?.fromEffect(this.app.id, e);   // 小アプリの通知は土台の通知に集める
    const label = { speak: '声', sound: '音', haptic: '振動', toast: '表示', light: '明るさ', health: 'ヘルスケア', export: '書き出し' }[e.type] || e.type;
    const text = e.text ?? e.clip ?? e.kind ?? e.target ?? e.arg ?? '';
    this.log(e.type, `${label}　${text}`, e.t);
  }
  caption(text, who, ms = 2000) {
    this.captionEl.querySelector('.who').textContent = who;
    this.captionEl.querySelector('.txt').textContent = text;
    this.captionEl.classList.add('show');
    clearTimeout(this._capT); this._capT = setTimeout(() => this.captionEl.classList.remove('show'), ms);
  }
  note(text, kind = 'note') { this.log(kind === 'warn' ? 'warn' : 'note', text, this.view?.rt.t ?? 0); if (kind !== 'warn') this.lastNote = text; this.updatePanelLive(); }
  log(kind, text, t = 0) { this.logLines.push({ kind, text, t }); if (this.logLines.length > 200) this.logLines.shift(); this._logDirty = true; }

  // ---------- 解説パネル ----------
  renderPanel() {
    if (!this.panel) return;
    const a = this.app, v = this.view;
    const p = this.panel;
    p.replaceChildren();
    p.append(h('h1', {}, 'Brood シミュレーター'), h('h2', {}, v || this.bundleView ? a.name : 'ランチャー'),
      this.bundleView ? null : h('p', {}, v ? `${a.def.meta.id}・版 ${v.rt.def.meta.version}・型 ${v.visibleScreenEl()?._tpl || '—'}・画面 ${v.currentScreen() || ''}` : '小アプリを押すと開きます。長押しで「説明・直す・録画して試す・削除」。'));
    if (a && a.errors?.length) p.append(h('div', { class: 'errors' }, a.errors.slice(0, 5).map((e) => h('div', {}, `${e.path}: ${e.msg}`))));
    // 文言と作法の検査（§13・§4.14.3）。AI が書いた文言の直す候補
    if (v) { const lint = lintDefinition(v.rt.def); if (lint.length) p.append(h('details', { class: 'lint' }, h('summary', {}, `文言の検査 ${lint.length}件`), ...lint.slice(0, 12).map((r) => h('div', { class: r.level === 'error' ? 'k-warn' : '' }, r.text)))); }
    // コード小アプリを開いている時: 版と、外から届く物の模擬（AirDrop で受け取る）
    if (this.bundleView) {
      const bv = this.bundleView;
      p.append(h('p', {}, `コード小アプリ・${a.id}・版 ${a.bundle?.version ?? '—'}・橋の呼び出し ${bv.calls.length} 回`),
        h('div', { class: 'row' }, (() => { const b = h('button', {}, 'AirDrop で受け取る'); b.addEventListener('click', () => bv.incoming([{ name: 'メモ.txt', type: 'text/plain', text: '牛乳\n卵\n食パン' }])); return b; })()),
        // 声の代わり: 書いた言葉を「聞こえた言葉」として渡す（実機は音声認識）
        (() => {
          const inp = h('input', { type: 'text', placeholder: '声の代わり（例: いいよ）', 'aria-label': '声の代わり', style: { width: '100%' } });
          inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && inp.value.trim()) { bv.hear(inp.value); inp.value = ''; } });
          return h('div', { class: 'row hear-row' }, inp);
        })());
    }
    // ホームにいる時: 呼び名で話しかける（実機は「ねえ ブルード」。シミュレーターは書くか、ブラウザの音声認識）
    if (!this.bundleView && !v) {
      const inp = h('input', { type: 'text', placeholder: `声の代わり（例: ${wakeName()}、集合写真を撮りたい）`, 'aria-label': '相棒に話す', style: { width: '100%' } });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && inp.value.trim()) { this.wake(inp.value.trim()); inp.value = ''; } });
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      const lis = h('button', {}, this.wakeRec ? '呼び名を待つのをやめる' : `「${wakeName()}」を待つ（ブラウザの音声認識）`);
      lis.addEventListener('click', () => this.toggleWake(SR));
      p.append(h('div', { class: 'row hear-row' }, inp), SR ? h('div', { class: 'row' }, lis) : null);
    }
    this.noteEl = h('p', {}, this.lastNote || '');
    p.append(this.noteEl);
    if (v) {
      p.append(h('h3', {}, '状態'));
      this.kvEl = h('dl', { class: 'kv' }); p.append(this.kvEl);
      p.append(h('h3', {}, '操作'));
      const say = h('input', { type: 'text', placeholder: '話す（例 スタート）', 'aria-label': '話す言葉' });
      say.addEventListener('keydown', (e) => { if (e.key === 'Enter' && say.value) { this.director.say(say.value, {}); say.value = ''; } });
      const btn = (label, fn) => { const b = h('button', {}, label); b.addEventListener('click', fn); return b; };
      p.append(h('div', { class: 'row' }, say));
      p.append(h('div', { class: 'row', style: { marginTop: '8px' } },
        btn('5 秒早送り', () => this.fastForward(5000)), btn(this.editMode.active ? '修正を終える' : '修正モード', () => this.setMode(this.editMode.active ? 'none' : 'edit')),
        btn(this.recordMode.active ? '録画を終える' : '録画モード', () => this.setMode(this.recordMode.active ? 'none' : 'record')), btn('ホームへ', () => this.goHome())));
    }
    {
      // 初めの状態（権限・オフライン）を選ぶ。台本では {perm: "ask"|"granted"|"denied"} {offline: "7:12"|false}
      const btn = (label, on, fn) => { const b = h('button', { 'aria-pressed': String(on) }, label); b.addEventListener('click', fn); return b; };
      p.append(h('h3', {}, '初めの状態'));
      p.append(h('div', { class: 'row' },
        btn('権限: 初めて', this.permMode === 'ask', () => this.setPermMode('ask')), btn('許可済み', this.permMode === 'granted', () => this.setPermMode('granted')), btn('拒否済み', this.permMode === 'denied', () => this.setPermMode('denied')),
        btn(this.offline ? 'オンラインに戻す' : 'オフライン', !!this.offline, () => this.setOffline(this.offline ? null : '7:12'))));
    }
    p.append(h('div', { class: 'row', style: { marginTop: '8px' } },
      (() => { const b = h('button', {}, this.theme === 'dark' ? 'ライトにする' : 'ダークにする'); b.addEventListener('click', () => { this.setTheme(this.theme === 'dark' ? 'light' : 'dark'); this.renderPanel(); }); return b; })(),
      (() => { const b = h('button', {}, '台本を再生'); b.addEventListener('click', async () => { const s = await fetch('/scenarios/pose_fitness.json').then((r) => r.json()); this.closeApp(true); this.director.play(s.steps || s); }); return b; })()));
    p.append(h('h3', {}, '出来事（声・音・振動・表示）'));
    this.logEl = h('div', { class: 'log', 'aria-live': 'off' }); p.append(this.logEl);
    this._logDirty = true;
    this.updatePanelLive();
  }

  updatePanelLive() {
    if (!this.panel) return;
    if (this.noteEl && this.lastNote && this.noteEl.textContent !== this.lastNote) this.noteEl.textContent = this.lastNote;
    const v = this.view;
    if (v && this.kvEl) {
      const sp = [...v.rt.nodes.values()].find((n) => n.cfg.type === 'recipe.set_progress');
      const counter = [...v.rt.nodes.values()].find((n) => n.cfg.type === 'proc.rep_counter');
      const rows = [['模擬の時計', `${(v.rt.t / 1000).toFixed(1)} 秒`], ['画面', v.currentScreen() || '']];
      if (sp) rows.push(['セット', `${sp.out.state}${sp.out.label ? '・' + sp.out.label : ''}`]);
      if (counter) rows.push(['回数', `${counter.out.count ?? 0}（浅い ${counter.out.partial ?? 0}）`]);
      rows.push(['警告', String(v.rt.warnings.length)]);
      const html = rows.map(([k, val]) => `<dt>${k}</dt><dd>${escapeHtml(val)}</dd>`).join('');
      if (this.kvEl.innerHTML !== html) this.kvEl.innerHTML = html;
    }
    if (this.logEl && this._logDirty) {
      this._logDirty = false;
      this.logEl.replaceChildren(...this.logLines.slice(-60).map((l) => h('div', { class: `k-${l.kind}` }, h('span', { class: 't' }, (l.t / 1000).toFixed(1)), l.text)));
      this.logEl.scrollTop = 1e6;
    }
  }
}

function firstRecording(def) {
  const t = (def.tests || []).find((x) => x.recording);
  return t ? String(t.recording).split('/').pop() : null;
}
function aboutFrom(def) { return def?.meta?.description || ''; }
function countRecords(rt) { let n = 0; for (const t of Object.keys(rt.def.data?.tables || {})) if (!rt.def.data?.seed?.[t]) n += rt.db.count(t); return n; }
/** 模擬の時刻: 2026-12-13（土）の朝 7:40 */
// 模擬の時計。アプリを開いた時の時刻（既定は 2026-12-13 7:40）。?clock= か台本の clock で変えられる
let CLOCK = null;
/** '19:30'（既定の日付のその時刻）か '2026-12-13T19:30'（その日時）を受け取る */
export function setClock(v) {
  const s = String(v ?? '').trim();
  let m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m) { CLOCK = new Date(2026, 11, 13, Number(m[1]), Number(m[2]), 0).getTime(); return; }
  const t = Date.parse(s.length <= 16 && /T\d\d:\d\d$/.test(s) ? `${s}:00` : s);
  CLOCK = Number.isFinite(t) ? t : null;
}
if (q.get('clock')) setClock(q.get('clock'));
function demoClock() { return CLOCK ?? new Date(2026, 11, 13, 7, 40, 0).getTime(); }
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

const stage = new Stage();
stage.init().catch((e) => { console.error(e); document.body.append(h('pre', { style: { color: '#c00', padding: '20px' } }, String(e.stack || e))); });
