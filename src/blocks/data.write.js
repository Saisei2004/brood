// データ: 出来事を表に書く。from の出来事の中身のうち、表にある列だけを入れる。
// 外部キー（fk）の列が中身に無ければ、その表の「今の行」（直前に書いた・選んだ行）を入れる。
// values（式も可）は中身の上に重ねる。run:<id>（ボタン）で、出来事なしに values だけの 1 行を書ける（「飲んだ」を 1 タップで記録）。
import { registerBlock } from '../core/registry.js';

registerBlock('data.write', {
  create(api) {
    const write = (payload0) => {
      if (!api.enabled()) return;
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
    api.onFrom((payload) => write(payload));
    return { actions: { run: () => write(null) } };
  },
});
