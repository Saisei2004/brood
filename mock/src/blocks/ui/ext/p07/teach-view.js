// 物を教える画面（recipe.teach が作る camera 画面の ui.camera_view）。端末はスタンドに立てた固定カメラ。
// 「これは〇〇」と言う → 回して見せる → 「おわり」→ PC の Claude が確かめ、足りない向きを頼む → 学習 → 正解率 → 使ってみる
import { h } from '../../../../ui/dom.js';
import { button, iconButton, statusPill, aiWaiting, linearProgress, hitsText } from '../../../../ui/kit.js';
import { drawLensScene } from '../../../../render/ext/p07.js';
import { SCENES, W, H, SECTORS, HANDLE_SECTORS } from '../../../ext/p07/world.js';
import { ic, teachNode, camNode } from './common.js';

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, a = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function renderTeach(item, c) {
  const rt = c.rt;
  const T = () => teachNode(rt)?.out || {};
  const act = (n) => teachNode(rt)?.inst.actions?.[n]?.({});
  const root = h('div', { class: 'p07-cam p07-teach', role: 'region', 'aria-label': '物を教えるカメラ' });
  const canvas = h('canvas', { class: 'p07-video', 'aria-hidden': 'true' });
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d');

  // 向きの輪（12 区画）。床に置いた輪を斜めから見た楕円で、手前が今カメラに向いている面
  const mb = SCENES.mug_fixed.objects[0].box;
  const cx = (mb.x + mb.w / 2) * W, cy = (mb.y + mb.h) * H - 4, rx = mb.w * W * 0.78, ry = 30;
  const ring = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'p07-ring', 'aria-hidden': 'true' });
  const segs = [];
  for (let i = 0; i < SECTORS; i++) { const p = sv('path', { class: 'seg' }); ring.append(p); segs.push(p); }
  const now = sv('circle', { r: 5, class: 'now' }); ring.append(now);
  const tag = h('div', { class: 'p07-teach-tag' });

  const close = iconButton('xmark', { a11y: '閉じる', cls: 'clear', onTap: () => { act('cancel'); c.exec('back'); } });
  const pill = statusPill({ kind: 'listening', text: '', onMedia: true });
  const top = h('div', { class: 'p07-top' }, close, pill, h('span', { class: 'sp' }));
  const panel = h('div', { class: 'p07-teach-panel', role: 'status', 'aria-live': 'polite' });
  root.append(canvas, ring, tag, top, panel);

  let panelKey = '', meter = null, bar = null;
  function fillPanel(st) {
    panel.replaceChildren();
    meter = null; bar = null;
    const seenN = (st.seen || []).filter((v) => v >= 0.5).length;
    if (st.state === 'idle') {
      panel.append(h('div', { class: 'p-title' }, '「これは〇〇」と言ってください'),
        h('div', { class: 'p-body' }, '端末を立てて置き、教えたい物を真ん中に映します。名前を言うと録画が始まります。'),
        h('div', { class: 'p-eg' }, ic('mic'), h('span', {}, '例: これはうちのマグカップ')));
    } else if (st.state === 'collect' || st.state === 'request') {
      if (st.state === 'request') panel.append(askCard(st, false));
      else panel.append(h('div', { class: 'p-title' }, `「${st.label}」を録画中`), h('div', { class: 'p-body' }, '少しずつ回して、いろいろな向きを見せてください。終わったら「おわり」と言います。'));
      meter = h('div', { class: 'p-meter num' });
      panel.append(h('div', { class: 'p-row' }, meter, button({ label: '終了', variant: 'primary', a11y: '録画を終了', onTap: () => act('finish') })));
    } else if (st.state === 'checking') {
      panel.append(aiWaiting({ text: 'PCで確かめています', stages: ['録画を送信', '向きを確認'], current: 1, onCancel: () => act('cancel') }));
    } else if (st.state === 'training') {
      bar = linearProgress(st.progress || 0);
      panel.append(h('div', { class: 'p-title' }, '学習しています'), h('div', { class: 'p-body num' }, `録画から${st.samples}枚・${seenN}の向き。PCで作っています`), bar);
    } else if (st.state === 'report') {
      const n = st.tested || 0, hit = Math.round((st.accuracy || 0) * n);
      panel.append(h('div', { class: 'p-kicker' }, ic('check-check'), '覚えました'),
        h('div', { class: 'p-title num' }, hitsText(hit, n, '枚')),
        h('div', { class: 'p-body num' }, `録画に使わなかった写真で試しました。取っ手の側からでも「${st.label}」と分かります。`),
        h('div', { class: 'btn-row' }, button({ label: '使ってみる', variant: 'primary', onTap: () => act('deploy') }), button({ label: '教え直す', variant: 'secondary', onTap: () => act('redo') })));
    } else if (st.state === 'deployed') {
      panel.append(h('div', { class: 'p-title' }, `「${st.label}」を覚えました`), h('div', { class: 'p-body' }, 'カメラで映すと、この名前で出ます。'));
    }
  }
  function askCard(st, compact) {
    return h('div', { class: `p-ask ${compact ? 'compact' : ''}` },
      h('div', { class: 'from' }, ic('monitor'), 'PCで確認'),
      h('div', { class: 'say' }, st.ask),
      compact ? null : h('div', { class: 'p-body' }, '取っ手が右にある向きと、左にある向き。それぞれ2秒ほど映してください。'),
      compact ? null : h('div', { class: 'p-eg' }, ic('rotate-3d'), h('span', {}, 'オレンジの所がまだ見ていない向きです')));
  }

  c.live(() => {
    const st = T();
    const frame = camNode(rt)?.out.frame || {};
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawLensScene(g, { scene: 'mug_fixed', t: rt.t, angle: st.angle || 0, brightness: frame.brightness ?? 0.55 });
    // 状態の帯
    const collecting = st.state === 'collect' || st.state === 'request';
    const pk = collecting ? 'recording' : st.state === 'idle' ? 'listening' : 'paused';
    const pt = collecting && st.state === 'request' ? `録画中 ${fmt(rt.t - (st.since ?? rt.t))}` : collecting ? `録画中 ${fmt(rt.t - (st.since ?? rt.t))}` : st.state === 'idle' ? '聞いています' : st.state === 'checking' ? 'PCで確認中' : st.state === 'training' ? '学習中' : st.state === 'report' ? '学習済み' : '';
    if (pill._k !== pk + pt) { pill._k = pk + pt; pill.className = `pill ${pk} glass clear`; pill.querySelector('.txt').textContent = pt; pill.style.display = pt ? '' : 'none'; }
    // 輪
    const show = st.state !== 'idle';
    ring.style.opacity = show ? '1' : '0';
    const ask = st.state === 'request';
    const front = (st.angle || 0) * Math.PI / 180;
    for (let i = 0; i < SECTORS; i++) {
      // 区画 i の中心の方位（物に対して）。カメラから見ると「物の角度 − 区画」が手前（下）に来る
      const a0 = (i * 30) * Math.PI / 180 - front + Math.PI / 2, a1 = a0 + (28 * Math.PI) / 180;
      const pt = (a) => `${(cx + Math.cos(a) * rx).toFixed(1)} ${(cy + Math.sin(a) * ry).toFixed(1)}`;
      segs[i].setAttribute('d', `M${pt(a0)} A${rx} ${ry} 0 0 1 ${pt(a1)}`);
      const v = (st.seen || [])[i] || 0;
      const cls = v >= 0.5 ? 'seg good' : ask && HANDLE_SECTORS.includes(i) ? 'seg need' : 'seg';
      if (segs[i]._c !== cls) { segs[i]._c = cls; segs[i].setAttribute('class', cls); }
    }
    now.setAttribute('cx', cx); now.setAttribute('cy', cy + ry);
    now.style.display = collecting ? '' : 'none';
    // 名前の札
    const lt = st.label && st.state !== 'idle' ? st.label : '';
    if (tag._t !== lt) { tag._t = lt; tag.replaceChildren(lt ? h('span', {}, lt) : ''); tag.style.display = lt ? '' : 'none'; }
    tag.style.transform = `translate(${cx}px, ${mb.y * H - 46}px) translateX(-50%)`;
    // 下の板
    const key = [st.state, st.label, st.ask, st.state === 'report' ? st.accuracy : ''].join('|');
    if (key !== panelKey) { panelKey = key; fillPanel(st); }
    if (meter) meter.textContent = `見えた向き ${(st.seen || []).filter((v) => v >= 0.5).length}/${SECTORS}`;
    if (bar) bar.querySelector('i').style.width = `${Math.round((st.progress || 0) * 100)}%`;
  });
  return root;
}
