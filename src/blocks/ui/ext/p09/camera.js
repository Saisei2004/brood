// 食事記録のカメラ画面（T03）の部品: 食卓の映像＋判定の枠、バーコードの映像＋読み取り枠、シャッター、案内の 1 行、依頼の帯。
// 映像は src/render/ext/p09.js が描く。枠の色は §2.1.4（白＝判定中・緑＝確か・橙＝確かめて）。
import { claim } from '../../../ext/p09/claim.js';
import { h, svg, icon, pressable } from '../../../../ui/dom.js';
import { iconButton, banner, spinner, button, section, listRow } from '../../../../ui/kit.js';
import { drawMealScene, drawPackageScene, PACKAGE_CODE_BOX } from '../../../../render/ext/p09.js';
import { LABEL_SAMPLES, LABEL_BOX } from '../../../ext/p09/food.js';
import { dayNav } from './days.js';

const W = 402, H = 874;
const dpr = () => Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);

claim('ui.camera_view', {
  render(item, c) {
    const rt = c.rt;
    const isCode = item.source === 'code';
    const node = rt.nodes.get(isCode ? 'code' : 'meal');
    const canvas = h('canvas', { width: W * dpr(), height: H * dpr(), 'aria-hidden': 'true' });
    const ctx = canvas.getContext('2d'); ctx.scale(dpr(), dpr());
    const overlay = svg('svg', { class: 'overlay', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
    const close = iconButton('xmark', { a11y: 'やめる', cls: 'clear', onTap: () => c.exec(isCode ? 'call:code.stop' : 'call:meal.stop') });
    const badge = h('div', { class: 'p09-cam-badge' });
    const el = h('div', { class: 'camera p09-cam', role: 'img', 'aria-label': isCode ? 'バーコードを映すカメラの映像' : '食卓を真上から映すカメラの映像' },
      canvas, overlay, h('div', { class: 'scrim-top' }), h('div', { class: 'scrim-bottom' }), h('div', { class: 'p09-cam-top' }, close, badge));
    let key = '';
    function drawOverlay() {
      const o = node?.out || {};
      const k = JSON.stringify(isCode ? [o.state, o.frames, o.mode] : [o.state, o.quality, o.regions]);
      if (k === key) return; key = k;
      overlay.replaceChildren();
      placed.length = 0;
      if (isCode) return codeOverlay(o);
      if (o.state === 'aiming') guideOverlay(o.quality === 'ok');
      for (const r of o.regions || []) regionBox(r);
    }
    function guideOverlay(ok) {
      // 真上から撮る枠（四隅のかぎ）。合ったら緑
      const x = 0.06 * W, y = 0.15 * H, w = 0.88 * W, hh = 0.64 * H, L = 30;
      const col = ok ? 'var(--overlay-good)' : 'var(--overlay-primary)';
      for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + hh, 1, -1], [x + w, y + hh, -1, -1]]) {
        const d = `M ${cx} ${cy + dy * L} L ${cx} ${cy} L ${cx + dx * L} ${cy}`;
        overlay.append(svg('path', { d, fill: 'none', stroke: 'var(--overlay-outline)', 'stroke-width': 7, 'stroke-linecap': 'round' }));
        overlay.append(svg('path', { d, fill: 'none', stroke: col, 'stroke-width': 4, 'stroke-linecap': 'round' }));
      }
      // 水平の目安（中央の十字）
      const mx = W / 2, my = y + hh / 2;
      overlay.append(svg('path', { d: `M ${mx - 12} ${my} H ${mx + 12} M ${mx} ${my - 12} V ${my + 12}`, stroke: col, 'stroke-width': 2, opacity: 0.8 }));
    }
    function regionBox(r) {
      const [bx, by, bw, bh] = r.box;
      const x = bx * W, y = by * H, w = bw * W, hh = bh * H;
      const col = r.level === 'scan' ? 'var(--overlay-primary)' : r.level === 'high' ? 'var(--overlay-good)' : 'var(--overlay-fix)';
      const g = svg('g', { class: r.checking ? 'p09-pulse' : '' });
      g.append(svg('rect', { x, y, width: w, height: hh, rx: 12, fill: 'none', stroke: 'var(--overlay-outline)', 'stroke-width': 5 }));
      g.append(svg('rect', { x, y, width: w, height: hh, rx: 12, fill: 'none', stroke: col, 'stroke-width': 2.5, 'stroke-dasharray': r.level === 'scan' ? '6 5' : null }));
      // 番号と料理名の札（枠の左上）。枠の幅より長い名前は「…」で切る（番号は残す）。先に置いた札と重なるなら枠の内側の下へ
      const maxW = w - 12;
      const width0 = (t) => 14 + [...t].reduce((a, ch) => a + (/[ -~]/.test(ch) ? 8 : 14), 0);
      // 札は番号だけ（名前は下のシートの一覧に任せる。「1 ほうれ…」と切らない。CRITIQUE-r2 V-36）。名前が枠に収まる短さなら添える
      let label = r.label && width0(`${r.n} ${r.label}`) <= maxW ? `${r.n} ${r.label}` : String(r.n);
      const width = (t) => 14 + [...t].reduce((a, ch) => a + (/[ -~]/.test(ch) ? 8 : 14), 0);
      while (width(label) > maxW && [...label].length > 3) label = `${[...label].slice(0, -2).join('')}…`;
      const tw = Math.min(maxW, width(label));
      let ly = y + 6;
      const hit = (yy) => placed.some((p) => x + 6 < p.x + p.w && p.x < x + 6 + tw && yy < p.y + 24 && p.y < yy + 24);
      if (hit(ly)) ly = y + hh - 30;
      placed.push({ x: x + 6, y: ly, w: tw });
      g.append(svg('rect', { x: x + 6, y: ly, width: tw, height: 24, rx: 12, fill: 'rgba(0,0,0,0.62)' }));
      const t = svg('text', { x: x + 13, y: ly + 17, fill: '#fff', 'font-size': 14, 'font-weight': 600 }); t.textContent = label;
      g.append(t);
      overlay.append(g);
    }
    const placed = [];
    function codeOverlay(o) {
      if (o.mode === 'label') return labelOverlay(o);
      const [bx, by, bw, bh] = PACKAGE_CODE_BOX;
      const x = bx * W - 14, y = by * H - 14, w = bw * W + 28, hh = bh * H + 28;
      const ok = o.state === 'found' || o.state === 'missing';
      const col = ok ? 'var(--overlay-good)' : 'var(--overlay-primary)';
      overlay.append(svg('rect', { x, y, width: w, height: hh, rx: 14, fill: 'none', stroke: 'var(--overlay-outline)', 'stroke-width': 6 }));
      overlay.append(svg('rect', { x, y, width: w, height: hh, rx: 14, fill: 'none', stroke: col, 'stroke-width': 3 }));
      if (!ok && o.frames > 0) overlay.append(svg('line', { x1: x + 10, x2: x + w - 10, y1: y + hh / 2, y2: y + hh / 2, stroke: 'var(--overlay-fix)', 'stroke-width': 2 }));
    }
    // 栄養成分表示を読む時の枠（四隅のかぎ）。読んでいる間は読み終えた行まで薄く塗る
    function labelOverlay(o) {
      const [bx, by, bw, bh] = LABEL_BOX;
      const x = bx * W, y = by * H, w = bw * W, hh = bh * H, L = 22;
      const ok = o.frames > 0 || o.state === 'label_read';
      const col = ok ? 'var(--overlay-good)' : 'var(--overlay-primary)';
      if (o.frames > 0 && o.state === 'label') overlay.append(svg('rect', { x: x + 4, y: y + 4, width: w - 8, height: (hh - 8) * Math.min(1, o.frames / 3), rx: 6, fill: 'var(--overlay-good)', opacity: 0.16 }));
      for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + hh, 1, -1], [x + w, y + hh, -1, -1]]) {
        const d = `M ${cx} ${cy + dy * L} L ${cx} ${cy} L ${cx + dx * L} ${cy}`;
        overlay.append(svg('path', { d, fill: 'none', stroke: 'var(--overlay-outline)', 'stroke-width': 7, 'stroke-linecap': 'round' }));
        overlay.append(svg('path', { d, fill: 'none', stroke: col, 'stroke-width': 4, 'stroke-linecap': 'round' }));
      }
    }
    let lastT = -1;
    c.live(() => {
      const o = node?.out || {};
      if (rt.t !== lastT) {
        lastT = rt.t;
        const t = rt.t / 1000;
        if (isCode) drawPackageScene(ctx, { width: W, height: H, t, product: o.product || LABEL_SAMPLES[o.target] || { barcode: o.target } });
        else drawMealScene(ctx, { width: W, height: H, scene: o.scene || 'asa', t, frozen: o.state === 'analyzing' || o.state === 'result' || o.state === 'saved' });
      }
      drawOverlay();
      // 左上の札: 判定の場所（端末内／クラウド）と今のモデル
      const m = rt.nodes.get('dish')?.out.model;
      const txt = isCode ? (o.mode === 'label' ? '端末内で読み取ります' : '見本の商品一覧から探します') : o.state === 'analyzing' && o.stage === 2 ? 'クラウドで確認中' : '端末内で判定';
      if (badge.textContent !== txt) badge.textContent = txt;
      // 結果のシートを開いている間は、撮る時の札と依頼の帯を下げる（シートとトーストの邪魔をしない）
      const quiet = !isCode && (o.state === 'result' || o.state === 'saved');
      if (badge.hidden !== quiet) badge.hidden = quiet;
    });
    return el;
  },
});

