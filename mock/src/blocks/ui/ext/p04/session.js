// p04 姿勢トレ: カメラの画面（準備 → 秒読み → 実施 → 一時停止）。T03 を pose_fitness の時だけ描き替える。
// 一番大事なのは「2m 先から操作できること」（§10 P04・§5.11・§5.12）:
//   - 準備: ボタンを押しに来させない。全身が映ると自動で始まることと、声でも始められることを大きな文字で出す。
//     押す道は下の小さな「すぐ始める」だけ。マイクが未設定なら「声で操作する」で許可を求められる。
//   - 秒読み: 数字は中央のガラスの丸の中（映像の上の文字には下敷き §2.1.5）。
//   - 実施中: 左上の状態の帯の下に、聞いている印つきの「『ストップ』で止まります」（§5.11 statusPill listening）。
//     右端の深さの目盛りは「深さ」の札と目標の線つき。届いたら緑。指摘の帯は直し方を大きく、状態を小さく 2 行で。
//   - 操作: 一時停止（ガラス）と、終了（輪郭。「終了」＋小さく「長押し」）。運動記録と同じ形。
import { defineTemplate } from '../../../../app/templates.js';
import { renderItem } from '../../../../app/context.js';
import { h, icon, pressable } from '../../../../ui/dom.js';
import { iconButton, button, statusPill, banner, holdToConfirm } from '../../../../ui/kit.js';
import { registerBlock } from '../../../../core/registry.js';

const APP = 'pose_fitness';

