// ui.image_editor（p05）: 写真の上で編集する画面。型 T05 の枠（上の帯・写真・操作パネル・道具の列）に中身を入れる。
// 写真が無い時（idle）は「続きから」と「写真を選ぶ」の始まりの画面を出す。
// 描画は gl.js（WebGL）で、手順は proc.image_pipeline（source で指す部品）が持つ。
import { registerBlock } from '../../../../core/registry.js';
import { h, pressable } from '../../../../ui/dom.js';
import { button, segment, toggle, emptyState, section, chips } from '../../../../ui/kit.js';
import { openSheet, openDialog, showToast } from '../../../../ui/overlays.js';
import { navbar } from '../../../../app/templates.js';
import { getPhoto, LIBRARY, onPhotosReady } from '../../../../render/ext/p05.js';
import {
  ADJUST_KEYS, ADJUST_LABEL, FILTERS, ASPECTS, PROMPT_SUGGESTIONS, CONFIDENCE_LABEL, STRENGTHS,
  EXPORT_FORMATS, EXPORT_SIZES, estimateSize, stepName, compose, REGION_LABEL, planFromText,
  CURVE_LINE, CURVE_POINT_LABEL, curveFn, isLinearCurve, TEXT_FONTS, TEXT_COLORS, TEXT_STYLES,
} from '../../../ext/p05/recipe.js';
import { createRenderer } from './gl.js';
import { pi, piButton, renderThumb, dial, fmtSigned, fmtDeg, textStyle } from './common.js';
import { openJournal } from './journal.js';

const TOOL_DEFS = [
  { key: 'auto', label: '自動', icon: 'auto', needs: 'adjust' },
  { key: 'adjust', label: '調整', icon: 'adjust', needs: 'adjust' },
  { key: 'filter', label: 'フィルター', icon: 'filter', needs: 'filter' },
  { key: 'crop', label: '切り抜き', icon: 'crop', needs: 'crop' },
  { key: 'subject', label: '人物', icon: 'subject', needs: 'subject' },
  { key: 'erase', label: '消去', icon: 'erase', needs: 'erase' },
  { key: 'local', label: '範囲', icon: 'brush', needs: 'mask' },
  { key: 'text', label: '文字', icon: 'text', needs: 'text' },
  { key: 'words', label: '言葉で', icon: 'words', needs: null },
];
// 履歴の手順を押した時に開く道具
const KIND_TOOL = { auto: 'auto', adjust: 'adjust', curve: 'adjust', filter: 'filter', geom: 'crop', subject: 'subject', erase: 'erase', local: 'local', text: 'text' };
// 値を直せる手順（自動補正・消去は外す／消すだけ）
const EDITABLE = new Set(['adjust', 'curve', 'filter', 'geom', 'subject', 'local', 'text']);
const TEXT_KEYS = [{ key: 'font', label: '書体' }, { key: 'color', label: '色' }, { key: 'style', label: '見せ方' }, { key: 'size', label: '大きさ' }];
const LOCAL_REGIONS = [{ key: 'sky', label: '空', icon: 'sky' }, { key: 'subject', label: '人物', icon: 'subject' }, { key: 'background', label: '背景', icon: 'mountain' }, { key: 'radial', label: '円で囲む', icon: 'radial' }, { key: 'brush', label: '指で塗る', icon: 'brush' }];
let hintShown = false; // 「長押しで元の写真」の案内は起動ごとに 1 回
const LOCAL_KEYS = ['exposure', 'warmth', 'saturation', 'contrast'];

registerBlock('ui.image_editor', {
  render(item, c) {
    const id = String(item.source || '').replace(/^\$\{|\}$/g, '').split('.')[0];
    const P = c.rt.nodes.get(id)?.inst?.api;
    if (!P) return emptyState({ iconName: 'photo', title: '写真の編集を始められません', body: `source の部品 ${id} が proc.image_pipeline ではありません` });
    const tools = new Set(c.val(item.tools) || []);
    return new Editor(P, c, item, tools).root;
  },
});

class Editor {
  constructor(P, c, item, tools) {
    this.P = P; this.c = c; this.item = item;
    this.tools = TOOL_DEFS.filter((t) => !t.needs || tools.has(t.needs));
    this.slots = c.t05 || null;
    this.root = h('div', { class: 'p05-root' });
    this.u = P.state.ui; // 道具の選択は部品の側に持つ（画面を作り直しても残る）
    this.mode = null;
    this.dirty = true;
    this.unsub = P.subscribe(() => this.onChange());
    c.live((now) => this.frame(now));
    this.onChange();
    // 写真の素材を読み終える前に描いた時は、読み終えたら描き直す
    onPhotosReady(() => { if (this.mode === 'idle') this.buildHome(); else this.dirty = true; });
  }

  get rt() { return this.c.rt; }
  get overlay() { return this.c.view.overlay; }
  haptic(kind = 'selection') { this.c.exec(`haptic:${kind}`); }

  onChange() {
    const S = this.P.state;
    const mode = S.project ? 'edit' : 'idle';
    if (mode !== this.mode) { this.mode = mode; mode === 'edit' ? this.buildEdit() : this.buildHome(); return; }
    if (S.plan && this.listening) this.listening = false;
    if (mode === 'edit') { this.dirty = true; this.refreshTop(); this.refreshPanel(); }
  }

  setChrome(editing) {
    const el = this.slots?.el;
    if (!el) return;
    el.classList.toggle('editing', editing);
    el.classList.toggle('theme-dark', editing);
    el.dataset.accent = this.rt.def.meta?.accent || 'blue';
    for (const k of ['top', 'panel', 'tools']) this.slots[k].replaceChildren();
  }

