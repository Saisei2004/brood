// ランチャーの「作る」（§6.1・§6.4）: 話すか書いて頼む → ランチャーに作成中のアイコン（理解→組み立て→検査→配置）
// → AI からの質問（チップで答える。2 個まで）→ できたら新しい印・振動・知らせ → 開ける。
// 生成は PC（serve.mjs の POST /api/make → gen/make.mjs）が本当に行う。段は PC から届く進み具合で進む。
// 失敗したら、何が駄目だったかを人の言葉で出し、「言い直す」で頼み直せる。
// 再生（撮影・動画用）: ?gen=replay、または台本の make: {fixture: 名前}。fixtures/gen/<名前>.json（PC の生成の記録と同じ形）の
//   出来事を、記録した時刻どおりに流す（make.time_scale で速さを変えられる。質問は答えるまで止まる）。
import { drawAssist, matchApps } from '../host/assist.js';
import { h } from '../ui/dom.js';
import { button } from '../ui/kit.js';
import { openSheet, showToast } from '../ui/overlays.js';
import { parseDefinition } from '../core/loader.js';

const q = new URLSearchParams(location.search);

export class MakeFlow {
  /** @param stage 舞台（apps・launcher・phone を使う） */
  constructor(stage) { this.stage = stage; this.state = 'idle'; this.words = ''; this.sheet = null; this.app = null; this.timers = []; }

  get listening() { return this.state === 'listening'; }
  get replaying() { const cfg = this.stage.makeConfig || {}; return q.get('gen') === 'replay' || !!cfg.fixture; }

  /** 「作る」を押した: 話して（書いて）頼むシート。again は言い直しの時の前の言葉 */
  open(again = '') {
    const st = this.stage, overlay = st.phone.layers.overlay;
    this.words = again;
    this.state = 'listening';
    this.tx = h('p', { class: `make-tx ${again ? '' : 'placeholder'}` }, again || '聞いています…');
    this.input = h('textarea', { class: 'make-input', rows: 2, placeholder: '書いて頼む', 'aria-label': '書いて頼む' });
    this.input.addEventListener('input', () => { this.words = this.input.value.trim(); this.tx.textContent = this.words || '聞いています…'; this.tx.classList.toggle('placeholder', !this.words); this.#askButton(); });
    const body = h('div', { class: 'make' },
      h('div', { class: 'make-q' }, again ? 'どう言い直しますか？' : 'どんな小アプリが欲しいですか？'),
      h('div', { class: 'make-hint' }, '話すか書いて頼んでください。足りない所はあとで質問します。'),
      h('div', { class: 'make-listen', 'aria-live': 'polite' }, h('span', { class: 'wave', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), this.tx),
      this.input);
    this.ask = button({ label: '頼む', variant: 'primary', block: true, state: 'disabled', disabledReason: '作りたい物を話してください' });
    this.foot = h('div', { class: 'make-foot' }, this.ask);
    this.sheet = openSheet(overlay, { title: '作る', titleCenter: true, content: body, detents: ['high'], detent: 'high', cancel: true, footer: this.foot, onClose: () => { if (this.state === 'listening') this.state = 'idle'; this.sheet = null; } });
    this.sheet.el.dataset.accent = 'graphite';   // ランチャーの「作る」と同じ墨色（小アプリの色を持たない）
    if (again) { this.input.value = again; this.#askButton(); }
  }

  #askButton() {
    const ok = !!this.words;
    const b = ok ? button({ label: '頼む', variant: 'primary', block: true, onTap: () => this.submit() }) : button({ label: '頼む', variant: 'primary', block: true, state: 'disabled', disabledReason: '作りたい物を話してください' });
    this.ask.replaceWith(b); this.ask = b;
  }

  /** 話した言葉（台本の say）: 文字起こしを出し、「頼む」を押せるようにする */
  hear(text) {
    this.words += (this.words ? '。' : '') + text;
    this.tx.textContent = this.words;
    this.tx.classList.remove('placeholder');
    this.#askButton();
  }

  /** 頼んだ: シートを閉じ、ランチャーに作成中のアイコンを置いて、PC の生成（か記録の再生）を始める */
  submit() {
    const st = this.stage;
    // 作る前に、もう並んでいる近い物を出す（開く・元に改造・それでも新しく作る）
    if (!this.noSuggest && this.sheet && !this.replaying) {
      const near = matchApps(st.apps, this.words);
      if (near.length && near[0].score >= 4) {
        const body = this.sheet.el.querySelector('.make');
        const r = { kind: 'suggest', text: this.words, candidates: near.map((x) => x.app), reply: `もう近い物があります。「${near[0].app.name}」を元に改造することもできます。`, by: 'rule' };
        drawAssist(st, r, { body, foot: this.foot, close: () => this.sheet?.close() });
        this.noSuggest = true;   // 「それでも新しく作る」で開き直した時は聞かない
        return;
      }
    }
    this.noSuggest = false;
    this.sheet?.close();
    this.state = 'building';
    const a = { id: `making_${Date.now().toString(36)}`, name: '作成中', icon: 'hammer', accent: 'blue', status: 'building', stage: 0, new: false, words: this.words };
    a.onAnswer = (v) => this.answered(v);
    this.app = a;
    st.apps.push(a);
    st.launcher.redraw();
    st.log('note', `作る: 「${this.words}」${this.replaying ? '（記録の再生）' : ''}`);
    showToast(st.phone.layers.overlay, { text: '作り始めました', iconName: 'info.circle' });
    if (this.replaying) this.#replay();
    else this.#post({ text: this.words, base: this.base || undefined });
    this.base = null;
  }

  // ---- PC の生成（本物）----
  async #post(body) {
    try {
      const res = await fetch('/api/make', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok || !res.body) throw new Error(`PC が応えません（${res.status}）`);
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) this.#on(JSON.parse(line)); }
      }
    } catch (e) {
      this.#on({ type: 'failed', stage: this.app?.stage ?? 0, reason: 'PCにつながりませんでした', detail: String(e.message || e) });
    }
  }

