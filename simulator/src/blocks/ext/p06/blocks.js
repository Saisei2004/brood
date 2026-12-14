// p06 ひび帳が使う処理系の部品（声で書く・探す・位置・地名・天気・写真を選ぶ・表を読む・集計・端末内 AI）。
// どれも共有の型名だが、claim() でひび帳のときだけこの実装が働く（他の小アプリは元の実装のまま）。
import { claim } from './claim.js';
import { defineLayoutRule } from '../../../app/infer.js';
import { J, T, A, getEntry, ensureDraft, punctuate, search, geocode, simWeather, HOME, dayKey, aiQuestion, aiDigest, aiWeekly, timeFields, entryTitle, jDate, hm, weatherText, exportPlan } from './journal.js';

// ---- 声で書く（録音＋逐次の文字起こしを本文へ流し込み、止めたら音声を添付に残す） ----
claim('recipe.voice_note', {
  primary: 'state',
  create(api) {
    const rt = api.runtime, o = api.out;
    Object.assign(o, { state: 'idle', elapsed_ms: 0, live: '', level: 0, heard: 0, inserted: 0, segments: 0, saved_audio: 0, notice: null });
    let rec = null;
    const add = (raw, at) => {
      const text = String(raw || '').trim();
      if (!rec || !text) return;
      const e = getEntry(rt, rec.entryId);
      if (!e) return;
      const piece = punctuate(text);
      const body = String(e.body || '');
      const glue = !body ? '' : rec.segs.length ? '' : body.endsWith('\n') ? '' : '\n';
      rt.db.update(T, e.id, { body: body + glue + piece });
      // 話し始めの時刻を区切りの始まりにする（文字数から長さを見積もる）
      const st = Math.max(0, at - rec.t0);
      rec.segs.push({ s: st, e: st + [...text].length * 160, text: piece, raw: text });
      rec.lastHeard = rt.t;
      o.heard += [...text].length; o.live = piece; o.segments = rec.segs.length;
      api.signal('text', { text: piece });
    };
    api.on('sim.speech', ({ text }) => { if (rec && !rec.replay) add(text, rt.t); });
    function start(scope = {}) {
      if (rec) return;
      if (rt.perm.microphone === false) { o.notice = 'denied'; api.signal('denied', {}); return; }
      const entryId = ensureDraft(rt, { row: scope.row?.id ? scope.row : null });
      const st = api.replay('speech');
      rec = { t0: rt.t, entryId, segs: [], replay: st?.samples?.length ? { samples: st.samples, i: 0 } : null, lastHeard: -1e9 };
      Object.assign(o, { state: 'recording', elapsed_ms: 0, live: '', notice: null, entry_id: entryId });
      api.signal('started', { entry_id: entryId });
    }
    function stop() {
      if (!rec) return;
      const r = rec; rec = null;
      const dur = Math.round(rt.t - r.t0);
      const e = getEntry(rt, r.entryId);
      // 本文に入った言葉の数（直されても数えられるよう、区切りごとに本文に残っているかを見る）
      o.inserted = e ? r.segs.filter((s) => String(e.body).includes(s.raw)).reduce((n, s) => n + [...s.raw].length, 0) : 0;
      if (e && dur >= 800) {
        const sort = rt.db.all(`SELECT COUNT(*) AS n FROM "${A}" WHERE entry_id = ?`, [e.id])[0].n;
        rt.db.insert(A, { entry_id: e.id, kind: 'audio', sort, file: `sim://audio/${e.id}-${sort}`, duration_ms: dur, taken_at: rt.now(), transcript: r.segs.map(({ s, e: end, text }) => ({ s, e: end, text })) });
        o.saved_audio += 1;
      }
      o.notice = r.segs.length ? null : dur >= 800 ? 'silent' : null;
      Object.assign(o, { state: 'idle', level: 0, last_ms: dur });
      api.signal('done', { entry_id: r.entryId, duration_ms: dur, segments: r.segs.length });
    }
    return {
      update() {
        if (!rec) return;
        const el = rt.t - rec.t0;
        o.elapsed_ms = el;
        if (rec.replay) {
          const s = rec.replay.samples;
          while (rec.replay.i < s.length && s[rec.replay.i].t <= el) { add(s[rec.replay.i].text, rec.t0 + s[rec.replay.i].t); rec.replay.i++; }
          if (rec.replay.i >= s.length && el > s[s.length - 1].t + 2000) { stop(); return; }
        }
        const speaking = rt.t - rec.lastHeard < 2400 || (rec.replay && rec.replay.i < rec.replay.samples.length);
        o.level = speaking ? 0.35 + 0.5 * Math.abs(Math.sin(el / 137) * Math.cos(el / 311)) : 0.06 + 0.04 * Math.abs(Math.sin(el / 400));
        if (el > 30 * 60000) stop();
      },
      actions: { start, stop, run: (sc) => (rec ? stop() : start(sc)), toggle: (sc) => (rec ? stop() : start(sc)) },
    };
  },
});

