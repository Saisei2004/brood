// p08 周りの音（見守り）。画面定義の body を読んで描く:
//   見守りを始める（主ボタン。確認は挟まない。すぐ止められる）・見守りの断り（聞き逃すことがある。常に出す）
//   ・いま聞こえる音（上位 3 つ。棒と知らせる位置の線だけ。数字は出さない）・音のタイムライン（直近 3 分の帯）
//   ・知らせる音（オン/オフ）・記録（知らせた・かもしれない音・違う音）・新しい音を教える・見守りを止める・終わった後のまとめ
//   「周りの音を見る」（曲が見つからない時）から来た時は、見守りを始めずに 10 秒だけ今の音を聞く（watch.peek）
import { defineTemplate, navbar } from '../../../../app/templates.js';
import { h, icon, pressable, clear, svg } from '../../../../ui/dom.js';
import { button, toggle, section, statusPill, emptyState, banner } from '../../../../ui/kit.js';
import { runQuery } from '../../_shared.js';
import { mountNotices } from './common.js';
import { soundRow, soundMenu, soundTitle } from './history.js';
import { aboveOf } from '../../../ext/p08/claim.js';
import { SOUND_ICON } from '../../../ext/p08/catalog.js';

const hm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const DISCLAIMER = '見守りの手助けです。聞き逃すことがあります。';
const SMOKE_NOTE = '本体の警報が鳴ったら、必ずそちらに従ってください';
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
    scroll.append(section(h('div', { class: 'inset' }, r), { footer: 'うちのチャイムや洗濯機の終わりの音など、まだ聞き分けられない音を5〜10回鳴らして覚えさせます。' }));
  }
  const bottom = h('div', { class: 'bottom-bar p08-a-bottom' });
  el.append(scroll, bar, bottom);
  scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 40), { passive: true });


  let lastOn = null, lastPeek = null, lastMode = '';
  const peeking = () => { const w = watch(); return !w.on && w.peek_until != null && rt.t < w.peek_until; };
  const disclaimer = () => h('p', { class: 'p08-a-care', role: 'note' }, icon('info.circle'), h('span', {}, DISCLAIMER));
  function drawStatus() {
    const w = watch();
    clear(statusBox); clear(bottom);
    if (w.on) {
      sub.textContent = w.status || '見守り中';
      el.classList.remove('has-bottom');
      statusBox.append(h('div', { class: 'p08-a-pill' }, statusPill({ kind: w.paused ? 'paused' : 'listening', text: w.paused ? '一時停止中' : '見守り中', glass: false }), h('span', { class: 'p08-a-elapsed num' }),
        stopBtn ? button({ label: '止める', variant: 'secondary', a11y: stopBtn.label, onTap: () => c.act(stopBtn) }) : null));
      // 一時停止（通話・ほかのアプリの録音）と電池の節約は、見守りの状態の直下に帯で出す（黙って止まらない）
      if (w.paused === 'call') statusBox.append(banner({ text: '通話が終わると自動で再開します。その間の音は聞けていません', tone: 'warning' }));
      else if (w.paused) statusBox.append(banner({ text: 'ほかのアプリがマイクを使っているため、聞けていません。そのアプリを閉じると再開します', tone: 'critical' }));
      else if (w.saving) statusBox.append(banner({ text: `電池が残り${Math.round((w.battery ?? 0.19) * 100)}%のため、曲の認識は止めています。10%を切ると見守りを止めます`, tone: 'warning' }));
      statusBox.append(h('p', { class: 'p08-a-lead p08-a-note' }, '画面を消しても聞き続けます。止まった時は必ず知らせます。'), disclaimer());
    } else {
      sub.textContent = peeking() ? '10秒だけ聞いています' : '止めています';
      statusBox.append(h('p', { class: 'p08-a-lead' }, '赤ちゃんの泣き声やドアチャイムを聞き分けて知らせます。同じ音が数秒続いた時だけ知らせます。'));
      if (rt.perm.microphone === false) statusBox.append(banner({ text: 'マイクが使えないため、周りの音を聞けません。設定でマイクをオンにしてください', tone: 'warning', action: { label: '設定を開く', onTap: () => c.exec('open:settings') } }));
      statusBox.append(disclaimer());
      if (startBtn) {
        statusBox.append(button({ label: startBtn.label, iconName: startBtn.icon, variant: 'primary', block: true, state: rt.perm.microphone === false ? 'disabled' : 'normal', disabledReason: 'マイクが使えません', onTap: () => c.act(startBtn) }));
        const notes = ['画面を消しても聞き続けます（1時間で電池4〜6%）'];
        if (rt.perm.notifications === false) notes.push('通知がオフのため、画面を開いている間だけ音と振動で知らせます');
        statusBox.append(h('p', { class: 'p08-a-lead p08-a-under' }, notes.join('。')));
      }
    }
  }

  function drawSummary() {
    clear(summaryBox);
    const s = watch().summary;
    if (!s || watch().on) return;
    const box = h('div', { class: 'inset p08-a-summary', role: 'list' });
    if (!s.items.length) box.append(h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, '知らせた音はありません'))));
    for (const it of s.items) {
      const times = it.times.length <= 2 ? `（${it.times.map(hm).join('・')}）` : '';
      const name = it.candidate ? soundTitle({ name: it.name, status: 'candidate' }) : it.name;
      const row = h('div', { class: `row p08-a-sum-row ${it.candidate ? 'cand' : ''}`, role: 'listitem' },
        h('span', { class: 'lead sym p08-s-ic' }, icon(SOUND_ICON[it.label] || 'waveform')),
        h('span', { class: 'main' }, h('span', { class: 'title' }, name), h('span', { class: 'subtitle num' }, `${it.count}回${times}`)));
      if (it.candidate) {
        // 届かなかった音は、まとめの行からそのまま「違う」「覚えさせる」
        const ids = it.ids || [];
        const acts = h('div', { class: 'p08-a-sum-acts' },
          button({ label: '違う', variant: 'secondary', a11y: `${name}は違う音`, onTap: () => { for (const id of ids) rt.db.update('sound_events', id, { status: 'rejected', feedback: 'false_positive' }); s.items = s.items.filter((x) => x !== it); drawSummary(); rt.effect({ type: 'toast', text: '違う音として記録しました' }); } }),
          String(it.label).startsWith('custom_') ? null : button({ label: '覚えさせる', variant: 'secondary', a11y: `${name}を覚えさせる`, onTap: () => { rt.ui.p08_teach = { step: 0, from: it.label, name: it.label === 'door_bell' ? 'うちのチャイム' : `うちの${it.name}` }; rt.navigate('teach'); } }));
        row.append(acts);
      }
      box.append(row);
    }
    if (summaryBox._shown !== s) { summaryBox._shown = s; scroll.scrollTop = 0; }
    // 自分で止めた時以外は、止まった理由を先に書く。一時停止していた時間も書く
    const why = { battery: `電池が残り${Math.round((s.battery ?? 0.09) * 100)}%になったため、見守りを止めました。充電器につないでから始め直してください`, mic: 'マイクがオフになったため、見守りを止めました', max: '12時間たったため、見守りを止めました' }[s.reason];
    if (why) summaryBox.append(banner({ text: why, tone: 'warning' }));
    const paused = s.paused_ms >= 60000 ? `通話などで${Math.round(s.paused_ms / 60000)}分聞けない時間がありました。` : s.paused_ms > 0 ? `通話などで${Math.round(s.paused_ms / 1000)}秒聞けない時間がありました。` : '';
    summaryBox.append(section(box, { header: `見守りのまとめ・${hm(s.from)}〜${hm(s.to)}`, footer: (s.notified ? `通知は${s.notified}回でした。` : '通知はしていません。') + paused }));
  }

  function drawNow() {
    clear(nowBox);
    const w = watch(), top = amb().top || [];
    if (!w.on && !peeking()) return;
    const box = h('div', { class: 'inset p08-a-now', role: 'list' });
    if (w.paused) {
      box.append(h('div', { class: 'row' }, h('span', { class: 'lead sym p08-s-ic' }, icon(w.paused === 'call' ? 'phone' : 'mic.slash')), h('span', { class: 'main' }, h('span', { class: 'title' }, '聞いていません'), h('span', { class: 'subtitle' }, w.paused === 'call' ? '通話が終わるまで待っています' : 'マイクが空くのを待っています'))));
      nowBox.append(section(box, { header: nowList?.title || 'いま聞こえる音' }));
      return;
    }
    const thr = aboveOf(rt);
    if (!top.length || amb().quiet) box.append(h('div', { class: 'row' }, h('span', { class: 'lead sym p08-s-ic' }, icon('moon')), h('span', { class: 'main' }, h('span', { class: 'title' }, '静か'), h('span', { class: 'subtitle' }, top[0] ? `いちばん近い音: ${top[0].name}` : '目立つ音はありません'))));
    for (const t of top) {
      if (amb().quiet && t.score < 0.35) continue;
      // ずっと鳴っている音（音楽・空調・話し声）は知らせないので、強調しない
      const over = t.score >= thr && !t.bed;
      box.append(h('div', { class: `row p08-a-meter ${over ? 'over' : ''}`, role: 'listitem', 'aria-label': `${t.name}、${over ? '鳴っています' : '小さく聞こえます'}` },
        h('span', { class: 'lead sym p08-s-ic' }, icon(t.icon || 'waveform')),
        h('span', { class: 'main' }, h('span', { class: 'p08-a-mt' }, h('span', { class: 'title' }, t.name), over ? h('span', { class: 'p08-a-on' }, '鳴っています') : null),
          h('span', { class: 'p08-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.round(t.score * 100)}%` } }), h('b', { style: { left: `${thr * 100}%` } })))));
    }
    const foot = peeking() ? '見守りは止めたまま、10秒だけ聞いています。' : '棒が縦の線を数秒超え続けた音を知らせます。';
    nowBox.append(section(box, { header: nowList?.title || 'いま聞こえる音', footer: foot }));
  }

  // タイムライン: 直近 3 分。行は音の種類、知らせる大きさに届いた所は濃く、届かない所は淡く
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
    const thr = aboveOf(rt);
    rowsL.forEach((lab, i) => {
      const y = i * rowH;
      const item = tl.find((x) => x.label === lab);
      const t = svg('text', { x: 0, y: y + 17, class: 'p08-tl-l' }); t.textContent = item?.name || lab; s.append(t);
      s.append(svg('line', { x1: 92, x2: W, y1: y + rowH / 2, y2: y + rowH / 2, class: 'p08-tl-base' }));
      // 続いた所は 1 本の帯にまとめる（0.75 秒ごと。間が 1.2 秒より空いたら切る）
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
    const legend = h('div', { class: 'p08-tl-legend' }, h('span', {}, h('i', { class: 'hit' }), '知らせる大きさ'), h('span', {}, h('i', { class: 'near' }), 'それより小さい'), h('span', {}, h('i', { class: 'bed' }), 'ずっと鳴っている音'));
    tlBox.append(section(h('div', { class: 'inset p08-a-tl' }, rowsL.length ? s : h('div', { class: 'p08-tl-empty' }, 'まだ目立つ音はありません'), legend), { header: tlItem?.title || '音のタイムライン' }));
  }

  function drawRules() {
    clear(rulesBox);
    const rows = runQuery(c, rulesList?.source || 'alert_rules') || [];
    const box = h('div', { class: 'inset', role: 'list' });
    for (const r of rows) {
      const tg = toggle({ checked: !!r.enabled, label: `${r.name}を知らせる`, onChange: (v) => rt.db.update('alert_rules', r.id, { enabled: v }) });
      box.append(h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'lead sym p08-s-ic' }, icon(SOUND_ICON[r.label] || 'waveform')),
        h('span', { class: 'main' }, h('span', { class: 'title' }, r.name), r.source === 'custom' ? h('span', { class: 'subtitle' }, '自作の音') : r.label === 'smoke_alarm' ? h('span', { class: 'subtitle p08-a-smoke' }, SMOKE_NOTE) : null), tg));
    }
    const qh = rt.settings.quiet_hours;
    rulesBox.append(section(box, { header: rulesList?.title || '知らせる音', footer: `夜${String(qh || '').replace('-', '〜')}は音を鳴らさず、振動だけで知らせます。火災報知器は時間帯に関係なく鳴らします。` }));
  }

  function drawLog() {
    clear(logBox);
    const rows = runQuery(c, logList?.source || 'sound_events order by started_at desc limit 30') || [];
    if (!rows.length) { logBox.append(section(emptyState({ iconName: 'ear', title: logList?.empty || '聞き分けた音がここに並びます', body: '見守り中に知らせた音と、知らせるほどではなかった音が残ります' }), { header: logList?.title || '記録' })); return; }
    const box = h('div', { class: 'inset', role: 'list' });
    const hl = rt.ui._link_row;
    for (const r of rows) {
      let el = soundRow(view, c, r, { onTap: (e, rowEl) => soundMenu(view, c, r, e, rowEl) });
      // 通知から開いた時は、その出来事の行を目立たせて見える所へ（CRITIQUE-r2 U-20）
      if (hl?.table === 'sound_events' && String(hl.id) === String(r.id)) {
        (el.classList.contains('row') ? el : el.querySelector('.row') || el).classList.add('link-hl');
        // 直後の描き直し（記録を足した通知）でも目立たせ続ける。少ししたら外す
        if (!hl._t) hl._t = setTimeout(() => { if (rt.ui._link_row === hl) rt.ui._link_row = null; }, 3000);
        if (hl._scrolled) { box.append(el); continue; }
        hl._scrolled = true;
        el.dataset.linkRow = '1';
        const toView = () => { const cur = logBox.querySelector('.link-hl') || el; const sc = cur.closest('.scroll'); if (cur !== el) { el = cur; } if (!sc) return; const r = el.getBoundingClientRect(), sr = sc.getBoundingClientRect(); sc.scrollTo({ top: sc.scrollTop + (r.top - sr.top) - sr.height * 0.4, behavior: 'smooth' }); };
        setTimeout(toView, 450);
      }
      box.append(el);
    }
    logBox.append(section(box, { header: logList?.title || '記録', footer: '「かもしれない音」は、知らせるほど確かではなかった音です。押すと「この音を覚えさせる」。' }));
  }

  drawStatus(); drawSummary(); drawRules(); drawLog();
  c.onData(() => { drawRules(); drawLog(); if (!watch().on) drawSummary(); });
  let lastHop = -1, lastSec = -1;
  c.live(() => {
    const w = watch();
    const pk = peeking();
    if (w.on !== lastOn || pk !== lastPeek) { lastOn = w.on; lastPeek = pk; lastMode = `${w.paused}|${w.saving}`; drawStatus(); drawSummary(); drawNow(); drawTimeline(); }
    else if (w.on && `${w.paused}|${w.saving}` !== lastMode) { lastMode = `${w.paused}|${w.saving}`; drawStatus(); drawNow(); }
    if (pk) { const k = Math.floor(rt.t / 750); if (k !== lastHop) { lastHop = k; drawNow(); } }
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
