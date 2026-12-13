// T10 1 ボタン待受（DESIGN-SYSTEM §3.10）。画面の主役は中央の大ボタン 1 つ。
// 使い方（定義側）: 画面の body に prominence: half_screen の ui.button を 1 つ置き、tap で動かす部品を指す（run:<部品>）。
//   型はその部品の出口を読んでボタンの状態を描く:
//     state: idle | listening | searching | found | none | denied
//     level（0〜1。聞いている間の輪の大きさ）・elapsed / limit（ms。経過と上限）・hint（loud | speech | quiet）
//     auto（自動で聞き続けている）・found_auto（その間に見つけた物）・result（見つけた物。T11 の結果の形で出す）
//   部品に actions.auto があれば、ボタンの長押しで「自動で聞き続ける」。actions.close で結果を閉じる。
//   ほかの body の部品: ui.list は下端に 1 行（「最近見つけた〜」）、役割が主でない ui.button は「見つからない」時の次の手。
// 結果（T11 の変種 result）: 型が T11・変種 result の画面（アプリが defineLayoutRule で選ぶ。p08 は ui.card kind: header source: row の画面）の
//   body を「見つけた物」を row にして描く。同じ描き方を履歴からの詳細画面にも使う（変種 result の画面はこの型で全画面に出る）。
// 絵（ジャケット・地図）はアプリごとに registerT10Media(アプリid, {media(row, size), map(row, view), mount(view)}) で渡す。
//   mount は画面を作るたびに呼ぶ（通知の帯など、アプリ全体の受け口を 1 回だけ付ける用）。
import { defineTemplate, navbar } from '../templates.js';
import { inferLayout } from '../infer.js';
import { renderItem } from '../context.js';
import { h, icon, pressable, svg, clear, relDay } from '../../ui/dom.js';
import { button, iconButton, statusPill } from '../../ui/kit.js';
import { runQuery } from '../../blocks/ui/_shared.js';

const MEDIA = new Map();
/** アプリごとの絵の描き方。hooks: { media(row, size) -> Element, map(row, view) -> Element|null, mount(view) } */
export function registerT10Media(appId, hooks) { MEDIA.set(appId, hooks); }
const hooksOf = (view) => MEDIA.get(view.rt.def.meta?.id) || {};

// 文ごとに 1 行（1 字だけ次の行に落ちないよう、文の切れ目で改行する）
const HINT = { loud: ['音が大きすぎます。', '少し離して持ってください'], speech: ['話し声が多いです。', '音源に近づけてください'], quiet: ['音が小さいです。', '音源に近づけてください'] };
const SIZE = 168;

defineTemplate('T10', (view, sd, c, o) => waitScreen(view, sd, c, o));
defineTemplate('T11', (view, sd, c, o) => resultScreen(view, sd, c, o), { variant: 'result' });