// カメラの上の案内の 1 行（判定中は段階と回る印）
claim('ui.text', {
  render(item, c) {
    if (item._cam) return camText(item, c);
    if (item.id === 'day_nav') return dayNav(item, c);
    return plainText(item, c);
  },
});
function camText(item, c) {
  const el = h('div', { class: 'p09-cam-hint', role: 'status', 'aria-live': 'polite' });
  const node = c.rt.nodes.get(/code\./.test(item.text) ? 'code' : 'meal');
  let key = '';
  const apply = () => {
    const o = node?.out || {};
    const txt = String(c.val(item.text) ?? '');
    const k = `${txt}|${o.state}|${o.stage}`;
    if (k === key) return; key = k;
    el.replaceChildren();
    el.style.display = txt && o.state !== 'result' ? '' : 'none';
    if (o.state === 'analyzing' || o.state === 'scanning' || (o.state === 'label' && o.frames > 0)) el.append(spinner(16));
    el.append(h('span', {}, txt));
    if (o.state === 'analyzing' && node.id === 'meal') {
      const line = h('div', { class: 'p09-stage-line' });
      (o.stages || []).forEach((s, i) => {
        if (i === 2 && !c.rt.settings.cloud_check) return;
        line.append(h('span', { class: i < o.stage ? 'done' : i === o.stage ? 'now' : '' }, s));
      });
      el.append(line);
    }
  };
  apply(); c.live(apply);
  return el;
}
function plainText(item, c) {
  // 今日の一言の助言・振り返りの要約（§5.15: 先に 1 文）
  const lead = item.id === 'week_line';
  const el = h('p', { class: `p09-text ${lead ? 'lead' : 'advice'}` });
  let last = null;
  const apply = () => {
    const v = String(c.val(item.text) ?? '');
    if (v === last) return; last = v;
    el.textContent = v;
    el.style.display = v ? '' : 'none';
  };
  apply(); c.live(apply);
  return el;
}

