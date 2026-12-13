// 修正モード（§6.5）: 部品に触れながら話す → 変更の案（✓/✕・前後の比較）→ 適用で定義が書き変わり画面が変わる。
// 本物では AI が案を作る。模擬では、触れた部品と話した言葉から、決まった型の案を作る（proposalsFrom）。
import { h, icon, pressable } from '../ui/dom.js';
import { button } from '../ui/kit.js';
import { openSheet, showToast } from '../ui/overlays.js';

export class EditMode {
  constructor({ phone, stage }) {
    this.phone = phone; this.stage = stage;
    this.active = false;
    this.touched = [];   // [{el, item, n}]
    this.words = '';
  }

  enter() {
    const { layers } = this.phone;
    const view = this.stage.view;
    if (!view) return;
    // 記録中（T04・カメラの記録）は修正モードに入れない。停止・ロックが効かなくなるため（CRITIQUE-r2 U-15）
    const scr = view.visibleScreenEl?.();
    if (scr?.matches?.('.t04') || scr?.querySelector?.('.t04') || view.rt.nodes?.get?.('run')?.out?.state === 'recording') {
      showToast(this.phone.layers.overlay, { text: '記録を終えてから直せます', iconName: 'info.circle' });
      return;
    }
    this.active = true;
    view.editMode = this;
    view.rt.frozen = true;
    this.touched = []; this.words = ''; this.changes = 0; this.beforeEl = null;
    this.frame = h('div', { class: 'edit-frame' });
    // 小アプリの「完了」と取り違えないよう、モードを抜ける言葉にする（CRITIQUE-r2 U-15）
    const done = h('button', { 'aria-label': '修正を終える' }, '終える');
    pressable(done, () => this.exit());
    // 前と比べる: 押している間だけ、適用する前の画面を見せる（適用した後に出る）
    this.cmpBtn = h('button', { class: 'eb-cmp', 'aria-label': '押している間、前の画面を見せる', style: { display: 'none' } }, '前と比べる');
    const showBefore = (on) => { if (!this.beforeEl) return; this.beforeEl.style.display = on ? '' : 'none'; this.cmpBtn.classList.toggle('on', on); };
    this.cmpBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); showBefore(true); });
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) this.cmpBtn.addEventListener(t, () => showBefore(false));
    this.bandText = h('span', { class: 'eb-text' }, '修正中', h('small', {}, '直したい所を押しながら話してください'));
    this.band = h('div', { class: 'edit-band', role: 'status' }, this.bandText, this.cmpBtn, done);
    // 帯の分だけ小アプリを縮めて下げる（帯が上の操作を隠さない）
    this.phone.phone.classList.add('mode-edit');
    this.marks = h('div', { style: { position: 'absolute', inset: '0', pointerEvents: 'none' } });
    layers.mode.append(this.frame, this.marks, this.band);
    // 触れた部品を拾う（アプリの操作は止める）
    this.capture = (e) => {
      const part = e.target.closest('[data-part]');
      e.stopPropagation(); e.preventDefault();
      if (e.type !== 'pointerdown' || !part) return;
      this.touch(part);
    };
    for (const t of ['pointerdown', 'pointerup', 'click']) layers.app.addEventListener(t, this.capture, true);
  }

  exit() {
    const { layers } = this.phone;
    for (const t of ['pointerdown', 'pointerup', 'click']) layers.app.removeEventListener(t, this.capture, true);
    layers.mode.replaceChildren();
    this.transcriptEl = null;
    this.beforeEl = null;
    this.phone.phone.classList.remove('mode-edit');
    this.active = false;
    if (this.stage.view) { this.stage.view.editMode = null; this.stage.view.rt.frozen = false; }
  }

  /** 部品に触れた: 輪郭と名前の札（複数なら番号） */
  touch(part) {
    if (this.touched.some((t) => t.el === part)) return;
    const n = this.touched.length + 1;
    this.touched.push({ el: part, item: part._item, n });
    this.drawMarks();
  }
  /** 上の帯の 2 行目（案内・選んだ所・聞き返し）。null で初めの案内に戻す */
  setHint(text) {
    const small = this.bandText?.querySelector('small');
    if (small) small.textContent = text || '直したい所を押しながら話してください';
  }
  drawMarks() {
    const pr = this.phone.phone.getBoundingClientRect(), k = pr.width / 402;
    this.marks.replaceChildren();
    for (const t of this.touched) {
      const r = t.el.getBoundingClientRect();
      const x = (r.left - pr.left) / k, y = (r.top - pr.top) / k, w = r.width / k, hh = r.height / k;
      this.marks.append(h('div', { class: 'part-outline', style: { left: `${x - 4}px`, top: `${y - 4}px`, width: `${w + 8}px`, height: `${hh + 8}px` } }));
      // 部品の名前は中身の上に重ねず、上の帯の 2 行目に出す。2 つ以上触った時だけ、輪郭の角に番号の丸
      if (this.touched.length > 1) this.marks.append(h('div', { class: 'part-tag', style: { left: `${x - 4}px`, top: `${y - 4}px` }, 'aria-hidden': 'true' }, h('b', {}, String(t.n))));
    }
    const names = this.touched.map((t) => `${this.touched.length > 1 ? `${t.n} ` : ''}${t.el.dataset.partLabel || '部品'}`).join('・');
    this.setHint(names ? `選んだ所: ${names}` : null);
  }

  /** 話している（台本の say）: 下に文字起こしを流す */
  hear(text, { final = true } = {}) {
    this.words += (this.words ? '。' : '') + text;
    if (!this.transcriptEl) {
      this.transcriptEl = h('div', { class: 'transcript', 'aria-live': 'polite' }, h('span', { class: 'wave', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), h('span', { class: 'tx' }));
      this.phone.layers.mode.append(this.transcriptEl);
    }
    this.transcriptEl.querySelector('.tx').textContent = this.words;
    clearTimeout(this._propose);
    if (final) this._propose = setTimeout(() => this.propose(), 900);
  }

  propose() {
    const rt = this.stage.view.rt;
    const props = proposalsFrom(rt.def, this.touched, this.words, this.stage.view);
    this.transcriptEl?.remove(); this.transcriptEl = null;
    if (!props.length) { this.setHint('もう少し具体的に話してください'); this.words = ''; return; }
    const picks = props.map(() => true);
    const body = h('div', { class: 'proposal' });
    const listEl = h('div');
    props.forEach((p, i) => {
      const yes = h('button', { class: 'yes on', 'aria-label': '採用' }, icon('checkmark'));
      const no = h('button', { class: 'no', 'aria-label': '採用しない' }, icon('xmark'));
      const set = (v) => { picks[i] = v; yes.classList.toggle('on', v); no.classList.toggle('on', !v); renderCompare(); };
      pressable(yes, () => set(true)); pressable(no, () => set(false));
      // 定義の場所（p.path）は利用者に見せない。解説パネルと PC に送る記録にだけ残す（§13.4）
      listEl.append(h('div', { class: 'pr-item' }, h('span', { class: 'pr-n' }, String(i + 1)), h('span', { class: 'pr-text' }, p.text, p.effect ? h('small', {}, p.effect) : null), h('span', { class: 'pr-yn' }, yes, no)));
      this.stage.log?.('note', `案${i + 1}: ${p.path}`, rt.t);
    });
    const compare = h('div', { class: 'compare' });
    const renderCompare = () => {
      const src = this.stage.view.visibleScreenEl();
      compare.replaceChildren(thumb('前', src, null), thumb('後', src, (root) => props.forEach((p, i) => picks[i] && p.preview?.(root))));
    };
    const apply = button({ label: '適用', variant: 'primary', onTap: () => { sheet.close(); this.apply(props.filter((_, i) => picks[i])); } });
    // 「話し直す」＝触れた部品は残したまま、言葉だけ言い直す。全部やめるのは右上の ×（適用しない）
    const cancel = button({ label: '話し直す', variant: 'secondary', onTap: () => { sheet.close(); this.words = ''; } });
    body.append(listEl, compare, h('div', { class: 'pr-actions' }, cancel, apply));
    // 案のシートを開いている間は、帯と札を隠す（シートの見出しと前後の比較が隠れないように）
    this.band.style.opacity = '0'; this.marks.style.opacity = '0';
    const sheet = openSheet(this.phone.layers.overlay, { title: '変更の案', titleCenter: true, content: body, detents: ['high', 'mid'], detent: 'high', modal: true, onClose: () => { this.band.style.opacity = ''; this.marks.style.opacity = ''; } });
    renderCompare();
  }

  apply(chosen) {
    if (!chosen.length) return;
    const view = this.stage.view, rt = view.rt;
    const before = JSON.stringify(rt.def);
    // 前と比べる用に、適用する前の画面を写しておく（小アプリの層に重ね、押している間だけ見せる）
    const src = view.visibleScreenEl();
    if (src && !this.beforeEl) {
      const clone = cloneScreen(src);
      clone.classList.add('before-snap');
      this.beforeEl = h('div', { class: 'before-wrap', style: { display: 'none' }, 'aria-hidden': 'true' }, clone, h('span', { class: 'before-tag' }, '変更前'));
      this.phone.layers.app.append(this.beforeEl);
    }
    for (const p of chosen) p.apply(rt.def);
    rt.def.meta.version = (rt.def.meta.version || 1) + 1;
    this.stage.onDefinitionChanged?.(rt.def);
    view.rerender();
    this.touched = []; this.words = ''; this.drawMarks();
    this.changes += chosen.length;
    this.updateBand();
    // §6.5: 適用後 30 秒は「元に戻す」
    showToast(this.phone.layers.overlay, { text: '変更しました', ms: 30000, action: { label: '元に戻す', onTap: () => {
      const old = JSON.parse(before); for (const k of Object.keys(rt.def)) delete rt.def[k]; Object.assign(rt.def, old);
      this.stage.onDefinitionChanged?.(rt.def); view.rerender();
      this.changes = Math.max(0, this.changes - chosen.length); this.updateBand();
      showToast(this.phone.layers.overlay, { text: '元に戻しました', iconName: 'arrow.uturn.backward' });
    } } });
  }
  updateBand() {
    if (!this.bandText) return;
    this.bandText.replaceChildren(this.changes ? `修正中・${this.changes}件変更済み` : '修正中', h('small', {}, this.changes ? '押している間は前の画面' : '直したい所を押しながら話してください'));
    this.cmpBtn.style.display = this.changes && this.beforeEl ? '' : 'none';
    if (!this.changes && this.beforeEl) { this.beforeEl.remove(); this.beforeEl = null; }
  }
}

