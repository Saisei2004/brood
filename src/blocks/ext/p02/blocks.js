// p02「道帳」の処理系部品（この小アプリの時だけ働く。own.js）。街のデータは src/render/ext/p02.js。
//   input.location        録画の話題 location {t, x, y, acc} を再生。start（案内の開始）で再生の時計が動き出し、
//                         それまでは最初の点に立っている。録画が無ければ中央駅の南口に立ったまま。
//                         出口 location（＝fix）{x, y, acc, accuracy_m, heading, speed}・moving
//   proc.place_search     検索（文字・分類チップ）、選んだ場所の詳細、保存、最近見た場所の記録。
//                         入口 from: {q: ui.<検索欄>.value, cat: ui.<チップ>.value, near: loc.location}
//                         出口 mode（idle|list|empty|detail）・results・pins・selected・favorites・title・empty_text・query
//                         操作 select（row）・deselect・clear・save（保存済みなら外す。まだなら保存先のシート save_to）・
//                         save_to（values: list・note）・share（scope.share か選んだ場所 → 共有のシート share）・copy・message（送る）・
//                         clear_history（最近を全部消す。取り消せる）。出口 share（{title, text}）・history_n
//   proc.route            候補 3 本（徒歩・電車・車）。入口 from: {origin: loc.location, to: find.selected}
//                         出口 planning・mode・mode_label・options・active・tracks・dest・empty_text
//                         操作 plan・to_row（row）・home・mode（ev.value）・avoid（ev.value: 大通りを避ける。車だけ）・pick（row）・clear
//   proc.route_tracker    案内。入口 from: {route: route.active, loc: loc.location}
//                         出口 navigating・arrived・off_route・remaining_m・next_*・eta_hm・minutes_left・progress
//                         出来事 started・announce（text）・left_route・rerouted・arrive（text）・ended
//                         操作 start・stop・share_eta（到着予定の文を共有のシートへ）
import { own } from './own.js';
import { mapsWorld, openState, hoursText, fmtDist, hmWall, cumulative, projectOn, dist, SPEED, CATEGORIES } from '../../../render/ext/p02.js';

const SEED = 7;
export const START = { x: -166, y: 850 }; // 録画が無い時に立つ所（中央駅の南口）
const W = () => mapsWorld(SEED);

function sampleAt(stream, t) {
  const s = stream?.samples; if (!s?.length) return null;
  if (t <= s[0].t) return s[0];
  if (t >= s.at(-1).t) return s.at(-1);
  let lo = 0, hi = s.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m].t <= t) lo = m; else hi = m; }
  const A = s[lo], B = s[hi], a = (t - A.t) / (B.t - A.t || 1);
  if (Math.hypot(B.x - A.x, B.y - A.y) > 40) return A; // 飛びは補間しない
  return { ...A, x: A.x + (B.x - A.x) * a, y: A.y + (B.y - A.y) * a, acc: (A.acc ?? 6) + ((B.acc ?? 6) - (A.acc ?? 6)) * a };
}

// ---------------------------------------------------------------- 位置
own('input.location', {
  primary: 'location',
  create(api) {
    const rec = api.replay('location');
    let t0 = null, hist = [], heading = null, lastKey = '';
    return {
      actions: {
        start() { if (t0 == null) t0 = api.now(); },
        stop() { /* 位置は止めない（案内の外でも現在地は出す） */ },
      },
      update(t) {
        const tt = t0 == null ? 0 : t - t0;
        const s = rec ? sampleAt(rec, tt) : null;
        const x = s ? s.x : START.x, y = s ? s.y : START.y, acc = s ? s.acc ?? s.accuracy ?? 6 : 6;
        const key = `${x.toFixed(2)},${y.toFixed(2)},${acc}`;
        if (key === lastKey) { if (hist.length && t - hist.at(-1).t > 1500) { api.out.location = { ...api.out.location, speed: 0 }; api.out.fix = api.out.location; api.out.moving = false; } return; }
        lastKey = key;
        hist.push({ t, x, y });
        while (hist.length > 2 && t - hist[0].t > 4000) hist.shift();
        const a = hist[0], moved = Math.hypot(x - a.x, y - a.y), dt = (t - a.t) / 1000;
        const speed = dt > 0.5 ? moved / dt : 0;
        if (moved > 4) heading = ((Math.atan2(x - a.x, -(y - a.y)) * 180) / Math.PI + 360) % 360;
        const loc = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, acc, accuracy: acc, accuracy_m: acc, heading, speed: Math.round(speed * 100) / 100, t: tt, t_wall: api.wall() };
        api.set('location', loc); api.set('fix', loc); api.set('accuracy', acc); api.set('moving', speed > 0.6);
      },
    };
  },
});