// 依頼の帯（カメラの上）: 学習用にもう少し撮ってほしい料理
claim('ui.banner', {
  render(item, c) {
    const box = h('div', { class: 'p09-cam-request' });
    let last = null;
    const apply = () => {
      const st = c.rt.nodes.get('meal')?.out.state;
      const v = st === 'result' || st === 'saved' ? '' : String(c.val(item.text) ?? '');
      if (v === last) return; last = v;
      box.replaceChildren(v ? banner({ text: v, tone: 'info', onMedia: !!item._cam }) : '');
    };
    apply(); c.live(apply);
    return box;
  },
});

// ボタン: カメラの上の主ボタンはシャッター（判定中は止める・結果が出たら開き直す）。他は土台の部品へ
claim('ui.button', {
  render(item, c, base) {
    if (item._cam && item.role === 'primary') return shutter(item, c);
    if (item.tap === 'run:pc') return pcButton(item, c, base);
    if (item.tap === 'call:meal.save') return saveButton(item, c, base);
    // 消すボタン（食事の中身の「食事を削除」）は一覧の下の赤い文字の行（iOS の設定と同じ形）。取り消しはトースト
    if (item.role === 'destructive') return section(h('div', { class: 'inset', role: 'list' }, listRow({ title: String(c.val(item.label) ?? ''), destructive: true, chevron: false, onTap: () => c.act(item) })), { cls: 'p09-destroy' });
    return base(item, c);
  },
});

