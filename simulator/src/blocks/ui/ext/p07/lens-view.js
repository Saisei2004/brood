// なにこれのカメラ画面（ui.camera_view を visual_lens のときだけ差し替える）。
// live: 映像＋見つけた物の枠（調べる）／行の枠（文字）／訳の重ね描き（翻訳）。枠を押すとその物で止まる。
// frozen: 止めた写真の上で範囲を角でつまむか、指で囲んで選び直す。結果は下のシート（mid の段）に出す。
import { h, pressable } from '../../../../ui/dom.js';
import { button, iconButton, shutterButton, chips, spinner, photoGrid, list, listRow, hitsText, textField } from '../../../../ui/kit.js';
import { openSheet, openDialog, showToast } from '../../../../ui/overlays.js';
import { drawLensScene } from '../../../../render/ext/p07.js';
import { SCENES, W, H, linesOf, blocksOf, boxPx, QA, sway, CODE_KIND } from '../../../ext/p07/world.js';
import { ic, lensNode, askNode, camNode, MODES, MODE_LABEL, thumb, confWord } from './common.js';

// 記号は土台の表から引く（copy なども土台の表にある）
const btn = (o) => button(o);
// 写真をクラウドに送ってよいと答えた実行（アプリを開いている間）
const consented = new WeakSet();

const HINT = {
  look: ['物に向けてください', '調べたい物を押してください'],
  text: ['文字に向けてください', '撮ると行を選べます'],
  translate: ['文字に向けてください', ''],
};