defineTemplate('T03', (view, sd, c, o) => {
  const rt = view.rt;
  const el = h('div', { class: 'screen camera-screen p04-cam', style: { background: '#000' } });
  el._onMedia = true;
  const top = h('div', { class: 'cam-top' });
  const bottom = h('div', { class: 'cam-bottom p04-bottom' });
  const cc = c.child({});
  cc.t03 = { el, top, bottom, modes: h('div'), left: h('div'), center: h('div'), right: h('div') };
  const node = (type) => [...rt.nodes.values()].find((n) => n.cfg.type === type);
  const sp = node('recipe.set_progress');
  const cue = node('proc.cue_scheduler');
  const frame = node('proc.in_frame_check');
  const mic = () => rt.perm.microphone === true;
  let quick = null;

  for (const item of sd.body || []) {
    const t = item.type;
    if (t === 'ui.camera_view') { const e = renderItem(cc, { ...item, _guide: !!sp }); if (e) el.append(e); continue; }
    if (t === 'ui.metric' && item.prominence === 'hero') { const e = renderItem(cc, { ...item, _cam: true }); if (e) el.append(e); continue; }
    if (t === 'ui.gauge') { const e = renderItem(cc, { ...item, _cam: true }); if (e) el.append(e); continue; }
    if (t === 'ui.timer') { const e = renderItem(cc, { ...item, _cam: true }); if (e) el.append(e); continue; }
    if (t === 'ui.banner') { const e = renderItem(cc, { ...item, _cam: true }); if (e) top.append(e); continue; }
    if (t === 'ui.text') continue;   // 指摘の帯は下で描く（直し方＋状態の 2 行）
    if (t === 'ui.button') {
      // 準備中の「すぐ始める」: 主ボタンにしない。下の小さなガラスの文字ボタン（手が届く人だけが使う道）
      const e = renderItem(cc, { ...item, _cam: true });
      if (e) { quick = e; e.querySelector('.btn')?.classList.add('p04-quick'); e.classList.add('p04-quick'); }
      continue;
    }
    const e = renderItem(cc, item); if (e) top.append(e);
  }

  // 指摘の帯（下）。直し方を大きく、状態の言葉を 2 行目に小さく
  const cueText = h('span', { class: 'p04-cue-t' }), cueSub = h('span', { class: 'p04-cue-s' });
  const cueBand = h('div', { class: 'cam-cue p04-cue', role: 'status', 'aria-live': 'assertive', style: { position: 'relative', left: '0', right: '0', display: 'none' } },
    h('span', { class: 'mark', 'aria-hidden': 'true' }, '!'), h('span', { class: 'p04-cue-tx' }, cueText, cueSub));
  bottom.append(cueBand);

  if (!sp) { el.append(top, bottom); return el; }

  // 状態の帯と、声の操作の帯（左上）
  const pill = statusPill({ kind: 'paused', text: '', onMedia: true });
  const voice = h('div', { class: 'pill glass clear p04-voice', role: 'status' }, h('span', { class: 'p04-mic' }, icon('mic')), h('span', { class: 'txt' }, ''));
  const reason = banner({ text: '', tone: 'warning', onMedia: true });
  reason.style.margin = '0'; reason.style.display = 'none';
  const close = iconButton('xmark', { a11y: 'やめる', onTap: () => c.exec(`stop:${sp.id}`), cls: 'clear' });
  top.prepend(h('div', { class: 'cam-top-row' }, close, pill), voice, reason);

  // 準備の案内（下）。2m 先から読める大きさ
  const gTitle = h('div', { class: 'p04-guide-t' }), gSub = h('div', { class: 'p04-guide-s' });
  // 置き方（種目の最初のセット）。種目が変わる時は「次は〇〇」と、置き直す時間（8 秒）を出す
  const gNext = h('div', { class: 'p04-guide-k' }), gPlaceT = h('span', {});
  const gPlace = h('div', { class: 'p04-guide-p' }, icon('iphone'), gPlaceT);
  const askMic = h('button', { class: 'p04-askmic' }, icon('mic'), h('span', {}, '声で操作する'));
  pressable(askMic, () => view.perms?.request('microphone'));
  const guide = h('div', { class: 'p04-guide', role: 'status', 'aria-live': 'polite' }, gNext, gPlace, gTitle, gSub, askMic);
  top.append(guide);
  if (quick) bottom.append(quick);

  // 一時停止・再開・終了（下端）
  const ctl = h('div', { class: 'btn-row cam-ctl p04-ctl' });
  const pauseBtn = button({ label: '一時停止', iconName: 'pause.fill', variant: 'secondary', onTap: () => c.exec('emit:pause') });
  pauseBtn.classList.add('glass', 'clear', 'on-media-btn', 'big');
  const resumeBtn = button({ label: '再開', iconName: 'play.fill', variant: 'primary', onTap: () => c.exec('emit:resume') });
  resumeBtn.classList.add('big');
  const endBtn = holdToConfirm({ label: '終了', iconName: 'stop.fill', onConfirm: () => c.exec(`stop:${sp.id}`) });
  endBtn.classList.add('p04-end');
  endBtn.setAttribute('aria-label', '終了。長押しで終了します');
  endBtn.querySelector('.label').replaceWith(h('span', { class: 'label p04-end-label' }, h('span', { class: 'l1' }, '終了'), h('span', { class: 'l2' }, '長押し')));
  ctl.append(pauseBtn, resumeBtn, endBtn);
  bottom.append(ctl);

  // 秒読み（中央のガラスの丸）と一時停止の暗幕
  const shade = h('div', { class: 'cam-paused-shade', style: { opacity: '0' } });
  const cdNum = h('span', { class: 'p04-cd-n' });
  const cd = h('div', { class: 'p04-cd', 'aria-live': 'assertive', style: { display: 'none' } }, h('div', { class: 'p04-cd-ring' }, cdNum, h('span', { class: 'p04-cd-l' }, 'まもなく開始')));
  el.append(shade, cd);

  const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const setText = (node, t) => { if (node._t !== t) { node._t = t; node.textContent = t; } };
  const show = (node, on) => { const d = on ? '' : 'none'; if (node.style.display !== d) node.style.display = d; };
  let lastKey = '', lastCd = null;
  c.live(() => {
    const st = sp.out.state, out = sp.out;
    const elapsed = out.active_since != null ? rt.t - out.active_since : null;
    let kind = 'paused', text = '';
    if (st === 'ready') { kind = 'listening'; text = `${out.label || ''}　準備中`.trim(); }
    else if (st === 'countdown') { kind = 'listening'; text = out.label || ''; }
    else if (st === 'active') { kind = 'recording'; text = `${out.label || '実施中'}${elapsed != null ? '　' + fmt(elapsed) : ''}`; }
    else if (st === 'paused') { kind = 'paused'; text = '一時停止中'; }
    const key = kind + text;
    if (key !== lastKey) { lastKey = key; pill.className = `pill ${kind} glass clear`; pill.querySelector('.txt').textContent = text; }

    // 声の操作の帯: 聞いている時だけ（マイクが許可されている時）
    const vt = !mic() ? '' : st === 'active' || st === 'countdown' ? '「ストップ」で止まります' : st === 'paused' ? '「スタート」で再開します' : '';
    setText(voice.querySelector('.txt'), vt); show(voice, !!vt);

    const paused = st === 'paused';
    shade.style.opacity = paused ? '1' : '0';
    show(pauseBtn, st === 'active'); show(resumeBtn, paused); show(endBtn, st === 'active' || paused);
    show(close, st === 'ready' || st === 'countdown');

    // 準備の案内
    const inFrame = frame?.out.in_frame === true;
    const ready = st === 'ready';
    const placing = ready ? Number(out.placing_left) || 0 : 0;
    const place = ready && out.set_no === 1 ? out.ex?.spec?.placement || '' : '';
    setText(gNext, ready && out.set_no === 1 && out.item_no > 1 ? `次は${out.label}` : '');
    setText(gPlaceT, place);
    show(gNext, !!gNext._t); show(gPlace, !!place);
    if (placing) {
      setText(gTitle, `置き直す時間　あと${placing}秒`);
      setText(gSub, mic() ? '置けたら「スタート」と言ってください' : '');
    } else {
      setText(gTitle, ready ? (inFrame ? 'そのまま。まもなく始まります' : '全身が映ると自動で始まります') : '');
      setText(gSub, ready ? (mic() ? '「スタート」と言っても始まります' : rt.perm.microphone === false ? 'マイクがオフのため、声では操作できません' : '') : '');
    }
    guide.classList.toggle('placing', !!placing);
    show(guide, ready); show(gSub, ready && !!gSub._t); show(askMic, ready && rt.perm.microphone === undefined);
    guide.classList.toggle('good', ready && inFrame && !placing);
    el.classList.toggle('is-ready', ready);

    const rt2 = paused ? pauseText(out.pause_reason) : '';
    if (reason._t !== rt2) { reason._t = rt2; show(reason, !!rt2); reason.querySelector('.b-text').textContent = rt2; }

    const n = st === 'countdown' ? out.countdown_left : null;
    if (n !== lastCd) { lastCd = n; show(cd, !!n); if (n) cdNum.replaceChildren(h('span', { class: 'p04-cd-pop' }, String(n))); }

    // 指摘の帯
    const cur = cue?.out.current, det = cue?.out.detail;
    const ct = st === 'active' && cur ? String(cur) : '';
    setText(cueText, ct); setText(cueSub, ct && det ? String(det) : ''); show(cueSub, !!(ct && det)); show(cueBand, !!ct);
  });
  el.append(top, bottom);
  return el;
}, { app: APP });

