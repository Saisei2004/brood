// ランチャー（§6.1〜6.4）: 4 列の格子、検索、「作る」、長押しメニュー、作成中の表示、新しい印。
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
  el.append(h('div', { class: 'l-top' }, search, bell, make), grid);
  host.append(el);

  function draw() {
    grid.replaceChildren();
    const q = query.trim();
    const list = o.apps.filter((a) => !q || a.name.includes(q) || (a.about || '').includes(q));
    if (q && o.onAsk) grid.append(...(o.searchExtras?.(q) || []));
    for (const a of list) grid.append(tile(a));
    if (!q) checkNeighbors(list, o.onWarn);
    if (!list.length && !o.onAsk) grid.append(h('div', { class: 'l-empty' }, `「${q}」に合う小アプリはありません`));
  }

  function tile(a) {
    const building = a.status === 'building', failed = a.status === 'failed';
    const ic = appIcon(a, { building });
    const wrap = h('div', { class: 'l-icon-wrap' }, ic);
    if (building) wrap.append(stageRing(a.stage ?? 0));
    if (a.new && !building) wrap.append(h('i', { class: 'l-new', 'aria-label': '新しい' }));
    if (failed) wrap.append(h('i', { class: 'l-fail' }, '!'));
    // 作成中も名前は出す。その下に小さく「作成中」（§6.4）
    // AI が答えを待っている間は「質問があります」（押すとシートで答えられる）
    const label = building ? h('span', { class: 'l-name' }, a.name, h('small', { class: `l-sub ${a.asking ? 'asking' : ''}` }, a.asking ? '質問あり' : '作成中'))
      : failed ? h('span', { class: 'l-name' }, a.name, h('small', { class: 'l-sub failed' }, '作れませんでした')) : h('span', { class: 'l-name' }, a.name);
    const t = h('button', { class: `l-app ${building ? 'building' : ''}`, role: 'listitem', 'aria-label': building ? `${a.name}、作成中、${STAGES[a.stage ?? 0]}の段階` : a.name, dataset: { app: a.id } }, wrap, label);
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
        { label: '直す', icon: 'wrench', onTap: () => o.onEdit?.(a) },
        { label: '録画して試す', icon: 'record.circle', onTap: () => o.onRecord?.(a) },
        ...(o.onNotify && a.def ? [{ label: '通知', icon: 'bell', onTap: () => o.onNotify(a) }] : []),
        'sep',
        { label: '削除', icon: 'trash', destructive: true, onTap: () => openDialog(overlay, { title: known ? `${a.name}とその記録${a.records}件を削除しますか？` : `${a.name}とその記録を削除しますか？`, message: 'PCに控えがあるので、PCから取り戻せます。', buttons: [{ label: 'キャンセル', role: 'cancel' }, { label: '削除', role: 'destructive', onTap: () => o.onDelete?.(a) }] }) },
      ],
    });
    return m;
  }

  function aboutSheet(a) {
    const perms = (a.def?.meta?.permissions || []).map((p) => (typeof p === 'string' ? { kind: p } : p));
    const body = h('div', { class: 'about' },
      h('div', { class: 'about-head' }, appIcon(a, {}), h('div', {}, h('div', { class: 'about-name' }, a.name), h('div', { class: 'about-sub' }, a.def ? `版${a.def.meta?.version ?? 1}・画面${Object.keys(a.def.screens || {}).length}・部品${Object.keys(a.def.nodes || {}).length}` : '見本（定義は未収録）'))),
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

const PERM = { camera: 'カメラ', microphone: 'マイク', speech: '音声認識', health_write: 'ヘルスケア', notifications: '通知', location: '位置情報', photos: '写真' };

/** アイコン（§6.2）: アクセント色の地（縦に明度 8% だけ違う）＋白い記号（56%）。ダークは地 #1C1C1E＋記号がアクセント */
export function appIcon(a, { building = false, size = 60 } = {}) {
  const acc = ACCENTS[a.accent] || ACCENTS.gray;
  const el = h('span', { class: `app-icon ${building ? 'building' : ''}`, style: { '--ai-l': acc[0], '--ai-d': acc[1], width: `${size}px`, height: `${size}px` }, 'aria-hidden': 'true' }, icon(a.icon, { stroke: 2.1 }));
  return el;
}

/** 作成中の輪: 4 段の区切り（割合ではない） */
function stageRing(stage) {
  const s = svg('svg', { class: 'l-ring', viewBox: '0 0 72 72', width: 72, height: 72 });
  const r = 33, c = 2 * Math.PI * r, gap = 6, seg = c / 4 - gap;
  for (let i = 0; i < 4; i++) {
    s.append(svg('circle', { cx: 36, cy: 36, r, fill: 'none', 'stroke-width': 3.5, 'stroke-linecap': 'round', stroke: i <= stage ? 'var(--l-ring-on)' : 'var(--l-ring-off)', 'stroke-dasharray': `${seg} ${c - seg}`, 'stroke-dashoffset': -(i * (c / 4) + gap / 2), transform: 'rotate(-90 36 36)' }));
  }
  return s;
}