// ---------------------------------------------------------------- 検索・場所の詳細
own('proc.place_search', {
  primary: 'results',
  create(api) {
    const rt = api.runtime, o = api.out;
    const world = W();
    let lastQ = '', lastCat = '', by = null, selected = null, results = [], query = '', wide = false;
    const near = () => { const n = api.input('near'); return n && n.x != null ? n : START; };
    const max = () => Number(api.get('max_results') ?? 12);
    const saved = (ref) => (ref && rt.db.has('places') ? rt.db.all('SELECT * FROM "places" WHERE ref = ?', [ref], 'places')[0] || null : null);

    const rowOf = (p) => {
      const d = dist(near(), p), st = openState(p, api.wall());
      return { id: p.id, ref: p.id, name: p.name, x: p.x, y: p.y, icon: p.icon, category: p.category_label, dist_m: Math.round(d), dist_text: fmtDist(d), open: st.open, open_text: st.text,
        subtitle: [p.category_label, fmtDist(d), st.text].filter(Boolean).join('・'), selected: selected?.ref === p.id };
    };
    const detail = (p, extra = {}) => {
      const d = dist(near(), p), st = p.hours ? openState(p, api.wall()) : { text: '' };
      const sv = saved(p.ref || p.id);
      const info = [];
      if (p.address) info.push({ label: '住所', value: p.address, icon: 'mappin' });
      if (p.hours?.length) info.push({ label: '営業時間', value: `${hoursText(p)}${st.text ? `（${st.text.replace('・', ' ')}）` : ''}`, icon: 'clock' });
      if (p.web) info.push({ label: 'ウェブサイト', value: p.web, icon: 'globe' });
      if (p.district) info.push({ label: '地区', value: p.district, icon: 'map' });
      if (sv?.note) info.unshift({ label: 'メモ', value: sv.note, icon: 'pencil' });
      return {
        id: p.id, ref: p.ref || p.id, name: p.name, x: p.x, y: p.y, icon: p.icon || 'mappin', category: p.category_label || p.category || '',
        dist_m: Math.round(d), dist_text: fmtDist(d), open: st.open ?? null, open_text: st.text || '',
        line: [p.category_label || p.category, fmtDist(d), st.text].filter(Boolean).join('・'),
        address: p.address || '', web: p.web || null, phone: !!p.phone, saved: !!sv, saved_kind: sv?.kind || null, saved_list: sv?.list || null,
        hours_text: p.hours?.length ? hoursText(p) : '',
        info, photos: photosOf(p),
        ...extra,
      };
    };
    const favorites = () => {
      if (!rt.db.has('places')) return [];
      const rows = rt.db.all('SELECT * FROM "places" WHERE kind IN (\'home\', \'work\') ORDER BY kind', [], 'places');
      const fav = rows.map((r) => {
        const walk = world.route(near(), r);
        const min = walk ? Math.max(1, Math.round(walk.distance_m / SPEED.walk / 60)) : null;
        return { ...r, icon: r.kind === 'home' ? 'house.fill' : 'briefcase.fill', subtitle: min ? `徒歩${min}分` : '', ref: r.ref || null };
      });
      // よく使う場所の横に「保存済み」（押すと保存した場所の一覧）
      const n = rt.db.all('SELECT COUNT(*) AS n FROM "places" WHERE kind NOT IN (\'home\', \'work\')', [], 'places')[0]?.n || 0;
      return [...fav, { id: 'saved', name: '保存済み', kind: 'saved', icon: 'bookmark.fill', subtitle: `${n}件` }];
    };
    let favCache = null, favAt = -1e9;
    const publish = () => {
      const mode = selected ? 'detail' : by ? (results.length ? 'list' : 'empty') : 'idle';
      o.mode = mode;
      o.query = query;
      o.results = results.map(rowOf);
      o.count = results.length;
      o.title = by === 'cat' ? `${query}　${results.length}件` : results.length ? `${results.length}件` : '';
      o.empty_title = by ? `"${query}" は${wide ? '街の中に' : '近くに'}見つかりませんでした` : '';
      o.empty_text = by ? (wide ? '言い方を変えて探せます' : '言い方を変えるか、広い範囲で探せます') : '';
      o.can_widen = !!by && !wide;
      const pins = selected ? (results.some((r) => r.id === selected.ref) ? o.results : [{ ...selected, selected: true }]) : o.results;
      o.pins = pins.map((r) => ({ id: r.ref || r.id, x: r.x, y: r.y, name: r.name, selected: !!selected && (r.ref || r.id) === selected.ref }));
      o.selected = selected;
      o.has_selection = !!selected;
      if (api.now() - favAt > 5000 || !favCache) { favCache = favorites(); favAt = api.now(); }
      o.favorites = favCache;
      o.history_n = rt.db.has('history') ? rt.db.all('SELECT COUNT(*) AS n FROM "history"', [], 'history')[0]?.n || 0 : 0;
    };
    const run = (q, cat, w = false) => {
      query = q; wide = w;
      // 近く（1.5km 以内）から探す。「広い範囲で探す」で街の全体
      results = world.search(q, near(), { limit: max(), category: cat || null }).filter((p) => wide || dist(near(), p) <= 1500);
      selected = null;
      publish();
    };
    const pick = (row) => {
      if (!row) return;
      const ref = row.ref || (world.place(row.id) ? row.id : null);
      const p = ref ? world.place(ref) : null;
      if (p) selected = detail(p);
      else if (row.x != null) selected = detail({ id: row.id, ref: row.id, name: row.name, x: row.x, y: row.y, address: row.address, category_label: row.kind === 'home' ? '自宅' : row.kind === 'work' ? '職場' : '保存した場所', icon: row.kind === 'home' ? 'house.fill' : 'mappin' });
      else return;
      if (rt.db.has('history') && p) {
        for (const h of rt.db.all('SELECT id FROM "history" WHERE ref = ?', [p.id], 'history')) rt.db.remove('history', h.id, { soft: false });
        rt.db.insert('history', { ref: p.id, name: p.name, category: p.category_label, x: p.x, y: p.y, seen_at: api.wall() });
      }
      api.signal('selected', { id: selected.ref, name: selected.name });
      publish();
    };
    api.on('data', (c) => { if (c.table === 'history') publish(); if (c.table === 'places') { favAt = -1e9; if (selected) { const p = world.place(selected.ref); selected = p ? detail(p) : { ...selected, ...(() => { const sv = saved(selected.ref); return { saved: !!sv, saved_kind: sv?.kind || null, saved_list: sv?.list || null }; })() }; } publish(); } });
    // 送る（OS の共有の模擬: 効果 share を出し、シートを閉じてトースト）
    const send = (how) => {
      const s = o.share;
      if (!s) return;
      api.effect({ type: 'share', arg: s.text });
      api.exec('close');
      const text = how === 'copy' ? 'コピーしました' : 'メッセージに入れました';
      api.after(120, () => api.effect({ type: 'toast', text, icon: how === 'copy' ? 'doc.on.doc' : 'paperplane' }));
    };
    publish();
    return {
      actions: {
        select(scope) { pick(scope.row || scope.ev?.row || scope.ev); },
        deselect() { if (selected) { selected = null; publish(); api.signal('deselected', {}); } },
        // シートの × は 1 つ: 経路を見ている時は経路を閉じて詳細へ、詳細の時は選択を外す
        close() { if (api.runtime.ref('route.planning')) api.exec('call:route.clear'); else if (selected) { selected = null; publish(); api.signal('deselected', {}); } },
        clear() { selected = null; results = []; by = null; query = ''; publish(); },
        widen() { if (by) run(query, by === 'cat' ? catKey(lastCat) : null, true); },
        // 保存: まだなら保存先（リスト・メモ）のシートを開く。保存済みなら外す（「取り消す」で戻せる）
        save() {
          if (!selected || !rt.db.has('places')) return;
          const sv = saved(selected.ref);
          if (!sv) { api.exec('sheet:save_to'); return; }
          rt.db.remove('places', sv.id, { soft: false });
          api.effect({ type: 'toast', text: `「${sv.list}」から外しました`, icon: 'bookmark', undo: () => { const { id, ...row } = sv; rt.db.insert('places', row); } });
        },
        save_to(scope) {
          if (!selected || !rt.db.has('places') || saved(selected.ref)) return;
          const v = scope?.values || {}, list = LISTS[v.list] ? v.list : '行きたい';
          const p = world.place(selected.ref) || selected;
          const note = String(v.note ?? '').trim();
          rt.db.insert('places', { name: p.name, kind: LISTS[list], list, category: p.category_label || selected.category, address: p.address || '', ref: selected.ref, x: p.x, y: p.y, note: note || null });
          // 入力欄の束が出す「保存しました」の後に、どのリストに入ったかを出し直す
          api.after(150, () => api.effect({ type: 'toast', text: `「${list}」に保存しました`, icon: 'bookmark' }));
        },
        // 共有: 送る文を組んで共有のシートへ（送るのは本人。アプリは文を作るだけ）
        share(scope) {
          const s = scope?.share || (selected ? placeShare(selected) : null);
          if (!s) return;
          o.share = s;
          api.exec('sheet:share');
        },
        copy() { send('copy'); },
        message() { send('message'); },
        clear_history() {
          if (!rt.db.has('history')) return;
          const rows = rt.db.all('SELECT * FROM "history"', [], 'history');
          if (!rows.length) return;
          for (const r of rows) rt.db.remove('history', r.id, { soft: false });
          api.effect({ type: 'toast', text: `最近の${rows.length}件を消しました`, icon: 'trash', undo: () => { for (const r of rows) rt.db.insert('history', r); } });
        },
      },
      update() {
        const q = String(api.input('q') ?? '').trim(), cat = String(api.input('cat') ?? '').trim();
        if (q !== lastQ) {
          lastQ = q;
          if (q) { by = 'text'; run(q, null); }
          else if (by === 'text') { by = lastCat ? 'cat' : null; if (by) run(lastCat, catKey(lastCat)); else { results = []; query = ''; selected = null; publish(); } }
        }
        if (cat !== lastCat) {
          lastCat = cat;
          if (cat) { by = 'cat'; run(cat, catKey(cat)); }
          else if (by === 'cat') { by = null; results = []; query = ''; selected = null; publish(); }
        }
        // 距離は歩くと変わる（2 秒ごと）
        if (by && api.now() % 2000 < 34) publish();
      },
    };
  },
});
// 場所の写真（Gemini で作った素材 fixtures/img/p02。実在の店ではない）。分類ごとの組から、場所ごとに決まった 2 枚。
// 写真の無い分類（コンビニ・駐車場・薬局・学校など）は帯を出さない
const PHOTO_SETS = { cafe: ['cafe_1', 'cafe_2', 'cafe_3'], food: ['food_1', 'food_2', 'food_3'], bakery: ['bakery_1', 'bakery_2'], park: ['park_1'], shrine: ['shrine_1', 'shrine_2'], station: ['station_1'], shop: ['shop_1', 'shop_2'], book: ['book_1'] };
function photosOf(p) {
  let set = PHOTO_SETS[p.category];
  if (/甘味/.test(p.name || '')) set = ['sweets_1', 'cafe_2'];
  if (!set) return [];
  const h0 = [...String(p.id || p.name)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const pick = set.length <= 2 ? set : [set[h0 % set.length], set[(h0 + 1) % set.length]];
  return [...pick.map((n) => ({ url: `fixtures/img/p02/${n}.jpg`, label: `${p.name}の写真` })), { kind: 'add', label: '写真を追加' }];
}
const catKey = (label) => Object.entries(CATEGORIES).find(([, c]) => c.label === label)?.[0] || null;
// 保存先のリスト → places.kind
const LISTS = { 行きたい: 'want', お気に入り: 'fav' };
// 共有の文（名前・住所・営業時間・地図のリンク）。リンクは模擬（.example）
export function placeShare(p) {
  const lines = [p.name, p.address, p.hours_text ? `営業 ${p.hours_text}` : '', `michi.example/p/${p.ref || p.id}`].filter(Boolean);
  return { kind: 'place', title: p.name, text: lines.join('\n') };
}
export function etaShare(name, eta, min) {
  return { kind: 'eta', title: '到着予定', text: `${name}に${eta}ごろ着きます\nあと${min}分（道帳の案内から）` };
}

// ---------------------------------------------------------------- 経路
const MODES = { walk: '徒歩', transit: '電車', car: '車' };
const MODE_OF = { 徒歩: 'walk', 電車: 'transit', 車: 'car', walk: 'walk', transit: 'transit', car: 'car' };
own('proc.route', {
  primary: 'active',
  create(api) {
    const rt = api.runtime, o = api.out, world = W();
    let dest = null, origin = null, mode = MODE_OF[api.get('transport')] || 'walk', sel = 0, cache = {};
    let avoid = !!rt.settings?.avoid_major; // 車で大通りを避ける（設定が既定）
    const here = () => { const n = api.input('origin'); return n && n.x != null ? n : START; };
    const compute = (m) => { const k = m === 'car' && avoid ? 'car_avoid' : m; if (!cache[k]) cache[k] = dest ? world.plan(origin, dest, m, api.wall(), { avoidMajor: m === 'car' && avoid }) : []; return cache[k]; };
    const publish = () => {
      const opts = dest ? compute(mode) : [];
      sel = Math.min(sel, Math.max(0, opts.length - 1));
      o.planning = !!dest;
      o.mode = mode; o.mode_label = MODES[mode];
      o.avoid = avoid; o.avoid_label = avoid ? '大通りを避ける' : '';
      o.dest = dest ? { name: dest.name, x: dest.x, y: dest.y, ref: dest.ref || dest.id || null } : null;
      o.dest_pins = o.dest ? [{ ...o.dest, id: o.dest.ref || 'dest', selected: true }] : [];
      o.title = dest ? `${dest.name}への経路` : '';
      o.from_text = '現在地から';
      o.options = opts.map((r, i) => ({ ...r, index: i, selected: i === sel, points: undefined, steps: undefined, legs: undefined }));
      o.active = opts[sel] ? { ...opts[sel], dest: o.dest } : null;
      o.has_options = opts.length > 0;
      o.can_start = opts.length > 0 && mode !== 'transit';
      o.empty_text = dest && !opts.length ? (mode === 'transit' ? 'この 2 か所の間では電車を使っても早くなりません。徒歩か車で調べてください。' : 'この場所までの道が見つかりませんでした。') : '';
      o.tracks = opts.map((r, i) => ({ points: r.points, selected: i === sel }));
      o.minutes = opts[sel]?.minutes ?? null;
    };
    const planTo = (p) => {
      if (!p || p.x == null) return;
      dest = p; origin = { ...here() }; cache = {}; sel = 0;
      publish();
      api.signal('planned', { mode, count: o.options.length });
    };
    publish();
    return {
      actions: {
        plan() { planTo(api.input('to')); },
        to_row(scope) { if (scope.row?.kind === 'saved') { api.exec('go:saved'); return; } planTo(scope.row); },
        home() {
          const h = rt.db.has('places') ? rt.db.all('SELECT * FROM "places" WHERE kind = \'home\' LIMIT 1', [], 'places')[0] : null;
          if (h) { mode = 'walk'; planTo(h); }
        },
        mode(scope) { const m = MODE_OF[scope.ev?.value ?? scope.value ?? scope.row?.mode]; if (m && m !== mode) { mode = m; sel = 0; publish(); } },
        avoid(scope) { const on = !!(scope.ev?.value ?? scope.value); if (on !== avoid) { avoid = on; sel = 0; publish(); } },
        pick(scope) { const i = Number(scope.row?.index); if (Number.isFinite(i)) { sel = i; publish(); } },
        clear() { dest = null; cache = {}; publish(); api.signal('cleared', {}); },
      },
    };
  },
});

// ---------------------------------------------------------------- 案内
own('proc.route_tracker', {
  primary: 'next_text',
  create(api) {
    const rt = api.runtime, o = api.out, world = W();
    let pendingToast = null, lastRoute = null;
    let startedT = 0, nav = null, hint = null, along = 0, offSince = null, slowSince = null, said = new Set(), trip = null, offCount = 0, bannerUntil = -1;
    const cfgNum = (k, d) => { const v = Number(api.get(k)); return Number.isFinite(v) && v > 0 ? v : d; };
    const reset = () => Object.assign(o, { navigating: false, arrived: false, off_route: false, remaining_m: null, remaining_text: '', next_text: '', next_icon: 'arrow.up', next_dist_m: null, next_dist_text: '', then_text: '', eta_hm: '', minutes_left: null, progress: 0, dest_name: '', rerouting: false });
    reset();
    const load = (r) => {
      nav = { points: r.points, cum: cumulative(r.points), steps: r.steps, dest: r.dest, mode: r.mode === 'car' ? 'car' : 'walk' };
      nav.total = nav.cum.at(-1); hint = null; along = 0; said = new Set(); offSince = null;
      o.points = nav.points;
    };
    const speedOf = () => (nav?.mode === 'car' ? 7 : SPEED.walk);
    const end = (result) => {
      if (trip && rt.db.has('trips')) rt.db.update('trips', trip, { ended_at: api.wall(), result, distance_m: Math.round(along), offroutes: offCount });
      trip = null;
    };
    return {
      actions: {
        start() {
          const r = api.input('route')?.points?.length ? api.input('route') : lastRoute;
          if (!r?.points?.length) { api.warn('経路がありません'); return; }
          lastRoute = r;
          load(r); offCount = 0; startedT = api.now();
          reset(); o.navigating = true; o.dest_name = r.dest?.name || '';
          if (rt.db.has('trips')) trip = rt.db.insert('trips', { dest_name: o.dest_name, dest_ref: r.dest?.ref || null, mode: r.mode === 'transit' ? 'transit' : r.mode === 'car' ? 'car' : 'walk', started_at: api.wall(), offroutes: 0 }).id;
          this_update(true);
          api.signal('started', { text: `${o.dest_name}まで、${fmtDist(nav.total).replace(' ', '')}です。${o.next_text}。` });
        },
        share_eta() {
          if (!o.navigating) return;
          api.exec('call:find.share', { share: etaShare(o.dest_name, o.eta_hm, o.minutes_left) });
        },
        stop() {
          if (!o.navigating && !o.arrived) return;
          const cancelled = !o.arrived, last = lastRoute;
          if (cancelled) end('cancelled');
          reset(); nav = null;
          api.signal('ended', {});
          // 途中で終えた時は、取り消し（＝再開）できるトーストを出す。画面が戻った後に出す（戻る時にトーストは消えるため）
          if (cancelled && last) pendingToast = last;
        },
      },
      update(t) {
        if (pendingToast) {
          const r = pendingToast; pendingToast = null;
          api.effect({ type: 'toast', text: '案内を終えました', icon: 'location', undo: () => { lastRoute = r; api.exec(['call:guide.start', 'go:navigation']); } });
        }
        this_update(false, t);
      },
    };
    function this_update(force, t = api.now()) {
      if (!nav || (!o.navigating && !force)) return;
      const loc = api.input('loc');
      if (!loc || loc.x == null) return;
      const pr = projectOn(nav.points, nav.cum, loc, hint);
      hint = pr.seg;
      if (pr.off < 35) along = Math.max(along, pr.along);
      const remaining = Math.max(0, nav.total - along);
      // 外れ: 道から off_route_m（精度が悪い時は精度の 1.5 倍）より離れた状態が 5 秒続いた
      const thr = Math.max(cfgNum('off_route_m', 40), (loc.acc ?? 6) * 1.5);
      if (pr.off > thr) {
        offSince ??= t;
        if (t - offSince >= 5000) {
          offCount++; o.off_route = true; bannerUntil = t + 6000;
          api.signal('left_route', { off_m: Math.round(pr.off) });
          const dest = nav.dest;
          const r = world.route(loc, dest, nav.mode);
          if (r) { load({ ...r, dest, mode: nav.mode }); api.signal('rerouted', { text: `新しい道を案内します。${r.steps[0]?.text || ''}` }); }
          offSince = null;
          return;
        }
      } else offSince = null;
      if (o.off_route && t > bannerUntil) o.off_route = false;
      // 次の曲がり角
      const idx = nav.steps.findIndex((s) => s.kind !== 'depart' && s.at_m > along + 4);
      const step = nav.steps[idx] || nav.steps.at(-1);
      const dNext = Math.max(0, step.at_m - along);
      const then = nav.steps[idx + 1];
      o.next_icon = step.icon; o.next_text = step.text; o.next_dist_m = Math.round(dNext); o.next_dist_text = fmtDist(dNext);
      o.then_text = then && then.kind !== 'arrive' ? `その先 ${then.text}` : then?.kind === 'arrive' ? 'その先 目的地' : '';
      o.remaining_m = Math.round(remaining); o.remaining_text = fmtDist(remaining);
      const sec = remaining / speedOf();
      o.minutes_left = Math.max(remaining > 5 ? 1 : 0, Math.round(sec / 60));
      o.eta_hm = hmWall(api.wall() + sec * 1000);
      o.progress = nav.total ? Math.min(1, along / nav.total) : 0;
      // 読み上げ（50m 手前・10m 手前）。同じ角は一度だけ
      if (step.kind !== 'arrive') {
        const ths = [...(api.get('announce_at_m') || [200, 50])].map(Number).sort((a, b) => b - a);
        for (const th of ths) {
          const k = `${idx}:${th}`;
          if (dNext <= th && !said.has(k)) {
            for (const x of ths) if (x >= th) said.add(`${idx}:${x}`);
            if (force) continue; // 始めた瞬間は案内の文を 1 つにまとめる（started）
            const near = th <= 15;
            api.signal('announce', { text: near ? `まもなく、${step.text}` : `${Math.round(dNext / 10) * 10}メートル先、${step.text}`, step: idx });
          }
        }
      }
      // 到着: 残りが arrive_m の半分（既定 25m → 12.5m）、または目的地から arrive_m 以内で 3 秒ほぼ止まった
      const dd = dist(loc, nav.dest);
      const slow = (loc.speed ?? 0) < 0.6;
      if (dd <= cfgNum('arrive_m', 20) && slow) slowSince ??= t; else slowSince = null;
      if (!force && (remaining <= cfgNum('arrive_m', 20) / 2 || (slowSince != null && t - slowSince >= 3000))) {
        o.arrived = true; o.navigating = false; o.remaining_m = 0; o.remaining_text = '0m'; o.progress = 1;
        o.points = [];   // 着いたら道の線は消す（目的地の先まで線が残らないように）
        const mins = Math.max(1, Math.round((api.now() - startedT) / 60000));
        o.arrived_text = `${hmWall(api.wall())}着・${fmtDist(along + remaining)}を${mins}分${offCount ? `・道を引き直した回数 ${offCount}` : ''}`;
        end('arrived');
        api.signal('arrive', { text: `${o.dest_name}に到着しました。案内を終わります。`, name: o.dest_name });
      }
    }
  },
});
