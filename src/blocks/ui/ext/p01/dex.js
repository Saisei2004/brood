// p01 の「ノラリ帳」と「捕まえた」と一覧（位置ゲームの時だけ。own.js）。
//   ui.photo_grid  ノラリ帳（§10 P01 図鑑 = T01 の写真の格子の変種、3 列）。捕まえた=色、見かけた=影＋名前、まだ=影＋番号
//   ui.card        kind: numbers → 捕まえた（T11。回せるノラリ・名前・場所と日時・つよさ。紙吹雪はここだけ 1 回）
//                  kind: header  → 種類の頭（大きな絵・番号・すみか・説明・進化先）
//   ui.list        ノラリの一覧（絵の小窓つき）・近くのノラリ（world.visible）・持ち物
import { h, pressable, jpDate, hm } from '../../../../ui/dom.js';
import { section, emptyState, segment, chips } from '../../../../ui/kit.js';
import { ownFor } from '../../../ext/p01/own.js';
import { creatureSVG, ballSVG, snackSVG } from '../../../../render/ext/p01.js';
import { speciesRow, goneKeys } from './game_map.js';
import { glyph } from './glyphs.js';
import { spinCard, hatchCard, mineCard, cocoonList, cocoonSVG, dustSVG } from './play.js';

const BIOME = { water: 'みず', green: 'みどり', town: 'まち', night: 'よる' };
const RARE = ['', 'よく見る', 'ときどき', 'めずらしい'];
const pad = (n) => String(n).padStart(2, '0');
const art = (no, size = 120) => { const d = h('span', { class: 'p01-art', 'aria-hidden': 'true' }); d.innerHTML = creatureSVG(no, { size, ground: false }); return d; };

function stats(rt) {
  const caught = new Map(), seen = new Set();
  try {
    for (const r of rt.db.all('SELECT species_no, COUNT(*) AS n, MAX(power) AS best FROM creatures GROUP BY species_no', [], 'creatures')) caught.set(r.species_no, r);
    for (const r of rt.db.all('SELECT DISTINCT species_no FROM encounters', [], 'encounters')) seen.add(r.species_no);
  } catch { /* 表がまだ無い */ }
  return { caught, seen };
}

