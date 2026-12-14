// 台本の再生（scenarios/*.json）。指の丸（押した跡・ドラッグの軌跡）で UI を動かし、話した言葉は字幕に出す。
//
// 台本は動作の配列。1 つの動作は次のどれか:
//   {tap: "<対象>"}                 対象を押す（指の丸が出る）
//   {longPress: "<対象>", ms?: 700}  長押し
//   {drag: "<対象>", dx?: 0, dy?: -300, ms?: 500}  ドラッグ（軌跡が残る）
//   {touch: "<対象>"}               修正モードで部品に触れる
//   {type: "<対象>", text: "…", enter?: true, ms?: 70}  文字の欄を押して 1 字ずつ打つ（enter で確定＝Enter と送信）
//   {say: "スタート"}               話す（字幕。小アプリの声の入力・修正モード・録画モードへ渡る）
//   {wait: 800}                     実時間で待つ（模擬の時計も進む）
//   {advanceSim: 5000}              模擬の時計だけ早送り（画面は 30fps 相当で追従）
//   {until: "<式>", timeout?: 20000} 式が真になるまで待つ（例 "sets.state == 'active'"、"screen == 'set_summary'"、"make == 'done'"）
//   {note: "説明"}                  解説パネルに出す
//   {shot: "名前"}                  撮影の合図（Playwright が window.__shot を見て撮る）
//   {mode: "edit"|"record"|"none"} {home: true} {theme: "dark"} {speed: 2}
//   {perm: "ask"|"granted"|"denied"}（権限の初めの状態。ask＝初めて開いた時）  {offline: "7:12"|false}（オフラインの帯）
//   台本の頭に {"perm": "ask", "offline": "7:12"} と書いても同じ（"steps" と並べる）
//   台本の頭の {"rec": "walk_evening"} か {"rec": {"<アプリid>": "<録画名>"}} で使う録画を選ぶ（URL の rec が優先）
// <対象> の書き方:
//   "launcher.icon:<アプリid>"  "launcher.make"  "text:<見えている文字>"  "tab:<画面id>"
//   "part:<部品の札>"（例 "part:ボタン: 自由モード"）  "menu:<項目名>"  "css:<セレクタ>"  "button:<ボタンの文字>"

export class Director {
  constructor(stage) { this.stage = stage; this.running = false; this.log = []; }

  async play(script) {
    this.running = true;
    window.__director = this;
    window.__shotQueue = window.__shotQueue || [];
    try {
      for (const [i, step] of script.entries()) {
        if (!this.running) break;
        this.step = i;
        await this.run(step);
      }
      window.__scenarioDone = true;
    } catch (e) {
      console.error('台本の失敗', e);
      window.__scenarioError = String(e.message || e);
      this.stage.note(`台本が止まりました: ${e.message}`, 'warn');
    }
    this.running = false;
  }

  stop() { this.running = false; }

  async run(s) {
    const st = this.stage;
    if (s.note) st.note(s.note);
    if (s.wait != null) await this.sleep(s.wait);
    if (s.tap) await this.tap(this.find(s.tap));
    if (s.longPress) await this.longPress(this.find(s.longPress), s.ms || 700);
    if (s.touch) await this.touch(this.find(s.touch));
    if (s.drag) await this.drag(this.find(s.drag), s.dx || 0, s.dy || 0, s.ms || 500);
    if (s.type && s.text != null) await this.typeText(this.find(s.type), String(s.text), s);
    if (s.say) await this.say(s.say, s);
    if (s.advanceSim) await st.fastForward(s.advanceSim);
    if (s.until) await this.until(s.until, s.timeout || 20000);
    if (s.mode) st.setMode(s.mode);
    if (s.home) st.goHome();
    if (s.theme) st.setTheme(s.theme);
    if (s.speed) st.speed = s.speed;
    if (s.perm) st.setPermMode(s.perm);
    if (s.offline !== undefined) st.setOffline(s.offline);
    if (s.host) await st.host?.step(s.host);   // 土台: {host: {open: 'inbox'|'reminders'|'settings'|'command', clock: '21:00', advance: ms, notify: {...}, arrive: '自宅'}}
    if (s.shot) await this.shot(s.shot);
  }

  sleep(ms) { return new Promise((r) => setTimeout(r, ms / (this.stage.scriptSpeed || 1))); }