// ---- 探す（画面 <id> を作る。録画の query の流れがあれば、それを順に引いて当たりの率と速さを測る） ----
claim('recipe.search', {
  primary: 'last',
  create(api) {
    const rt = api.runtime, o = api.out, id = api.id;
    Object.assign(o, { last: null, queries: 0, recall_at_10: null, latency_p95_ms: null, engine: null });
    const lat = [], rec = [];
    let i = 0;
    const run = (q, filters) => { const r = search(rt, q, filters || {}); o.last = r; o.engine = r.engine; return r; };
    return {
      update() {
        const st = api.replay('query');
        if (!st?.samples) return;
        while (i < st.samples.length && st.samples[i].t <= rt.t) {
          const s = st.samples[i++];
          const r = run(s.q, s.filters);
          lat.push(r.ms);
          const top = new Set(r.hits.slice(0, 10).map((h) => h.entry.id));
          const want = s.expect || [];
          rec.push(want.length ? want.filter((x) => top.has(x)).length / want.length : r.hits.length === 0 ? 1 : 0);
          o.queries = rec.length;
          o.recall_at_10 = rec.reduce((a, b) => a + b, 0) / rec.length;
          const sorted = [...lat].sort((a, b) => a - b);
          o.latency_p95_ms = Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)] * 100) / 100;
        }
      },
      actions: { run: (scope) => run(scope?.q ?? '', scope?.filters) },
      screens: () => ({ [id]: { type: 'stack', template: 'T01', recipe: id, body: [{ type: 'ui._p06_search', node: id, filters: api.raw('filters'), tap: api.raw('tap') }] } }),
    };
  },
});

// ---- 位置（1 回だけ）。模擬: 録画の location があればそれ、無ければ家の近く ----
claim('input.location', {
  primary: 'fix',
  create(api) {
    const rt = api.runtime, o = api.out;
    o.state = 'idle';
    return {
      actions: {
        run() {
          if (rt.perm.location_when_in_use === false) { o.state = 'denied'; api.signal('denied', {}); return; }
          o.state = 'locating';
          api.after(700, () => {
            const s = api.replay('location')?.samples?.[0];
            const p = s ? { x: s.x, y: s.y } : { x: HOME.x + 18, y: HOME.y - 12 };
            o.state = 'done';
            api.emit('fix', { ...p, accuracy_m: 35, at: rt.now() });
          });
        },
      },
    };
  },
});

// ---- 地名（模擬の街の施設・町名へ丸める） ----
claim('proc.geocode', {
  primary: 'place',
  create(api) {
    api.onFrom((fix) => { if (!api.enabled() || !fix) return; api.emit('place', geocode(fix, api.get('precision') || 'place')); });
    return {};
  },
});

// ---- 天気（今・過去）。模擬: 日時から決まる。run で別の日時に取り直す ----
claim('input.weather', {
  primary: 'now',
  create(api) {
    const rt = api.runtime, o = api.out;
    o.state = 'idle';
    const fetch = (ms) => {
      if (!api.enabled()) { o.state = 'off'; return; }
      o.state = 'loading'; o.req = ms;
      api.after(1100, () => { if (o.req !== ms) return; o.state = 'done'; api.emit('now', { ...simWeather(ms), at: ms }); });
    };
    api.onFrom(() => fetch(rt.now()));
    return { actions: { run: (scope) => fetch(scope?.at ?? rt.now()) } };
  },
});