function shutter(item, c) {
  const node = c.rt.nodes.get('meal');
  const btn = h('button', { class: 'shutter p09-shutter', 'aria-label': '撮る' }, h('i'));
  pressable(btn, () => {
    const s = node?.out.state;
    if (s === 'result') return c.exec('call:meal.open_result');
    if (s === 'aiming') c.act(item);
  });
  const retake = h('button', { class: 'p09-cam-side', 'aria-label': '撮り直す' }, icon('arrow.counterclockwise'), h('span', {}, '撮り直す'));
  pressable(retake, () => c.exec('call:meal.retake'));
  const wrap = h('div', { class: 'p09-shutter-row' }, h('span', { class: 'p09-cam-side ghost' }), btn, retake);
  let key = '';
  c.live(() => {
    const s = node?.out.state;
    if (s === key) return; key = s;
    btn.classList.toggle('busy', s === 'analyzing');
    btn.classList.toggle('done', s === 'result');
    btn.setAttribute('aria-label', s === 'result' ? '結果を見る' : s === 'analyzing' ? '判定しています' : '撮る');
    retake.style.visibility = s === 'result' || s === 'analyzing' ? 'visible' : 'hidden';
  });
  return wrap;
}

// 「PC に送って学習」: 動いている間は押せない（段階を出す）
function pcButton(item, c, base) {
  const box = h('div', { class: 'p09-pc-btn' });
  let key = '';
  c.live(() => {
    const st = c.rt.nodes.get('pc')?.out.state || 'idle';
    const n = c.rt.nodes.get('learn')?.out.pending ?? 0;
    const busy = ['sending', 'training', 'deploying'].includes(st);
    const k = `${busy}|${n > 0}`; if (k === key) return; key = k;
    if (busy) box.replaceChildren(button({ label: '覚えさせています', variant: 'primary', block: true, state: 'disabled', disabledReason: 'PCで覚えさせ終わるまでお待ちください' }));
    else if (!n) box.replaceChildren(button({ label: item.label, iconName: item.icon, variant: 'primary', block: true, state: 'disabled', disabledReason: '送る写真がまだありません。料理を撮るとたまります' }));
    else box.replaceChildren(base(item, c));
  });
  return box;
}

// 「記録する」: 何を記録するかを文言に入れる（「記録する（5品・623 kcal）」）。確かめていない品があっても押せる（行を直すのは任意）
function saveButton(item, c, base) {
  const node = c.rt.nodes.get('meal');
  const b = base(item, c);
  (b.matches?.('.btn') ? b : b.querySelector('.btn') || b).classList.add('p09-save');
  const lab = b.querySelector('.label') || b;
  let key = '';
  c.live(() => {
    const o = node?.out || {};
    const n = o.items?.length || 0, kcal = Math.round(o.total?.kcal || 0);
    const k = `${n}|${kcal}|${o.slot}`; if (k === key) return; key = k;
    const text = n ? `記録する（${n}品・${kcal.toLocaleString('ja-JP')} kcal）` : '記録する';
    if (lab === b) b.textContent = text; else lab.textContent = text;
    b.setAttribute('aria-label', n ? `${o.slot_label}として${n}品、${kcal}キロカロリーを記録する` : '記録する');
  });
  return b;
}
