// p08 新しい音を教える（recipe.teach の画面を音向けに差し替えた物。T08 手順の変種）。
//   1 名前 → 2 普段の音を 30 秒（話さない）→ 3 鳴らす（5〜10 回。立ち上がりで自動に切り出し、違う区間は × で外す）
//   → 4 似た別の音（任意）→ 5 端末ですぐ使える（簡易版）→ 6 PC で仕上げる（学習・録画で試験）→ 使い始める
// 画面の言葉は作り手の言葉（本学習・配置・誤検知・しきい値）を使わない（§13.4）
// 入力の音は模擬（下の chimeAt / voiceAt の予定で鳴る）。時刻は模擬の時計（rt.t）なので早送りできる。
// 状態は rt.ui.p08_teach（台本の until から ui.p08_teach.step で読める）。
import { defineTemplate, navbar } from '../../../../app/templates.js';
import { h, icon, pressable, clear, svg } from '../../../../ui/dom.js';
import { button, section, statusPill, banner, segment, textField, linearProgress } from '../../../../ui/kit.js';
import { mountNotices } from './common.js';

const STEPS = [{ label: '名前を決める' }, { label: '普段の音を30秒' }, { label: '鳴らして録る' }, { label: '似た別の音（任意）' }, { label: 'すぐ使う（簡易版）' }, { label: 'PCで覚えさせる' }];
const BG_MS = 30000;
// 鳴らす段の模擬の予定（段の始まりからの ms）。3 回目のあとに家族の話し声が入る
const CHIMES = [4000, 10000, 16500, 25000, 31000, 37500, 43000, 49000];
const VOICE = { at: 19500, dur: 2300 };
const CHIME_DUR = 1600;
const NEG = [2000, 5000, 8000, 11000, 14000];
const TRAIN = [4000, 9000, 4000];   // 例を送る・学習・録画で試験（模擬では縮めている。画面では約 10 分として見せる）
const TRAIN_MIN = 10;

function amp(st, t) {
  // 段の始まりからの t ms の振幅（0〜1）
  const n = 0.06 + 0.04 * Math.abs(Math.sin(t / 37) * Math.cos(t / 91));
  if (st.step === 2) {
    for (const c of CHIMES) if (t >= c && t < c + CHIME_DUR) { const k = (t - c) / CHIME_DUR; return Math.min(1, n + 0.9 * Math.exp(-k * 3.2) * (0.75 + 0.25 * Math.sin(t / 6))); }
    if (t >= VOICE.at && t < VOICE.at + VOICE.dur) return n + 0.35 + 0.25 * Math.abs(Math.sin(t / 140)) * Math.abs(Math.sin(t / 33));
  }
  if (st.step === 3 && st.negOn) for (const c of NEG) if (t >= c && t < c + 700) return n + 0.7 * (1 - (t - c) / 700);
  return n;
}