// ---------------------------------------------------------------- 待受
function waitScreen(view, sd, c, o) {
  const rt = view.rt;
  const body = sd.body || [];
  const main = body.find((b) => b.type === 'ui.button' && b.prominence === 'half_screen') || body.find((b) => b.type === 'ui.button');
  const target = targetOf(main?.tap);
  const node = () => rt.nodes.get(target)?.out || {};
  const canAuto = !!rt.nodes.get(target)?.inst?.actions?.auto;
  const reduce = () => view.host.closest('.phone')?.dataset.reduceMotion === 'true';
  hooksOf(view).mount?.(view);

  const el = h('div', { class: `screen t10 ${o.inTabs ? 'has-tabbar' : ''}` });
  const top = h('div', { class: 't10-top' });
  const stage = h('div', { class: 't10-stage' });
  const ringSvg = svg('svg', { class: 't10-rings', viewBox: '0 0 320 320', width: 320, height: 320, 'aria-hidden': 'true' });
  const rings = [0, 1, 2].map(() => ringSvg.appendChild(svg('circle', { cx: 160, cy: 160, r: SIZE / 2 + 8, fill: 'none' })));
  const arc = ringSvg.appendChild(svg('circle', { class: 't10-arc', cx: 160, cy: 160, r: SIZE / 2 + 10, fill: 'none', 'stroke-dasharray': '70 520', 'stroke-linecap': 'round' }));
  const glyph = h('span', { class: 't10-glyph' }, icon(main?.icon || 'mic'));
  const btn = h('button', { class: 't10-btn', 'aria-label': main?.label || '押して聞く' }, glyph);
  pressable(btn, () => {
    if (node().state === 'found') return;
    c.act(main);
  }, { longPress: canAuto ? () => { c.exec(`call:${target}.auto`); } : null, longMs: 600 });
  stage.append(ringSvg, btn);
  const label = h('div', { class: 't10-label', 'aria-live': 'polite' });
  const sub = h('div', { class: 't10-sub' });
  const hint = h('div', { class: 't10-hint', role: 'status' });
  const stopRow = h('div', { class: 't10-stop' });
  const center = h('div', { class: 't10-center' }, stage, label, sub, hint, stopRow);
  // 見つからない時の次の手（主でないボタン）
  const nextActs = body.filter((b) => b.type === 'ui.button' && b !== main);
  // 下端の 1 行（最近の物）・自動の間に見つけた物
  const lower = h('div', { class: 't10-lower' });
  const autoList = h('div', { class: 't10-autolist' });
  const listItem = body.find((b) => b.type === 'ui.list');
  el.append(top, center, autoList, lower);
  // 置き場所は scroll ではない（一画面に収まる）。navbar は持たない（§3.10: 上の小さな操作だけ）

  let lastState = null, lastAutoCount = -1, foundAt = 0, panel = null, lv = 0, spin = 0;
  const drawLower = () => {
    clear(lower);
    if (!listItem) return;
    const rows = runQuery(c, listItem.source) || [];
    if (!rows.length) return;
    const r = rows[0];
    lower.append(h('div', { class: 't10-lower-h' }, listItem.title || ''), compactRow(view, c, listItem, r));
  };
  drawLower(); c.onData(drawLower);

  const setText = (st, n) => {
    const sec = Math.min(Math.ceil((n.elapsed || 0) / 1000), Math.round((n.limit || 15000) / 1000));
    const T = {
      idle: [main?.label || '押して聞く', canAuto ? '長押しで、自動で聞き続けます' : ''],
      listening: n.auto ? ['自動で聞いています', '曲が変わるたびに記録します'] : ['聞いています', `${sec}/${Math.round((n.limit || 15000) / 1000)}秒`],
      searching: ['探しています', '曲の一覧と照らしています'],
      found: ['見つけました', ''],
      none: ['見つかりませんでした', ''],
      denied: ['マイクが使えません', '曲も周りの音も聞けません。設定でマイクをオンにしてください'],
    }[st] || ['', ''];
    label.textContent = T[0]; sub.textContent = T[1];
    btn.setAttribute('aria-label', st === 'listening' || st === 'searching' ? `${T[0]}。押して止める` : main?.label || '押して聞く');
  };

  const drawNone = (n) => {
    clear(hint); clear(stopRow);
    const tips = [];
    if (n.extended) tips.push('うるさかったので8秒延ばしました');
    tips.push('音源に近づけて、本体の下側（マイク）を向けてください');
    if (n.heard_instead?.length) tips.push(`聞こえていた音: ${n.heard_instead.join('・')}`);
    hint.append(h('ul', { class: 't10-tips' }, tips.map((t) => h('li', {}, t))));
    stopRow.append(button({ label: 'もう一度', variant: 'primary', onTap: () => c.exec(`call:${target}.retry`) }));
    for (const b of nextActs) if (c.test(b.when)) stopRow.append(button({ label: b.label, variant: 'secondary', iconName: b.icon, onTap: () => { c.exec(`call:${target}.close`); c.act(b); } }));
  };

  const drawAutoList = (n) => {
    clear(autoList);
    const found = n.found_auto || [];
    if (!n.auto) return;
    autoList.append(h('div', { class: 't10-lower-h' }, found.length ? `この間に見つけた曲（${found.length}）` : 'まだ見つけた曲はありません'));
    for (const r of found.slice(0, 2)) autoList.append(compactRow(view, c, listItem, r));
  };

  c.live(() => {
    const n = node();
    const st = n.state || 'idle';
    el.dataset.state = st;
    if (st !== lastState) {
      const prev = lastState; lastState = st;
      setText(st, n);
      clear(top); clear(stopRow); clear(hint);
      btn.classList.toggle('off', st === 'denied');
      glyph.replaceChildren(icon(st === 'searching' ? 'waveform' : st === 'found' ? 'checkmark' : st === 'denied' ? 'mic' : main?.icon || 'mic'));
      if (n.auto) top.append(pressable(statusPill({ kind: 'listening', text: '自動で聞いています' }), () => c.exec(`call:${target}.stop`)));
      if ((st === 'listening' || st === 'searching')) stopRow.append(button({ label: 'やめる', variant: 'tertiary', onTap: () => c.exec(`call:${target}.stop`) }));
      if (st === 'none') drawNone(n);
      if (st === 'denied') stopRow.append(button({ label: '設定を開く', variant: 'secondary', onTap: () => c.exec('open:settings') }));
      if (st === 'found') { foundAt = performance.now(); }
      if (prev === 'found' && st !== 'found' && panel) { closePanel(); }
      lower.style.display = st === 'none' || n.auto ? 'none' : '';
    }
    if (st === 'listening') { setText(st, n); if (n.hint) { if (hint.dataset.h !== n.hint) { hint.dataset.h = n.hint; hint.replaceChildren(icon('exclamationmark.triangle'), h('span', { class: 't10-hint-t' }, (HINT[n.hint] || []).map((x) => h('span', {}, x)))); } } else if (hint.dataset.h) { hint.dataset.h = ''; clear(hint); } }
    if (n.auto && (n.found_auto?.length ?? 0) !== lastAutoCount) { lastAutoCount = n.found_auto?.length ?? 0; drawAutoList(n); }
    if (!n.auto && lastAutoCount !== -1) { lastAutoCount = -1; clear(autoList); }
    // 輪: 聞いている間は音量に反応（細い 1pt の線。動きを減らす設定では太さだけ）。探している間は弧が回る。色の付いた光は付けない（§11 AI-21）
    const target01 = st === 'listening' ? n.level || 0 : 0;
    lv += (target01 - lv) * 0.25;
    const rm = reduce();
    rings.forEach((ci, i) => {
      const on = st === 'listening';
      ci.setAttribute('r', String(SIZE / 2 + 10 + i * 16 + (on && !rm ? lv * 14 : 0)));
      ci.setAttribute('stroke-width', String(on ? 1 + lv * (rm ? 4 : 1) : 0));
      ci.setAttribute('stroke-opacity', String(on ? Math.max(0.2, 0.7 - i * 0.22) : 0));
    });
    if (st === 'searching') { spin = (spin + (rm ? 0 : 7)) % 360; arc.setAttribute('transform', `rotate(${spin} 160 160)`); arc.style.opacity = rm ? String(0.45 + 0.4 * Math.sin(performance.now() / 300)) : '1'; } else arc.style.opacity = '0';
    // 見つけた: ✓ を 0.45 秒見せてから結果を下から上げる
    if (st === 'found' && !panel && performance.now() - foundAt > 450 && n.result) openPanel(n.result);
  });

  function openPanel(row) {
    const rsd = resultScreenDef(rt);
    const close = () => c.exec(`call:${target}.close`);
    const content = resultContent(view, rsd, c.child({ row }), row, { mode: 'panel', onAgain: () => { close(); setTimeout(() => c.exec(`call:${target}.retry`), 0); } });
    const x = iconButton('xmark', { a11y: '閉じる', onTap: close });
    panel = h('div', { class: 't10-panel', role: 'dialog', 'aria-label': `${row.title}、${row.artist ?? ''}` }, h('div', { class: 'grabber', 'aria-hidden': 'true' }, h('i')), h('div', { class: 't10-panel-x' }, x), h('div', { class: 't10-panel-body' }, content));
    // 下に払って閉じる
    let y0 = null, dy = 0;
    panel.addEventListener('pointerdown', (e) => { if (e.target.closest('button, a, .t10-panel-body .inset')) return; y0 = e.clientY; panel.classList.remove('anim'); });
    panel.addEventListener('pointermove', (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); panel.style.transform = `translateY(${dy}px)`; });
    panel.addEventListener('pointerup', () => { if (y0 == null) return; y0 = null; panel.classList.add('anim'); if (dy > 120) close(); else panel.style.transform = ''; dy = 0; });
    el.append(panel);
    el.closest('.tabs-root')?.classList.add('t10-modal');
    requestAnimationFrame(() => { panel.classList.add('anim', 'show'); });
  }
  function closePanel() {
    const p = panel; panel = null;
    el.closest('.tabs-root')?.classList.remove('t10-modal');
    p.classList.add('anim'); p.classList.remove('show'); p.style.transform = '';
    setTimeout(() => p.remove(), 380);
  }
  return el;
}

