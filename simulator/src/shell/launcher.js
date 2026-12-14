// ランチャー（§6.1〜6.4）: 巣の並び（4 個と 3 個の段を半分ずらす）、検索、「作る」、長押しメニュー、作成中の表示、新しい印。
// 見た目は src/styles/brood.css（蜂の巣）。小アプリは六角の巣房、作成中は蓋をした巣房、できたら孵る。
import { h, icon, pressable, svg } from '../ui/dom.js';
import { searchField, button, chips, stepsList } from '../ui/kit.js';
import { openMenu, openSheet, openDialog } from '../ui/overlays.js';
import { ACCENTS } from './accents.js';

const STAGES = ['理解', '組み立て', '検査', '配置'];

/**
 * @param o.apps [{id, name, icon, accent, status, stage, new, about, question, records}]
 * @param o.onOpen (app, iconEl) => void
 * @param o.onEdit / onRecord / onDelete (app)
 */
export function createLauncher(host, overlay, o) {
  const el = h('div', { class: 'launcher' });
  const grid = h('div', { class: 'l-grid', role: 'list' });
  let query = '';
  // 検索欄はまとめて頼む窓口も兼ねる（右のマイクで話す・書いて「頼む」の行を押す。土台の src/host/command.js）
  const search = searchField({ placeholder: o.onAsk ? '検索・頼む' : '小アプリを検索', voice: !!o.onAsk, onInput: (v) => { query = v; draw(); } });
  search.classList.add('l-search');
  if (o.onAsk) { const mic = search.lastElementChild; mic.classList.add('l-mic'); mic.setAttribute('role', 'button'); mic.setAttribute('aria-label', '話して頼む'); mic.removeAttribute('aria-hidden'); pressable(mic, () => o.onAsk()); }
  const make = h('button', { class: 'l-make', 'aria-label': '新しい小アプリを作る' }, icon('plus'), h('span', {}, '作る'));
  pressable(make, () => o.onMake?.());
  // 通知のベル（土台の通知の一覧。未読の数を赤い札で）
  const badge = h('span', { class: 'l-badge', 'aria-hidden': 'true' });
  const bell = o.onBell ? h('button', { class: 'l-bell', 'aria-label': '通知' }, icon('bell'), badge) : null;
  if (bell) pressable(bell, () => o.onBell());
  const head = h('div', { class: 'b-head' }, h('div', { class: 'b-brand' }, broodMark(), h('span', { class: 'b-word' }, 'Brood')), bell, make);
  el.append(head, h('div', { class: 'l-top' }, search), grid);
  host.append(el);

  function draw() {
    grid.replaceChildren();
    const q = query.trim();
    const list = o.apps.filter((a) => !q || a.name.includes(q) || (a.about || '').includes(q));
    if (q && o.onAsk) grid.append(...(o.searchExtras?.(q) || []));
    // 巣の並び: 7 個で 1 組（上の段に 4 個、下の段に 3 個を半分ずらして）。8 本の半列の何本目から置くか
    list.forEach((a, i) => {
      const t = tile(a), k = i % 7;
      t.classList.add('b-shift');
      t.style.setProperty('--b-col', String(k < 4 ? 1 + 2 * k : 2 + 2 * (k - 4)));
      grid.append(t);
    });
    // 空いた巣房: 並びの続きを点線の六角で埋める。最初の 1 つは「作る」の入口
    if (!q) {
      const n = list.length, rest = (7 - (n % 7)) % 7;
      const empties = rest + (rest < 3 ? 4 : 0);
      for (let j = 0; j < empties; j++) {
        const k = (n + j) % 7, first = j === 0 && !!o.onMake;
        const cell = h(first ? 'button' : 'div', { class: `l-app b-shift b-empty ${first ? 'b-empty-make' : ''}`, 'aria-label': first ? '新しい小アプリを作る' : null, 'aria-hidden': first ? null : 'true' },
          h('div', { class: 'l-icon-wrap' }, emptyCell(first)), h('span', { class: 'l-name' }, first ? '作る' : ''));
        cell.style.setProperty('--b-col', String(k < 4 ? 1 + 2 * k : 2 + 2 * (k - 4)));
        if (first) pressable(cell, () => o.onMake?.());
        grid.append(cell);
      }
    }
    if (!q) checkNeighbors(list, o.onWarn);
    if (!list.length && !o.onAsk) grid.append(h('div', { class: 'l-empty' }, `「${q}」に合う小アプリはありません`));
  }

  function tile(a) {
    let hatch = false;
    const building = a.status === 'building', failed = a.status === 'failed';
    const ic = appIcon(a, { building, size: 62 });
    const wrap = h('div', { class: 'l-icon-wrap' }, ic);
    if (building) wrap.append(stageRing(a.stage ?? 0));
    if (a.new && !building && !a._hatched) { a._hatched = true; hatch = true; }
    if (a.new && !building) wrap.append(h('i', { class: 'l-new', 'aria-label': '新しい' }));
    if (failed) wrap.append(h('i', { class: 'l-fail' }, '!'));
    // 作成中も名前は出す。その下に小さく「作成中」（§6.4）
    // AI が答えを待っている間は「質問があります」（押すとシートで答えられる）
    const label = building ? h('span', { class: 'l-name' }, a.name, h('small', { class: `l-sub ${a.asking ? 'asking' : ''}` }, a.asking ? '質問あり' : '作成中'))
      : failed ? h('span', { class: 'l-name' }, a.name, h('small', { class: 'l-sub failed' }, '作れませんでした')) : h('span', { class: 'l-name' }, a.name);
    const t = h('button', { class: `l-app ${building ? 'building' : ''} ${hatch ? 'b-hatch' : ''}`, role: 'listitem', 'aria-label': building ? `${a.name}、作成中、${STAGES[a.stage ?? 0]}の段階` : a.name, dataset: { app: a.id } }, wrap, label);
    pressable(t, () => {
      if (building) return buildingSheet(a);
      if (failed && a.onRetry) return failedSheet(a);
      if (a.new) { a.new = false; draw(); }
      o.onOpen(a, ic);
    }, { longPress: () => menu(a, t) });
    return t;
  }

  function menu(a, t) {
    const r = t.getBoundingClientRect(), pr = overlay.getBoundingClientRect();
    const k = pr.width / overlay.clientWidth;
    const x = (r.left - pr.left) / k, y = (r.bottom - pr.top) / k + 6;
    const known = a.records != null;   // 記録の件数は開いて数えた後だけ出す（数えていない 0 件を出さない）
    const m = openMenu(overlay, {
      lift: t.querySelector('.l-icon-wrap'),
      x, y, head: a.status === 'building' ? '作成中' : [a.lastUsed || null, known ? `記録${a.records}件` : null].filter(Boolean).join('・') || null,
      items: [
        { label: '説明', icon: 'info.circle', onTap: () => aboutSheet(a) },
        ...(a.kind === 'bundle' ? [] : [{ label: '直す', icon: 'wrench', onTap: () => o.onEdit?.(a) }, { label: '録画して試す', icon: 'record.circle', onTap: () => o.onRecord?.(a) }]),
        ...(o.onNotify && a.def ? [{ label: '通知', icon: 'bell', onTap: () => o.onNotify(a) }] : []),
        ...(o.onShare && a.bundle?.share?.lan ? [{ label: '近くの人と共有', icon: 'wifi', onTap: () => o.onShare(a) }] : []),
        'sep',
        { label: '削除', icon: 'trash', destructive: true, onTap: () => openDialog(overlay, { title: known ? `${a.name}とその記録${a.records}件を削除しますか？` : `${a.name}とその記録を削除しますか？`, message: 'PCに控えがあるので、PCから取り戻せます。', buttons: [{ label: 'キャンセル', role: 'cancel' }, { label: '削除', role: 'destructive', onTap: () => o.onDelete?.(a) }] }) },
      ],
    });
    return m;
  }

  function aboutSheet(a) {
    const perms = (a.def?.meta?.permissions || a.bundle?.permissions || []).map((p) => (typeof p === 'string' ? { kind: p } : p));
    const body = h('div', { class: 'about' },
      h('div', { class: 'about-head' }, appIcon(a, {}), h('div', {}, h('div', { class: 'about-name' }, a.name), h('div', { class: 'about-sub' }, a.kind === 'bundle' ? `コード小アプリ・版${a.bundle?.version ?? 1}${(a.bundle?.services || []).length ? `・${a.bundle.services.map((x) => SVC[x.use] || x.use).join('・')}` : ''}` : a.def ? `版${a.def.meta?.version ?? 1}・画面${Object.keys(a.def.screens || {}).length}・部品${Object.keys(a.def.nodes || {}).length}` : '見本（定義は未収録）'))),
      h('p', { class: 'para', style: { padding: '0', marginTop: 'var(--space-4)' } }, a.about || a.def?.meta?.description || ''),
      perms.length ? h('div', { class: 'about-perms' }, h('div', { class: 'section-h', style: { padding: '0 0 var(--space-3)' } }, '使う権限'), ...perms.map((p) => h('div', { class: 'about-perm' }, h('b', {}, PERM[p.kind] || p.kind), p.reason ? h('span', {}, p.reason) : null))) : null);
    openSheet(overlay, { title: '説明', titleCenter: true, content: body, detents: ['mid', 'high'] });
  }

  function buildingSheet(a) {
    const cur = a.stage ?? 0;
    const q = a.question;
    const body = h('div', { style: { padding: '0 0 var(--space-5)' } },
      h('div', { class: 'about-head', style: { padding: '0 var(--gutter)' } }, appIcon(a, { building: true }), h('div', {}, h('div', { class: 'about-name' }, a.name), h('div', { class: 'about-sub' }, a.retry ? `検査の指摘を直しています（${a.retry}回目）` : `${STAGES[cur]}の段階です。ふつう1分ほどかかります`))),
      h('div', { style: { marginTop: 'var(--space-5)' } }, stepsList(STAGES.map((s) => ({ label: s })), cur)),
      q ? h('div', { class: 'ask' }, h('div', { class: 'ask-q' }, h('span', { class: 'ask-who' }, 'AIからの質問'), q.text), chips(q.choices, { kind: 'suggestion', selected: a.answer ? [a.answer] : [], onChange: (v) => { a.answer = v[0]; a.onAnswer?.(v[0]); } })) : null);
    openedSheet = openSheet(overlay, { title: '作成中', titleCenter: true, content: body, detents: ['mid', 'high'], detent: q ? 'high' : 'mid', onClose: () => { openedSheet = null; } });
    // ランチャーのシートは小アプリの色を持たない（最後に開いた小アプリの色を引き継がない）。「作る」と同じ墨色
    openedSheet.el.dataset.accent = 'graphite';
  }

  /** 作れなかった時（§6.4）: 何が駄目だったかを人の言葉で。「言い直す」で頼み直す、「消す」でアイコンを消す */
  function failedSheet(a) {
    const words = a.words ? h('p', { class: 'para fail-words' }, `頼んだこと:「${a.words}」`) : null;
    const body = h('div', { style: { padding: '0 0 var(--space-5)' } },
      h('div', { class: 'about-head', style: { padding: '0 var(--gutter)' } }, appIcon(a, {}), h('div', {}, h('div', { class: 'about-name' }, '作れませんでした'), h('div', { class: 'about-sub' }, `${STAGES[a.failStage ?? 0]}の段階で止まりました`))),
      h('p', { class: 'para', style: { marginTop: 'var(--space-5)' } }, `${a.failReason}。言い方を変えるか、作る物を小さくして頼み直してください。`),
      words);
    const foot = h('div', { class: 'make-foot fail-foot' },
      button({ label: '言い直す', variant: 'primary', block: true, onTap: () => { openedSheet?.close(); a.onRetry?.(); } }),
      button({ label: '消す', variant: 'tertiary', block: true, onTap: () => { openedSheet?.close(); a.onRemove?.(); } }));
    openedSheet = openSheet(overlay, { title: '作成', titleCenter: true, content: body, footer: foot, detents: ['mid'], detent: 'mid', onClose: () => { openedSheet = null; } });
    openedSheet.el.dataset.accent = 'graphite';
  }

  let openedSheet = null;
  draw();
  return { el, redraw: draw, tileFor: (id) => grid.querySelector(`[data-app="${id}"]`), closeSheet: () => openedSheet?.close(), openBuilding: (a) => buildingSheet(a),
    setBadge: (n) => { badge.textContent = n > 99 ? '99+' : n ? String(n) : ''; bell?.classList.toggle('has-badge', n > 0); bell?.setAttribute('aria-label', n ? `通知、未読${n}件` : '通知'); },
    clearSearch: () => { query = ''; const i = search.querySelector('input'); if (i) i.value = ''; draw(); } };
}

