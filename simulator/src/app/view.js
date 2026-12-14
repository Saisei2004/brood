// 小アプリの画面を描く: 実行系（Runtime）の nav を見て画面を積み、シートを出し、効果（トースト等）を見せる。
import { openPhotoPicker } from '../ui/photo-picker.js';
import { h, icon } from '../ui/dom.js';
import * as kit from '../ui/kit.js';
import { openSheet, openDialog, showToast, hideToast, topRoom } from '../ui/overlays.js';
import { buildScreen } from './templates.js';
import { PermissionGate } from './permissions.js';

export class AppView {
  /**
   * @param o.rt 実行系
   * @param o.host 画面を入れる要素（.app-window）
   * @param o.overlay トースト・ダイアログの層（端末の上）
   * @param o.onEffect 効果（speak・haptic・sound…）を舞台へ知らせる
   */
  constructor({ rt, host, overlay, theme = 'light', onEffect = () => {}, onNav = () => {}, offline = null }) {
    this.rt = rt; this.host = host; this.overlay = overlay; this.theme = theme;
    this.kit = kit;
    this.layers = [];      // [{key, entry, el}]
    this.sheet = null;     // {key, handle, el}
    this.onEffect = onEffect;
    this.onNav = onNav;
    this.editMode = null;
    this.offs = [];
    this.offs.push(rt.on('nav', () => this.sync()));
    this.offs.push(rt.on('data', (ch) => this.#dataChanged(ch)));
    this.offs.push(rt.on('settings', () => this.rerender()));
    this.offs.push(rt.on('effect', (e) => this.#effect(e)));
    this.perms = new PermissionGate(this, { overlay });   // 権限の説明・OS の確認・拒否の画面（§5.1）
    this.offs.push(rt.on('perm', () => this.rerenderIfNeeded()));
    this.setOffline(offline);
  }

  dispose() { this.offs.forEach((f) => f()); this.perms.dispose(); this.strip?.remove(); this.host.replaceChildren(); this.sheet?.handle.close(); }

  /** オフラインの帯（§5.13「オフライン・〇〇時点の内容です」）。time が null なら消す */
  setOffline(time) {
    this.offline = time || null;
    this.rt?.setNet?.(!!time, time || null);
    this.strip?.remove(); this.strip = null;
    if (!time) return;
    this.strip = h('div', { class: 'offline-strip' }, kit.offlineStrip(time));
    this.overlay.append(this.strip);
    this._stripKey = '';
  }
  /** 帯の文を画面の型で出し分ける（CRITIQUE-r2 U-12）。聞く・撮る画面は「〇〇時点の内容」ではなく、照合を後に回すことを言う。
   *  short: ボタンの段に入らない時の短い文（大見出しに重ねない） */
  stripText(short) {
    const el = this.visibleScreenEl();
    const live = el?.matches?.('.t10, .t03, .t04, .camera-screen') || !!el?.querySelector?.(':scope > .t10, :scope > .camera-screen');
    if (live) return short ? 'オフライン・照合は後で' : 'オフライン・照合はつながってから行います';
    return short ? `オフライン・${this.offline}時点` : `オフライン・${this.offline}時点の内容です`;
  }
  /** 権限が変わった時: 権限で中身の変わる画面（設定など）だけ描き直す */
  rerenderIfNeeded(force = false) {
    const el = this.visibleScreenEl();
    if (force || el?._permDeps) this.rerender();
  }

  /** nav の状態に画面を合わせる。増えた画面は押し込み、減った画面は戻す動き */
  sync() {
    const nav = this.rt.nav;
    const want = nav.stack.map((e) => e.key);
    const have = this.layers.map((l) => l.key);
    const rootChanged = want[0] !== have[0];
    if (rootChanged) {
      for (const l of this.layers) l.el.remove();
      this.layers = [];
    }
    // 外れた画面
    while (this.layers.length && !want.includes(this.layers.at(-1).key)) {
      const l = this.layers.pop();
      const under = this.layers.at(-1);
      if (under) under.el.classList.remove('push-under');
      l.el.classList.add('pop-leave');
      setTimeout(() => l.el.remove(), 380);
    }
    // 根がタブなら、タブの中身を合わせる
    if (this.layers[0] && this.layers[0].isTabs && this.layers[0].tab !== nav.tab) this.#renderTabs(this.layers[0]);
    // 足された画面
    for (let i = this.layers.length; i < nav.stack.length; i++) {
      const entry = nav.stack[i];
      const layer = i === 0 ? this.#root(entry) : this.#pushed(entry, i);
      if (i > 0 && !rootChanged) {
        layer.el.classList.add('push-enter');
        this.layers.at(-1)?.el.classList.add('push-under');
      }
      this.layers.push(layer);
      this.host.append(layer.el);
    }
    this.#syncSheet();
    const cur = this.currentScreen();
    if (cur !== this._lastScreen) { if (this._lastScreen != null) hideToast(); this._lastScreen = cur; }   // 前の画面の知らせを残さない
    this.onNav(cur);
  }

  currentScreen() {
    const nav = this.rt.nav;
    if (nav.sheet) return nav.sheet.screen;
    const top = this.layers.at(-1);
    if (!top) return null;
    return top.isTabs ? nav.tab : top.entry.screen;
  }
  /** 今見えている画面の要素（台本・修正モードが使う） */
  visibleScreenEl() { const top = this.layers.at(-1); if (!top) return null; return top.isTabs ? top.inner : top.screenEl; }

  rerender() {
    for (const l of this.layers) {
      const fresh = l.isTabs ? null : this.#pushed(l.entry, this.layers.indexOf(l));
      if (l.isTabs) this.#renderTabs(l, true);
      else { l.el.replaceWith(fresh.el); l.el = fresh.el; l.screenEl = fresh.screenEl; }
    }
  }

  #root(entry) {
    const sd = this.rt.screenDef(entry.screen);
    if (sd.type === 'tabs') {
      const el = h('div', { class: 'tabs-root', style: { position: 'absolute', inset: '0' } });
      const layer = { key: entry.key, entry, el, isTabs: true, sd };
      this.#renderTabs(layer);
      return layer;
    }
    return this.#pushed(entry, 0);
  }

  #pushed(entry, depth) {
    const screenEl = buildScreen(this, entry, { canBack: depth > 0, title: this.#titleFor(entry.screen) });
    const el = h('div', { class: 'stack-layer', style: { position: 'absolute', inset: '0' } }, screenEl);
    return { key: entry.key, entry, el, screenEl };
  }

  #titleFor(screen) {
    const root = this.rt.nav.stack[0] && this.rt.screenDef(this.rt.nav.stack[0].screen);
    const tab = root?.tabs?.find((t) => t.screen === screen);
    if (tab) return tab.label;
    const base = screen.replace(/\.(list|detail|edit|trash)$/, '');
    const owner = root?.tabs?.find((t) => t.screen.startsWith(base + '.'));
    if (owner && /\.list$/.test(screen)) return owner.label;
    return TITLES[screen] || '';
  }

  #renderTabs(layer, force = false) {
    const nav = this.rt.nav, sd = layer.sd;
    const tab = nav.tab || sd.tabs[0].screen;
    if (!force && layer.tab === tab && layer.inner) return;
    layer.tab = tab;
    const tabDef = sd.tabs.find((t) => t.screen === tab);
    const first = sd.tabs[0].screen === tab;
    const inner = buildScreen(this, { screen: tab, scope: {}, key: `tab:${tab}` }, { inTabs: true, title: first ? (this.rt.def.meta?.name || tabDef.label) : tabDef.label, sub: first ? kit && dateLine(this.rt.now()) : null });
    inner.classList.add('fade-enter');
    const bar = h('nav', { class: 'tabbar glass', role: 'tablist' });
    const lens = h('i', { class: 'lens', 'aria-hidden': 'true' });
    bar.append(lens);
    sd.tabs.forEach((t, i) => {
      const b = h('button', { class: `tab ${t.screen === tab ? 'on' : ''}`, role: 'tab', 'aria-selected': String(t.screen === tab), dataset: { tab: t.screen } }, icon(t.icon), h('span', { class: 'tl' }, t.label));
      kit.list && b.addEventListener('click', () => { if (this.editMode?.active) return; this.rt.navigate(t.screen); });
      bar.append(b);
      if (t.screen === tab) { const w = (402 - 42 - 8) / sd.tabs.length; lens.style.left = `${4 + i * w}px`; lens.style.width = `${w}px`; }
    });
    layer.inner?.remove(); layer.bar?.remove();
    layer.inner = inner; layer.bar = bar; layer.screenEl = inner;
    layer.el.append(inner, bar);
  }

  #syncSheet() {
    const s = this.rt.nav.sheet;
    if (this.sheet && (!s || s.key !== this.sheet.key)) { const old = this.sheet; this.sheet = null; old.closing = true; old.handle.close(); }
    if (s && !this.sheet) {
      const content = buildScreen(this, s, { title: TITLES[s.screen] });
      const sd = this.rt.screenDef(s.screen);
      // 主ボタンはシートの下端に固定する（中身だけスクロール）。型が下端の操作を作っていれば、それも下端へ
      const footer = [...(content._footer || [])];
      const bb = content.querySelector(':scope > .bottom-bar');
      if (bb) { footer.push(...bb.children); bb.remove(); content.classList.remove('has-bottom'); }
      const handle = openSheet(this.overlay, {
        title: content._title || (sd.title ? String(this.rt.resolveSafe(sd.title, s.scope) ?? '') : '') || TITLES[s.screen] || '',
        titleCenter: true, footer, cancel: !!content._cancel,
        // 欄の多い入力（土台の ui.form で 4 欄以上）は高い段で開く（下の欄が隠れないように）
        content, detents: ['mid', 'high'], detent: content.querySelectorAll('.gen-form > .row').length > 3 ? 'high' : 'mid',
        onClose: () => { if (this.sheet?.handle === handle) { this.sheet = null; if (this.rt.nav.sheet) this.rt.exec('close'); } },
      });
      this.sheet = { key: s.key, handle, el: content };
    }
  }

  /** 毎フレーム: 見えている画面の live を回す */
  frame(now) {
    this.perms.update();
    // オフラインの帯: 上のボタンの間に収まらなければ、ボタンの段の下へ
    if (this.strip && (this._stripN = (this._stripN || 0) + 1) % 15 === 1) {
      const r = topRoom(this.host.closest('.phone'));
      // 画面が変わったら長い文から測り直す
      const el = this.visibleScreenEl();
      if (el !== this._stripEl) { this._stripEl = el; this._stripShort = false; }
      const txt = this.strip.querySelector('.txt');
      const want = this.stripText(this._stripShort);
      if (txt && txt.textContent !== want) txt.textContent = want;
      const w = this.strip.firstChild?.offsetWidth || 280;
      const fits = r.center >= w + 4 || (402 - r.right - 8 - 16 >= w && r.left < 16) || (402 - r.left - 8 - 16 >= w && r.right < 16);
      if (!fits && !this._stripShort) { this._stripShort = true; txt && (txt.textContent = this.stripText(true)); this._stripN = 0; return; }
      // 真ん中に収まらなければ、空いている側に寄せる。それでも入らなければボタンの段の下へ
      const st = this.strip.style;
      if (r.center >= w + 4) { st.left = ''; st.transform = ''; this.strip.classList.remove('low'); }
      else if (402 - r.right - 8 - 16 >= w && r.left < 16) { st.left = '16px'; st.transform = 'none'; this.strip.classList.remove('low'); }
      else if (402 - r.left - 8 - 16 >= w && r.right < 16) { st.left = `${402 - 16 - w}px`; st.transform = 'none'; this.strip.classList.remove('low'); }
      else { st.left = ''; st.transform = ''; this.strip.classList.add('low'); }
    }
    const run = (el) => { if (el?._live) for (const f of el._live) { try { f(now); } catch (e) { this.rt.warnOnce(String(e.message)); } } };
    for (const l of this.layers) run(l.screenEl);
    run(this.sheet?.el);
  }

  #dataChanged(ch) {
    clearTimeout(this._dt);
    this._dt = setTimeout(() => {
      const run = (el) => { if (el?._data) for (const f of el._data) { try { f(ch); } catch (e) { this.rt.warnOnce(String(e.message)); } } };
      for (const l of this.layers) run(l.screenEl);
      run(this.sheet?.el);
    }, 30);
  }