  /** 撮影の合図。Playwright 側が撮り終えて __shotDone() を呼ぶまで待つ（Playwright が無い時は 300ms で進む） */
  shot(name) {
    const st = this.stage;
    st.paused = true; // 撮っている間は模擬の時計を止める（撮った絵と状態がずれないように）
    return new Promise((resolve) => {
      window.__shot = name;
      const t = setTimeout(done, window.__playwright ? 15000 : 300);
      function done() { clearTimeout(t); window.__shot = null; window.__shotDone = null; st.paused = false; resolve(); }
      window.__shotDone = done;
    });
  }

  find(spec) {
    const root = this.stage.phone.phone;
    const [kind, ...rest] = String(spec).split(':');
    const arg = rest.join(':');
    let el = null;
    const visible = (e) => e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[style*="display: none"]') && !e.closest('.pop-leave') && !e.closest('.push-under');
    const pick = (list) => [...list].reverse().find(visible) || null;
    if (kind === 'launcher.icon') el = root.querySelector(`.l-app[data-app="${arg}"]`);
    else if (kind === 'launcher.make') el = root.querySelector('.l-make');
    else if (kind === 'tab') el = root.querySelector(`.tabbar .tab[data-tab="${arg}"]`);
    else if (kind === 'part') el = pick(root.querySelectorAll(`[data-part-label="${arg}"]`));
    else if (kind === 'menu') el = pick([...root.querySelectorAll('.menu .m-item')].filter((e) => e.textContent.trim() === arg));
    else if (kind === 'css') el = pick(root.querySelectorAll(arg));
    else if (kind === 'button') {
      // 同じ文字のボタンが中身とタブバーにある時は中身を選ぶ（タブは "tab:<画面id>" で押す）
      const m = [...root.querySelectorAll('button, .btn, .row, .hold')].filter((e) => e.textContent.trim() === arg || e.getAttribute('aria-label') === arg);
      el = pick(m.filter((e) => !e.closest('.tabbar'))) || pick(m);
    }
    else if (kind === 'text') {
      const all = [...root.querySelectorAll('button, .row, .menu-card, .chip, .tab, .l-app, [role=listitem], .btn')];
      el = pick(all.filter((e) => e.textContent.includes(arg)).sort((a, b) => a.textContent.length - b.textContent.length).reverse());
    }
    if (!el) throw new Error(`見つかりません: ${spec}`);
    return el;
  }

