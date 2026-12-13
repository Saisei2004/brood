// データ: 出来事を表に書く。from の出来事の中身のうち、表にある列だけを入れる。
// 外部キー（fk）の列が中身に無ければ、その表の「今の行」（直前に書いた・選んだ行）を入れる。
import { registerBlock } from '../core/registry.js';

registerBlock('data.write', {
  create(api) {
    api.onFrom((payload) => {
      if (!api.enabled()) return;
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
    });
    return {};
  },
});