  #effect(e) {
    // トースト: e.undo（関数）があれば「取り消す」で実際に戻す。記号は e.icon（無ければ完了の印）
    if (e.type === 'notify') showToast(this.overlay, { text: `${this.rt.def.meta?.name ?? ''}　${e.text ?? ''}`.trim(), iconName: 'bell' });
    if (e.type === 'toast') showToast(this.overlay, { text: e.text, iconName: e.icon || 'checkmark.circle', action: typeof e.undo === 'function' ? { label: '取り消す', onTap: () => e.undo() } : null });
    if (e.type === 'confirm') openDialog(this.overlay, { title: String(e.arg ?? '実行しますか？'), buttons: [{ label: 'キャンセル', role: 'cancel' }, { label: '実行', role: 'primary' }] });
    if (e.type === 'photo_pick') openPhotoPicker(this.overlay, e);
    if (e.type === 'export') showToast(this.overlay, { text: '書き出しを用意しました', iconName: 'square.and.arrow.up' });
    this.onEffect(e);
  }
}

const TITLES = { set_summary: '', rest: '休憩', set_detail: 'セットの詳細', fix_count: '回数を直す', session: '' };
function dateLine(ms) { const d = new Date(ms); return `${d.getMonth() + 1}月${d.getDate()}日（${'日月火水木金土'[d.getDay()]}）`; }