function pauseText(r) {
  if (!r) return '';
  if (/frame|subject/.test(r)) return '体が枠から出ました。戻ると再開します';
  if (/quality/.test(r)) return '暗くて体が見えにくいです。明るい所へ';
  if (/voice/.test(r)) return '';   // 声の帯が「『スタート』で再開します」と言うので重ねない
  if (/guard/.test(r)) return '端末が動きました。置き直すと再開します';
  return '止めています。「再開」で続けます';
}

// 深さの目盛り（右端）: 「深さ」の札、十分な深さの線（白 1pt）、届いたら緑。立った位置 = 0、十分な深さ = 線（80% の高さ）
registerBlock('ui.gauge', {
  render(item, c, base) {
    if (!item._cam) return base ? base(item, c) : h('div');
    const fill = h('i'), line = h('b');
    const bar = h('div', { class: 'p04-depth-bar' }, fill, line);
    const el = h('div', { class: 'p04-depth', role: 'meter', 'aria-label': '深さ', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span', { class: 'p04-depth-l' }, '深さ'), bar);
    const T = 0.8;
    line.style.top = `${T * 100}%`;
    let lastP = -1;
    c.live(() => {
      const v = Number(c.val(item.value)), lo = Number(c.val(item.min)), hi = Number(c.val(item.max));
      if (!isFinite(v) || !isFinite(lo) || !isFinite(hi) || hi === lo) { el.style.opacity = '0'; return; }
      el.style.opacity = '1';
      const p = Math.max(0, Math.min(1, (hi - v) / (hi - lo)));
      if (Math.abs(p - lastP) < 0.005) return;
      lastP = p;
      fill.style.height = `${Math.min(1, p * T + (p >= 1 ? 0.04 : 0)) * 100}%`;
      el.classList.toggle('ok', p >= 0.98);
      el.setAttribute('aria-valuenow', Math.round(p * 100));
      el.setAttribute('aria-valuetext', p >= 0.98 ? '十分な深さ' : `十分な深さまで${Math.round((1 - p) * 100)}%`);
    });
    return el;
  },
}, { app: APP });