function thumb(label, srcEl, tweak) {
  const box = h('div', { class: 'thumb' });
  if (srcEl) {
    const clone = cloneScreen(srcEl);
    const wrap = h('div', {}, clone);
    // 外側の幅から縮尺を決める（描いた後で）
    requestAnimationFrame(() => { wrap.style.transform = `scale(${box.clientWidth / 402})`; });
    // 画面の要素が持つ部品の印（_item）は複製に移らないので、札の名前で探す
    tweak?.(clone);
    box.append(wrap);
  }
  return h('figure', {}, h('figcaption', {}, label), box);
}

/** 画面を写す。canvas（地図・カメラ・グラフ）は中身の絵も写す（cloneNode では空になるため） */
function cloneScreen(srcEl) {
  const clone = srcEl.cloneNode(true);
  clone.classList.remove('push-enter', 'fade-enter', 'push-under');
  clone.querySelector(':scope > .perm-gate')?.remove();
  const a = srcEl.querySelectorAll('canvas'), b = clone.querySelectorAll('canvas');
  a.forEach((cv, i) => { try { const d = b[i]; d.width = cv.width; d.height = cv.height; d.getContext('2d')?.drawImage(cv, 0, 0); } catch { /* WebGL など */ } });
  return clone;
}

// ---------- 案を作る（模擬の AI）----------
// 案の文は利用者の言葉で書く（§13.4）。「screens.start.body[1]」のような定義の場所は p.path に入れ、画面には出さない。
const COLORS = { 青緑: 'teal', 青: 'blue', 緑: 'green', 赤: 'red', 橙: 'orange', オレンジ: 'orange', 黄: 'yellow', 茶: 'brown', 灰: 'gray', 水色: 'cyan', ピンク: 'pink', 紺: 'indigo' };