// ---------- ノラリ帳 ----------
ownFor('ui.photo_grid', {
  render(item, c) {
    const rt = c.rt;
    const el = h('div', { class: 'p01-dex' });
    let filter = 'all', view = rt._p01dexView || 'kinds';
    const head = h('div', { class: 'p01-dex-head' });
    // 入口は 1 つ: 上の切り替えで「種類（図鑑）」と「捕まえた子（1 匹ずつの一覧）」
    const top = segment(['種類', '捕まえた子'], { value: view === 'kinds' ? '種類' : '捕まえた子', a11y: 'ノラリ帳の表示', onChange: (_, i) => { view = rt._p01dexView = i ? 'mine' : 'kinds'; draw(); } });
    const bio = chips(['すべて', 'みず', 'みどり', 'まち', 'よる'], { selected: ['すべて'], onChange: ([v]) => { filter = { すべて: 'all', みず: 'water', みどり: 'green', まち: 'town', よる: 'night' }[v] || 'all'; draw(); } });
    bio.setAttribute('aria-label', 'すみかで絞る');
    const grid = h('div', { class: 'p01-dex-grid', role: 'list' });
    const mine = h('div', { class: 'p01-dex-mine' });
    const bioBox = h('div', { class: 'p01-dex-bio' }, bio);
    const unknownBox = h('div');
    let api_after = null;
    el.append(h('div', { class: 'p01-dex-seg' }, top), head, bioBox, grid, unknownBox, mine);
    function draw() {
      const kinds = view === 'kinds';
      head.style.display = bioBox.style.display = grid.style.display = unknownBox.style.display = kinds ? '' : 'none';
      mine.style.display = kinds ? 'none' : '';
      if (!kinds) { if (!mine.firstChild) mine.append(creatureList({ source: 'creatures order by created_at desc', tap: 'go:creature', empty: '捕まえたノラリがここに並びます' }, c)); return; }
      const rows = (rt.db.select(item.source, rt.ctx(c.scope)) || []);
      const { caught, seen } = stats(rt);
      const nC = rows.filter((r) => caught.has(r.no)).length, nS = rows.filter((r) => seen.has(r.no) || caught.has(r.no)).length;
      head.replaceChildren(
        h('div', { class: 'p01-dex-count' }, h('span', { class: 'v num' }, String(nC)), h('span', { class: 'of num' }, `/ ${rows.length}`), h('span', { class: 'lb' }, '捕まえた')),
        h('div', { class: 'p01-dex-sub' }, `見かけた ${nS}`),
        h('div', { class: 'p01-dex-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(rows.length), 'aria-valuenow': String(nC), 'aria-label': `${rows.length}種のうち${nC}種を捕まえました` },
          h('i', { class: 'seen', style: { width: `${(nS / Math.max(1, rows.length)) * 100}%` } }), h('i', { class: 'got', style: { width: `${(nC / Math.max(1, rows.length)) * 100}%` } })),
      );
      grid.replaceChildren();
      // 出会った子（捕まえた・見かけた）を先に大きく、まだの子は後ろの小さな番号だけの段に畳む（CRITIQUE-r2 V-37）
      const vis = rows.filter((r) => filter === 'all' || r.biome === filter);
      const known = vis.filter((r) => caught.has(r.no) || seen.has(r.no));
      const unknown = vis.filter((r) => !caught.has(r.no) && !seen.has(r.no));
      if (unknown.length) {
        const small = h('div', { class: 'p01-dex-unknown', role: 'list', 'aria-label': `まだ出会っていない ${unknown.length} 種` },
          h('div', { class: 'p01-dex-uh' }, `まだ出会っていない ${unknown.length} 種`),
          h('div', { class: 'p01-dex-nums' }, ...unknown.map((r) => h('span', { class: 'num', role: 'listitem' }, pad(r.no)))));
        api_after = small;
      }
      for (const r of known) {
        const got = caught.get(r.no), saw = seen.has(r.no);
        const state = got ? 'got' : saw ? 'seen' : 'none';
        const cell = h('button', { class: `p01-cell ${state}`, role: 'listitem', 'aria-label': state === 'none' ? `${r.no}番。まだ出会っていません` : `${r.no}番 ${r.name}。${got ? `${got.n}匹捕まえました` : '見かけただけです'}` },
          h('span', { class: 'no num' }, `No.${pad(r.no)}`),
          state === 'none' ? h('span', { class: 'p01-q', 'aria-hidden': 'true' }, '？') : art(r.no, 120),
          h('span', { class: 'nm' }, state === 'none' ? '' : r.name),
          got && got.n > 1 ? h('span', { class: 'ct num', 'aria-hidden': 'true' }, `×${got.n}`) : null);
        pressable(cell, () => {
          if (state === 'none') { rt.effect({ type: 'toast', text: 'まだ出会っていません' }); return; }
          if (item.tap) c.exec(item.tap, { row: r });
        });
        grid.append(cell);
      }
      if (!vis.length) grid.append(h('div', { class: 'p01-dex-empty' }, 'このすみかのノラリはいません'));
      unknownBox.replaceChildren(...(api_after ? [api_after] : []));
      api_after = null;
    }
    draw();
    c.onData(draw);
    return el;
  },
});

// ---------- カード ----------
ownFor('ui.card', {
  render(item, c, prev) {
    if (item.id === 'spin') return spinCard(item, c);
    if (item.id === 'hatch') return hatchCard(item, c);
    if (item.id === 'mine') return mineCard(item, c);
    if (item.kind === 'numbers') return caughtCard(item, c);
    if (item.kind === 'header') return speciesHead(item, c);
    return prev ? prev(item, c) : null;
  },
});

function caughtCard(item, c) {
  const rt = c.rt;
  const r = (rt.db.select(item.source, rt.ctx(c.scope)) || [])[0];
  if (!r) return emptyState({ iconName: 'pawprint', title: 'まだ捕まえていません', body: '地図でノラリに近づくと、捕まえられます' });
  const sp = speciesRow(rt, r.species_no) || {};
  let first = false;
  try { first = rt.db.all('SELECT COUNT(*) AS n FROM creatures WHERE species_no = ?', [r.species_no], 'creatures')[0].n === 1; } catch { /* */ }
  const el = h('div', { class: 'p01-caught' });
  // 紙吹雪（この画面だけ、1 回。ノラリの後ろの層）
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !rt._p01Confetti?.has(r.id)) {
    (rt._p01Confetti ||= new Set()).add(r.id);
    el.append(confetti());
  }
  // 回せるノラリ（左右になぞる）
  const turn = h('div', { class: 'p01-turn', role: 'img', 'aria-label': `${r.name}の絵。左右になぞると回せます`, tabindex: '0' });
  const fig = art(r.species_no, 240);
  const floor = h('span', { class: 'p01-floor', 'aria-hidden': 'true' });
  turn.append(floor, fig);
  let ang = -18, vel = 0, dragX = null, last = performance.now();
  const apply = () => {
    const a = ((ang % 360) + 360) % 360, cs = Math.cos((a * Math.PI) / 180);
    fig.style.transform = `scaleX(${(Math.abs(cs) * 0.86 + 0.14) * (cs < 0 ? -1 : 1)})`;
    fig.classList.toggle('back', cs < 0);
    floor.style.transform = `scaleX(${0.8 + Math.abs(cs) * 0.2})`;
  };
  apply();
  turn.addEventListener('pointerdown', (e) => { dragX = e.clientX; vel = 0; turn.setPointerCapture?.(e.pointerId); });
  turn.addEventListener('pointermove', (e) => { if (dragX == null) return; const d = e.clientX - dragX; dragX = e.clientX; ang += d * 0.9; vel = d * 0.9; apply(); });
  const up = () => { dragX = null; };
  turn.addEventListener('pointerup', up); turn.addEventListener('pointercancel', up);
  turn.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') { ang -= 20; apply(); } if (e.key === 'ArrowRight') { ang += 20; apply(); } });
  c.live(() => { const now = performance.now(); const dt = Math.min(50, now - last); last = now; if (dragX == null && Math.abs(vel) > 0.05) { ang += vel * (dt / 16); vel *= 0.92; apply(); } });
  el.append(turn);
  el.append(h('div', { class: 'p01-hint' }, '左右になぞると回せます'));
  // 名前と記録
  el.append(h('div', { class: 'p01-caught-name' },
    h('h1', {}, r.name),
    h('div', { class: 'sub' }, h('span', { class: 'num' }, `No.${pad(r.species_no)}`), h('span', {}, BIOME[sp.biome] || ''), h('span', {}, RARE[sp.rarity] || ''))));
  if (first) el.append(h('div', { class: 'p01-new', role: 'status' }, glyph('book', { size: 18 }), 'ノラリ帳に新しく載りました'));
  const t = r.created_at ? new Date(r.created_at) : new Date(rt.now());
  const rows = [
    ['つよさ', h('span', { class: 'num' }, String(r.power ?? '—'), sp.power_max ? h('span', { class: 'p01-of' }, ` / ${sp.power_max}`) : null)],
    ['場所', r.place || '—'],
    ['日時', `${jpDate(t)} ${hm(t)}`],
  ];
  el.append(section(h('div', { class: 'inset', role: 'list' }, ...rows.map(([k, v]) => h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, k)), h('span', { class: 'value' }, v)))),
    { footer: POWER_NOTE }));
  return el;
}

