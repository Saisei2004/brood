// ランチャーの「作る」（§6.1・§6.4）の模擬: 話して頼む → ランチャーに作成中のアイコン（理解→組み立て→検査→配置）
// → AI からの質問（チップで答える）→ できたら新しい印・振動・知らせ → 開ける。
// 本物では PC の AI が定義を作る。模擬では、台本の make（{ app, name?, question? }）で決めた既存の小アプリの定義を「できた物」として出す。
import { h } from '../ui/dom.js';
import { button } from '../ui/kit.js';
import { openSheet, showToast } from '../ui/overlays.js';

const STEP_MS = 1500;   // 1 段の長さ（模擬。本物はふつう 1〜2 分）

export class MakeFlow {
  /** @param stage 舞台（apps・launcher・phone を使う） */
  constructor(stage) { this.stage = stage; this.state = 'idle'; this.words = ''; this.sheet = null; this.app = null; this.timers = []; }

  get listening() { return this.state === 'listening'; }

  /** 「作る」を押した: 話して頼むシート */
  open() {
    const st = this.stage, overlay = st.phone.layers.overlay;
    this.words = '';
    this.state = 'listening';
    this.tx = h('p', { class: 'make-tx placeholder' }, '聞いています…');
    const body = h('div', { class: 'make' },
      h('div', { class: 'make-q' }, 'どんな小アプリが欲しいですか？'),
      h('div', { class: 'make-hint' }, '話すか書いて頼んでください。足りない所はあとで質問します。'),
      h('div', { class: 'make-listen', 'aria-live': 'polite' }, h('span', { class: 'wave', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), this.tx));
    this.ask = button({ label: '頼む', variant: 'primary', block: true, state: 'disabled', disabledReason: '作りたい物を話してください' });
    this.foot = h('div', { class: 'make-foot' }, this.ask);
    this.sheet = openSheet(overlay, { title: '作る', titleCenter: true, content: body, detents: ['high'], detent: 'high', cancel: true, footer: this.foot, onClose: () => { if (this.state === 'listening') this.state = 'idle'; this.sheet = null; } });
    this.sheet.el.dataset.accent = 'graphite';   // ランチャーの「作る」と同じ墨色（小アプリの色を持たない）
  }

  /** 話した言葉（台本の say）: 文字起こしを出し、「頼む」を押せるようにする */
  hear(text) {
    this.words += (this.words ? '。' : '') + text;
    this.tx.textContent = this.words;
    this.tx.classList.remove('placeholder');
    const ask = button({ label: '頼む', variant: 'primary', block: true, onTap: () => this.submit() });
    this.ask.replaceWith(ask); this.ask = ask;
  }

  /** 頼んだ: シートを閉じ、ランチャーに作成中のアイコンを置いて段を進める */
  submit() {
    const st = this.stage, cfg = st.makeConfig || {};
    const src = st.allApps.find((a) => a.id === (cfg.app || 'meal_log') && a.def) || st.allApps.find((a) => a.def);
    this.sheet?.close();
    this.state = 'building';
    st.log('note', `作る: 「${this.words}」→ ${src.id} の定義で模擬`);
    const a = { ...src, name: cfg.name || src.name, status: 'building', stage: 0, new: false, records: undefined,
      question: cfg.question || { text: '通知は要りますか？', choices: ['昼と夜だけ', '要らない'] } };
    a.onAnswer = (v) => this.answered(v);
    this.app = a;
    st.apps.push(a);
    st.launcher.redraw();
    showToast(st.phone.layers.overlay, { text: `${a.name}を作り始めました`, iconName: 'info.circle' });
    // 理解 → 組み立て（ここで質問。答えるまで先へ進まない）
    this.later(STEP_MS, () => { a.stage = 1; a.asking = true; st.launcher.redraw(); });
  }

  answered(v) {
    const st = this.stage, a = this.app;
    if (!a || !a.asking) return;
    a.asking = false; a.answer = v;
    st.log('note', `質問への答え: ${v}`);
    this.later(700, () => { st.launcher.closeSheet?.(); showToast(st.phone.layers.overlay, { text: '答えを伝えました。続けて作ります', iconName: 'checkmark.circle' }); });
    this.later(700 + STEP_MS, () => { a.stage = 2; st.launcher.redraw(); });
    this.later(700 + STEP_MS * 2, () => { a.stage = 3; st.launcher.redraw(); });
    this.later(700 + STEP_MS * 3, () => {
      a.status = 'ready'; a.new = true; delete a.stage; delete a.question;
      this.state = 'done';
      st.launcher.redraw();
      st.phone.haptic();
      showToast(st.phone.layers.overlay, { text: `${a.name}ができました`, iconName: 'checkmark.circle' });
    });
  }

  later(ms, fn) { const scale = this.stage.scriptSpeed || 1; this.timers.push(setTimeout(fn, ms / scale)); }
  dispose() { this.timers.forEach(clearTimeout); this.timers = []; }
}