function findItemPath(def, item) {
  for (const [sid, sd] of Object.entries(def.screens || {})) {
    const i = (sd.body || []).indexOf(item);
    if (i >= 0) return { sid, i, list: sd.body };
    // 型が写しを作った部品（{...item}）は、中身が同じ物を探す
    const j = (sd.body || []).findIndex((b) => b && item && b.type === item.type && b.label === item.label && b.source === item.source && b.text === item.text && b.value === item.value);
    if (j >= 0) return { sid, i: j, list: sd.body };
  }
  return null;
}

export function proposalsFrom(def, touched, words, view) {
  const out = [];
  const w = words.replace(/\s/g, '');
  const parts = w.split(/。|、|あと|それから|それと/).filter(Boolean);
  const target = (n) => touched[n] || touched[0];
  let used = 0;
  for (const s of parts) {
    const t = target(used);
    const loc = t ? findItemPath(def, t.item) : null;
    const name = t?.el.dataset.partLabel || '';
    const what = partWords(name);
    const where = loc ? screenWords(def, loc.sid, view) : '';
    if (/(要らない|いらない|消して|なくして|消す)/.test(s) && loc) {
      const item = loc.list[loc.i];
      out.push({ text: `${where}${what}を消す`, path: `screens.${loc.sid}.body[${loc.i}] を削除`, apply: (d) => { const l = findItemPath(d, item); if (l) l.list.splice(l.i, 1); }, preview: (root) => hideByLabel(root, name) });
      used++; continue;
    }
    const ren = /「(.+?)」に(して|変えて|変更)/.exec(s);
    if (ren && loc) {
      const item = loc.list[loc.i];
      out.push({ text: `${what}の名前を「${ren[1]}」にする`, effect: where ? `${where.replace(/から$/, 'で')}表示が「${ren[1]}」に変わります` : null, path: `screens.${loc.sid}.body[${loc.i}].label`, apply: (d) => { const l = findItemPath(d, item); if (l) l.list[l.i].label = ren[1]; }, preview: (root) => relabel(root, name, ren[1]) });
      used++; continue;
    }
    if (/(新しい順|最近使った順|古い順|名前順)/.test(s)) {
      const order = /古い順/.test(s) ? 'asc' : 'desc';
      const lists = Object.entries(def.screens || {}).flatMap(([sid, sd]) => (sd.body || []).map((b, i) => ({ sid, i, b }))).filter((x) => x.b.type === 'ui.list');
      const l = (t && t.item?.type === 'ui.list' && findItemPath(def, t.item)) ? lists.find((x) => x.b === findItemPath(def, t.item).list[findItemPath(def, t.item).i]) : lists[0];
      if (l) {
        const col = /名前順/.test(s) ? 'name' : /最近使った/.test(s) ? 'last_used_at' : 'created_at';
        const src = String(l.b.source).replace(/\s+order by .*$/, '') + ` order by ${col} ${/名前順/.test(s) ? 'asc' : order}`;
        out.push({ effect: '次に開いた時から、この順で並びます', text: `一覧を${/名前順/.test(s) ? '名前の順' : /古い順/.test(s) ? '古い順' : '新しい順'}に並べる`, path: `screens.${l.sid}.body[${l.i}].source = "${src}"`, apply: (d) => { d.screens[l.sid].body[l.i].source = src; } });
      }
      continue;
    }
    const color = Object.keys(COLORS).find((k) => s.includes(k + '色') || s.includes(k + 'に'));
    if (color && /(色|に)/.test(s)) {
      out.push({ text: `アプリの色を${color}にする`, effect: 'ボタン・選んだタブ・印の色が変わります', path: `meta.accent = ${COLORS[color]}`, apply: (d) => { d.meta.accent = COLORS[color]; }, preview: (root) => root.setAttribute('data-accent', COLORS[color]) });
      continue;
    }
    if (/(大きく|目立つ)/.test(s) && loc) {
      const item = loc.list[loc.i];
      out.push({ text: `${what}をいちばん目立つボタンにする`, effect: `${where.replace(/から$/, 'の')}下の端に、色の付いた大きなボタンで出ます`, path: `screens.${loc.sid}.body[${loc.i}].role = primary`, apply: (d) => { const l = findItemPath(d, item); if (l) l.list[l.i].role = 'primary'; } });
      used++; continue;
    }
  }
  return out;
}
/** 部品の札（「ボタン: 自由モード」）→ 人の言葉（「『自由モード』のボタン」） */
function partWords(label) {
  const m = /^(.+?):\s*(.+)$/.exec(label || '');
  if (!m) return label ? `「${label}」` : 'この部品';
  return `「${m[2]}」の${m[1]}`;
}
/** 画面 ID → 「『始める』の画面から」（タブの名前・画面の題。分からなければ「この画面から」） */
function screenWords(def, sid, view) {
  const root = Object.values(def.screens || {}).find((sd) => sd.type === 'tabs');
  const tab = root?.tabs?.find((t) => t.screen === sid);
  let name = tab?.label || (typeof def.screens?.[sid]?.title === 'string' && !def.screens[sid].title.includes('${') ? def.screens[sid].title : '');
  if (!name && view?.currentScreen?.() === sid) name = view.visibleScreenEl()?.querySelector('.large-title, .nav-title')?.childNodes[0]?.textContent?.trim() || '';
  return name ? `「${name}」の画面から` : 'この画面から';
}
function hideByLabel(root, label) { for (const el of root.querySelectorAll('[data-part-label]')) if (el.dataset.partLabel === label) el.style.display = 'none'; }
function relabel(root, label, text) { for (const el of root.querySelectorAll('[data-part-label]')) if (el.dataset.partLabel === label) { const t = el.querySelector('.title, .label'); if (t) t.textContent = text; } }