function targetOf(tap) {
  const list = Array.isArray(tap) ? tap : [tap];
  for (const a of list) { const m = /^(run|start|call):([a-z][a-z0-9_]*)/.exec(String(a || '')); if (m) return m[2]; }
  return null;
}
function resultScreenDef(rt) { return Object.entries(rt.def.screens || {}).find(([id, s]) => inferLayout(s, rt, id).variant === 'result')?.[1] || null; }

function compactRow(view, c, listItem, r) {
  const hooks = hooksOf(view);
  const rowc = c.child({ row: r });
  const title = listItem?.row?.title ? rowc.val(listItem.row.title) : r.title;
  const subtitle = listItem?.row?.subtitle ? rowc.val(listItem.row.subtitle) : r.artist;
  const when = r.matched_at ? relDay(r.matched_at, view.rt.now()) : '';
  const thumb = hooks.media ? hooks.media(r, 44) : null;
  const el = h('button', { class: 't10-row', 'aria-label': [title, subtitle, when].filter(Boolean).join('、') }, thumb ? h('span', { class: 't10-thumb' }, thumb) : null,
    h('span', { class: 't10-row-main' }, h('span', { class: 't10-row-t' }, title), h('span', { class: 't10-row-s' }, [subtitle, when].filter(Boolean).join('・'))), h('span', { class: 'chev' }, icon('chevron.right')));
  pressable(el, () => { if (listItem?.tap) c.act(listItem, { row: r }); });
  return el;
}