/** 並びの検査（§6.2）: 同じ色・近い色のアイコンが上下左右で隣り合っていないか。4 列 */
const NEAR = [['green', 'mint', 'teal'], ['teal', 'cyan'], ['cyan', 'blue'], ['blue', 'indigo'], ['indigo', 'purple'], ['red', 'coral', 'orange'], ['orange', 'yellow', 'amber'], ['red', 'pink'], ['gray', 'graphite']];
function similar(a, b) { return a === b || NEAR.some((g) => g.includes(a) && g.includes(b)); }
export function checkNeighbors(list, warn = () => {}) {
  const out = [];
  list.forEach((a, i) => {
    for (const j of [i + 1, i + 4]) {
      const b = list[j];
      if (!b || (j === i + 1 && i % 4 === 3)) continue;
      if (similar(a.accent, b.accent)) out.push(`${a.name}と${b.name}が近い色（${a.accent}・${b.accent}）で隣り合っています`);
      if (a.icon && a.icon === b.icon) out.push(`${a.name}と${b.name}が同じ記号です`);
    }
  });
  const icons = new Map();
  for (const a of list) { if (!a.icon) continue; if (icons.has(a.icon) && icons.get(a.icon) !== a.name) out.push(`${icons.get(a.icon)}と${a.name}が同じ記号です`); icons.set(a.icon, a.name); }
  for (const m of new Set(out)) warn(m);
  return out;
}

