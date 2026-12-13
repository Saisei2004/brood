// p08 周りの音（見守り）。画面定義の body を読んで描く:
//   見守りを始める（主ボタン。確認を挟む）・いま聞こえる音（上位 3 つと信頼度）・音のタイムライン（直近 3 分の帯）
//   ・知らせる音（オン/オフ）・記録（確定・未確定の候補・違う音）・新しい音を教える・見守りを止める・終わった後のまとめ
import { defineTemplate, navbar } from '../../../../app/templates.js';
import { h, icon, pressable, clear, svg } from '../../../../ui/dom.js';
import { button, toggle, section, statusPill, emptyState, banner } from '../../../../ui/kit.js';
import { openDialog } from '../../../../ui/overlays.js';
import { runQuery } from '../../_shared.js';
import { mountNotices } from './common.js';
import { soundRow, soundMenu } from './history.js';
import { SOUND_ICON } from '../../../ext/p08/catalog.js';

const hm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const hms = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

defineTemplate('T01', (view, sd, c, o) => {
  const rt = view.rt;
  mountNotices(view);
  const body = sd.body || [];
  const startBtn = body.find((b) => b.type === 'ui.button' && /^start:/.test(String(b.tap)));
  const stopBtn = body.find((b) => b.type === 'ui.button' && /^stop:/.test(String(b.tap)));
  const teachBtn = body.find((b) => b.type === 'ui.button' && /^go:/.test(String(b.tap)));
  const lists = body.filter((b) => b.type === 'ui.list');
  const nowList = lists.find((l) => /\.top$/.test(l.source));
  const rulesList = lists.find((l) => /alert_rules/.test(l.source));
  const logList = lists.find((l) => /sound_events/.test(l.source));
  const tlItem = body.find((b) => b.type === 'ui.chart');
  const watchId = String(startBtn?.tap || 'start:watch').split(':')[1];
  const ambId = String(nowList?.source || 'ambient.top').split('.')[0];
  const watch = () => rt.nodes.get(watchId)?.out || {};
  const amb = () => rt.nodes.get(ambId)?.out || {};
  const title = sd.title || o.title;

  const el = h('div', { class: `screen grouped p08-amb ${o.inTabs ? 'has-tabbar' : ''}` });
  const scroll = h('div', { class: 'scroll' });
  const bar = navbar(view, { title, canBack: o.canBack });
  const sub = h('span', { class: 'sub' });
  scroll.append(h('h1', { class: 'large-title' }, title, sub));
  const statusBox = h('div', { class: 'p08-a-status' });
  const nowBox = h('div');
  const tlBox = h('div');
  const summaryBox = h('div');
  const rulesBox = h('div');
  const logBox = h('div');
  scroll.append(statusBox, summaryBox, nowBox, tlBox, rulesBox, logBox);
  if (teachBtn) {
    const r = h('button', { class: 'row action' }, h('span', { class: 'lead sym' }, icon(teachBtn.icon || 'plus')), h('span', { class: 'main' }, h('span', { class: 'title' }, teachBtn.label)));
    pressable(r, () => { rt.ui.p08_teach = { step: 0 }; c.act(teachBtn); });
    scroll.append(section(h('div', { class: 'inset' }, r), { footer: 'うちのチャイムや洗濯機の終わりの音など、内蔵の分類に無い音を 5〜10 回鳴らして覚えさせます。' }));
  }
  const bottom = h('div', { class: 'bottom-bar p08-a-bottom' });
  el.append(scroll, bar, bottom);
  scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 40), { passive: true });

  function askStart() {
    const noNotify = rt.perm.notifications === false;
    openDialog(view.overlay, {
      title: '見守りを始めますか',
      message: `画面を消しても聴き続けます。電池は 1 時間で約 4〜6% 使います。充電器につなぐと安心です。${noNotify ? '\n通知が許可されていないため、画面を開いている間だけ音と振動で知らせます。' : ''}`,
      buttons: [{ label: 'キャンセル', role: 'cancel' }, { label: '始める', role: 'primary', onTap: () => c.act(startBtn) }],
    });
  }

  let lastOn = null;
  function drawStatus() {
    const w = watch();
    clear(statusBox); clear(bottom);
    if (w.on) {
      sub.textContent = w.status || '見守り中';
      el.classList.remove('has-bottom');
      statusBox.append(h('div', { class: 'p08-a-pill' }, statusPill({ kind: 'listening', text: '見守り中', glass: false }), h('span', { class: 'p08-a-elapsed num' }),
        stopBtn ? button({ label: '止める', variant: 'secondary', a11y: stopBtn.label, onTap: () => c.act(stopBtn) }) : null));
      statusBox.append(h('p', { class: 'p08-a-lead p08-a-note' }, '画面を消しても聴き続けます。止まった時は必ず知らせます。'));
    } else {
      sub.textContent = '止めています';
      statusBox.append(h('p', { class: 'p08-a-lead' }, '赤ちゃんの泣き声やドアチャイムを聞き分けて知らせます。しきい値を 3 回続けて超えた時だけ知らせ、同じ音は 60 秒知らせません。'));
      if (rt.perm.microphone === false) statusBox.append(banner({ text: 'マイクが使えないため、周りの音を聞けません。設定でマイクをオンにしてください', tone: 'warning', action: { label: '設定を開く', onTap: () => c.exec('open:settings') } }));
      if (startBtn) statusBox.append(button({ label: startBtn.label, iconName: startBtn.icon, variant: 'primary', block: true, state: rt.perm.microphone === false ? 'disabled' : 'normal', disabledReason: 'マイクが使えません', onTap: askStart }));
    }
  }

  function drawSummary() {
    clear(summaryBox);
    const s = watch().summary;
    if (!s || watch().on) return;
    const parts = s.items.length ? s.items.map((it) => `${it.name} ${it.count} 回${it.times.length <= 2 ? `（${it.times.map(hm).join('・')}）` : ''}`) : ['確定した音はありません'];
    const card = h('div', { class: 'inset p08-a-summary' },
      h('div', { class: 'row' }, h('span', { class: 'main' }, h('span', { class: 'p08-k' }, `見守りのまとめ・${hm(s.from)}〜${hm(s.to)}`), h('span', { class: 'title' }, parts.join('、')), h('span', { class: 'subtitle' }, `通知 ${s.notified} 回`))));
    summaryBox.append(section(card));
  }

  function drawNow() {
    clear(nowBox);
    const w = watch(), top = amb().top || [];
    if (!w.on) return;
    const box = h('div', { class: 'inset p08-a-now', role: 'list' });
    const thr = Number(rt.settings.threshold ?? 0.7);
    if (!top.length || amb().quiet) box.append(h('div', { class: 'row' }, h('span', { class: 'lead sym p08-s-ic' }, icon('moon')), h('span', { class: 'main' }, h('span', { class: 'title' }, '静か'), h('span', { class: 'subtitle' }, top[0] ? `いちばん近い音: ${top[0].name}` : '目立つ音はありません'))));
    for (const t of top) {
      if (amb().quiet && t.score < 0.35) continue;
      const over = t.score >= thr;
      box.append(h('div', { class: `row p08-a-meter ${over ? 'over' : ''}`, role: 'listitem', 'aria-label': `${t.name}、信頼度 ${t.score.toFixed(2)}` },
        h('span', { class: 'lead sym p08-s-ic' }, icon(t.icon || 'waveform')),
        h('span', { class: 'main' }, h('span', { class: 'title' }, t.name), h('span', { class: 'p08-bar' }, h('i', { style: { width: `${Math.round(t.score * 100)}%` } }), h('b', { style: { left: `${thr * 100}%` }, title: 'しきい値' }))),
        h('span', { class: 'value num' }, t.score.toFixed(2))));
    }
    nowBox.append(section(box, { header: nowList?.title || 'いま聞こえる音', footer: `縦の線がしきい値 ${thr.toFixed(2)}。超えた窓が 3 回続くと確定します。` }));
  }

  // タイムライン: 直近 3 分。行は音の種類、しきい値以上は濃く、届かない窓は淡く
  function drawTimeline() {
    clear(tlBox);
    const w = watch();
    if (!w.on) return;
    const tl = (amb().timeline || []);
    const now = rt.t, span = 180000;
    const labels = [...new Set(tl.filter((x) => !x.bed).map((x) => x.label))];
    const beds = [...new Set(tl.filter((x) => x.bed).map((x) => x.label))].slice(0, Math.max(0, 4 - labels.length));
    const rowsL = [...labels, ...beds].slice(0, 5);
    const W = 338, rowH = 26, H = Math.max(1, rowsL.length) * rowH + 22, X = (t) => W - ((now - t) / span) * (W - 92);
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, class: 'p08-tl', role: 'img', 'aria-label': `音のタイムライン。直近 3 分に ${rowsL.length} 種類` });
    const thr = Number(rt.settings.threshold ?? 0.7);
    rowsL.forEach((lab, i) => {
      const y = i * rowH;
      const item = tl.find((x) => x.label === lab);
      const t = svg('text', { x: 0, y: y + 17, class: 'p08-tl-l' }); t.textContent = item?.name || lab; s.append(t);
      s.append(svg('line', { x1: 92, x2: W, y1: y + rowH / 2, y2: y + rowH / 2, class: 'p08-tl-base' }));
      // 続いた窓は 1 本の帯にまとめる（窓 0.75 秒ごと。間が 1.5 窓より空いたら切る）
      let run = null;
      const flush = () => { if (!run) return; const x0 = X(run.a) - 2, x1 = X(run.b) + 2; s.append(svg('rect', { x: Math.max(92, x0), y: y + 7, width: Math.max(3, x1 - Math.max(92, x0)), height: rowH - 14, rx: 2, class: `p08-tl-${run.cls}` })); run = null; };
      for (const x of tl) {
        if (x.label !== lab || now - x.t > span) continue;
        const cls = x.bed ? 'bed' : x.score >= thr ? 'hit' : 'near';
        if (run && run.cls === cls && x.t - run.b <= 1200) run.b = x.t; else { flush(); run = { a: x.t, b: x.t, cls }; }
      }
      flush();
    });
    ['3分前', '2分前', '1分前', 'いま'].forEach((tx, i) => { const t = svg('text', { x: 92 + ((W - 92) * i) / 3, y: H - 4, class: 'p08-tl-tick', 'text-anchor': i === 0 ? 'start' : i === 3 ? 'end' : 'middle' }); t.textContent = tx; s.append(t); });
    const legend = h('div', { class: 'p08-tl-legend' }, h('span', {}, h('i', { class: 'hit' }), 'しきい値以上'), h('span', {}, h('i', { class: 'near' }), '届かない'), h('span', {}, h('i', { class: 'bed' }), 'ずっと鳴っている音'));
    tlBox.append(section(h('div', { class: 'inset p08-a-tl' }, rowsL.length ? s : h('div', { class: 'p08-tl-empty' }, 'まだ目立つ音はありません'), legend), { header: tlItem?.title || '音のタイムライン' }));
  }

  function drawRules() {
    clear(rulesBox);
    const rows = runQuery(c, rulesList?.source || 'alert_rules') || [];
    const box = h('div', { class: 'inset', role: 'list' });
    for (const r of rows) {
      const tg = toggle({ checked: !!r.enabled, label: `${r.name}を知らせる`, onChange: (v) => rt.db.update('alert_rules', r.id, { enabled: v }) });
      box.append(h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'lead sym p08-s-ic' }, icon(SOUND_ICON[r.label] || 'waveform')),
        h('span', { class: 'main' }, h('span', { class: 'title' }, r.name), r.source === 'custom' ? h('span', { class: 'subtitle' }, '自作の音') : null), tg));
    }
    const qh = rt.settings.quiet_hours;
    rulesBox.append(section(box, { header: rulesList?.title || '知らせる音', footer: `夜 ${String(qh || '').replace('-', '〜')} は音を鳴らさず、振動だけで知らせます。火災報知器は時間帯に関係なく鳴らします。` }));
  }

  function drawLog() {
    clear(logBox);
    const rows = runQuery(c, logList?.source || 'sound_events order by started_at desc limit 30') || [];
    if (!rows.length) { logBox.append(section(emptyState({ iconName: 'ear', title: logList?.empty || '聞き分けた音がここに並びます', body: '見守り中に確定した音と、しきい値に届かなかった音が残ります' }), { header: logList?.title || '記録' })); return; }
    const box = h('div', { class: 'inset', role: 'list' });
    for (const r of rows) box.append(soundRow(view, c, r, { onTap: (e) => soundMenu(view, c, r, e) }));
    logBox.append(section(box, { header: logList?.title || '記録', footer: '「?」はしきい値に届かなかった音です。長押しで「この音を覚えさせる」。' }));
  }

  drawStatus(); drawSummary(); drawRules(); drawLog();
  c.onData(() => { drawRules(); drawLog(); if (!watch().on) drawSummary(); });
  let lastHop = -1, lastSec = -1;
  c.live(() => {
    const w = watch();
    if (w.on !== lastOn) { lastOn = w.on; drawStatus(); drawSummary(); drawNow(); drawTimeline(); }
    if (w.on) {
      const tl = amb().timeline; const hop = tl?.length ? tl.at(-1).t : 0;
      const k = Math.floor(rt.t / 750);
      if (k !== lastHop) { lastHop = k; drawNow(); drawTimeline(); }
      if (sub.textContent !== w.status) sub.textContent = w.status;
      const sec = Math.floor((rt.t - (w.t0 || 0)) / 1000);
      if (sec !== lastSec) { lastSec = sec; const e = statusBox.querySelector('.p08-a-elapsed'); if (e) e.textContent = hms(rt.t - (w.t0 || 0)); }
      void hop;
    }
  });
  return el;
}, { variant: 'ambient', app: 'sound_id' });
