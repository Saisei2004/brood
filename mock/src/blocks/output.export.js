// 出力: 書き出し（共有の実装）。source（問い合わせ）の行を CSV か JSON にして、共有シート・保存・PC へ送る。
//   動作 run（ボタンの do: "run:<id>"）で書き出す。then: share（共有シート）| save（ファイルに保存）| pc（PC の常駐へ送る）
//   模擬: 中身を作り、上の知らせ（トースト）で「CSV を PC に送りました（12 行）」と見せる。effects に export を残す。
//   出口: file（{name, format, rows, bytes}）・done（出来事）
import { registerBlock } from '../core/registry.js';

const esc = (v) => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const WHERE = { share: '共有しました', save: '保存しました', pc: 'PC に送りました', none: '作りました' };

registerBlock('output.export', {
  create(api) {
    const run = () => {
      const src = api.raw('source');
      let rows = [];
      try { rows = src ? api.db.select(src, api.runtime.ctx({})) || [] : (api.input() || []); } catch (e) { api.warn(String(e.message)); rows = []; }
      if (!Array.isArray(rows)) rows = [];
      const fmt = (api.get('formats') || ['csv'])[0] || 'csv';
      const cols = rows.length ? Object.keys(rows[0]).filter((c) => c !== 'deleted_at') : [];
      const body = fmt === 'json' ? JSON.stringify(rows) : [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
      const name = `${api.runtime.def.meta?.id || 'export'}-${new Date(api.wall()).toISOString().slice(0, 10)}.${fmt === 'json' ? 'json' : 'csv'}`;
      const then = api.get('then') || 'share';
      const file = { name, format: fmt, rows: rows.length, bytes: body.length };
      api.set('file', file);
      api.effect({ type: 'export', ...file, then });
      api.runtime.toast({ text: `${fmt.toUpperCase()} を${WHERE[then] || WHERE.share}（${rows.length} 行）`, icon: then === 'pc' ? 'desktopcomputer' : 'square.and.arrow.up' });
      api.signal('done', file);
    };
    return { actions: { run, export: run } };
  },
});
