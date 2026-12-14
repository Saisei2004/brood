// 画面部品（土台の内部）: 行の編集（crud_list の .edit シート）。文字と数の列を欄にする。
import { registerBlock, getBlock } from '../../core/registry.js';
import { tableCols } from './_shared.js';

const SKIP = /^(id|created_at|updated_at|deleted_at|spec|slug)$/;
registerBlock('ui._edit', {
  render(item, c) {
    const cols = tableCols(c.rt, item.table);
    const fields = Object.entries(cols).filter(([k, s]) => !SKIP.test(k) && !/fk\(|json|enum|^ts/.test(String(s))).map(([k]) => ({ bind: k }));
    return getBlock('ui.form').render({ bind: item.table, fields, submit: `write:${item.table}` }, c);
  },
});