// ---- 写真を選ぶ（模擬のカメラロール。撮影日と場所つき） ----
const ROLL = [
  ['sky', 0, 7.2, '富士見台'], ['cafe', 0, 7.0, '富士見台'], ['desk', 1, 19.4, '研究室'], ['night', 1, 21.1, '中央駅'],
  ['river', 2, 16.5, '早緑川緑地'], ['food', 2, 19.0, '富士見台'], ['leaves', 3, 12.2, '弥生町中央公園'], ['book', 3, 22.0, '富士見台'],
  ['shrine', 5, 14.3, '青葉神社'], ['rainwin', 6, 18.6, '研究室'], ['park', 7, 11.0, '弥生町中央公園'], ['snow', 9, 7.5, '富士見台'],
];
claim('input.photo_pick', {
  primary: 'picked',
  create(api) {
    const rt = api.runtime, o = api.out;
    const d0 = new Date(rt.now()); d0.setHours(0, 0, 0, 0);
    o.roll = ROLL.map(([scene, ago, h, place], i) => ({ id: `r${i}`, scene, seed: 40 + i, place, taken_at: d0.getTime() - ago * 86400000 + Math.round(h * 3600000) }))
      .filter((p) => p.taken_at <= rt.now());
    return {
      actions: {
        run(scope = {}) {
          const id = scope.entryId || J(rt).editingId;
          if (!id) return;
          const max = Number(api.get('max') || 20);
          let sort = rt.db.all(`SELECT COUNT(*) AS n FROM "${A}" WHERE entry_id = ?`, [id])[0].n;
          const picked = (scope.ids || []).map((pid) => o.roll.find((p) => p.id === pid)).filter(Boolean).slice(0, Math.max(0, max - sort));
          for (const p of picked) rt.db.insert(A, { entry_id: id, kind: 'photo', sort: sort++, file: `sim://photo/${p.scene}/${p.seed}`, taken_at: p.taken_at });
          api.emit('picked', { entry_id: id, photos: picked });
        },
      },
    };
  },
});

// ---- 表を読む（source の簡易クエリ。表が変わったら読み直す） ----
claim('data.query', {
  primary: 'rows',
  create(api) {
    const rt = api.runtime, o = api.out;
    const read = () => { try { o.rows = rt.db.select(api.raw('source'), rt.ctx({})); o.count = o.rows.length; } catch (e) { api.warn(e.message); o.rows = []; o.count = 0; } };
    let dirty = true;
    rt.on('data', () => { dirty = true; });
    rt.on('ready', read);
    return { update() { if (dirty) { dirty = false; read(); } }, actions: { run: read } };
  },
});

// ---- 集計（ここでは連続日数と記録した日数） ----
claim('proc.aggregate', {
  primary: 'value',
  create(api) {
    const rt = api.runtime, o = api.out;
    o.selected = null; o.rows = [];
    let dirty = true;
    rt.on('data', () => { dirty = true; });
    const calc = () => {
      const src = api.raw('source') || T;
      const field = api.raw('field') || 'local_date';
      let rows = [];
      try { rows = rt.db.select(src, rt.ctx({})); } catch (e) { api.warn(e.message); }
      if (api.raw('op') === 'group') {
        // 場所ごとにまとめる（地図の印）。行 = {id, name, x, y, count, last}
        const m = new Map();
        for (const r of rows) {
          const p = r[field];
          if (!p || p.x == null) continue;
          const k = p.name || `${Math.round(p.x)},${Math.round(p.y)}`;
          if (!m.has(k)) m.set(k, { id: k, name: k, x: p.x, y: p.y, count: 0, last: r.occurred_at });
          m.get(k).count++;
        }
        o.rows = [...m.values()].sort((a, b) => b.count - a.count);
        o.value = o.rows.length; o.total = o.rows.reduce((n, g) => n + g.count, 0);
        if (o.selected && !m.has(o.selected)) o.selected = null;
        // 選んだ場所の記録（地図の下シートの一覧用に、題名と日付・天気の 1 行を作っておく）
        const now = new Date(rt.now()).getFullYear();
        o.entries = !o.selected ? [] : rows.filter((r) => (r[field]?.name || '') === o.selected).map((r) => ({
          id: r.id, label: entryTitle(r) || '（本文なし）',
          sub: [jDate(r.occurred_at, { year: new Date(r.occurred_at).getFullYear() !== now, week: new Date(r.occurred_at).getFullYear() === now }), hm(r.occurred_at), weatherText(r.weather)].filter(Boolean).join('・'),
        }));
        return;
      }
      // 続けた日数・記録した日は自分の記録だけで数える（見本は入れない。06-2）
      const own = rows.filter((r) => !r.sample);
      const days = new Set(own.map((r) => String(r[field])));
      let n = 0, t = rt.now();
      if (!days.has(dayKey(t))) t -= 86400000;
      while (days.has(dayKey(t))) { n++; t -= 86400000; }
      o.value = n; o.days = days.size; o.total = own.length; o.today = days.has(dayKey(rt.now()));
    };
    const sel = (id) => { o.selected = id ?? null; calc(); api.signal('select', { id: o.selected }); };
    return { update() { if (dirty) { dirty = false; calc(); } }, actions: { run: calc, select: (sc) => sel(sc?.row?.id === o.selected ? null : sc?.row?.id), clear: () => sel(null), pick: (sc) => sel(sc?.id ?? sc?.row?.id) } };
  },
});