const POWER_NOTE = 'つよさは1匹ずつ違い、右の数がこの種類の上限です';
function confetti() {
  const box = h('div', { class: 'p01-confetti', 'aria-hidden': 'true' });
  // 20 片まで。色はアクセントと中立の 2 色だけ
  const cols = ['var(--accent)', 'var(--label-tertiary)', 'var(--fill-quiet-2)'];
  for (let i = 0; i < 20; i++) {
    const s = h('i', { style: { left: `${4 + ((i * 47) % 92)}%`, background: cols[i % cols.length], '--dx': `${((i * 53) % 120) - 60}px`, '--rot': `${(i * 97) % 720 - 360}deg`, '--dl': `${(i % 9) * 40}ms`, '--du': `${1300 + ((i * 71) % 700)}ms`, width: `${6 + (i % 3) * 2}px`, height: `${10 + (i % 4) * 2}px` } });
    box.append(s);
  }
  setTimeout(() => box.remove(), 2600);
  return box;
}

function speciesHead(item, c) {
  const rt = c.rt;
  const no = Number(c.scope?.row?.no ?? c.scope?.row?.species_no ?? 1);
  const sp = speciesRow(rt, no) || {};
  const { caught, seen } = stats(rt);
  const got = caught.get(no);
  const el = h('div', { class: `p01-species ${got ? 'got' : 'seen'}` });
  el.append(h('div', { class: 'p01-species-art' }, h('span', { class: 'p01-floor', 'aria-hidden': 'true' }), art(no, 220)));
  el.append(h('div', { class: 'p01-species-meta' },
    h('span', { class: 'num' }, `No.${pad(no)}`), h('span', {}, BIOME[sp.biome] || ''), h('span', {}, RARE[sp.rarity] || '')));
  if (got) el.append(h('p', { class: 'p01-species-text' }, sp.text || ''));
  else el.append(h('p', { class: 'p01-species-text muted' }, seen.has(no) ? '見かけたことがあります。捕まえると説明が読めます' : 'まだ出会っていません'));
  const nums = h('div', { class: 'p01-species-nums' },
    num('捕まえた数', got ? got.n : 0, '匹'),
    num('一番のつよさ', got ? got.best : '—', ''),
    num('つよさの上限', sp.power_max ?? '—', ''));
  el.append(nums);
  el.append(h('p', { class: 'p01-species-note' }, 'つよさは1匹ずつ違い、上限に近いほど強い子です'));
  // 進化（育てる）はまだ遊べないので出さない（行き止まりにしない。README の未実装）
  return el;
}
function num(label, v, unit) { return h('div', { class: 'p01-num' }, h('div', { class: 'v num' }, String(v), unit ? h('small', {}, unit) : null), h('div', { class: 'l' }, label)); }