  /** 端末の座標（402×874）での中心 */
  point(el) {
    const pr = this.stage.phone.phone.getBoundingClientRect(), r = el.getBoundingClientRect();
    const k = pr.width / 402;
    return { x: (r.left + r.width / 2 - pr.left) / k, y: (r.top + r.height / 2 - pr.top) / k, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  }

  finger(p) {
    const f = document.createElement('div');
    f.className = 'finger';
    f.style.left = `${p.x}px`; f.style.top = `${p.y}px`;
    this.stage.phone.layers.finger.append(f);
    return f;
  }

  fire(el, type, p, extra = {}) {
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: p.cx, clientY: p.cy, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, ...extra }));
  }

  async tap(el) {
    this.reveal(el);
    const p = this.point(el);
    const f = this.finger(p);
    requestAnimationFrame(() => f.classList.add('down'));
    this.fire(el, 'pointerdown', p);
    await this.sleep(140);
    this.fire(el, 'pointerup', p);
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: p.cx, clientY: p.cy }));
    f.classList.remove('down'); f.classList.add('up');
    setTimeout(() => f.remove(), 450);
    await this.sleep(260);
  }

  /** 文字の欄に 1 字ずつ打つ。欄でなければ中の input・textarea・contenteditable を探す */
  async typeText(el, text, s = {}) {
    const field = el.matches('input, textarea, [contenteditable="true"]') ? el : el.querySelector('input, textarea, [contenteditable="true"]');
    if (!field) throw new Error('文字の欄がありません');
    await this.tap(field);
    field.focus();
    const ce = field.isContentEditable;
    for (const ch of [...text]) {
      if (ce) field.textContent += ch; else field.value += ch;
      field.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' }));
      await this.sleep(s.ms ?? 70);
    }
    field.dispatchEvent(new Event('change', { bubbles: true }));
    if (s.enter) {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      field.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));
      field.form?.requestSubmit?.();
    }
    await this.sleep(200);
  }

  /** 押す前に見える所へ寄せる。下のタブバー・下端のボタンの裏に入らないようにもう少し上げる */
  reveal(el) {
    el.scrollIntoView?.({ block: 'nearest' });
    const phone = this.stage.phone.phone;
    let sc = el.parentElement;
    while (sc && sc !== phone && !(sc.scrollHeight > sc.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    if (!sc || sc === phone) return;
    const r = el.getBoundingClientRect();
    let limit = Infinity;
    for (const b of phone.querySelectorAll('.app-layer .tabbar, .app-layer .bottom-bar')) {
      const br = b.getBoundingClientRect();
      if (br.height && !b.contains(el) && br.top < limit && br.left < r.right && br.right > r.left) limit = br.top;
    }
    if (r.bottom > limit - 8) sc.scrollTop += r.bottom - limit + 16;
  }

  async longPress(el, ms) {
    const p = this.point(el);
    const f = this.finger(p);
    requestAnimationFrame(() => f.classList.add('down'));
    this.fire(el, 'pointerdown', p);
    await this.sleep(ms);
    this.fire(el, 'pointerup', p);
    f.classList.remove('down'); f.classList.add('up');
    setTimeout(() => f.remove(), 450);
    await this.sleep(300);
  }

  /** 修正モードで部品に触れる（輪郭と札が出たまま、指の丸は残る） */
  async touch(el) {
    const p = this.point(el);
    const f = this.finger(p);
    f.classList.add('visible');
    this.fire(el, 'pointerdown', p);
    await this.sleep(300);
    this.fire(el, 'pointerup', p);
    setTimeout(() => { f.classList.add('up'); setTimeout(() => f.remove(), 400); }, 900);
    await this.sleep(300);
  }

  async drag(el, dx, dy, ms) {
    const p = this.point(el), k = this.stage.phone.phone.getBoundingClientRect().width / 402;
    const f = this.finger(p); f.classList.add('visible');
    const NS = 'http://www.w3.org/2000/svg';
    const trail = document.createElementNS(NS, 'svg'); trail.setAttribute('class', 'finger-trail'); trail.setAttribute('viewBox', '0 0 402 874');
    const path = document.createElementNS(NS, 'path'); trail.append(path);
    this.stage.phone.layers.finger.prepend(trail);
    this.fire(el, 'pointerdown', p);
    const steps = Math.max(6, Math.round(ms / 16));
    let d = `M${p.x},${p.y}`;
    for (let i = 1; i <= steps; i++) {
      const e = 1 - (1 - i / steps) ** 2;
      const q = { x: p.x + dx * e, y: p.y + dy * e, cx: p.cx + dx * e * k, cy: p.cy + dy * e * k };
      f.style.left = `${q.x}px`; f.style.top = `${q.y}px`;
      d += ` L${q.x.toFixed(1)},${q.y.toFixed(1)}`; path.setAttribute('d', d);
      this.fire(el, 'pointermove', q);
      await this.sleep(ms / steps);
    }
    const end = { x: p.x + dx, y: p.y + dy, cx: p.cx + dx * k, cy: p.cy + dy * k };
    this.fire(el, 'pointerup', end);
    f.classList.add('up');
    setTimeout(() => { f.remove(); trail.style.transition = 'opacity 400ms'; trail.style.opacity = '0'; setTimeout(() => trail.remove(), 450); }, 350);
    await this.sleep(200);
  }

  async say(text, s) {
    const st = this.stage;
    const ms = s.ms ?? Math.max(900, 260 * [...text].length);
    st.caption(text, 'あなた', ms);
    if (st.editMode.active) {
      // 文字起こしは少しずつ流れる
      const parts = text.split(/(?<=、|。)/);
      let acc = '';
      for (const [i, p] of parts.entries()) { acc += p; st.editMode.words = ''; st.editMode.hear(acc, { final: i === parts.length - 1 }); await this.sleep(Math.max(300, 200 * [...p].length)); }
      return;
    }
    if (st.recordMode.active) { st.recordMode.hear(text); await this.sleep(300); return; }
    if (st.host?.listening) { await st.host.hear(text, s); await this.sleep(Math.min(ms, 900)); return; }
    if (st.makeFlow?.listening) { st.makeFlow.hear(text); await this.sleep(Math.min(ms, 1400)); return; }
    st.view?.rt.hear(text);
    await this.sleep(Math.min(ms, 900));
  }

  async until(expr, timeout) {
    const t0 = performance.now();
    for (;;) {
      if (this.stage.check(expr)) return;
      if (performance.now() - t0 > timeout) throw new Error(`待ちきれませんでした: ${expr}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}