  // ---- 記録の再生（撮影用）----
  async #replay() {
    const cfg = this.stage.makeConfig || {};
    const name = cfg.fixture || q.get('gen_fixture') || 'showcase';
    let rec;
    try { rec = await fetch(`/fixtures/gen/${name}.json`).then((r) => { if (!r.ok) throw new Error(`記録がありません: ${name}`); return r.json(); }); }
    catch (e) { this.#on({ type: 'failed', stage: 0, reason: '再生する記録がありません', detail: String(e.message) }); return; }
    const scale = Number(cfg.time_scale || q.get('gen_speed') || 1);
    const evs = rec.events || [];
    let last = 0;
    for (const e of evs) {
      if (e.type === 'answers') { last = e.t; continue; }   // 答えは利用者が押した時に出す
      await this.#wait((e.t - last) / scale);
      last = e.t;
      if (this.state === 'idle') return;
      if (e.type === 'questions') { this.#on(e); await new Promise((r) => { this.resume = r; }); continue; }
      this.#on(e.type === 'done' ? { ...e, yaml: e.yaml ?? rec.yaml } : e);
    }
  }
  #wait(ms) { return new Promise((r) => this.later(Math.max(0, ms), r)); }

  /** PC（か記録）から届いた進み具合 */
  #on(e) {
    const st = this.stage, a = this.app;
    if (!a) return;
    if (e.job) this.job = e.job;
    if (e.type === 'stage') { a.stage = e.stage; a.retry = 0; st.launcher.redraw(); st.log('note', `作る: ${e.label}の段`); }
    if (e.type === 'plan' && e.name) { a.name = e.name; a.about = e.summary; st.launcher.redraw(); }
    if (e.type === 'retry') { a.retry = e.n; st.log('note', `検査の指摘を直しています（${e.n}回目）: ${(e.errors || [])[0] || ''}`); st.launcher.redraw(); }
    if (e.type === 'questions') {
      this.questions = e.questions || []; this.answers = [];
      this.state = 'asking';
      this.#askNext();
    }
    if (e.type === 'done') this.#done(e);
    if (e.type === 'failed') this.#failed(e);
  }