// ---- 端末内 AI（模擬）。output の形で役目が決まる: question（問いかけ）・digest（1 件の要約）・lines（週のまとめ） ----
claim('proc.ask_ai', {
  primary: 'result',
  create(api) {
    const rt = api.runtime, o = api.out;
    const outKeys = Object.keys(api.raw('output') || {});
    const role = outKeys.includes('question') ? 'question' : outKeys.includes('digest') ? 'digest' : outKeys.includes('lines') ? 'weekly' : 'other';
    Object.assign(o, { state: 'idle', result: null, source: 'device', seq: 0 });
    let req = 0;
    const run = (scope = {}) => {
      if (api.raw('enabled') != null && !api.enabled()) { o.state = 'unavailable'; return; }
      const my = ++req;
      o.state = 'running'; o.for = scope.row?.id ?? J(rt).editingId ?? null;
      const ms = role === 'weekly' ? 1800 : 1100;
      api.after(ms, () => {
        if (my !== req) return;
        let result = null;
        if (role === 'question') { const e = getEntry(rt, J(rt).editingId); result = { question: aiQuestion(e?.body, new Date(rt.now()).getHours(), o.seq++) }; }
        else if (role === 'digest') { const e = getEntry(rt, o.for); const d = aiDigest(e); result = d ? { digest: d } : null; }
        else if (role === 'weekly') result = aiWeekly(rt, rt.now(), J(rt).feedback);
        o.result = result; o.state = result ? 'done' : 'refused';
        api.signal(result ? 'done' : 'refused', { for: o.for });
      });
    };
    return { actions: { run, cancel: () => { req++; o.state = 'idle'; }, clear: () => { req++; o.state = 'idle'; o.result = null; } } };
  },
});

// ---- 書き出し（personas/06 C9・S6-10）。期間・形式・写真と声を含めるかを選び、ファイルを作る（模擬: 中身は作らず、件数と大きさを見積もる） ----
// 設定（T09）の「記録を書き出す」は土台では export:all の効果（トースト）だけなので、ひび帳ではこの画面を開く。
claim('output.export', {
  primary: 'state',
  create(api) {
    const rt = api.runtime, o = api.out, id = api.id;
    const formats = api.raw('formats') || ['pdf', 'markdown', 'json_zip'];
    Object.assign(o, { state: 'idle', period: 'year', format: formats[0], files: api.raw('include_files') !== false, done_n: 0, total: 0, file: null });
    const base = rt.effect.bind(rt);
    rt.effect = (e) => (e?.type === 'export' && (e.arg === 'all' || e.arg == null) ? (reset(), rt.navigate(id)) : base(e));
    let t0 = 0;
    function reset() { Object.assign(o, { state: 'idle', done_n: 0, total: 0, file: null, saved: false }); }
    function run() {
      if (o.state === 'working') return;
      const p = exportPlan(rt, o);
      if (!p.rows.length) return;
      Object.assign(o, { state: 'working', done_n: 0, total: p.rows.length, plan: p, file: null });
      t0 = rt.t;
      api.signal('started', { n: p.rows.length });
    }
    return {
      update() {
        if (o.state !== 'working') return;
        const el = rt.t - t0, dur = 1600 + Math.min(1600, o.total * 40);
        o.done_n = Math.min(o.total, Math.floor((el / dur) * o.total));
        if (el >= dur + 300) { o.state = 'done'; o.file = { name: o.plan.name, bytes: o.plan.bytes }; api.signal('done', o.file); }
      },
      actions: {
        run, reset,
        cancel: () => { if (o.state === 'working') reset(); },
        set: (sc = {}) => { for (const k of ['period', 'format', 'files']) if (sc[k] != null) o[k] = sc[k]; if (o.state === 'done') reset(); },
        save: () => { if (o.state !== 'done') return; o.saved = true; rt.effect({ type: 'toast', text: 'ファイルに保存しました', icon: 'checkmark.circle' }); },
      },
      screens: () => ({ [id]: { type: 'stack', template: 'T01', title: '書き出し', body: [
        { type: 'ui._p06_export', node: id, formats },
        { type: 'ui.button', label: '書き出す', role: 'primary', icon: 'square.and.arrow.up', tap: `call:${id}.run`, when: `${id}.state == 'idle'` },
        { type: 'ui.button', label: 'ファイルに保存', role: 'primary', tap: `call:${id}.save`, when: `${id}.state == 'done' && !${id}.saved` },
      ] } }),
    };
  },
});

export { timeFields };

// ---- 画面の型: 「記録の数字」は数字のカード（kind: numbers）だが、運動の結果（T11）ではなく、大見出しの一覧（T01）で読む ----
defineLayoutRule((sd) => ((sd.body || []).some((b) => b.type === 'ui.card' && b.kind === 'numbers' && /^entries\b/.test(String(b.source || ''))) ? { template: 'T01' } : null), { app: 'journal' });