// ---------- 一覧 ----------
const DIRS = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
ownFor('ui.list', {
  render(item, c, prev) {
    const rt = c.rt;
    const src = String(item.source || '');
    if (src === 'world.visible') return nearbyList(item, c);
    if (/^creatures\b/.test(src)) return creatureList(item, c);
    if (/^items\b/.test(src)) return itemList(item, c);
    if (/^cocoons\b/.test(src)) return cocoonList(item, c);
    return prev ? prev(item, c) : null;
  },
});

function creatureList(item, c) {
  const rt = c.rt;
  const wrap = h('div', { class: 'p01-list' });
  const draw = () => {
    const rows = rt.db.select(item.source, rt.ctx(c.scope)) || [];
    wrap.replaceChildren();
    // 空: 記号＋見出し＋次の操作（CRITIQUE-r2 U-29・V-12）
    if (!rows.length) { wrap.append(emptyState({ iconName: 'pawprint', title: item.empty || '捕まえたノラリがここに並びます', body: '地図で近くのノラリを押すと捕まえられます', action: { label: '地図に戻る', onTap: () => c.exec('back') } })); return; }
    const box = h('div', { class: 'inset', role: 'list' });
    for (const r of rows) {
      const t = r.created_at ? new Date(r.created_at) : null;
      const el = h(item.tap ? 'button' : 'div', { class: 'row media', role: 'listitem', 'aria-label': `${r.name}、つよさ${r.power}、${r.place || ''}` },
        h('span', { class: 'lead thumb p01-thumb' }, art(r.species_no, 56)),
        h('span', { class: 'main' }, h('span', { class: 'title' }, item.title ? `つよさ ${r.power}` : r.name), h('span', { class: 'subtitle' }, item.title ? (r.place || '') : `つよさ ${r.power}・${r.place || ''}`)),
        t ? h('span', { class: 'value num' }, `${t.getMonth() + 1}/${t.getDate()}`) : null);
      el.style.setProperty('--sep-left', '88px');
      if (item.tap) pressable(el, () => c.exec(item.tap, { row: { ...r, no: r.species_no } }));
      box.append(el);
    }
    wrap.append(section(box, { header: item.title }));
  };
  draw(); c.onData(draw);
  return wrap;
}

