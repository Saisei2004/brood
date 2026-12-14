// 処理: 集計（数・合計・平均・最小・最大・連続日数・まとまりごと・上位）。表の変更と日付の変わり目で計算し直す。
//   source: 簡易クエリ（"drinks where created_at >= ${today}"）。from で行の列を受けてもよい
//   op: count | sum | avg | min | max | consecutive_days | group | top
//   field: 合計・平均などの列（式 ${…} でも可。scope に行の列）。group: まとまりの列（op: group）
//   period: day | week | month | year …「今日・今週・今月・今年」の行だけを数える（日付の列は ts/date の最初の列か created_at）
// 出口: value（数）・rows（group/top の行 [{key, value, count}]）・count（行の数）・latest（最新の行）
import { registerBlock } from '../core/registry.js';

const DAY = 86400000;
registerBlock('proc.aggregate', {
  primary: 'value',
  create(api) {
    const rt = api.runtime;
    let dirty = true, lastDay = null;
    const dateCol = (table) => {
      const cols = rt.def.data?.tables?.[table] || {};
      return Object.keys(cols).find((k) => /^(ts|date)/.test(String(cols[k]))) || 'created_at';
    };
    const toMs = (v) => (typeof v === 'number' ? v : Date.parse(String(v ?? '').length === 10 ? `${v}T00:00` : v) || 0);
    const periodStart = (p, now) => {
      const d = new Date(now); d.setHours(0, 0, 0, 0);
      if (p === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      else if (p === 'month') d.setDate(1);
      else if (p === 'year') { d.setMonth(0, 1); }
      return d.getTime();
    };
    const num = (r) => {
      const f = api.raw('field');
      if (f == null) return 1;
      const v = /\$\{/.test(f) ? api.get('field', { ...r, row: r }) : r[f];
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    function compute() {
      const src = api.raw('source');
      let rows = [];
      if (src) {
        try { rows = rt.db.select(String(src), rt.ctx({})) || []; }
        catch (e) { api.warn(e.message); rows = []; }
      } else {
        const v = api.input();
        rows = Array.isArray(v) ? v : [];
      }
      const table = src ? /^\s*([a-z][a-z0-9_]*)/.exec(String(src))?.[1] : null;
      const dc = table ? dateCol(table) : 'created_at';
      const p = api.raw('period');
      const now = rt.now();
      if (p && p !== 'set' && p !== 'session') { const from = periodStart(p, now); rows = rows.filter((r) => toMs(r[dc]) >= from); }
      const op = api.raw('op') || 'count';
      const vals = rows.map(num).filter((x) => x != null);
      let value = null, out = null;
      if (op === 'count') value = rows.length;
      else if (op === 'sum') value = vals.reduce((a, b) => a + b, 0);
      else if (op === 'avg') value = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      else if (op === 'min') value = vals.length ? Math.min(...vals) : null;
      else if (op === 'max') value = vals.length ? Math.max(...vals) : null;
      else if (op === 'consecutive_days') {
        const days = new Set(rows.map((r) => { const d = new Date(toMs(r[dc])); d.setHours(0, 0, 0, 0); return d.getTime(); }));
        let d = periodStart('day', now); let n = 0;
        if (!days.has(d)) d -= DAY;   // 今日まだでも、昨日まで続いていれば数える
        while (days.has(d)) { n++; d -= DAY; }
        value = n;
      } else if (op === 'group' || op === 'top') {
        const g = api.raw('group');
        const m = new Map();
        for (const r of rows) {
          const k = g ? (/\$\{/.test(g) ? api.get('group', { ...r, row: r }) : r[g]) : (r.name ?? r.title ?? '');
          const x = m.get(k) || { key: k, value: 0, count: 0 };
          const n = num(r); x.value += n ?? 0; x.count += 1; m.set(k, x);
        }
        out = [...m.values()];
        if (op === 'top') out.sort((a, b) => b.value - a.value);
        out = out.slice(0, Number(api.raw('limit') ?? 10));
        value = out.length;
      }
      if (typeof value === 'number' && !Number.isInteger(value)) value = Math.round(value * 10) / 10;
      api.set('value', value);
      api.set('rows', out ?? rows);
      api.set('count', rows.length);
      api.set('latest', rows.reduce((a, r) => (!a || toMs(r[dc]) > toMs(a[dc]) ? r : a), null));
    }
    rt.on('data', () => { dirty = true; });
    rt.on('settings', () => { dirty = true; });
    // 開いた時に一度計算しておく（画面が先に描かれても値が空にならない）
    try { compute(); } catch { /* 表がまだ無い時は最初の update で計算する */ }
    return {
      update() {
        const day = Math.floor((rt.now() - new Date().getTimezoneOffset() * -60000) / DAY);
        if (day !== lastDay) { lastDay = day; dirty = true; }
        if (api.raw('from') != null) dirty = true;
        if (dirty) { dirty = false; compute(); }
      },
      actions: { run: () => compute() },
    };
  },
});