const SVC = { postgres: 'Postgres', slack: 'Slack', gcp: 'Google Cloud', http: '外のサイト' };
const PERM = { camera: 'カメラ', microphone: 'マイク', speech: '音声認識', health_write: 'ヘルスケア', notifications: '通知', location: '位置情報', photos: '写真' };

/** アイコン（§6.2）: アクセント色の地（縦に明度 8% だけ違う）＋白い記号（56%）。ダークは地 #1C1C1E＋記号がアクセント */
export function appIcon(a, { building = false, size = 60 } = {}) {
  const acc = ACCENTS[a.accent] || ACCENTS.gray;
  // 巣房（尖りが上の六角）。縦は横の 1.1 倍
  const el = h('span', { class: `app-icon ${building ? 'building' : ''}`, style: { '--ai-l': acc[0], '--ai-d': acc[1], width: `${size}px`, height: `${Math.round(size * 1.1)}px` }, 'aria-hidden': 'true' }, icon(a.icon, { stroke: 2.1 }));
  return el;
}

/** 作成中の縁: 巣房の六角を 4 段に区切る（割合ではない）。理解・組み立て・検査・配置 */
function stageRing(stage) {
  const W = 74, H = 80, cx = W / 2, cy = H / 2, R = 37;
  const pts = [-90, -30, 30, 90, 150, 210].map((d) => [cx + R * Math.cos((d * Math.PI) / 180) * 0.94, cy + R * Math.sin((d * Math.PI) / 180)]);
  const d = `M${pts.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join(' L')} Z`;
  const s = svg('svg', { class: 'l-ring b-hex', viewBox: `0 0 ${W} ${H}`, width: W, height: H });
  const len = 6 * R, gap = 7, seg = len / 4 - gap;
  for (let i = 0; i < 4; i++) {
    s.append(svg('path', { d, fill: 'none', 'stroke-width': 3.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', pathLength: len, stroke: i <= stage ? 'var(--honey-500)' : 'var(--wax-300)', 'stroke-dasharray': `${seg} ${len - seg}`, 'stroke-dashoffset': -(i * (len / 4) + gap / 2) }));
  }
  return s;
}

/** 空いた巣房（点線の六角）。first は「作る」の入口で、真ん中に ＋ */
function emptyCell(first) {
  const hexPts = [-90, -30, 30, 90, 150, 210].map((d) => `${(31 + 29 * Math.cos((d * Math.PI) / 180)).toFixed(1)},${(34 + 32 * Math.sin((d * Math.PI) / 180)).toFixed(1)}`).join(' ');
  const s = svg('svg', { class: 'b-empty-hex', viewBox: '0 0 62 68', width: 62, height: 68, 'aria-hidden': 'true' });
  s.append(svg('polygon', { points: hexPts, fill: first ? 'color-mix(in srgb, var(--honey-400) 12%, transparent)' : 'none', stroke: first ? 'var(--honey-500)' : 'var(--wax-300)', 'stroke-width': 1.6, 'stroke-dasharray': first ? '5 4' : '3 4', 'stroke-linejoin': 'round' }));
  if (first) {
    s.append(svg('path', { d: 'M31 26v16M23 34h16', stroke: 'var(--honey-600)', 'stroke-width': 2.4, 'stroke-linecap': 'round' }));
  }
  return s;
}

/** Brood の印: 巣房 3 つ（1 つに蜜が入っている） */
export function broodMark() {
  const s = svg('svg', { class: 'b-mark', viewBox: '0 0 52 56', 'aria-hidden': 'true' });
  const hex = (x, y, r) => [-90, -30, 30, 90, 150, 210].map((d) => `${(x + r * Math.cos((d * Math.PI) / 180)).toFixed(1)},${(y + r * Math.sin((d * Math.PI) / 180)).toFixed(1)}`).join(' ');
  s.append(svg('polygon', { points: hex(15, 16, 13.5), fill: 'var(--honey-500)' }));
  s.append(svg('polygon', { points: hex(38, 16, 13.5), fill: 'none', stroke: 'var(--comb-ink)', 'stroke-width': 3, 'stroke-linejoin': 'round' }));
  s.append(svg('polygon', { points: hex(26.5, 36, 13.5), fill: 'none', stroke: 'var(--comb-ink)', 'stroke-width': 3, 'stroke-linejoin': 'round' }));
  return s;
}