function nearbyList(item, c) {
  const rt = c.rt;
  const reach = 40;
  const wrap = h('div', { class: 'p01-list' });
  let lastKey = '';
  const draw = () => {
    const u = rt.ref('pos.location'), gone = goneKeys(rt), list = (rt.ref('world.visible') || []).filter((s) => !gone.has(String(s.key)));
    const ok = !!rt.ref('pos.ok'), vehicle = !!rt.ref('walk.vehicle');
    const key = `${ok}${vehicle}` + list.map((s) => s.key + Math.round((u ? Math.hypot(s.x - u.x, s.y - u.y) : 0) / 5)).join(',');
    if (key === lastKey) return;
    lastKey = key;
    wrap.replaceChildren();
    if (!ok || vehicle || !u) { wrap.append(h('div', { class: 'p01-empty-row' }, vehicle ? '歩いている時だけ探せます' : '位置が分かると、近くのノラリが並びます')); return; }
    if (!list.length) { wrap.append(h('div', { class: 'p01-empty-row' }, item.empty || '近くにノラリはいません')); return; }
    const { caught, seen } = stats(rt);
    const box = h('div', { class: 'inset', role: 'list' });
    for (const s of list.slice(0, 8)) {
      const d = Math.round(Math.hypot(s.x - u.x, s.y - u.y));
      const dir = DIRS[Math.round((((Math.atan2(s.x - u.x, -(s.y - u.y)) * 180) / Math.PI + 360) % 360) / 45) % 8];
      const known = caught.has(s.no) || seen.has(s.no);
      const nm = known ? speciesRow(rt, s.no)?.name : '？？？';
      const near = d <= reach;
      // 主文は「どれが近いか」= 距離。遠い子は、捕まえられる所まで「あと何 m」（押した時の言葉と同じ数）
      // 列は常に今の距離。届かない子は副の行に「あと何 m で捕まえられます」（CRITIQUE-r2 U-29）
      const title = `${d}m`;
      const hint = h('span', { class: 'subtitle p01-row-hint' });
      const el = h('button', { class: `row media ${near ? 'near' : ''}`, role: 'listitem', 'aria-label': `${nm}、${dir}、${near ? `${d}メートル。捕まえられます` : `あと${d - reach}メートル`}` },
        h('span', { class: `lead thumb p01-thumb ${known ? '' : 'unknown'}` }, art(s.no, 56)),
        h('span', { class: 'main' }, h('span', { class: 'title num' }, title), h('span', { class: 'subtitle' }, `${dir}・${nm}`), hint),
        near ? h('span', { class: 'p01-near-tag' }, '捕まえる') : null);
      el.style.setProperty('--sep-left', '88px');
      if (!near) hint.textContent = `あと${d - reach}mで捕まえられます`;
      pressable(el, () => {
        if (!near) { c.exec('haptic:warning'); return; }
        c.exec(item.tap, { row: { ...s, name: speciesRow(rt, s.no)?.name } });
      });
      box.append(el);
    }
    wrap.append(section(box, { footer: '40m 以内に入ると捕まえられます' }));
  };
  draw(); c.live(draw);
  return wrap;
}

function itemList(item, c) {
  const rt = c.rt;
  const wrap = h('div', { class: 'p01-list' });
  const draw = () => {
    const rows = rt.db.select(item.source, rt.ctx(c.scope)) || [];
    const box = h('div', { class: 'inset', role: 'list' });
    for (const r of rows) {
      const th = h('span', { class: 'lead thumb p01-item' });
      th.innerHTML = r.key === 'amidama' ? ballSVG({ size: 40 }) : r.key === 'snack' ? snackSVG(40) : r.key === 'stardust' ? dustSVG(40) : cocoonSVG(40);
      const sub = { amidama: 'ノラリに投げて捕まえる', snack: '次の1回を捕まえやすくする', stardust: 'ノラリをつよくする' }[r.key] || '';
      const el = h('div', { class: 'row media', role: 'listitem', 'aria-label': `${r.name}、${r.count}個` },
        th, h('span', { class: 'main' }, h('span', { class: 'title' }, r.name), h('span', { class: 'subtitle' }, sub)), h('span', { class: 'value num' }, Number(r.count).toLocaleString('ja-JP')));
      el.style.setProperty('--sep-left', '88px');
      box.append(el);
    }
    // 今日歩いた距離（地図の上には出さない。§12.3 の 1〜3 番の情報ではないため）
    const km = (Number(rt.ref('pedo.today_m') ?? rt.ref('walk.distance_m') ?? 0) / 1000).toFixed(2);
    const walked = h('div', { class: 'inset', role: 'list' }, h('div', { class: 'row', role: 'listitem', 'aria-label': `今日歩いた距離、${km}キロメートル` },
      h('span', { class: 'lead circle-sym p01-walk' }, glyph('footsteps', { size: 18 })),
      h('span', { class: 'main' }, h('span', { class: 'title' }, '今日歩いた')), h('span', { class: 'value num' }, `${km}km`)));
    walked.firstChild.style.setProperty('--sep-left', '62px');
    wrap.replaceChildren(section(box), section(walked, { footer: '閉じていた間の歩数計の距離も足します。乗り物の間は数えません' }));
  };
  draw(); c.onData(draw);
  return wrap;
}