export function renderLens(item, c) {
  const rt = c.rt;
  const lens = () => lensNode(rt);
  const L = () => lens()?.out || {};
  const act = (name, scope = {}) => lens()?.inst.actions?.[name]?.(scope);
  const myKey = rt.nav.stack.at(-1)?.key;

  const root = h('div', { class: 'p07-cam', role: 'region', 'aria-label': 'カメラの映像' });
  const stage = h('div', { class: 'p07-stage' });
  const canvas = h('canvas', { class: 'p07-video', 'aria-hidden': 'true' });
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d');
  const torchGlow = h('div', { class: 'p07-torch-glow' });
  const marks = h('div', { class: 'p07-marks' });          // 枠・行・訳（押せる）
  const svgNS = 'http://www.w3.org/2000/svg';
  const regionSvg = document.createElementNS(svgNS, 'svg');
  regionSvg.setAttribute('viewBox', `0 0 ${W} ${H}`); regionSvg.setAttribute('class', 'p07-region'); regionSvg.setAttribute('aria-hidden', 'true');
  const touch = h('div', { class: 'p07-touch' });
  stage.append(canvas, torchGlow, regionSvg, touch, marks);

  // ---- 上の段（ライト・言語）と案内
  let torch = false;
  const torchBtn = iconButton('flashlight', { a11y: 'ライト', cls: 'clear', onTap: () => { torch = !torch; torchBtn.setAttribute('aria-pressed', String(torch)); torchBtn.classList.toggle('on', torch); } });
  torchBtn.setAttribute('aria-pressed', 'false');
  const closeBtn = iconButton('xmark', { a11y: '撮り直す', cls: 'clear', onTap: () => act('again') });
  const lang = h('div', { class: 'p07-lang glass clear', role: 'status' }, ic('languages'), h('span', { class: 'from' }, '英語'), ic('arrow-right'), h('span', {}, '日本語'));
  const top = h('div', { class: 'p07-top' }, closeBtn, lang, h('span', { class: 'sp' }), torchBtn);
  const hint = h('div', { class: 'p07-hint', role: 'status', 'aria-live': 'polite' });
  // 「原文」を押している間だけ訳を消す
  const origBtn = h('button', { class: 'p07-orig glass clear', 'aria-label': '押している間は原文を表示' }, ic('text-cursor-input'), h('span', {}, '原文'));
  let showOrig = false;
  origBtn.addEventListener('pointerdown', () => { showOrig = true; origBtn.classList.add('is-pressed'); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) origBtn.addEventListener(ev, () => { showOrig = false; origBtn.classList.remove('is-pressed'); });

  // ---- 下の段（モード・シャッター・履歴・写真から）。置き場所は T03 の段（c.t03）。モードの切り替え（ui.choice）は型がモードの段に置く
  const lastBtn = h('button', { class: 'p07-last', 'aria-label': '履歴' });
  const lastWrap = h('div', { class: 'p07-last-wrap' }, lastBtn, h('span', { class: 'p07-last-cap', 'aria-hidden': 'true' }, '履歴'));
  pressable(lastBtn, () => c.exec('go:history'));
  const shutter = shutterButton({ onTap: () => { c.exec('haptic:light'); act('shutter'); } });
  shutter.setAttribute('aria-label', '撮って調べる');
  const photoBtn = h('button', { class: 'p07-photo glass clear', 'aria-label': '写真から調べる' }, ic('image'));
  pressable(photoBtn, () => pickPhoto());
  const slots = c.t03;
  slots?.left.append(lastWrap); slots?.center.append(shutter); slots?.right.append(photoBtn);
  const bottom = slots?.bottom || h('div');
  // 文字モードで文字が読めた時の印（行ごとの枠は出さない）。押すと撮って行を選ぶ
  const textCue = h('button', { class: 'p07-textcue glass clear', 'aria-label': '文字を読み取れます。撮って行を選ぶ' }, ic('scan-text'));
  pressable(textCue, () => { c.exec('haptic:light'); act('shutter'); });
  root.append(stage, top, hint, origBtn, textCue);

  // モードの segment（型がモードの段に置いた ui.choice の物）。表示を状態に合わせるために引く
  let seg = null;
  const adoptChoice = () => { seg = slots?.modes.querySelector('.segment') || null; };

  // 履歴の縮小（最後に調べた物）
  const drawLast = () => {
    const row = rt.db.has('captures') ? rt.db.all('SELECT * FROM captures ORDER BY created_at DESC LIMIT 1', [], 'captures')[0] : null;
    lastBtn.replaceChildren(row ? thumb(row.scene, row.region, 44) : ic('rotate-ccw-clock'));
  };
  drawLast();
  c.onData((ch) => { if (!ch || ch.table === 'captures') drawLast(); });

  // ---- 写真から（最近の写真を 4 枚出し、選ぶとその写真で調べる）
  function pickPhoto() {
    const items = ['sign', 'book', 'package', 'desk'].map((s) => ({ label: `${SCENES[s].label}の写真`, el: thumb(s, null, 120), scene: s }));
    const body = h('div', { class: 'p07-photos' }, photoGrid(items, { onTap: (it) => { handle.close(); act('photo', { scene: it.scene }); } }));
    const handle = openSheet(c.view.overlay, { title: '写真から調べる', titleCenter: true, content: body, detents: ['mid'], detent: 'mid' });
  }

  // ---- 範囲（frozen の調べる）: 角をつまむ／指で囲む
  let drag = null;
  const local = (e) => { const r = stage.getBoundingClientRect(); return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) }; };
  touch.addEventListener('pointerdown', (e) => {
    if (L().state !== 'frozen' || L().mode !== 'look') return;
    const p = local(e), R = regionPx();
    const corners = R ? [[R.x, R.y], [R.x + R.w, R.y], [R.x, R.y + R.h], [R.x + R.w, R.y + R.h]] : [];
    const k = corners.findIndex(([x, y]) => Math.hypot(p.x - x, p.y - y) < 30);
    drag = k >= 0 ? { kind: 'corner', k, R: { ...R } } : { kind: 'lasso', pts: [p] };
    try { touch.setPointerCapture(e.pointerId); } catch { /* 台本の指（合成の出来事）は捕まえられない */ }
    e.preventDefault();
  });
  touch.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = local(e);
    if (drag.kind === 'corner') {
      const R = drag.R, ax = drag.k % 2 ? R.x : R.x + R.w, ay = drag.k < 2 ? R.y + R.h : R.y;
      drag.live = { x: Math.min(ax, p.x), y: Math.min(ay, p.y), w: Math.max(40, Math.abs(p.x - ax)), h: Math.max(40, Math.abs(p.y - ay)) };
    } else drag.pts.push(p);
    drawRegion();
  });
  const endDrag = (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.kind === 'corner' && d.live) act('region', { box: toUnit(d.live) });
    if (d.kind === 'lasso') {
      const len = d.pts.reduce((a, p, i) => (i ? a + Math.hypot(p.x - d.pts[i - 1].x, p.y - d.pts[i - 1].y) : 0), 0);
      if (len > 60) {
        const xs = d.pts.map((p) => p.x), ys = d.pts.map((p) => p.y);
        act('region', { box: toUnit({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }) });
        c.exec('haptic:selection');
      } else {
        // 軽く押した: その位置の物を選ぶ
        const p = d.pts[0], o = sway(frozenT, L().scene);
        const hit = (SCENES[L().scene]?.objects || []).find((x) => p.x >= x.box.x * W + o.x && p.x <= (x.box.x + x.box.w) * W + o.x && p.y >= x.box.y * H + o.y && p.y <= (x.box.y + x.box.h) * H + o.y);
        if (hit) act('pick', { id: hit.id });
      }
    }
    drawRegion();
  };
  touch.addEventListener('pointerup', endDrag);
  touch.addEventListener('pointercancel', () => { drag = null; drawRegion(); });
  const toUnit = (b) => { const o = sway(frozenT, L().scene); return { x: (b.x - o.x) / W, y: (b.y - o.y) / H, w: b.w / W, h: b.h / H }; };
  const regionPx = () => (L().region ? boxPx(L().region, frozenT, L().scene) : null);
  const cornerEls = ['tl', 'tr', 'bl', 'br'].map((k) => { const e = h('div', { class: `p07-corner ${k}`, 'aria-hidden': 'true' }); touch.append(e); return e; });
  function drawRegion() {
    const st = L();
    regionSvg.replaceChildren();
    const on = st.state === 'frozen' && st.mode === 'look' && !!st.region;
    if (on) { const R0 = regionPx(); [[R0.x, R0.y], [R0.x + R0.w, R0.y], [R0.x, R0.y + R0.h], [R0.x + R0.w, R0.y + R0.h]].forEach(([x, y], i) => { cornerEls[i].style.transform = `translate(${x - 22}px, ${y - 22}px)`; cornerEls[i].style.display = ''; }); }
    else cornerEls.forEach((e) => { e.style.display = 'none'; });
    if (st.state !== 'frozen' || st.mode !== 'look') return;
    const R = drag?.kind === 'corner' && drag.live ? drag.live : regionPx();
    const NS = svgNS, el = (tag, a) => { const x = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) x.setAttribute(k, v); regionSvg.append(x); return x; };
    if (R && drag?.kind !== 'lasso') {
      const r = 14;
      el('path', { d: `M0 0H${W}V${H}H0Z M${R.x + r} ${R.y}H${R.x + R.w - r}Q${R.x + R.w} ${R.y} ${R.x + R.w} ${R.y + r}V${R.y + R.h - r}Q${R.x + R.w} ${R.y + R.h} ${R.x + R.w - r} ${R.y + R.h}H${R.x + r}Q${R.x} ${R.y + R.h} ${R.x} ${R.y + R.h - r}V${R.y + r}Q${R.x} ${R.y} ${R.x + r} ${R.y}Z`, 'fill-rule': 'evenodd', class: 'shade' });
      const k = 26;
      const corner = (x, y, sx, sy) => `M${x} ${y + sy * k}V${y + sy * r}Q${x} ${y} ${x + sx * r} ${y}H${x + sx * k}`;
      const d = [corner(R.x, R.y, 1, 1), corner(R.x + R.w, R.y, -1, 1), corner(R.x, R.y + R.h, 1, -1), corner(R.x + R.w, R.y + R.h, -1, -1)].join(' ');
      el('path', { d, class: 'handle-edge' }); el('path', { d, class: 'handle' });
    }
    if (drag?.kind === 'lasso' && drag.pts.length > 1) {
      el('path', { d: `M0 0H${W}V${H}H0Z`, class: 'shade light' });
      const d = drag.pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
      el('path', { d, class: 'lasso-edge' }); el('path', { d, class: 'lasso' });
    }
  }

  // ---- 枠・行・訳の要素（毎フレーム位置だけ動かす）
  const pool = new Map();
  const mark = (key, make) => { let e = pool.get(key); if (!e) { e = make(); e._key = key; pool.set(key, e); marks.append(e); } e._seen = true; return e; };
  const place = (e, b, rot = 0) => { e.style.transform = `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px)${rot ? ` rotate(${rot}deg)` : ''}`; e.style.width = `${b.w.toFixed(1)}px`; e.style.height = `${b.h.toFixed(1)}px`; };
  function objBox(o) {
    return mark(`o:${o.id}`, () => {
      const word = confWord(o.conf);
      const qr = o.kind === 'code' && o.sym === 'qr';
      const name = o.kind === 'code' ? (qr ? 'QR' : 'JAN') : word ? `たぶん${o.label}` : o.label;
      const tag = h('span', { class: `p07-tag ${word ? 'maybe' : ''}` }, o.kind === 'code' ? ic(qr ? 'scan' : 'scan-barcode') : null, h('span', { class: 'n' }, name));
      const e = h('button', { class: `p07-box ${o.kind === 'code' ? 'code' : ''}`, dataset: { obj: o.id }, 'aria-label': `${o.label}${word ? `、${word}` : ''}。押すと詳しく調べます` }, tag);
      pressable(e, () => { c.exec('haptic:selection'); act('pick', { id: o.id }); });
      e.classList.remove('pressable'); e.classList.add('p07-press');
      return e;
    });
  }
  function lineMark(l) {
    return mark(`l:${l.i}`, () => {
      const e = h('button', { class: 'p07-line', 'aria-label': l.text, 'aria-pressed': 'false' });
      pressable(e, () => {
        if (L().state !== 'frozen') { act('shutter'); return; }
        const sel = new Set(L().lines_sel || []); sel.has(l.i) ? sel.delete(l.i) : sel.add(l.i);
        act('lines', { sel: [...sel].sort((a, b) => a - b) }); c.exec('haptic:selection');
      });
      e.classList.remove('pressable'); e.classList.add('p07-press');
      return e;
    });
  }
  function trMark(b) {
    return mark(`t:${b.id}`, () => {
      const e = h('div', { class: 'p07-tr', role: 'img', 'aria-label': `訳: ${b.ja}` });
      // 地は元の文字の周りの色（上の縁と下の縁の平均）で上から下へ塗り、縁は 4pt ぼかして看板になじませる
      const bg = sampleBg(b);
      // 後ろの映像はぼかして残し（光の当たり方がそのまま見える）、拾った色を薄く重ねて元の文字を消す
      e.style.background = bg ? `linear-gradient(${bg.top}, ${bg.bot})` : b.bg; e.style.color = b.fg; e.style.fontWeight = b.bold ? '700' : '600';
      e.style.fontSize = `${b.fit.px}px`; e.style.lineHeight = `${b.fit.lh}px`;
      for (const r of b.fit.rows) e.append(h('span', {}, r));
      return e;
    });
  }

  // 訳を置く所の地の色を、映像の枠の上下の縁から拾う（看板の色むら・光の当たり方に合わせる）
  function sampleBg(b) {
    try {
      const p = boxPx(b.box, rt.t, curScene || 'sign');
      const xs = [0.04, 0.2, 0.4, 0.6, 0.8, 0.96].map((f) => p.x + p.w * f);
      const avg = (y) => {
        let r = 0, gg = 0, bb = 0;
        for (const x of xs) { const d = g.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data; r += d[0]; gg += d[1]; bb += d[2]; }
        return `rgba(${Math.round(r / xs.length)},${Math.round(gg / xs.length)},${Math.round(bb / xs.length)},0.93)`;
      };
      return { top: avg(p.y - 4), bot: avg(p.y + p.h + 4) };
    } catch { return null; }
  }

  // ---- 結果シート
  let sheet = null, sheetKey = '', answerEl = null, watchdog = null;
  const closeSheet = () => { if (sheet) { const s = sheet; sheet = null; sheetKey = ''; s.close(); } clearInterval(watchdog); watchdog = null; };
  function openResult() {
    fixOpen = false;
    const content = h('div', { class: 'p07-sheet' });
    sheet = openSheet(c.view.overlay, {
      title: '', content, detents: ['low', 'mid', 'high'], detent: 'mid', modal: false, closeButton: false,
      onClose: () => { if (sheet) { sheet = null; sheetKey = ''; act('again'); } },
    });
    sheet.el.classList.add('p07-result-sheet');
    clearInterval(watchdog);
    watchdog = setInterval(() => { if (!root.isConnected) closeSheet(); }, 300);
    return content;
  }
  function fillSheet() {
    const st = L();
    const content = sheet.body.firstChild;
    content.replaceChildren();
    answerEl = null;
    if (st.recognizing || !st.result) { content.append(h('div', { class: 'p07-wait', role: 'status' }, spinner(20), h('span', {}, '調べています'))); return; }
    if (st.mode === 'look') content.append(lookResult(st));
    else if (st.mode === 'text') content.append(textResult(st));
    else content.append(translateResult(st));
  }
  // 小さな副ボタン（記号＋文字・淡い地・高さ 36）。主ボタン「保存」の横に並べる
  const quiet = (label, iconName, onTap, a11y) => { const b = button({ label, iconName, variant: 'secondary', onTap, a11y }); b.classList.add('p07-quiet'); return b; };
  function lookResult(st) {
    const r = st.result;
    const wrap = h('div', { class: 'p07-look' });
    if (r.kind === 'none') {
      wrap.append(h('div', { class: 'p07-none' }, h('div', { class: 'r-title' }, r.title), h('div', { class: 'r-text' }, r.text)),
        h('div', { class: 'p07-acts' }, button({ label: 'もう一度', variant: 'primary', onTap: () => act('again') })));
      return wrap;
    }
    const isCode = r.kind === 'code';
    if (isCode && r.code && r.code.kind !== 'product') { wrap.append(codeResult(r, st)); return wrap; }
    const conf = r.conf ?? 1;
    // 名前・確信度・説明（シートの地に直接置く。カードで囲まない）
    const head = h('div', { class: 'r-title' }, h('span', { class: 'n' }, isCode ? r.product : r.title));
    if (conf < 0.85 && conf >= 0.6) head.append(h('span', { class: 'conf' }, ic('exclamationmark'), '確認してください'));
    if (r.own) head.append(h('span', { class: 'p07-own' }, ic('graduation-cap'), '自分で教えた物'));
    if (r.picked) head.append(h('span', { class: 'p07-own plain' }, r.verdict === 'wrong' ? '直した名前' : '選び直した名前'));
    else if (r.fixed) head.append(h('span', { class: 'p07-own plain' }, '前に直した名前'));
    wrap.append(head, h('div', { class: 'r-text' }, isCode ? `JAN ${r.title}　${r.text}` : r.verdict === 'wrong' && r.guess ? `端末の推定は「${r.guess}」でした。次からこの名前で出します。` : r.text));
    // 操作: 保存（主）＋小さな副ボタン
    const acts = h('div', { class: 'p07-acts' });
    acts.append(st.saved
      ? button({ label: '保存済み', iconName: 'checkmark', variant: 'secondary', state: 'disabled', disabledReason: '履歴に保存してあります' })
      : button({ label: '保存', variant: 'primary', onTap: () => { act('save'); showToast(c.view.overlay, { text: '保存しました', iconName: 'checkmark.circle' }); } }));
    if (isCode) acts.append(quiet('番号をコピー', 'copy', () => copy(r.title, '番号をコピーしました')));
    acts.append(quiet('ウェブで検索', 'globe', () => { c.exec(`open:search:${r.web || r.title}`); showToast(c.view.overlay, { text: 'ブラウザで検索を開きます', iconName: 'globe' }); }));
    if (!isCode) acts.append(quiet('もう一度', 'arrow.clockwise', () => act('again')));
    wrap.append(acts);
    wrap.append(h('div', { class: 'p07-src' }, ic('smartphone'), isCode ? '端末内で読み取り。写真は送りません' : '端末内で推定。写真は送らず、ウェブは名前だけで検索します'));
    if (!isCode && !r.own) wrap.append(feedbackRow(r));
    // ほかの候補（区切り線の下の段。確信度が中以下なら最初から開く）
    const cands = r.cands || [];
    if (cands.length) {
      const d = h('details', { class: 'p07-cands' }, h('summary', {}, h('span', {}, 'ほかの候補'), ic('chevron.down')));
      d.append(list(cands.slice(0, 3).map((x) => ({ title: x.title, onTap: () => act('candidate', { title: x.title }), chevron: false, trailing: h('span', { class: 'p07-pick' }, 'これにする') })), { variant: 'plain' }));
      if (conf < 0.85) d.setAttribute('open', '');
      wrap.append(d);
    }
    if (r.teachable && !r.own) {
      const t = listRow({ title: 'これを自分の物として教える', lead: { icon: 'graduation-cap' }, onTap: () => { closeSheet(); act('again'); c.exec('go:teach'); } });
      wrap.append(h('div', { class: 'p07-teach-link plain-list' }, t));
    }
    wrap.append(askSection(r.id, st));
    return wrap;
  }
  // 合ってた／違ってた。違ってたら正しい名前を入れる（候補の「これにする」でも直せる）
  let fixOpen = false;
  function feedbackRow(r) {
    const row = h('div', { class: 'p07-verdict' });
    if (r.verdict === 'right') { row.append(h('span', { class: 'done' }, ic('circle-check'), '合ってたと記録しました')); return row; }
    if (r.verdict === 'wrong') { row.append(h('span', { class: 'done' }, ic('circle-check'), '直した名前を記録しました')); return row; }
    if (fixOpen) {
      let val = '';
      const f = textField({ label: '正しい名前', placeholder: '名前を入力', onChange: (v) => { val = v; } });
      const submit = () => { const v = String(val || f.querySelector('input')?.value || '').trim(); if (!v) return; fixOpen = false; act('feedback', { verdict: 'wrong', fix: v }); c.exec('haptic:success'); };
      f.querySelector('input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      row.classList.add('open');
      row.append(f, h('div', { class: 'p07-acts' }, button({ label: '直す', variant: 'primary', onTap: submit }), quiet('キャンセル', null, () => { fixOpen = false; sheetKey = ''; })));
      setTimeout(() => f.querySelector('input')?.focus({ preventScroll: true }), 60);
      return row;
    }
    // 問いは 1 行目、対の 2 つは 2 行目に並べる（泣き別れにしない。CRITIQUE-r2 V-28）
    row.append(h('span', { class: 'q' }, 'この名前は合っていますか'),
      h('div', { class: 'yn' },
        quiet('合ってた', 'checkmark', () => { act('feedback', { verdict: 'right' }); c.exec('haptic:selection'); }),
        quiet('違ってた', 'xmark', () => { fixOpen = true; sheetKey = ''; })));
    return row;
  }
  // QR の中身（種類で出し分け）。URL はドメインを大きく出し、押すまで開かない
  function codeResult(r, st) {
    const cd = r.code;
    const box = h('div', { class: 'p07-code' });
    box.append(h('div', { class: 'k' }, ic('scan'), `QRコード・${CODE_KIND[cd.kind] || '文字'}`));
    if (cd.kind === 'url') box.append(h('div', { class: 'r-title p07-domain' }, h('span', { class: 'n' }, cd.head)), cd.rest ? h('div', { class: 'p07-path' }, cd.rest) : null);
    else box.append(h('div', { class: 'r-title' }, h('span', { class: 'n' }, cd.head)));
    box.append(h('div', { class: 'r-text' }, cd.kind === 'url' ? '開くまでページには接続しません。ドメインが知っている所か確かめてから開いてください。' : r.text));
    const acts = h('div', { class: 'p07-acts' });
    if (cd.kind === 'url') acts.append(button({ label: '開く', iconName: 'external-link', variant: 'primary', onTap: () => { act('save'); c.exec(`open:${cd.value}`); showToast(c.view.overlay, { text: `${cd.head}を開きます`, iconName: 'globe' }); } }));
    acts.append(quiet(cd.kind === 'url' ? 'URLをコピー' : 'コピー', 'copy', () => copy(cd.value, cd.kind === 'url' ? 'URLをコピーしました' : 'コピーしました')));
    acts.append(st.saved ? quiet('保存済み', 'checkmark', () => {}) : quiet('保存', 'star', () => { act('save'); showToast(c.view.overlay, { text: '保存しました', iconName: 'checkmark.circle' }); }));
    box.append(acts, h('div', { class: 'p07-src' }, ic('smartphone'), '端末内で読み取り。写真は送りません'));
    box.append(askSection(r.id, st));
    return box;
  }
  // 質問は写真をクラウドに送る。初めての時だけ送ってよいか聞く（2 回目からは注記だけ）
  function askSection(objId, st) {
    const qs = QA[objId] || [];
    const box = h('section', { class: 'p07-ask' }, h('h3', {}, 'この写真について質問'));
    const a = askNode(rt);
    const send = (q) => { a?.inst.actions.run({ q, obj: objId }); sheet?.setDetent('high'); setTimeout(() => answerEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 420); };
    // 送る前に、初めての時だけ同意を聞く
    const ask = (q, onNo) => {
      if (consented.has(rt)) { send(q); return; }
      openDialog(c.view.overlay, {
        title: '写真をクラウドに送りますか？',
        message: '質問に答えるため、この写真をクラウドに送ります。人の顔はぼかして送り、答えの後は残しません。',
        buttons: [{ label: 'やめる', onTap: onNo }, { label: '送る', role: 'primary', onTap: () => { consented.add(rt); send(q); } }],
      });
    };
    let chipRow;
    const reset = () => chipRow?.querySelectorAll('[aria-pressed="true"],.on,.selected').forEach((e) => { e.classList.remove('on', 'selected'); e.setAttribute('aria-pressed', 'false'); });
    chipRow = chips(qs.map((x) => x.q), {
      kind: 'suggestion',
      onChange: (v) => { const q = v[0]; if (q) ask(q, reset); },
    });
    chipRow.classList.add('p07-chips');
    // 文字で質問（右の記号は送る／声で聞く。声は押してから話した 1 文を質問にする）
    const input = h('input', { class: 'p07-ask-input', type: 'text', placeholder: '質問を入力', 'aria-label': '質問を入力', enterkeyhint: 'send' });
    const sendBtn = h('button', { class: 'p07-ask-go', 'aria-label': '質問を送る' }, ic('arrow-up'));
    const micBtn = h('button', { class: 'p07-ask-mic', 'aria-label': '声で質問', 'aria-pressed': 'false' }, ic('mic'));
    const field = h('div', { class: 'p07-ask-field' }, input, micBtn, sendBtn);
    const syncField = () => { const has = !!input.value.trim(); field.classList.toggle('has-text', has); };
    input.addEventListener('input', syncField);
    const submit = () => { const q = input.value.trim(); if (!q) return; input.value = ''; syncField(); input.blur(); ask(q, () => { input.value = q; syncField(); }); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    pressable(sendBtn, submit);
    pressable(micBtn, () => {
      if (rt.perm?.microphone === false) { showToast(c.view.overlay, { text: 'マイクへのアクセスがオフです。文字で質問できます', iconName: 'mic-off' }); input.focus(); return; }
      if (listening) { stopListening(); return; }
      listening = true; rt._p07Asking = true; micBtn.setAttribute('aria-pressed', 'true'); field.classList.add('listening');
      input.placeholder = '聞いています…話してください';
      c.exec('haptic:light');
      offSpeech = rt.on('sim.speech', ({ text }) => {
        const q = String(text || '').trim(); if (!q) return;
        input.value = q; syncField(); stopListening();
        setTimeout(submit, 450);
      });
      listenTimer = setTimeout(stopListening, 8000);
    });
    let listening = false, offSpeech = null, listenTimer = null;
    function stopListening() { listening = false; rt._p07Asking = false; offSpeech?.(); offSpeech = null; clearTimeout(listenTimer); micBtn.setAttribute('aria-pressed', 'false'); field.classList.remove('listening'); input.placeholder = '質問を入力'; }
    answerEl = h('div', { class: 'p07-answer', 'aria-live': 'polite' });
    answerEl._thumb = st ? () => thumb(st.scene, st.region, 40) : null;
    box.append(qs.length ? chipRow : null, field, answerEl, h('p', { class: 'p07-muted p07-consent' }, ic('cloud-upload'), '質問すると写真をクラウドに送ります。人の顔はぼかします'));
    return box;
  }
  let lastAnswer = '';
  function updateAnswer() {
    if (!answerEl) return;
    const a = askNode(rt)?.out || {};
    const key = `${a.state}|${a.answer?.length}|${a.q}`;
    if (key === lastAnswer) return; lastAnswer = key;
    answerEl.replaceChildren();
    if (!a.state || a.state === 'idle') return;
    answerEl.append(h('div', { class: 'q' }, answerEl._thumb ? h('span', { class: 'qt' }, answerEl._thumb()) : null, h('span', {}, a.q)));
    if (a.state === 'thinking') { answerEl.append(h('div', { class: 'p07-wait small' }, spinner(16), h('span', {}, '写真を送って考えています')), button({ label: 'やめる', variant: 'tertiary', onTap: () => askNode(rt)?.inst.actions.cancel() })); return; }
    const txt = h('div', { class: `a ${a.refused ? 'refused' : ''}` }, a.answer);
    if (a.state === 'streaming') txt.append(h('i', { class: 'caret', 'aria-hidden': 'true' }));
    answerEl.append(txt);
    if (a.state === 'done') answerEl.append(h('div', { class: 'r-src p07-src' }, ic('cloud-upload'), a.source || 'クラウドで推定'));
  }
  function textResult(st) {
    const lines = linesOf(st.scene);
    const sel = new Set(st.lines_sel || []);
    const picked = lines.filter((l) => sel.has(l.i));
    const all = sel.size === lines.length;
    const box = h('div', { class: 'p07-pad' });
    box.append(h('div', { class: 'p07-sel-head' }, h('div', { class: 'p07-count' }, picked.length ? `${picked.length}行を選択中` : '行を選んでください'),
      button({ label: all ? '選択を解除' : 'すべて選択', variant: 'tertiary', onTap: () => act('lines', { sel: all ? [] : lines.map((l) => l.i) }) })));
    box.append(h('div', { class: 'p07-quote' }, picked.length ? picked.map((l) => h('p', {}, l.text)) : h('p', { class: 'p07-muted' }, '写真の行を押すと選べます')));
    const text = picked.map((l) => l.text).join('\n');
    const quietBtn = (o) => { const b = button({ ...o, variant: 'secondary' }); b.classList.add('p07-quiet'); return b; };
    box.append(h('div', { class: 'p07-acts' },
      btn({ label: 'コピー', iconName: 'copy', variant: 'primary', state: picked.length ? 'normal' : 'disabled', disabledReason: '先に行を選んでください', onTap: () => { copy(text, `${picked.length}行をコピーしました`); act('save'); } }),
      quietBtn({ label: 'PCに送る', iconName: 'monitor', state: picked.length ? 'normal' : 'disabled', disabledReason: '先に行を選んでください', onTap: () => { c.exec('emit:send_pc'); act('save'); showToast(c.view.overlay, { text: 'PCに送りました', iconName: 'monitor' }); } })));
    box.append(h('div', { class: 'p07-src r-src' }, ic('smartphone'), '端末内で読み取り・英語'));
    const id = (SCENES[st.scene]?.objects || [])[0]?.id;
    if (id && QA[id]) box.append(askSection(id, st));
    return box;
  }
  function translateResult(st) {
    const bs = blocksOf(st.scene);
    const box = h('div', { class: 'p07-pad' });
    box.append(h('div', { class: 'p07-sel-head' }, h('div', { class: 'p07-count' }, `${bs.length}か所を訳しました`), btn({ label: '訳をコピー', iconName: 'copy', variant: 'tertiary', onTap: () => copy(bs.map((b) => b.ja).join('\n'), '訳をコピーしました') })));
    const list = h('div', { class: 'p07-pairs' });
    for (const b of bs) list.append(h('div', { class: 'pair' }, h('div', { class: 'ja' }, b.ja), h('div', { class: 'en' }, b.src)));
    box.append(list);
    box.append(h('div', { class: 'p07-acts' }, button({ label: st.saved ? '保存済み' : '保存', variant: 'primary', state: st.saved ? 'disabled' : 'normal', disabledReason: '履歴に保存してあります', onTap: () => { act('save'); showToast(c.view.overlay, { text: '保存しました', iconName: 'checkmark.circle' }); } }), quiet('もう一度', 'arrow.clockwise', () => act('again'))));
    box.append(h('div', { class: 'p07-src r-src' }, ic('smartphone'), '端末内で翻訳・英語から日本語'));
    const id = (SCENES[st.scene]?.objects || [])[0]?.id;
    if (id && QA[id]) box.append(askSection(id, st));
    return box;
  }
  function copy(text, msg) {
    try { navigator.clipboard?.writeText(text)?.catch?.(() => {}); } catch { /* 模擬では失敗してもよい */ }
    showToast(c.view.overlay, { text: msg, iconName: 'checkmark.circle' });
  }

  // 下の段の上端（画面の座標）。案内が出ていれば案内の上、無ければモードの段の上
  const bandTop = () => {
    const r0 = root.getBoundingClientRect(); if (!r0.height) return H - 200;
    const k = H / r0.height;
    const els = [hint.classList.contains('show') ? hint : null, slots?.modes, bottom].filter(Boolean);
    const tops = els.map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => (r.top - r0.top) * k);
    return (tops.length ? Math.min(...tops) : H - 200) - 12;
  };

  // ---- 毎フレーム
  let prevScene = null, sceneAt = 0, curScene = null, frozenT = 0, wasFrozen = false, shift = 0, adopted = false;
  c.live(() => {
    if (!adopted) { adopted = true; adoptChoice(); }
    const st = L();
    const frame = camNode(rt)?.out.frame || {};
    const isTop = rt.nav.stack.at(-1)?.key === myKey && !rt.nav.sheet;
    const frozen = st.state === 'frozen';
    if (frozen && !wasFrozen) { frozenT = rt.t; }
    wasFrozen = frozen;
    const scene = frozen ? st.scene : (frame.scene || 'desk');
    if (scene !== curScene) { prevScene = curScene; curScene = scene; sceneAt = rt.t; }
    const mix = prevScene && !frozen ? Math.min(1, (rt.t - sceneAt) / 320) : 1;
    const t = frozen ? frozenT : rt.t;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawLensScene(g, { scene, t, brightness: frame.brightness ?? 0.55, prev: mix < 1 ? prevScene : null, mix });
    root.dataset.mode = st.mode; root.dataset.state = st.state || 'live';
    torchGlow.style.opacity = torch ? '1' : '0';
    if (seg && seg._mode !== st.mode) { seg._mode = st.mode; seg.select?.(MODES.indexOf(st.mode)); }

    // 写真を止めたら、選んだ物がシートの上に見えるように持ち上げる
    const R = frozen ? regionPx() : null;
    const want = frozen && R && sheet && st.mode === 'look' ? Math.max(-H * 0.34, 118 - R.y, Math.min(0, (62 + H * 0.52) / 2 - (R.y + R.h / 2))) : 0;
    shift += (want - shift) * 0.25;
    if (Math.abs(shift - want) < 0.3) shift = want;
    stage.style.transform = shift ? `translateY(${shift.toFixed(1)}px)` : '';

    // 枠・行・訳
    for (const e of pool.values()) e._seen = false;
    const showMarks = mix >= 1;
    if (showMarks && st.mode === 'look') {
      const objs = frozen ? [] : (st.objects || []);
      // 下の段（案内・モード・シャッター）の上で切る。枠は物の範囲から 8pt 内側に描き、隣の枠と離す
      const floor = bandTop();
      const rects = objs.map((o) => { const b = boxPx(o.box, t, scene), k = 8; const r = { x: b.x + k, y: b.y + k, w: b.w - 2 * k, h: b.h - 2 * k }; r.h = Math.min(r.h, floor - r.y); return r; });
      objs.forEach((o, i) => {
        const r = rects[i]; if (r.h < 36) return;
        const e = objBox(o); place(e, r);
        // 札を置く上の 34pt に別の枠か画面の上端がある時は、枠の内側の左上に置く
        const room = rects.every((q, j) => j === i || q.y + q.h < r.y - 34 || q.x > r.x + 180 || q.x + q.w < r.x) && r.y > 96;
        e.classList.toggle('tag-in', !room);
      });
    }
    if (showMarks && st.mode === 'text' && frozen) {
      const lines = linesOf(scene);
      const sel = new Set(st.lines_sel || []);
      for (const l of lines) { const e = lineMark(l); const b = boxPx(l.box, t, scene); place(e, { x: b.x - 3, y: b.y - 2, w: b.w + 6, h: b.h + 4 }); const on = frozen && sel.has(l.i); if (e._on !== on) { e._on = on; e.classList.toggle('on', on); e.setAttribute('aria-pressed', String(on)); } e.classList.toggle('frozen', frozen); }
    }
    if (showMarks && st.mode === 'translate' && !showOrig) {
      const bs = rt.ref('tr.blocks') || [];
      const tilt = SCENES[scene]?.tilt || 0;
      for (const b of bs) { const e = trMark(b); const p = boxPx(b.box, t, scene); place(e, { x: p.x - 8, y: p.y - 6, w: p.w + 16, h: p.h + 12 }, tilt); }
    }
    for (const [k, e] of pool) if (!e._seen) { e.remove(); pool.delete(k); }

    // 上・下・案内
    const found = st.mode === 'look' ? (st.objects || []).length > 0 : st.mode === 'text' ? (rt.ref('ocr.lines') || []).length > 0 : (rt.ref('tr.blocks') || []).length > 0;
    const allSel = st.mode === 'text' && frozen && (st.lines_sel || []).length === linesOf(st.scene).length;
    let ht = frozen ? (st.mode === 'look' ? '指で囲むと選び直せます' : st.mode === 'text' ? (allSel ? '外したい行を押してください' : '選びたい行を押してください') : '') : HINT[st.mode || 'look'][found ? 1 : 0];
    if (!isTop) ht = '';
    if (hint._t !== ht) { hint._t = ht; hint.textContent = ht; hint.classList.toggle('show', !!ht); }
    lang.style.display = st.mode === 'translate' && !frozen ? '' : 'none';
    closeBtn.style.display = frozen ? '' : 'none';
    torchBtn.style.display = frozen ? 'none' : '';
    origBtn.style.display = st.mode === 'translate' && found ? '' : 'none';
    textCue.style.display = st.mode === 'text' && found && !frozen ? '' : 'none';
    bottom.classList.toggle('hide', frozen);
    hint.classList.toggle('lift', frozen);

    // シート
    if (frozen && isTop) {
      if (!sheet) { openResult(); sheetKey = ''; }
      const r = st.result;
      const key = [st.mode, st.recognizing, r?.kind, r?.id, r?.title, r?.verdict, st.saved, (st.lines_sel || []).join(','), st.scene].join('|');
      if (key !== sheetKey) {
        // 名前を直した・合ってたを押した時は、直した名前が見えるよう上へ戻す
        const top = sheetKey && sheetKey.split('|')[5] !== String(r?.verdict) && r?.verdict === 'wrong';
        sheetKey = key; lastAnswer = ''; fillSheet();
        if (top) sheet.body.scrollTo?.({ top: 0, behavior: 'smooth' });
      }
      updateAnswer();
    } else if (sheet) closeSheet();
    if (!drag) drawRegion();
  });
  return root;
}