  // ================================================================ 始まりの画面
  buildHome() {
    this.setChrome(false);
    this.disposeGL();
    const rows = this.rt.db?.has('projects') ? this.rt.db.all('SELECT * FROM "projects" WHERE active > 0 ORDER BY edited_at DESC', [], 'projects') : [];
    const scroll = h('div', { class: 'scroll p05-home' });
    const name = this.rt.def.meta?.name || '写真';
    const rec = h('button', { class: 'nav-btn text glass p05-rec-btn', type: 'button' }, '記録');
    pressable(rec, () => openJournal(this));
    const bar = navbar(this.c.view, { title: name, right: [rec] });
    scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 40), { passive: true });
    scroll.append(h('h1', { class: 'large-title' }, name));
    if (rows.length) {
      const strip = h('div', { class: 'p05-strip', role: 'list' });
      for (const r of rows) {
        const cv = renderThumb(r.photo, Array.isArray(r.recipe) ? r.recipe : [], { long: 300 });
        const info = LIBRARY.find((x) => x.id === r.photo);
        const card = h('button', { class: 'p05-proj', role: 'listitem', 'aria-label': `${info?.title || '写真'}、編集${r.active}か所` },
          h('span', { class: 'p05-proj-img' }, cv),
          h('span', { class: 'p05-proj-t' }, info?.title || '写真'),
          h('span', { class: 'p05-proj-s num' }, `編集${r.active}か所`), h('span', { class: 'p05-proj-s num' }, shortDate(r.edited_at)));
        pressable(card, () => this.P.open(r.photo));
        strip.append(card);
      }
      scroll.append(section(strip, { header: '続きから', footer: '元の写真は変えずに、手順だけを残しています。' }));
    } else {
      scroll.append(emptyState({ iconName: 'photo.on.rectangle', title: '編集の続きがここに並びます', body: '写真を選んで直すと、手順ごと残ります。元の写真は変わりません。' }));
    }
    const bb = h('div', { class: 'bottom-bar' }, button({ label: '写真を選ぶ', variant: 'primary', block: true, onTap: () => this.openPicker() }));
    this.root.replaceChildren(h('div', { class: 'screen grouped has-bottom p05-home-screen' }, scroll, bar, bb));
  }

  openPicker() {
    const grid = h('div', { class: 'p05-pick', role: 'list' });
    let handle = null;
    const roll = [...LIBRARY].sort((a, b) => Date.parse(b.taken) - Date.parse(a.taken)); // 新しい順
    for (const p of roll) {
      const cv = renderThumb(p.id, [], { long: 260, square: true });
      const b = h('button', { class: 'p05-pick-cell', role: 'listitem', 'data-photo': p.id, 'aria-label': `${p.title}、${shortDate(Date.parse(p.taken))}` }, cv);
      pressable(b, () => { handle?.close(); this.P.open(p.id); });
      grid.append(b);
    }
    const content = h('div', { class: 'p05-pick-wrap' },
      h('p', { class: 'p05-pick-note' }, '選んだ写真だけをこのアプリに渡します。'),
      h('div', { class: 'p05-pick-h' }, '最近の項目'), grid);
    handle = openSheet(this.overlay, { title: '写真', titleCenter: true, content, detents: ['high'], detent: 'high', closeButton: true });
  }

  // ================================================================ 編集の画面
  buildEdit() {
    this.setChrome(true);
    const S = this.P.state;
    this.photo = getPhoto(S.project.photo);
    this.canvas = h('canvas', { class: 'p05-canvas', 'aria-label': '編集中の写真。長押しで元の写真' });
    this.overlayLayer = h('div', { class: 'p05-over' });
    this.pill = h('div', { class: 'p05-pill', 'aria-live': 'polite' });
    this.floatTR = h('div', { class: 'p05-float' });
    this.textLayer = h('div', { class: 'p05-texts' });
    this.curveLayer = h('div', { class: 'p05-curve', 'aria-hidden': 'true' });
    this.histEl = h('div', { class: 'p05-histo', 'aria-hidden': 'true' }, h('canvas', { width: 224, height: 72 }), h('span', { class: 'p05-histo-w num' }));
    this.frameEl = h('div', { class: 'p05-frame' }, this.canvas, this.overlayLayer, this.textLayer, this.curveLayer, this.histEl, this.floatTR);
    this.under = h('div', { class: 'p05-under' });
    this.stage = h('div', { class: 'p05-stage' }, h('div', { class: 'p05-photo-area' }, this.frameEl, this.pill), this.under);
    this.root.replaceChildren(this.stage);
    if (!hintShown) { hintShown = true; this.hintUntil = performance.now() + 4000; }
    try { this.gl = createRenderer(this.canvas); } catch (e) { this.rt.warnOnce(`p05 GL: ${e.message}`); this.gl = null; }
    if (this.gl) this.gl.setPhoto(this.photo);
    this.bindCanvas();
    this.bindTexts();
    this.bindCurve();
    this.buildTop();
    this.buildTools();
    this.panelKey = null;
    this.refreshPanel();
    this.dirty = true;
  }

  disposeGL() { this.gl?.dispose(); this.gl = null; }

  // ---- 上の帯 ----
  buildTop() {
    const top = this.slots?.top || this.root;
    const cancel = h('button', { class: 'p05-text-btn', type: 'button' }, 'キャンセル');
    pressable(cancel, () => this.onCancel());
    this.bUndo = piButton('undo', { a11y: '元に戻す', onTap: () => { this.P.undo(); this.haptic(); } });
    this.bRedo = piButton('redo', { a11y: 'やり直す', onTap: () => { this.P.redo(); this.haptic(); } });
    this.bCompare = piButton('compare', { a11y: '元の写真と比べる', cls: 'p05-compare glass' });
    this.bindCompare(this.bCompare);
    this.bHistory = piButton('history', { a11y: '編集の履歴', cls: 'glass', onTap: () => this.openHistory() });
    const done = h('button', { class: 'p05-text-btn strong', type: 'button' }, '完了');
    pressable(done, () => this.openExport());
    // 上は「キャンセル」と「完了」だけ。比べる・履歴は写真の右上、元に戻す・やり直すは写真の下の左（純正の写真アプリの編集と同じ置き方）
    top.replaceChildren(cancel, done);
    this.floatTR.replaceChildren(this.bCompare, this.bHistory);
    this.under.replaceChildren(h('div', { class: 'p05-top-mid' }, this.bUndo, this.bRedo));
    this.refreshTop();
  }
  refreshTop() {
    const S = this.P.state;
    if (!this.bUndo) return;
    this.bUndo.toggleAttribute('aria-disabled', !S.past.length);
    this.bRedo.toggleAttribute('aria-disabled', !S.future.length);
    this.bCompare.toggleAttribute('aria-disabled', !S.steps.some((s) => s.on !== false) && !S.plan?.ok);
    this.bCompare.classList.toggle('on', !!this.compareOn);
  }
  bindCompare(b) {
    // 押している間だけ元の写真。短く押した時は切り替え（もう一度押すと戻る）
    let t = null, held = false, downAt = 0;
    b.addEventListener('pointerdown', () => { downAt = performance.now(); held = false; t = setTimeout(() => { held = true; this.setCompare(true); }, 260); });
    const up = () => {
      clearTimeout(t);
      if (b.hasAttribute('aria-disabled')) return;
      if (held) this.setCompare(false);
      else if (performance.now() - downAt < 600) this.setCompare(!this.compareOn);
    };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', () => { clearTimeout(t); if (held) this.setCompare(false); });
  }
  setCompare(on) {
    this.compareOn = on;
    this.P.setCompare(on);
    this.refreshTop();
    this.dirty = true;
  }

  // ---- 道具の列 ----
  buildTools() {
    const row = h('div', { class: 'p05-tools', role: 'tablist', 'aria-label': '道具' });
    this.toolBtns = {};
    for (const t of this.tools) {
      const b = h('button', { class: 'p05-tool', role: 'tab', type: 'button', 'aria-selected': String(this.u.tool === t.key), 'data-tool': t.key }, pi(t.icon, { size: 24 }), h('span', {}, t.label));
      pressable(b, () => this.selectTool(t.key));
      this.toolBtns[t.key] = b;
      row.append(b);
    }
    (this.slots?.tools || this.root).replaceChildren(row);
    requestAnimationFrame(() => this.toolBtns[this.u.tool]?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }));
  }
  selectTool(key) {
    if (this.u.tool === key) return;
    this.u.tool = key;
    for (const [k, b] of Object.entries(this.toolBtns)) b.setAttribute('aria-selected', String(k === key));
    if (key !== 'words' && this.P.state.plan) this.P.reject();
    if (this.P.editing()) this.P.endEdit();
    this.flashRegion = null;
    this.showMask = key === 'local';
    this.haptic();
    this.refreshPanel(true);
    this.dirty = true;
  }

  // ---- 操作パネル ----
  refreshPanel(force = false) {
    const S = this.P.state;
    const ed = this.P.editing();
    const key = [this.u.tool, this.u.key, this.u.region, this.u.localKey, this.u.textKey, ed ? `${ed.id}` : '', S.steps.length, S.plan ? (S.plan.ok ? `ok:${S.plan.text}` : `ng:${S.plan.reason}`) : '', this.listening ? 'L' : '',
      this.u.tool === 'auto' || this.u.tool === 'subject' || this.u.tool === 'erase' || this.u.tool === 'crop' ? S.steps.map((s) => `${s.kind}${s.on === false ? 0 : 1}`).join() : ''].join('|');
    if (!force && key === this.panelKey) { this.syncPanelValues?.(); return; }
    this.panelKey = key;
    this.syncPanelValues = null;
    const host = this.slots?.panel || this.root;
    const body = h('div', { class: `p05-panel p05-panel-${this.u.tool}` });
    const fn = { auto: this.panelAuto, adjust: this.panelAdjust, filter: this.panelFilter, crop: this.panelCrop, subject: this.panelSubject, erase: this.panelErase, local: this.panelLocal, text: this.panelText, words: this.panelWords }[this.u.tool];
    if (ed && KIND_TOOL[ed.kind] === this.u.tool && ed.kind !== 'text') body.append(this.editHead(ed));
    fn.call(this, body);
    host.replaceChildren(body);
  }

  panelAuto(body) {
    const S = this.P.state, m = this.P.meta();
    const on = S.steps.some((s) => s.kind === 'auto' && s.on !== false);
    const vals = Object.entries(m.auto).filter(([, v]) => v).map(([k, v]) => `${ADJUST_LABEL[k]} ${fmtSigned(v)}`).join('・');
    body.append(
      h('div', { class: 'p05-auto-head' },
        h('div', { class: 'p05-auto-t' }, on ? '自動補正しました' : 'この写真に合わせて整えます', h('span', {}, on ? vals : m.note)),
        button({ label: on ? '外す' : '自動補正', variant: on ? 'secondary' : 'primary', onTap: () => { this.P.auto(); this.haptic('light'); } })),
    );
    const straight = S.steps.some((s) => s.kind === 'geom' && s.on !== false && Math.abs(s.straighten) > 0.05);
    if (m.tilt && !straight) {
      const sug = h('button', { class: 'chip suggestion p05-sug', type: 'button' }, pi('rotate', { size: 16 }), `水平を直す ${m.tilt.toFixed(1)}°`);
      pressable(sug, () => { this.P.add({ kind: 'geom', straighten: m.tilt, aspect: 'free', quarter: 0, flip: false }); this.haptic('light'); });
      body.append(h('div', { class: 'p05-sug-row' }, h('span', { class: 'p05-sug-l' }, '提案'), sug));
    }
  }

  /** 途中の手順を直している時の見出し（手順の番号と名前・終える） */
  editHead(ed) {
    const done = piButton('check', { a11y: '直し終える', cls: 'p05-edit-done', onTap: () => { this.P.endEdit(); this.haptic(); } });
    // 値は下の目盛りに出るので、見出しは手順の種類だけ（動かしても古い値が残らない）
    const what = { adjust: ADJUST_LABEL[ed.key], curve: 'トーンカーブ', filter: 'フィルター', geom: '切り抜き', subject: '人物の背景', local: `${REGION_LABEL[ed.region] || '範囲'}の補正` }[ed.kind] || stepName(ed);
    return h('div', { class: 'p05-edit-head' }, h('span', { class: 'p05-edit-t' }, h('b', { class: 'num' }, `手順${ed.index + 1}`), `「${what}」を直しています`), done);
  }

  panelAdjust(body) {
    const ed = this.P.editing();
    const editAdj = ed?.kind === 'adjust' ? ed : null;
    if (ed?.kind === 'curve') this.u.key = 'curve';
    if (editAdj) this.u.key = editAdj.key;
    const keys = ADJUST_KEYS;
    const chipRow = h('div', { class: 'p05-chiprow', role: 'tablist', 'aria-label': '調整する値' });
    const chipEls = {};
    const curveOn = !!this.P.composed().curve;
    for (const a of [...keys, { key: 'curve', label: 'カーブ' }]) {
      const v = a.key === 'curve' ? 0 : this.P.sliderValue(a.key);
      const badge = a.key === 'curve' ? (curveOn ? '使用中' : '') : v ? fmtSigned(v) : '';
      const ch = h('button', { class: `chip p05-adj ${this.u.key === a.key ? 'on' : ''}`, role: 'tab', type: 'button', 'aria-selected': String(this.u.key === a.key), 'data-key': a.key }, a.label, h('span', { class: 'num p05-badge' }, badge));
      let last = 0;
      pressable(ch, () => {
        const now = performance.now();
        if (a.key !== 'curve' && this.u.key === a.key && now - last < 380) { this.P.setDraft({ kind: 'adjust', key: a.key, value: 0 }); this.P.commitDraft(); this.haptic(); }
        last = now;
        if (this.u.key !== a.key) { this.u.key = a.key; this.dirty = true; this.refreshPanel(true); }
      });
      chipEls[a.key] = ch; chipRow.append(ch);
    }
    // 途中の手順を直している間は、その値だけ（項目の列は出さない）
    if (!ed) body.append(chipRow);
    if (this.u.key === 'curve') {
      const reset = button({ label: '直線に戻す', variant: 'tertiary', onTap: () => { this.P.setDraft({ kind: 'curve', points: CURVE_LINE }); this.P.commitDraft(); this.haptic(); this.dirty = true; } });
      body.append(h('div', { class: 'p05-curve-note' }, h('span', {}, '写真の上の点を上下に動かします'), reset));
      this.syncPanelValues = () => { for (const a of keys) { const v = this.P.sliderValue(a.key); chipEls[a.key].querySelector('.p05-badge').textContent = v ? fmtSigned(v) : ''; } };
      requestAnimationFrame(() => chipEls.curve?.scrollIntoView?.({ inline: 'center', block: 'nearest' }));
      return;
    }
    const d = dial({
      min: -100, max: 100, step: 1, value: this.P.sliderValue(this.u.key), format: fmtSigned, a11y: ADJUST_LABEL[this.u.key],
      onInput: (v) => this.P.setDraft({ kind: 'adjust', key: this.u.key, value: v }),
      onCommit: () => { this.P.commitDraft(); this.haptic(); },
      onZero: () => this.haptic('tick'),
    });
    body.append(d);
    this.syncPanelValues = () => {
      for (const a of keys) { const v = this.P.sliderValue(a.key); chipEls[a.key].querySelector('.p05-badge').textContent = v ? fmtSigned(v) : ''; }
      if (!d.classList.contains('active')) d.set(this.P.sliderValue(this.u.key));
    };
    requestAnimationFrame(() => chipEls[this.u.key]?.scrollIntoView?.({ inline: 'center', block: 'nearest' }));
  }

  panelFilter(body) {
    const S = this.P.state;
    const st = this.P.composed();
    const ed = this.P.editing();
    if (ed?.kind === 'filter') st.filter = { name: ed.name, amount: ed.amount ?? 1, ...(S.draft?.kind === 'filter' ? { name: S.draft.name, amount: S.draft.amount } : {}) };
    const cur = st.filter.name;
    const strip = h('div', { class: 'p05-fstrip', role: 'list' });
    // 縮小は今の手順（フィルタ以外）を効かせて描く
    const base = compose(S.steps.filter((s) => s.kind !== 'filter' && s.kind !== 'text'));
    for (const f of FILTERS) {
      const cv = renderThumb(S.project.photo, { ...base, filter: { name: f.name, amount: 1 } }, { long: 132, square: true });
      const b = h('button', { class: `p05-fcell ${cur === f.name ? 'on' : ''}`, role: 'listitem', type: 'button', 'aria-pressed': String(cur === f.name), 'data-filter': f.name }, h('span', { class: 'p05-fimg' }, cv), h('span', { class: 'p05-flabel' }, f.label));
      pressable(b, () => {
        this.P.setDraft({ kind: 'filter', name: f.name, amount: 1 }); this.P.commitDraft(); this.haptic();
      });
      strip.append(b);
    }
    body.append(strip);
    if (cur !== 'none') {
      const d = dial({ min: 0, max: 100, step: 1, value: Math.round(st.filter.amount * 100), pxPerStep: 4, format: (v) => `${Math.round(v)}`, a11y: 'フィルタの強さ',
        onInput: (v) => this.P.setDraft({ kind: 'filter', name: cur, amount: v / 100 }), onCommit: () => { this.P.commitDraft(); this.haptic(); } });
      body.append(d);
    }
    requestAnimationFrame(() => strip.querySelector('.on')?.scrollIntoView?.({ inline: 'center', block: 'nearest' }));
  }

  panelCrop(body) {
    const ed = this.P.editing();
    const st = ed?.kind === 'geom' ? { aspect: ed.aspect || 'free', straighten: ed.straighten || 0, quarter: ed.quarter || 0, flip: !!ed.flip } : this.P.composed().geom, m = this.P.meta();
    const setGeom = (patch, commit = true) => { this.P.setDraft({ kind: 'geom', ...st, ...patch }); if (commit) { this.P.commitDraft(); this.haptic(); } };
    const asp = h('div', { class: 'p05-chiprow' });
    for (const a of ASPECTS) {
      const on = (st.aspect || 'free') === a.key;
      const ch = h('button', { class: `chip ${on ? 'on' : ''}`, type: 'button', 'aria-pressed': String(on) }, a.label);
      pressable(ch, () => setGeom({ aspect: a.key }));
      asp.append(ch);
    }
    const d = dial({ min: -15, max: 15, step: 0.1, value: st.straighten, pxPerStep: 2.4, format: fmtDeg, a11y: '水平',
      onInput: (v) => this.P.setDraft({ kind: 'geom', ...st, straighten: v }), onCommit: () => { this.P.commitDraft(); this.haptic(); }, onZero: () => this.haptic('tick') });
    const acts = h('div', { class: 'p05-crop-acts' },
      piButton('rotate', { label: '90°回転', onTap: () => setGeom({ quarter: (st.quarter + 3) % 4 }) }),
      piButton('flip', { label: '左右反転', onTap: () => setGeom({ flip: !st.flip }) }));
    if (m.tilt && Math.abs(st.straighten - m.tilt) > 0.05) {
      const sug = h('button', { class: 'chip suggestion', type: 'button' }, `水平を直す ${m.tilt.toFixed(1)}°`);
      pressable(sug, () => setGeom({ straighten: m.tilt }));
      acts.append(sug);
    }
    body.append(asp, d, acts);
    this.syncPanelValues = () => { if (!d.classList.contains('active')) d.set(this.P.editing()?.kind === 'geom' ? (this.P.editing().straighten || 0) : this.P.composed().geom.straighten); };
  }

  panelSubject(body) {
    const S = this.P.state, m = this.P.meta();
    if (!m.subjects) {
      body.append(h('div', { class: 'p05-msg' }, h('b', {}, '人物が見つかりませんでした'), h('span', {}, '「範囲」の道具で、指で塗って選べます。')));
      const b = button({ label: '指で塗る', variant: 'secondary', onTap: () => { this.u.region = 'brush'; this.selectTool('local'); } });
      body.append(h('div', { class: 'p05-row-end' }, b));
      return;
    }
    const ed = this.P.editing();
    const cur = (ed?.kind === 'subject' ? ed : [...S.steps].reverse().find((s) => s.kind === 'subject' && s.on !== false))?.bg || 'keep';
    body.append(h('div', { class: 'p05-msg' }, h('b', {}, `人物を${m.subjects}人見つけました`), h('span', { class: 'p05-src' }, '端末内で推定・背景の扱いを選べます')));
    const opts = [['keep', 'そのまま'], ['blur', 'ぼかす'], ['mono', '白黒'], ['clear', '透明']];
    const seg = segment(opts.map((o) => o[1]), { value: opts.find((o) => o[0] === cur)[1], a11y: '背景',
      onChange: (_, i) => { const bg = opts[i][0]; if (bg === cur) return; if (ed?.kind === 'subject') this.P.editStep(ed.index, { bg }); else this.P.add({ kind: 'subject', bg }); this.haptic(); } });
    body.append(seg);
  }

  panelErase(body) {
    const S = this.P.state, m = this.P.meta();
    const done = new Set(this.P.composed().erase);
    const left = m.passersby.filter((p) => !done.has(p));
    if (!m.passersby.length) { body.append(h('div', { class: 'p05-msg' }, h('b', {}, '消せる人は見つかりませんでした'), h('span', {}, 'この写真には主役のほかに人が写っていません。'))); return; }
    if (!left.length) {
      body.append(h('div', { class: 'p05-msg' }, h('b', {}, `${m.passersby.length}人を消しました`), h('span', {}, '周りの景色で埋めています。履歴から外すと戻ります。')));
      return;
    }
    body.append(h('div', { class: 'p05-msg' }, h('b', {}, `消せる人を${left.length}人見つけました`), h('span', { class: 'p05-src' }, '赤い所・端末内で推定')));
    body.append(h('div', { class: 'p05-row-end' }, button({ label: `${left.length}人を消す`, variant: 'primary', onTap: () => { this.P.add({ kind: 'erase', targets: left }); this.haptic('success'); } })));
  }

  panelLocal(body) {
    // 2 段: ① 範囲を選ぶ → ② 項目とダイヤル（選んだ範囲は左の戻るチップに畳む）
    const m = this.P.meta();
    const ed = this.P.editing();
    if (ed?.kind === 'local') this.u.region = ed.region;
    const regs = LOCAL_REGIONS.filter((r) => (r.key === 'sky' ? m.hasSky : r.key === 'subject' || r.key === 'background' ? m.subjects > 0 : true));
    if (this.u.region && !regs.some((r) => r.key === this.u.region)) this.u.region = null;
    this.u.localKey ||= 'exposure';
    if (!this.u.region) {
      const list = h('div', { class: 'p05-regs', role: 'list' });
      for (const r of regs) {
        const b = h('button', { class: 'p05-reg', type: 'button', role: 'listitem' }, pi(r.icon, { size: 22 }), h('span', {}, r.label));
        pressable(b, () => { this.u.region = r.key; this.localId = null; this.showMask = true; this.dirty = true; this.haptic(); this.refreshPanel(true); });
        list.append(b);
      }
      body.append(h('p', { class: 'p05-step-h' }, '直す範囲を選んでください'), list);
      return;
    }
    const reg = regs.find((r) => r.key === this.u.region);
    const back = h('button', { class: 'chip on p05-reg-back', type: 'button', 'aria-label': `範囲を選び直す（今は${reg.label}）` }, pi('back', { size: 16 }), reg.label);
    pressable(back, () => { this.u.region = null; this.showMask = false; this.dirty = true; this.refreshPanel(true); });
    const keyRow = h('div', { class: 'p05-keys', role: 'tablist' });
    for (const k of LOCAL_KEYS) {
      const on = this.u.localKey === k;
      const b = h('button', { class: `p05-key ${on ? 'on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(on) }, ADJUST_LABEL[k]);
      pressable(b, () => { this.u.localKey = k; this.refreshPanel(true); });
      keyRow.append(b);
    }
    const cur = this.currentLocal();
    const d = dial({ min: -100, max: 100, step: 1, value: cur?.params?.[this.u.localKey] || 0, format: fmtSigned, a11y: `${REGION_LABEL[this.u.region]}の${ADJUST_LABEL[this.u.localKey]}`,
      onInput: (v) => { this.showMask = false; this.localDraft({ [this.u.localKey]: v }); }, onCommit: () => this.localCommit(), onZero: () => this.haptic('tick') });
    const hint = { brush: '写真を指でなぞると範囲が増えます', radial: '写真を押した所を中心にします' }[this.u.region];
    body.append(h('div', { class: 'p05-local-mid' }, ed?.kind === 'local' ? null : back, keyRow));
    if (hint) body.append(h('p', { class: 'p05-foot' }, hint));
    body.append(d);
  }
  /** 今の範囲で続けて動かしている部分補正（同じ範囲を続けて動かす間は 1 つの手順にまとめる） */
  currentLocal() {
    const S = this.P.state;
    const ed = this.P.editing();
    if (ed?.kind === 'local') return ed;
    const last = S.steps.at(-1);
    if (last?.kind === 'local' && last.region === this.u.region && last.on !== false && last.id === this.localId) return last;
    return null;
  }
  localDraft(patch) {
    const cur = this.currentLocal();
    const shape = this.u.region === 'radial' ? (this.radial ||= { x: 0.5, y: 0.42, r: 0.2 }) : this.u.region === 'brush' ? { strokes: this.strokes || [] } : null;
    this.P.setDraft({ kind: 'local', region: this.u.region, shape, params: { ...(cur?.params || {}), ...patch }, source: 'hand', mergeId: cur?.id || null });
  }
  localCommit() {
    const S = this.P.state;
    const d = S.draft; if (!d) return;
    if (this.P.editing()?.kind === 'local') { this.P.commitDraft(); this.showMask = false; this.haptic(); return; }
    const cur = this.currentLocal();
    if (cur) { const next = S.steps.slice(0, -1); next.push({ ...cur, params: d.params, shape: d.shape }); this.P.state.draft = null; this.P.replaceSteps(next); }
    else { this.P.state.draft = null; this.P.add({ kind: 'local', region: d.region, shape: d.shape, params: d.params }); this.localId = this.P.state.steps.at(-1).id; }
    this.showMask = false;
    this.haptic();
    this.refreshPanel(true);
  }
  flash(region) { this.flashRegion = { region, until: performance.now() + 1400 }; this.dirty = true; }

  // ---- 文字 ----
  panelText(body) {
    const ed = this.P.editing();
    const sel = ed?.kind === 'text' ? { ...ed, ...(this.P.state.draft?.kind === 'text' ? this.P.state.draft : {}) } : null;
    const texts = this.P.composed().texts;
    if (!sel) {
      const input = h('input', { class: 'p05-ask-in', type: 'text', placeholder: '入れる文字', 'aria-label': '写真に入れる文字', enterkeyhint: 'done', maxlength: 40 });
      const add = () => { const v = input.value.trim(); if (!v) { input.focus(); return; } this.P.addText({ text: v }); this.u.textKey ||= 'font'; this.haptic('light'); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
      const btn = piButton('plus', { a11y: '文字を追加', cls: 'p05-send', onTap: add });
      body.append(h('div', { class: 'p05-ask' }, input, btn));
      // 写真に記録された場所と日付を候補に（作り物の文は出さない）
      const info = LIBRARY.find((x) => x.id === this.P.state.project.photo);
      const sugs = [];
      if (info?.place) sugs.push(info.place);
      if (info?.taken) { const d = new Date(info.taken); sugs.push(`${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`); }
      if (sugs.length) {
        const row = chips(sugs, { kind: 'suggestion', onChange: ([t]) => { if (!t) return; this.P.addText({ text: t }); this.u.textKey ||= 'font'; this.haptic('light'); } });
        row.classList.add('p05-sugs');
        body.append(row);
      }
      body.append(h('p', { class: 'p05-foot' }, texts.length ? `写真の上の文字を押すと直せます（${texts.length}個）` : '写真の下の方に置きます。指で動かせます'));
      return;
    }
    this.u.textKey ||= 'font';
    const set = (patch) => { this.P.setDraft({ kind: 'text', ...patch }); this.P.commitDraft(); this.haptic(); this.dirty = true; this.refreshPanel(true); };
    const input = h('input', { class: 'p05-ask-in', type: 'text', value: sel.text, 'aria-label': '文字', enterkeyhint: 'done', maxlength: 40 });
    input.addEventListener('input', () => { this.P.setDraft({ kind: 'text', text: input.value }); this.dirty = true; });
    const commitText = () => { if (this.P.state.draft?.kind !== 'text') return; if (!input.value.trim()) { this.P.endEdit(); return; } this.P.commitDraft(); };
    input.addEventListener('change', commitText);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commitText(); input.blur(); } });
    const del = piButton('trash', { a11y: '文字を削除', cls: 'p05-del', onTap: () => {
      const name = stepName(sel);
      this.P.endEdit(); this.P.remove(sel.index); this.haptic('light');
      this.rt.effect({ type: 'toast', text: `${name}を削除しました`, icon: 'trash', undo: () => this.P.undo() });
    } });
    const done = piButton('check', { a11y: '文字を決める', cls: 'p05-edit-done', onTap: () => { commitText(); this.P.endEdit(); this.haptic(); } });
    body.append(h('div', { class: 'p05-text-row' }, h('div', { class: 'p05-ask' }, input), del, done));
    const tabs = h('div', { class: 'p05-keys p05-text-keys', role: 'tablist' });
    for (const k of TEXT_KEYS) {
      const on = this.u.textKey === k.key;
      const b = h('button', { class: `p05-key ${on ? 'on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(on) }, k.label);
      pressable(b, () => { this.u.textKey = k.key; this.refreshPanel(true); });
      tabs.append(b);
    }
    body.append(h('div', { class: 'p05-local-mid' }, tabs));
    if (this.u.textKey === 'font') {
      const row = h('div', { class: 'p05-chiprow' });
      for (const f of TEXT_FONTS) {
        const on = sel.font === f.key;
        const ch = h('button', { class: `chip p05-font ${on ? 'on' : ''}`, type: 'button', 'aria-pressed': String(on), style: { fontFamily: f.css, fontWeight: String(f.weight) } }, f.label);
        pressable(ch, () => set({ font: f.key }));
        row.append(ch);
      }
      body.append(row);
    } else if (this.u.textKey === 'color') {
      const row = h('div', { class: 'p05-colors', role: 'radiogroup', 'aria-label': '文字の色' });
      for (const c of TEXT_COLORS) {
        const on = sel.color === c.key;
        const b = h('button', { class: `p05-color ${on ? 'on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(on), 'aria-label': c.label }, h('i', { style: { background: c.css } }));
        pressable(b, () => set({ color: c.key }));
        row.append(b);
      }
      body.append(row);
    } else if (this.u.textKey === 'style') {
      const seg = segment(TEXT_STYLES.map((x) => x.label), { value: TEXT_STYLES.find((x) => x.key === sel.style)?.label, a11y: '見せ方', onChange: (_, i) => set({ style: TEXT_STYLES[i].key }) });
      seg.classList.add('p05-seg');
      body.append(seg);
    } else {
      const d = dial({ min: 3, max: 16, step: 0.5, value: Math.round(sel.size * 200) / 2, pxPerStep: 9, format: (v) => `${v}`, a11y: '文字の大きさ',
        onInput: (v) => { this.P.setDraft({ kind: 'text', size: v / 100 }); this.dirty = true; }, onCommit: () => { this.P.commitDraft(); this.haptic(); } });
      body.append(d);
    }
  }
  /** 写真の上の文字（DOM）。文字の道具の時だけ押せる。押すと選び、指で動かす */
  drawTexts(st, compare) {
    const L = this.textLayer;
    L.classList.toggle('live', this.u.tool === 'text');
    if (compare || !st.texts.length) { if (L.firstChild) L.replaceChildren(); return; }
    const W = this.frameEl.clientWidth, H = this.frameEl.clientHeight, base = Math.min(W, H);
    const ed = this.P.editing();
    // 要素は id ごとに使い回す（指で動かしている間に作り直すと、指の出来事が届かなくなる）
    const old = new Map([...L.children].map((e) => [e.dataset.id, e]));
    const els = st.texts.map((t) => {
      const el = old.get(t.id) || h('div', { class: 'p05-txt', 'data-id': t.id });
      el.className = `p05-txt ${ed?.id === t.id ? 'sel' : ''}`;
      if (el.textContent !== t.text) el.textContent = t.text;
      if (this.u.tool === 'text') { el.setAttribute('role', 'button'); el.setAttribute('aria-label', `文字「${t.text}」を直す`); } else { el.removeAttribute('role'); el.removeAttribute('aria-label'); }
      Object.assign(el.style, textStyle(t, t.size * base), { left: `${t.x * 100}%`, top: `${t.y * 100}%` });
      return el;
    });
    for (const [id, e] of old) if (!st.texts.some((t) => t.id === id)) e.remove();
    els.forEach((e, i) => { if (L.children[i] !== e) L.insertBefore(e, L.children[i] || null); });
  }
  bindTexts() {
    const L = this.textLayer;
    let drag = null;
    L.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('.p05-txt');
      if (!el || this.u.tool !== 'text') return;
      e.stopPropagation();
      const i = this.P.state.steps.findIndex((s) => s.id === el.dataset.id);
      if (i < 0) return;
      if (this.P.editing()?.id !== el.dataset.id) { this.P.beginEdit(i); this.haptic(); }
      const s = this.P.state.steps[i];
      drag = { x: e.clientX, y: e.clientY, sx: s.x, sy: s.y, moved: false };
      try { L.setPointerCapture(e.pointerId); } catch { /* 合成の指 */ }
    });
    L.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const r = this.frameEl.getBoundingClientRect();
      const dx = (e.clientX - drag.x) / r.width, dy = (e.clientY - drag.y) / r.height;
      if (Math.abs(dx) + Math.abs(dy) > 0.004) drag.moved = true;
      if (!drag.moved) return;
      this.P.setDraft({ kind: 'text', x: clamp01(drag.sx + dx, 0.04), y: clamp01(drag.sy + dy, 0.04) });
      this.dirty = true;
    });
    const up = () => { if (!drag) return; if (drag.moved) { this.P.commitDraft(); this.haptic(); } drag = null; this.dirty = true; };
    L.addEventListener('pointerup', up);
    L.addEventListener('pointercancel', up);
  }

  // ---- トーンカーブ（写真の上に半透明のグラフ）----
  curvePoints() {
    const S = this.P.state, ed = this.P.editing();
    if (S.draft?.kind === 'curve') return S.draft.points;
    if (ed?.kind === 'curve') return ed.points;
    return this.P.composed().curve || CURVE_LINE;
  }
  drawCurve(compare) {
    const want = !compare && this.u.tool === 'adjust' && this.u.key === 'curve';
    this.curveLayer.classList.toggle('show', want);
    if (!want) { if (this.curveLayer.firstChild) this.curveLayer.replaceChildren(); return; }
    const W = this.frameEl.clientWidth, H = this.frameEl.clientHeight;
    const pts = this.curvePoints(), f = curveFn(pts);
    const X = (x) => x * W, Y = (y) => (1 - y) * H;
    let d = '';
    for (let i = 0; i <= 48; i++) { const x = i / 48; d += `${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(f(x)).toFixed(1)}`; }
    const NS = 'http://www.w3.org/2000/svg';
    const svgEl = document.createElementNS(NS, 'svg');
    svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`); svgEl.setAttribute('width', W); svgEl.setAttribute('height', H);
    const add = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); svgEl.append(e); return e; };
    for (const q of [0.25, 0.5, 0.75]) { add('line', { x1: X(q), y1: 0, x2: X(q), y2: H, class: 'g' }); add('line', { x1: 0, y1: Y(q), x2: W, y2: Y(q), class: 'g' }); }
    add('line', { x1: 0, y1: H, x2: W, y2: 0, class: 'ref' });
    add('path', { d, class: 'shade' });
    add('path', { d, class: 'line' });
    pts.forEach(([x, y], i) => { if (i === 0 || i === pts.length - 1) return; add('circle', { cx: X(x), cy: Y(y), r: 9, class: 'pt', 'data-i': i }); });
    const labels = h('div', { class: 'p05-curve-l' }, h('span', {}, '暗い'), h('span', {}, '明るい'));
    this.curveLayer.replaceChildren(svgEl, labels);
  }
  bindCurve() {
    const L = this.curveLayer;
    let drag = null;
    L.addEventListener('pointerdown', (e) => {
      if (!L.classList.contains('show')) return;
      e.stopPropagation();
      const r = this.frameEl.getBoundingClientRect();
      const pts = this.curvePoints();
      // 一番近い中の点（横の位置で決める）を掴む
      const u = (e.clientX - r.left) / r.width;
      let best = 1; for (let i = 1; i < pts.length - 1; i++) if (Math.abs(pts[i][0] - u) < Math.abs(pts[best][0] - u)) best = i;
      drag = { i: best, pts: pts.map((p) => p.slice()) };
      try { L.setPointerCapture(e.pointerId); } catch { /* 合成の指 */ }
      move(e);
    });
    const move = (e) => {
      if (!drag) return;
      const r = this.frameEl.getBoundingClientRect();
      const y = Math.max(0.02, Math.min(0.98, 1 - (e.clientY - r.top) / r.height));
      drag.pts[drag.i] = [drag.pts[drag.i][0], Math.round(y * 200) / 200];
      this.P.setDraft({ kind: 'curve', points: drag.pts.map((p) => p.slice()) });
      this.dirty = true;
    };
    L.addEventListener('pointermove', move);
    const up = () => {
      if (!drag) return;
      drag = null;
      if (isLinearCurve(this.P.state.draft?.points) && !this.P.composed().curve && !this.P.editing()) this.P.setDraft(null);
      else { this.P.commitDraft(); this.haptic(); }
      this.dirty = true;
      this.refreshPanel(true);
    };
    L.addEventListener('pointerup', up);
    L.addEventListener('pointercancel', up);
  }

  // ---- ヒストグラム（調整の間だけ、写真の左上）----
  drawHist(compare) {
    const want = !compare && this.u.tool === 'adjust' && this.u.key !== 'curve';
    this.histEl.classList.toggle('show', want);
    if (!want || !this.gl) return;
    const now = performance.now();
    if (this.histAt && now - this.histAt < 160) { this.histPending = true; return; }
    this.histAt = now; this.histPending = false;
    const g = this.gl.gl, w = this.canvas.width, hh = this.canvas.height;
    if (!w || !hh) return;
    if (!this.histBuf || this.histBuf.length !== w * hh * 4) this.histBuf = new Uint8Array(w * hh * 4);
    g.readPixels(0, 0, w, hh, g.RGBA, g.UNSIGNED_BYTE, this.histBuf);
    const bins = new Float32Array(64);
    let n = 0, hi = 0, lo = 0;
    const px = this.histBuf;
    for (let i = 0; i < px.length; i += 4 * 5) {
      const l = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
      bins[Math.min(63, l >> 2)]++; n++;
      if (l >= 251) hi++; else if (l <= 4) lo++;
    }
    const cv = this.histEl.querySelector('canvas'), c2 = cv.getContext('2d');
    c2.clearRect(0, 0, cv.width, cv.height);
    let mx = 0; for (let i = 1; i < 63; i++) mx = Math.max(mx, bins[i]);
    const bw = cv.width / 64;
    c2.fillStyle = 'rgba(255,255,255,0.82)';
    c2.beginPath(); c2.moveTo(0, cv.height);
    for (let i = 0; i < 64; i++) { const v = Math.min(1, bins[i] / (mx || 1)); c2.lineTo(i * bw + bw / 2, cv.height - v * (cv.height - 4)); }
    c2.lineTo(cv.width, cv.height); c2.closePath(); c2.fill();
    const pHi = (hi / n) * 100, pLo = (lo / n) * 100;
    const warn = pHi >= 1 ? `白飛び ${Math.round(pHi)}%` : pLo >= 1 ? `黒つぶれ ${Math.round(pLo)}%` : '';
    const lab = this.histEl.querySelector('.p05-histo-w');
    lab.textContent = warn;
    this.histEl.classList.toggle('warn', !!warn);
  }

  panelWords(body) {
    const S = this.P.state;
    const plan = S.plan;
    if (plan?.ok) {
      // 1 行目は人の言葉の要約。数値は「詳細」に畳む。確信度が高い時は札なし、中・低は「確認してください」（§5.14）
      const conf = CONFIDENCE_LABEL[plan.confidence];
      const head = h('div', { class: 'p05-plan-head' },
        h('div', { class: 'p05-plan-t' }, plan.summary || `「${plan.text}」`),
        h('div', { class: 'p05-plan-sub' }, conf ? h('span', { class: 'p05-check' }, conf) : null, h('span', { class: 'p05-src' }, `「${plan.text}」から・${plan.where}`)));
      const det = h('details', { class: 'p05-plan-det' }, h('summary', {}, '詳細'), h('ul', { class: 'p05-plan-lines' }, ...plan.lines.map((l) => h('li', { class: 'num' }, l))));
      const seg = segment(STRENGTHS.map((s) => s.label), { value: STRENGTHS.find((s) => s.key === S.strength)?.label, a11y: '効き具合', onChange: (_, i) => { this.P.setStrength(STRENGTHS[i].key); this.haptic(); } });
      const acts = h('div', { class: 'p05-plan-acts' },
        button({ label: 'やめる', variant: 'tertiary', onTap: () => this.P.reject() }),
        button({ label: '適用', variant: 'primary', onTap: () => { this.P.accept(); this.haptic('success'); } }));
      body.append(head, det, seg, acts);
      return;
    }
    if (plan && !plan.ok) {
      // できない時: 理由を 1 文、代わりの案は文字だけのボタンを縦に 2 行、「やめる」は右上の文字のボタン
      const why = { no_sky: '夜の写真なので、空の境目が分かりませんでした。', no_subject: 'この写真には人物が写っていないようです。', unknown: `「${plan.text}」は手順にできませんでした。`, empty: '' }[plan.reason] || '';
      const cancel = plan.options.find((o) => o.action === 'cancel');
      const quit = h('button', { class: 'p05-text-btn', type: 'button' }, 'やめる');
      pressable(quit, () => this.planOption(cancel || { action: 'cancel' }, plan));
      body.append(h('div', { class: 'p05-msg warn' }, h('div', { class: 'p05-msg-row' }, h('b', {}, plan.message), quit), h('span', {}, why)));
      const col = h('div', { class: 'p05-alts', role: 'list' });
      const ICON = { brush: 'brush', global_cool: 'adjust', say: 'words' };
      for (const o of plan.options) {
        if (o.action === 'cancel') continue;
        const b = h('button', { class: 'p05-alt', type: 'button', role: 'listitem' }, pi(ICON[o.action] || 'words', { size: 20 }), h('span', {}, o.label));
        pressable(b, () => this.planOption(o, plan));
        col.append(b);
      }
      body.append(col);
      return;
    }
    const input = h('input', { class: 'p05-ask-in', type: 'text', placeholder: '例: 空を青く', 'aria-label': '直したいことを言葉で', enterkeyhint: 'go' });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) this.P.instruct(input.value.trim()); });
    const mic = piButton('mic', { a11y: this.listening ? '聞くのをやめる' : '声で入れる', cls: `p05-mic ${this.listening ? 'on' : ''}`, onTap: () => { this.listening = !this.listening; this.refreshPanel(true); } });
    const send = piButton('check', { a11y: '手順にする', cls: 'p05-send', onTap: () => { if (input.value.trim()) this.P.instruct(input.value.trim()); } });
    const field = h('div', { class: `p05-ask ${this.listening ? 'listening' : ''}` }, this.listening ? h('span', { class: 'p05-listen' }, h('i'), h('i'), h('i'), h('i'), h('span', {}, '聞いています')) : input, mic, this.listening ? null : send);
    // 適用した案（同じ意図の手順が入っている物）は候補から外す
    const photo = S.project.photo;
    const intentOf = (t) => planFromText(t, photo)?.intent;
    const used = new Set(S.steps.filter((s) => s.on !== false && s.by).map((s) => intentOf(s.by)));
    const sug = chips(PROMPT_SUGGESTIONS.filter((t) => !used.has(intentOf(t))), { kind: 'suggestion', onChange: ([t]) => t && this.P.instruct(t) });
    sug.classList.add('p05-sugs');
    body.append(field, sug, h('p', { class: 'p05-foot' }, '写真は端末の外に送りません'));
  }
  planOption(o, plan) {
    if (o.action === 'say') { this.P.instruct(o.text); return; }
    this.P.reject();
    if (o.action === 'brush') { this.u.region = 'brush'; this.u.localKey = 'warmth'; this.selectTool('local'); return; }
    if (o.action === 'global_cool') { this.P.add({ kind: 'adjust', key: 'warmth', value: -30, source: 'ai', by: plan.text }); this.haptic('success'); }
  }

  // ---- 写真の上の指 ----
  bindCanvas() {
    const el = this.frameEl;
    let t = null, painting = false, held = false;
    const uvAt = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
      return this.gl ? this.gl.toSource(this.P.composed(), u, v) : [u, v];
    };
    el.addEventListener('pointerdown', (e) => {
      // 写真の右上のボタン・文字・カーブは自分で受ける（写真の長押しの比較にしない）
      if (e.target.closest?.('.p05-float, .p05-txt, .p05-curve.show')) return;
      try { el.setPointerCapture(e.pointerId); } catch { /* 合成の指 */ }
      if (this.u.tool === 'local' && this.u.region === 'brush') { painting = true; this.strokes = this.currentLocal()?.shape?.strokes?.slice() || []; this.addStroke(uvAt(e)); return; }
      if (this.u.tool === 'local' && this.u.region === 'radial') { const [x, y] = uvAt(e); this.radial = { x, y, r: this.radial?.r || 0.2 }; this.localDraft({}); this.dirty = true; painting = true; return; }
      if (this.u.tool === 'text') {
        // 文字の外を押したら選ぶのをやめる（長押しの比較は続けて使える）
        if (this.P.editing()?.kind === 'text') { if (this.P.state.draft) this.P.commitDraft(); this.P.endEdit(); }
      }
      held = false;
      t = setTimeout(() => { held = true; this.setCompare(true); }, 300);
    });
    el.addEventListener('pointermove', (e) => {
      if (!painting) return;
      if (this.u.region === 'brush') this.addStroke(uvAt(e));
      else { const [x, y] = uvAt(e); this.radial = { ...this.radial, x, y }; this.localDraft({}); }
    });
    const up = () => {
      clearTimeout(t);
      if (painting) {
        painting = false;
        const cur = this.currentLocal();
        if (!Object.values(cur?.params || this.P.state.draft?.params || {}).some(Boolean)) {
          // まだ効果を決めていない時は、塗った範囲だけを置く（効果を動かした時に手順になる）
          this.localDraft({ [this.u.localKey]: this.P.state.draft?.params?.[this.u.localKey] || 0 });
        } else this.localCommit();
        this.dirty = true;
        return;
      }
      if (held) this.setCompare(false);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  addStroke([x, y]) {
    this.strokes.push([x, y, 0.035]);
    this.gl?.setBrush(this.strokes);
    const cur = this.currentLocal();
    const params = cur?.params || this.P.state.draft?.params || {};
    this.P.setDraft({ kind: 'local', region: 'brush', shape: { strokes: this.strokes }, params, source: 'hand' });
    this.dirty = true;
  }

  // ---- 毎フレーム ----
  frame(now) {
    if (this.mode !== 'edit' || !this.gl) return;
    if (this.photo && this.gl && this._pv !== this.photo.version) { this._pv = this.photo.version; this.gl.setPhoto(this.photo); this.dirty = true; }
    const S = this.P.state;
    const st = this.P.composed();
    const compare = !!S.compare;
    // 写真の大きさ（舞台に収める）
    const area = this.frameEl.parentElement;
    const sw = area.clientWidth, sh = area.clientHeight;
    if (!sw || !sh) return;
    const ar = this.gl.outAspect(st, compare);
    let w = sw - 24, hh = w / ar;
    if (hh > sh - 24) { hh = sh - 24; w = hh * ar; }
    w = Math.round(w); hh = Math.round(hh);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(hh * dpr)) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(hh * dpr); this.dirty = true; }
    if (this.frameEl.style.width !== `${w}px`) { this.frameEl.style.width = `${w}px`; this.frameEl.style.height = `${hh}px`; }
    const glowing = this.u.tool === 'subject' && !S.steps.some((s) => s.kind === 'subject' && s.on !== false) && this.P.meta()?.subjects;
    const flashing = this.flashRegion && performance.now() < this.flashRegion.until;
    const eraseShow = this.u.tool === 'erase' && this.P.meta()?.passersby.some((p) => !st.erase.includes(p));
    const hinting = !!this.hintUntil && performance.now() < this.hintUntil && !S.steps.length;
    if (hinting !== !!this.wasHinting) { this.wasHinting = hinting; this.dirty = true; }
    if (this.histPending && performance.now() - (this.histAt || 0) >= 160) this.dirty = true;
    if (!this.dirty && !glowing && !flashing && !this.wasFlashing) return;
    this.wasFlashing = flashing;
    this.dirty = false;
    // 範囲の表示: 部分の道具で範囲を選んだ直後、塗っている間、消去の候補
    let showRegion = null;
    if (!compare && this.u.tool === 'local') {
      if (flashing) showRegion = { region: this.flashRegion.region, shape: this.radial };
      else if (this.showMask) showRegion = { region: this.u.region, shape: this.radial || { x: 0.5, y: 0.42, r: 0.2 } };
      else if (this.u.region === 'brush' && S.draft?.region === 'brush') showRegion = { region: 'brush' };
      else if (this.u.region === 'radial' && S.draft?.region === 'radial') showRegion = { region: 'radial', shape: this.radial };
    }
    if (this.u.region === 'brush' && this.u.tool === 'local') this.gl.setBrush(S.draft?.shape?.strokes || this.currentLocal()?.shape?.strokes || this.strokes || []);
    else { const b = st.locals.find((l) => l.region === 'brush'); if (b) this.gl.setBrush(b.shape?.strokes || []); }
    this.gl.draw(st, { compare, showRegion, glow: glowing && !compare ? 1 : 0, time: now / 1000 });
    if (eraseShow && !compare) this.drawEraseMarks(st); else this.overlayLayer.replaceChildren();
    this.drawGuides(st, compare);
    this.drawTexts(st, compare);
    this.drawCurve(compare);
    this.drawHist(compare);
    this.pill.textContent = compare ? '元の写真' : S.plan?.ok ? '案を表示中' : hinting ? '長押しで元の写真と比べられます' : '';
    this.pill.classList.toggle('show', !!this.pill.textContent);
    this.pill.classList.toggle('low', hinting && !compare && !S.plan?.ok);
  }
  drawGuides(st, compare) {
    const want = !compare && this.u.tool === 'crop';
    if (!want) { this.frameEl.classList.remove('grid'); return; }
    this.frameEl.classList.add('grid');
  }
  drawEraseMarks(st) {
    // 消せる人の位置に赤い枠（範囲の外接）
    const marks = [];
    const box = this.photo.boxes || {};
    for (const [k, b] of Object.entries(box)) {
      if (!b || st.erase.includes(k)) continue;
      const [x0, y0] = this.gl.toOutput(st, b[0], b[1]), [x1, y1] = this.gl.toOutput(st, b[2], b[3]);
      const pad = 0.014; marks.push(h('i', { class: 'p05-mark', style: { left: `${(Math.min(x0, x1) - pad) * 100}%`, top: `${(Math.min(y0, y1) - pad) * 100}%`, width: `${(Math.abs(x1 - x0) + pad * 2) * 100}%`, height: `${(Math.abs(y1 - y0) + pad * 2) * 100}%` } }));
    }
    this.overlayLayer.replaceChildren(...marks);
  }

  // ================================================================ シート
  openHistory() {
    const list = h('div', { class: 'inset p05-hist', role: 'list' });
    let handle = null;
    const draw = () => {
      const S = this.P.state;
      list.replaceChildren();
      if (!S.steps.length) { list.append(h('div', { class: 'row' }, h('span', { class: 'main' }, h('span', { class: 'title' }, '手順がここに並びます'), h('span', { class: 'subtitle' }, '道具で直すと、1つずつ残ります')))); return; }
      S.steps.forEach((s, i) => {
        const off = s.on === false;
        const name = stepName(s);
        const sub = s.source === 'ai' ? `「${s.by || ''}」から` : '自分で';
        // 使う・使わないはスイッチ。削除は取り消せるトーストを出す
        const sw = toggle({ checked: !off, label: `${name}を使う`, onChange: () => { this.P.toggle(i); this.haptic(); draw(); } });
        const del = piButton('trash', { a11y: `${name}を削除`, cls: 'p05-del', onTap: () => {
          this.P.remove(i); draw(); this.haptic('light');
          this.c.rt.effect({ type: 'toast', text: `『${name}』を削除しました`, icon: 'trash', undo: () => { this.P.undo(); draw(); } });
        } });
        // 値のある手順は押すとその道具で直せる（後の手順はそのまま）
        const canEdit = EDITABLE.has(s.kind) && !off;
        const main = h(canEdit ? 'button' : 'span', { class: 'main p05-hmain', type: canEdit ? 'button' : null, 'aria-label': canEdit ? `${name}を直す` : null },
          h('span', { class: 'title' }, name), h('span', { class: 'subtitle' }, off ? `使っていません・${sub}` : sub));
        if (canEdit) pressable(main, () => { handle?.close(); this.openStep(i); });
        list.append(h('div', { class: `row p05-hrow ${off ? 'off' : ''}`, role: 'listitem' },
          h('span', { class: 'lead sym p05-hicon' }, pi(KIND_ICON[s.kind] || 'adjust', { size: 18 })),
          main, del, sw));
      });
    };
    draw();
    const content = h('div', {}, section(list, { footer: '手順を押すと値を直せます。後の手順はそのまま残ります。スイッチを切った手順は書き出しに入りません。' }));
    handle = openSheet(this.overlay, { title: '編集の履歴', content, detents: ['mid', 'high'], detent: 'mid', closeButton: true });
    this.darkSheet(handle);
    this.historyHandle = handle;
  }

  /** 履歴の手順 i をその道具で開いて直す */
  openStep(i) {
    const s = this.P.state.steps[i]; if (!s) return;
    const tool = KIND_TOOL[s.kind];
    if (!tool || !this.toolBtns[tool]) return;
    if (s.kind === 'adjust') this.u.key = s.key;
    if (s.kind === 'curve') this.u.key = 'curve';
    if (s.kind === 'local') { this.u.region = s.region; this.u.localKey = Object.keys(s.params || {}).find((k) => LOCAL_KEYS.includes(k) && s.params[k]) || 'exposure'; }
    if (s.kind === 'text') this.u.textKey ||= 'font';
    if (this.u.tool !== tool) this.selectTool(tool);
    this.P.beginEdit(i);
    this.haptic();
    this.refreshPanel(true);
    this.dirty = true;
  }

  openExport() {
    const S = this.P.state;
    const opt = { format: 'jpeg', size: 'full', strip: true, keep: true };
    const st = this.P.composed();
    const ar = this.gl ? this.gl.outAspect(st) : this.photo.w / this.photo.h;
    const prev = renderThumb(S.project.photo, st, { long: 360 });
    const est = h('div', { class: 'p05-est num' });
    const upd = () => {
      const mb = estimateSize(opt.format, opt.size, ar);
      const long = EXPORT_SIZES.find((s) => s.key === opt.size).long;
      const dims = ar >= 1 ? `${long}×${Math.round(long / ar)}` : `${Math.round(long * ar)}×${long}`;
      est.replaceChildren(h('span', {}, `編集${active}か所・約${mb.toFixed(1)}MB`), h('span', {}, dims));
    };
    const active = S.steps.filter((s) => s.on !== false).length;
    upd();
    let handle = null;
    const rowT = (title, ctl, sub) => h('div', { class: 'row' }, h('span', { class: 'main' }, h('span', { class: 'title' }, title), sub ? h('span', { class: 'subtitle' }, sub) : null), ctl);
    const content = h('div', { class: 'p05-exp' },
      h('div', { class: 'p05-exp-prev' }, prev, h('div', { class: 'p05-exp-meta' }, h('b', {}, this.photo.info?.title || '写真'), est)),
      section(segment(EXPORT_FORMATS.map((f) => f.label), { value: 'JPEG', a11y: '形式', onChange: (_, i) => { opt.format = EXPORT_FORMATS[i].key; upd(); } }), { header: '形式' }),
      section(segment(EXPORT_SIZES.map((f) => f.label), { value: '原寸', a11y: '大きさ', onChange: (_, i) => { opt.size = EXPORT_SIZES[i].key; upd(); } }), { header: '大きさ' }),
      section(h('div', { class: 'inset' },
        rowT('元の写真を残す', toggle({ checked: true, label: '元の写真を残す', onChange: (v) => { opt.keep = v; } }), '編集した写真は別に保存します'),
        rowT('位置情報を消す', toggle({ checked: true, label: '位置情報を消す', onChange: (v) => { opt.strip = v; } }))), {}),
      h('div', { class: 'p05-exp-btns' },
        button({ label: '保存', variant: 'primary', block: true, onTap: () => {
          this.P.export({ format: opt.format, size: opt.size, keepOriginal: opt.keep, stripLocation: opt.strip });
          handle?.close();
          this.haptic('success');
          showToast(this.overlay, { text: '写真に保存しました', iconName: 'checkmark.circle' });
          setTimeout(() => this.P.close(), 450);
        } }),
        button({ label: '共有', variant: 'tertiary', iconName: 'square.and.arrow.up', block: true, onTap: () => this.c.exec('share:photo') })));
    handle = openSheet(this.overlay, { title: '書き出し', content, detents: ['high'], detent: 'high', modal: true, closeButton: true });
    this.darkSheet(handle);
  }

  /** 編集中のシートも暗い地に揃える（写真の色の見え方を変えないため） */
  darkSheet(handle) { if (!handle?.el) return; handle.el.classList.add('theme-dark'); handle.el.dataset.accent = this.rt.def.meta?.accent || 'blue'; }

  onCancel() {
    const S = this.P.state;
    if (!S.past.length) { this.P.close(); return; }
    const dlg = openDialog(this.overlay, {
      title: '変更を破棄しますか？', message: '開いてからの手順を消して、開いた時の状態に戻します。',
      buttons: [{ label: '編集を続ける', role: 'cancel' }, { label: '破棄', role: 'destructive', onTap: () => this.P.discard() }],
    });
    this.darkSheet(dlg);
  }
}

const KIND_ICON = { auto: 'auto', adjust: 'adjust', curve: 'curve', filter: 'filter', geom: 'crop', subject: 'subject', erase: 'erase', local: 'brush', text: 'text' };
const clamp01 = (v, m = 0) => Math.max(m, Math.min(1 - m, v));
function shortDate(ms) { const d = new Date(ms); return `${d.getMonth() + 1}月${d.getDate()}日`; }