  #askNext() {
    const a = this.app, st = this.stage;
    const qn = this.questions[this.answers.length];
    a.question = qn ? { text: qn.text, choices: qn.choices } : null;
    a.answer = null;
    a.asking = !!qn;
    st.launcher.redraw();
    if (qn) st.log('note', `AI からの質問: ${qn.text}`);
  }

  answered(v) {
    const st = this.stage, a = this.app;
    if (!a || !a.asking) return;
    a.asking = false; a.answer = v;
    this.answers.push(v);
    st.log('note', `質問への答え: ${v}`);
    if (this.answers.length < this.questions.length) {
      // 次の問いを同じシートで（少し間を置いて差し替える）
      this.later(500, () => { st.launcher.closeSheet?.(); this.#askNext(); this.later(250, () => st.launcher.openBuilding?.(a)); });
      return;
    }
    this.state = 'building';
    delete a.question;
    this.later(600, () => { st.launcher.closeSheet?.(); showToast(st.phone.layers.overlay, { text: '答えを伝えました。続けて作ります', iconName: 'checkmark.circle' }); });
    st.launcher.redraw();
    if (this.replaying) this.resume?.();
    else this.#post({ job: this.job, answers: this.answers });
  }

  #done(e) {
    const st = this.stage, a = this.app;
    // コード小アプリ（route: bundle）: 定義の YAML は無く、配置済みの目録が来る
    if (e.app?.kind === 'bundle') {
      const info = e.app;
      Object.assign(a, { id: info.id, kind: 'bundle', name: info.name, icon: info.icon || 'square.grid.2x2', accent: info.accent || 'gray', about: info.about || '', bundle: info.bundle || {}, status: 'ready', new: true, generated: true });
      delete a.stage; delete a.question; delete a.asking; delete a.retry;
      for (const x of st.apps) if (x !== a) x.new = false;
      st.allApps.push(a);
      this.state = 'done';
      st.launcher.redraw(); st.phone.haptic();
      showToast(st.phone.layers.overlay, { text: `${a.name}ができました`, iconName: 'checkmark.circle' });
      st.log('note', `作る: できました（コード小アプリ ${a.id}・版 ${info.version ?? '—'}）`);
      return;
    }
    const res = parseDefinition(e.yaml || '');
    if (!res.def) { this.#failed({ reason: 'できた定義を読めませんでした', detail: '' }); return; }
    const m = res.def.meta || {};
    const info = e.app || {};
    Object.assign(a, { id: info.id || m.id, name: m.name, icon: m.icon, accent: m.accent, about: m.description, def: res.def, text: e.yaml, valid: res.ok, errors: res.errors, status: 'ready', new: true, generated: true });
    delete a.stage; delete a.question; delete a.asking; delete a.retry;
    for (const x of st.apps) if (x !== a) x.new = false;
    this.state = 'done';
    st.launcher.redraw();
    st.phone.haptic();
    showToast(st.phone.layers.overlay, { text: `${a.name}ができました`, iconName: 'checkmark.circle' });
    st.log('note', `作る: できました（${a.id}）`);
  }

  #failed(e) {
    const st = this.stage, a = this.app;
    Object.assign(a, { status: 'failed', failReason: e.reason || '作れませんでした', failDetail: e.detail || '', failStage: e.stage ?? a.stage ?? 0, onRetry: () => this.retry(a), onRemove: () => this.remove(a) });
    delete a.asking; delete a.question;
    this.state = 'failed';
    st.launcher.redraw();
    showToast(st.phone.layers.overlay, { text: `作れませんでした。${a.failReason}`, iconName: 'exclamationmark.triangle' });
    st.log('warn', `作る: 失敗（${a.failReason}）${e.detail ? ` ${String(e.detail).slice(0, 200)}` : ''}`);
  }

  /** 言い直す: 失敗したアイコンを消し、前の言葉を入れた「作る」を開く */
  retry(a) { this.remove(a); this.open(a.words || ''); }
  remove(a) { const st = this.stage; const i = st.apps.indexOf(a); if (i >= 0) st.apps.splice(i, 1); st.launcher.closeSheet?.(); st.launcher.redraw(); if (this.app === a) { this.app = null; this.state = 'idle'; } }

  later(ms, fn) { const scale = this.stage.scriptSpeed || 1; this.timers.push(setTimeout(fn, ms / scale)); }
  dispose() { this.timers.forEach(clearTimeout); this.timers = []; }
}