defineTemplate('T08', (view, sd, c, o) => {
  const rt = view.rt;
  mountNotices(view);
  rt.ui.p08_teach ||= { step: 0 };
  const st = rt.ui.p08_teach;
  st.name ||= 'うちのチャイム'; st.kind ||= 'alert'; st.segs ||= []; st.negs ||= 0;
  const el = h('div', { class: 'screen grouped p08-teach' });
  const scroll = h('div', { class: 'scroll' });
  const bar = navbar(view, { title: '新しい音を教える', canBack: o.canBack });
  const head = h('h1', { class: 'large-title' }, '新しい音を教える');
  const stepsBox = h('div', { class: 'p08-t-steps' });
  const main = h('div', { class: 'p08-t-main' });
  const bottom = h('div', { class: 'bottom-bar' });
  scroll.append(head, stepsBox, main);
  el.append(scroll, bar, bottom);
  el.classList.add('has-bottom');
  scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 40), { passive: true });

  const go = (n) => { st.step = n; st.t0 = rt.t; draw(); };
  const custom = () => (st.sid ? rt.db.get('custom_sounds', st.sid) : null);
  let wave = null, live = null;

  function draw() {
    clear(stepsBox); clear(main); clear(bottom); wave = null; live = null;
    st.recording = st.step === 1 || st.step === 2 || (st.step === 3 && st.negOn);
    {
      // 1 行の進み具合（最初の段でも。名前の欄と説明を「始める」の上に収めるため）
      const k = Math.min(st.step, STEPS.length - 1);
      stepsBox.append(h('div', { class: 'p08-t-prog', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': STEPS.length, 'aria-valuenow': k + 1, 'aria-label': `手順${k + 1}/${STEPS.length}、${STEPS[k].label}` },
        h('div', { class: 'p08-t-prog-t' }, h('span', { class: 'num' }, `${k + 1}/${STEPS.length}`), STEPS[k].label),
        h('div', { class: 'p08-t-prog-bar' }, STEPS.map((_, i) => h('i', { class: i < k ? 'done' : i === k ? 'now' : '' })))));
    }
    if (st.recording) main.append(h('div', { class: 'p08-t-rec' }, statusPill({ kind: 'recording', text: '録音モード', glass: false }), h('span', {}, '録った音は端末と自分のPCにだけ残します')));
    [step0, step1, step2, step3, step4, step5][Math.min(st.step, 5)]();
  }

  function step0() {
    const name = textField({ label: '名前', value: st.name, onChange: (v) => { st.name = v.trim() || st.name; } });
    const kind = segment(['知らせる音', '記録だけ'], { value: st.kind === 'alert' ? '知らせる音' : '記録だけ', onChange: (v) => { st.kind = v === '知らせる音' ? 'alert' : 'log_only'; } });
    if (st.from) main.append(banner({ text: `「${st.from === 'door_bell' ? 'ドアチャイムかもしれない音' : st.from}」から始めました`, tone: 'info' }));
    main.append(section(h('div', { class: 'p08-t-form' }, name, h('div', { class: 'p08-k' }, '種類'), kind), { footer: '普段の音を30秒録り、そのあと5〜10回鳴らします。端末を置く場所で録ってください。' }));
    bottom.append(button({ label: '始める', variant: 'primary', block: true, onTap: () => {
      const row = rt.db.insert('custom_sounds', { name: st.name, kind: st.kind, status: 'collecting', shots: 0 });
      st.sid = row.id; go(1);
    } }));
  }

  function step1() {
    main.append(h('div', { class: 'p08-t-say' }, h('div', { class: 'p08-t-big' }, '話さないでください'), h('div', { class: 'p08-t-count num' })));
    wave = waveBox(); main.append(wave.el);
    main.append(h('p', { class: 'p08-t-note' }, '何も鳴っていない普段の音を「この音ではない」例として使います。'));
    bottom.append(button({ label: 'やめる', variant: 'tertiary', onTap: () => cancel() }));
    live = (t) => {
      const left = Math.max(0, BG_MS - t);
      main.querySelector('.p08-t-count').textContent = `あと${Math.ceil(left / 1000)}秒`;
      if (left <= 0) { rt.db.insert('custom_samples', { sound_id: st.sid, kind: 'background', start_s: 0, end_s: 30 }); go(2); }
    };
  }

  function step2() {
    const count = h('div', { class: 'p08-t-count num' });
    main.append(h('div', { class: 'p08-t-say' }, h('div', { class: 'p08-t-big' }, `${st.name}を鳴らしてください`), h('div', { class: 'p08-t-sub' }, '鳴り終わってから話してください。押す必要はありません。鳴るたびに自動で切り出します'), count));
    wave = waveBox(); main.append(wave.el);
    const segBox = h('div');
    main.append(segBox);
    const finish = button({ label: 'これで終える', variant: 'primary', block: true, onTap: () => endShots() });
    bottom.append(finish);
    const drawSegs = () => {
      clear(segBox);
      if (!st.segs.length) { segBox.append(h('p', { class: 'p08-t-note' }, '切り出した区間がここに並びます')); return; }
      const box = h('div', { class: 'inset', role: 'list' });
      st.segs.forEach((s, i) => {
        const x = h('button', { class: 'p08-t-x', 'aria-label': s.excluded ? `${i + 1}個目を戻す` : `${i + 1}個目を外す` }, icon(s.excluded ? 'arrow.uturn.backward' : 'xmark'));
        pressable(x, () => { s.excluded = !s.excluded; drawSegs(); });
        box.append(h('div', { class: `row p08-t-seg ${s.excluded ? 'off' : ''} ${s.kind}`, role: 'listitem' },
          h('span', { class: 'p08-t-mini' }, miniWave(s)),
          h('span', { class: 'main' }, h('span', { class: 'title' }, s.kind === 'voice' ? '話し声かもしれません' : `${s.n}回目`), h('span', { class: 'subtitle' }, `${(s.dur / 1000).toFixed(1)}秒${s.excluded ? '・外しました' : s.kind === 'voice' ? '・× で外せます' : ''}`)), x));
      });
      segBox.append(section(box, { header: '切り出した区間', footer: '違う区間（話し声・物音）は × で外します。' }));
    };
    drawSegs();
    live = (t) => {
      const shots = st.segs.filter((s) => s.kind === 'chime' && !s.excluded).length;
      count.textContent = `${shots}/${CHIMES.length}回`;
      finish.setAttribute('aria-disabled', shots >= 5 ? null : 'true');
      if (shots >= 5) finish.removeAttribute('aria-disabled');
      let added = false;
      CHIMES.forEach((at, i) => { if (t >= at + CHIME_DUR && !st.segs.some((s) => s.at === at)) { st.segs.push({ at, dur: CHIME_DUR, kind: 'chime', n: i + 1 }); added = true; } });
      if (t >= VOICE.at + VOICE.dur && !st.segs.some((s) => s.at === VOICE.at)) { st.segs.push({ at: VOICE.at, dur: VOICE.dur, kind: 'voice' }); added = true; }
      if (added) { st.segs.sort((a, b) => a.at - b.at); drawSegs(); }
      if (t >= CHIMES.at(-1) + CHIME_DUR + 1500) endShots();
    };
  }
  function endShots() {
    if (st.step !== 2) return;
    const shots = st.segs.filter((s) => s.kind === 'chime' && !s.excluded);
    if (shots.length < 5) return;
    for (const s of st.segs) rt.db.insert('custom_samples', { sound_id: st.sid, kind: s.excluded ? 'rejected' : s.kind === 'voice' ? 'negative' : 'positive', start_s: s.at / 1000, end_s: (s.at + s.dur) / 1000 });
    rt.db.update('custom_sounds', st.sid, { shots: shots.length });
    go(3);
  }

  function step3() {
    main.append(h('div', { class: 'p08-t-say' }, h('div', { class: 'p08-t-big' }, '似た別の音も録りますか'), h('div', { class: 'p08-t-sub' }, '玄関のドアを閉める音を5回録ると、チャイムとの取り違えが減ります。飛ばしても使えます'), h('div', { class: 'p08-t-count num' })));
    if (st.negOn) { wave = waveBox(); main.append(wave.el); }
    if (!st.negOn) {
      bottom.append(button({ label: 'ドアの音を録る', variant: 'primary', block: true, onTap: () => { st.negOn = true; st.t0 = rt.t; draw(); } }), button({ label: '飛ばす', variant: 'tertiary', block: true, onTap: () => quick() }));
    } else {
      live = (t) => {
        const n = NEG.filter((c) => t >= c + 700).length;
        main.querySelector('.p08-t-count').textContent = `${n}/${NEG.length}回`;
        if (n > st.negs) { st.negs = n; rt.db.insert('custom_samples', { sound_id: st.sid, kind: 'negative', start_s: NEG[n - 1] / 1000, end_s: NEG[n - 1] / 1000 + 0.7 }); }
        if (t > NEG.at(-1) + 1500) { st.negOn = false; quick(); }
      };
    }
  }
  function quick() {
    rt.db.update('custom_sounds', st.sid, { status: 'quick_ready' });
    const label = `custom_${st.sid}`;
    if (!rt.db.all('SELECT * FROM "alert_rules" WHERE label = ?', [label], 'alert_rules').length) rt.db.insert('alert_rules', { label, name: st.name, enabled: st.kind === 'alert', source: 'custom' });
    go(4);
  }

  function step4() {
    const cs = custom();
    main.append(banner({ text: `すぐ使えるようにしました（簡易版）。${st.name}を${cs?.shots ?? 0}回${st.negs ? `、似た別の音を${st.negs}回` : ''}覚えました`, tone: 'positive' }));
    main.append(h('p', { class: 'p08-t-note' }, '簡易版は、録った音との近さで聞き分けます。PCで覚えさせると、似た音との取り違えが減ります。仕上げたあと、録った音で確かめてから入れ替えます。'));
    bottom.append(button({ label: 'PCで覚えさせる', variant: 'primary', block: true, onTap: () => { rt.db.update('custom_sounds', st.sid, { status: 'training' }); go(5); } }),
      button({ label: 'このまま使う', variant: 'tertiary', block: true, onTap: () => done(false) }));
  }

  function step5() {
    const box = h('div', { class: 'p08-t-train' });
    main.append(box);
    let shown = -1, bar = null, left = null, stageEl = null;
    const STAGES = ['録った音を送っています', '聞き分けを覚えています', '録った音で確かめています'];
    live = (t) => {
      const total = TRAIN.reduce((a, b) => a + b, 0);
      let cur = 0, acc = 0;
      for (let i = 0; i < TRAIN.length; i++) { if (t >= acc + TRAIN[i]) { cur = i + 1; acc += TRAIN[i]; } else break; }
      if (t < total) {
        // 何をしているか・あとどれくらいか・やめられること（§5.4）
        if (shown !== 'wait') {
          shown = 'wait'; clear(box); clear(bottom);
          stageEl = h('div', { class: 'p08-t-stage' });
          bar = linearProgress(0);
          left = h('div', { class: 'p08-t-left num' });
          box.append(h('div', { class: 'p08-t-wait', role: 'status', 'aria-live': 'polite' }, h('div', { class: 'p08-t-wait-t' }, 'PCで仕上げています'), left, bar, stageEl,
            h('p', { class: 'p08-t-wait-n' }, '待たずに戻っても続きます。終わったら通知で知らせます。')));
          bottom.append(button({ label: '待たずに戻る', variant: 'secondary', block: true, onTap: () => rt.back() }), button({ label: 'やめる', variant: 'tertiary', onTap: () => cancel() }));
        }
        const k = Math.min(1, t / total);
        bar.querySelector('i').style.width = `${(k * 100).toFixed(1)}%`;
        bar.setAttribute('aria-valuenow', String(Math.round(k * 100)));
        left.textContent = `残り約${Math.max(1, Math.ceil(TRAIN_MIN * (1 - k)))}分`;
        stageEl.textContent = `${Math.min(cur + 1, STAGES.length)}/${STAGES.length}・${STAGES[Math.min(cur, STAGES.length - 1)]}`;
        return;
      }
      if (shown === 'done') return;
      shown = 'done'; clear(box); clear(bottom);
      rt.db.update('custom_sounds', st.sid, { miss: '0/8', fp_per_h: 0.1 });
      box.append(section(h('div', { class: 'inset p08-t-result' },
        h('div', { class: 'row' }, h('span', { class: 'lead sym p08-t-ok' }, icon('checkmark.circle')), h('span', { class: 'main' }, h('span', { class: 'title' }, `鳴らした8回とも、${st.name}だと聞き分けました`), h('span', { class: 'subtitle' }, '間違えて知らせるのは10時間に1回ほど')))),
        { header: '確かめた結果', footer: '教えた時の音と、この1週間の見守りの音で確かめました。' }));
      bottom.append(button({ label: '使い始める', variant: 'primary', block: true, onTap: () => done(true) }), button({ label: 'あとで', variant: 'tertiary', block: true, onTap: () => rt.back() }));
    };
  }

  function done(model) {
    if (model) rt.db.update('custom_sounds', st.sid, { status: 'model_ready' });
    rt.effect({ type: 'toast', text: model ? `${st.name}を仕上げた版に入れ替えました` : `${st.name}を使い始めました` });
    rt.ui.p08_teach = { step: 0, finished: true };
    rt.back();
  }
  function cancel() {
    if (st.sid && rt.db.get('custom_sounds', st.sid)?.status === 'collecting') rt.db.remove('custom_sounds', st.sid);
    rt.ui.p08_teach = { step: 0 };
    rt.back();
  }

  draw();
  c.live(() => {
    if (rt.ui.p08_teach !== st) return;
    const t = rt.t - (st.t0 ?? rt.t);
    wave?.update(t);
    live?.(t);
  });
  return el;

  function waveBox() {
    const W = 338, H = 96, N = 120, span = 10000;
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, class: 'p08-wave', role: 'img', 'aria-label': '入力の波形' });
    const path = svg('path', { class: 'p08-wave-p' });
    const boxes = svg('g');
    s.append(svg('line', { x1: 0, x2: W, y1: H / 2, y2: H / 2, class: 'p08-wave-mid' }), boxes, path);
    const elx = h('div', { class: 'inset p08-t-wave' }, s, h('div', { class: 'p08-wave-cap' }, h('span', {}, '10秒前'), h('span', {}, 'いま')));
    return {
      el: elx,
      update(t) {
        let d = '';
        for (let i = 0; i < N; i++) {
          const tt = t - span + (i / (N - 1)) * span;
          const a = tt < 0 ? 0.02 : amp(st, tt);
          const x = (i / (N - 1)) * (W - 4) + 2, y = a * (H / 2 - 6);
          d += `M${x.toFixed(1)} ${(H / 2 - y).toFixed(1)}V${(H / 2 + y).toFixed(1)}`;
        }
        path.setAttribute('d', d);
        clear(boxes);
        for (const sg of st.segs || []) {
          if (st.step !== 2) break;
          const x0 = ((sg.at - (t - span)) / span) * W, x1 = ((sg.at + sg.dur - (t - span)) / span) * W;
          if (x1 < 0 || x0 > W) continue;
          boxes.append(svg('rect', { x: Math.max(0, x0), y: 4, width: Math.max(2, Math.min(W, x1) - Math.max(0, x0)), height: H - 8, rx: 4, class: `p08-wave-box ${sg.kind} ${sg.excluded ? 'off' : ''}` }));
        }
      },
    };
  }
}, { variant: 'teach', app: 'sound_id' });

function miniWave(sg) {
  const W = 56, H = 28;
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true' });
  let d = '';
  for (let i = 0; i < 28; i++) {
    const k = i / 27;
    const a = sg.kind === 'voice' ? 0.35 + 0.4 * Math.abs(Math.sin(i * 1.7)) * Math.abs(Math.sin(i * 0.6)) : Math.exp(-k * 3.2) * (0.8 + 0.2 * Math.sin(i * 2.3));
    const x = 1 + i * 2, y = a * (H / 2 - 2);
    d += `M${x} ${(H / 2 - y).toFixed(1)}V${(H / 2 + y).toFixed(1)}`;
  }
  s.append(svg('path', { d, class: 'p08-wave-p' }));
  return s;
}
