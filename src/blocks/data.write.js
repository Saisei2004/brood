// データ: 出来事を表に書く。from の出来事の中身のうち、表にある列だけを入れる。
// 外部キー（fk）の列が中身に無ければ、その表の「今の行」（直前に書いた・選んだ行）を入れる。
// values（式も可）は中身の上に重ねる。run:<id>（ボタン）で、出来事なしに values だけの 1 行を書ける（「飲んだ」を 1 タップで記録）。
// op: update | upsert は、values の中の unique の列（無ければ id）で今の行を探して書き換える（式の row は今の行）。
//   update で行が無ければ何もしない。upsert なら足す。delete・soft_delete は見つけた行を消す。
import { registerBlock } from '../core/registry.js';

registerBlock('data.write', {
  create(api) {
    const write = (payload0) => {
      if (!api.enabled()) return;
      const op = api.raw('op') || 'insert';
      if (op === 'update' || op === 'upsert' || op === 'delete' || op === 'soft_delete') return change(payload0, op);
      const extra = api.raw('values') ? api.get('values') : null;
      const payload = extra && typeof extra === 'object' ? { ...(payload0 && typeof payload0 === 'object' ? payload0 : {}), ...extra } : payload0;
      const table = api.get('table');
      const db = api.db;
      if (!db?.has(table)) return;
      const schema = db.tables[table].schema;
      const row = {};
      for (const [c, s] of Object.entries(schema)) {
        if (payload && c in payload) row[c] = payload[c];
        else if (s.fk && !s.nullable && api.runtime.current[s.fk]?.id) row[c] = api.runtime.current[s.fk].id;
        else if (s.fk && api.runtime.current[s.fk]?.id) row[c] = api.runtime.current[s.fk].id;
      }
      const cur = { ...api.runtime.current };
      db.insert(table, row);
      // 子の行を書いても親の「今の行」は変えない
      for (const [k, v] of Object.entries(cur)) if (k !== table) api.runtime.current[k] = v;
      api.signal('done', row);
    };
    const change = (payload0, op) => {
      const table = api.get('table');
      const db = api.db;
      if (!db?.has(table)) return;
      const schema = db.tables[table].schema;
      const ev = payload0 && typeof payload0 === 'object' ? payload0 : {};
      const first = { ...ev, ...(api.raw('values') ? api.get('values', { row: {} }) || {} : {}) };
      const keyCol = Object.keys(schema).find((c) => schema[c].unique && first[c] != null) || (first.id != null ? 'id' : null);
      const cur = keyCol ? db.all(`SELECT * FROM "${table}" WHERE "${keyCol}" = ?`, [first[keyCol]], table)[0] : null;
      if (op === 'delete' || op === 'soft_delete') { if (cur) { db.remove(table, cur.id, { soft: op === 'soft_delete' }); api.signal('done', cur); } return; }
      const vals = { ...ev, ...(api.raw('values') ? api.get('values', { row: cur || {} }) || {} : {}) };
      const row = {};
      for (const c of Object.keys(schema)) if (c in vals && c !== 'id') row[c] = vals[c];
      if (cur) db.update(table, cur.id, row);
      else if (op === 'upsert') db.insert(table, row);
      else return;
      api.signal('done', { ...(cur || {}), ...row });
    };
    api.onFrom((payload) => write(payload));
    return { actions: { run: () => write(null) } };
  },
});