// ---------------------------------------------------------------- 結果（T11 の変種）
/** 結果の中身。mode: 'panel'（待受の上に上がる）| 'screen'（履歴からの詳細） */
export function resultContent(view, rsd, c, row, { mode = 'panel', onAgain } = {}) {
  const hooks = hooksOf(view);
  const body = rsd?.body || [];
  const wrap = h('div', { class: `t10-result t10-r-${mode}` });
  const head = body.find((b) => b.type === 'ui.card' && b.kind === 'header');
  const title = head ? c.val(head.title) : row.title;
  const text = head ? c.val(head.text) : row.artist;
  const art = hooks.media ? hooks.media(row, mode === 'panel' ? 232 : 248) : null;
  if (art) wrap.append(h('div', { class: 't10-art' }, art));
  wrap.append(h('h2', { class: 't10-title' }, title), text ? h('div', { class: 't10-artist' }, text) : null);
  const meta = [row.album, row.year].filter(Boolean).join('・');
  if (meta) wrap.append(h('div', { class: 't10-meta' }, meta));
  const conf = row.conf ?? 1;
  const confWord = conf >= 0.9 ? '曲の一覧と一致' : conf >= 0.7 ? 'たぶんこの曲です' : '確認してください';
  wrap.append(h('div', { class: 't10-src' }, icon('waveform'), confWord));
  // 主ボタン（音楽アプリで開く）と、ほかの操作
  const btns = body.filter((b) => b.type === 'ui.button' && (mode === 'screen' || b.role !== 'destructive'));
  const primary = btns.find((b) => b.role === 'primary');
  const others = btns.filter((b) => b !== primary && b.role !== 'destructive');
  const actRow = h('div', { class: 't10-actions' });
  if (primary) actRow.append(button({ label: primary.label, variant: 'primary', block: true, onTap: () => c.act(primary) }));
  const second = h('div', { class: 't10-actions-2' });
  for (const b of others) second.append(button({ label: b.label, iconName: b.icon, variant: 'secondary', onTap: () => c.act(b) }));
  if (onAgain) second.append(button({ label: 'もう一度', iconName: 'arrow.clockwise', variant: 'secondary', onTap: onAgain }));
  if (second.children.length) actRow.append(second);
  wrap.append(actRow);
  // 聞いた場所と時刻・回数（ui.card fields）
  const fieldsCard = body.find((b) => b.type === 'ui.card' && Array.isArray(b.fields));
  const rows = [];
  const now = view.rt.now();
  for (const f of fieldsCard?.fields || []) {
    if (f === 'album') continue;
    if (f === 'place') rows.push(['場所', row.place || (row.precision === 'none' ? '場所なし' : '—'), row.precision === 'masked' ? '自宅は正確な位置を残しません' : row.acc_m ? `${Math.round(row.acc_m)}mほどの誤差` : null]);
    else if (f === 'matched_at' && row.matched_at) rows.push(['聞いた時刻', `${relDay(row.matched_at, now)} ${hmOf(row.matched_at)}`, row.offset_s ? `曲の${Math.floor(row.offset_s / 60)}:${String(row.offset_s % 60).padStart(2, '0')}あたり` : null]);
    else if (f === 'repeat' && (row.repeat || 1) > 1) rows.push(['回数', `${row.repeat}回目`, '30分以内の同じ曲はまとめます']);
  }
  if (rows.length) {
    const box = h('div', { class: 'inset t10-info', role: 'list' });
    for (const [k, v, s] of rows) box.append(h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'subtitle t10-k' }, k), h('span', { class: 'title' }, v), s ? h('span', { class: 'subtitle' }, s) : null)));
    wrap.append(h('section', { class: 'section' }, box));
  }
  // 小さな地図（場所が残っている時）
  const mapItem = body.find((b) => b.type === 'ui.map');
  if (mapItem && hooks.map && c.test(mapItem.when)) { const m = hooks.map(row, view); if (m) wrap.append(h('section', { class: 'section t10-map' }, m)); }
  if (mode === 'panel') wrap.append(h('div', { class: 't10-saved' }, icon('checkmark.circle'), '履歴に保存しました'));
  if (mode === 'screen') {
    const del = btns.find((b) => b.role === 'destructive');
    if (del) { const r = h('button', { class: 'row destructive' }, h('span', { class: 'main' }, h('span', { class: 'title' }, 'この記録を削除'))); pressable(r, () => c.act(del)); wrap.append(h('section', { class: 'section' }, h('div', { class: 'inset' }, r))); }
  }
  return wrap;
}
const hmOf = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

function resultScreen(view, sd, c, o) {
  const row = c.scope.row || {};
  hooksOf(view).mount?.(view);
  const el = h('div', { class: 'screen grouped t10-detail' });
  const scroll = h('div', { class: 'scroll' }, h('div', { class: 'inline-top' }));
  const bar = navbar(view, { title: row.title || '', canBack: o.canBack, inline: false });
  // 最新の行で描き直す（回数が増えた・削除した）
  const draw = () => {
    const fresh = row.id && view.rt.db.has('song_matches') ? view.rt.db.get('song_matches', row.id) : row;
    scroll.replaceChildren(h('div', { class: 'inline-top' }), resultContent(view, sd, c.child({ row: fresh || row }), fresh || row, { mode: 'screen' }));
  };
  draw(); c.onData(draw);
  scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 200), { passive: true });
  el.append(scroll, bar);
  return el;
}
void renderItem;
