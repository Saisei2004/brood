// レシピ: 一覧＋詳細＋編集＋ゴミ箱。画面 <id>.list / <id>.detail / <id>.edit / <id>.trash を作る。
// 画面は普通の画面部品（ui.list・ui.form・ui.card）で組み立てるので、見た目は型（T01・T07）が決める。
import { registerBlock } from '../core/registry.js';

registerBlock('recipe.crud_list', {
  primary: 'selected',
  create(api) {
    const id = api.id, table = api.raw('table');
    const order = api.raw('order') || 'updated_at desc';
    const row = { title: api.raw('title') || '${name}' };
    if (api.raw('subtitle')) row.subtitle = api.raw('subtitle');
    if (api.raw('thumb')) row.thumb = api.raw('thumb');
    // 行の操作（毎日くり返す 1 タップ。「水やりした」「−1」「覚えた」）: {label, icon?, set: {列: 式}, done?: 式}
    if (api.raw('row_action')) row.action = api.raw('row_action');
    const children = api.raw('children');
    // fields（[{bind, label, kind, options, min, max, step, default, optional}]）があれば、編集の欄と詳細の並びはその順と名前で出す
    const fields = Array.isArray(api.raw('fields')) ? api.raw('fields') : null;
    const groupBy = api.raw('group_by');
    return {
      screens: () => ({
        [`${id}.list`]: {
          type: 'stack', template: 'T01', recipe: id,
          body: [{ type: 'ui.list', source: `${table} order by ${order}`, row, tap: `go:${id}.detail`, swipe: ['trash'], _children: children, _empty: 'list', ...(api.raw('empty') ? { empty: api.raw('empty') } : {}), ...(groupBy ? { group_by: groupBy } : {}) }],
          toolbar: [{ label: '追加', icon: 'plus', tap: `go:${id}.edit` }],
        },
        [`${id}.detail`]: {
          type: 'stack', template: 'T01', recipe: id, detail: true,
          body: [
            { type: 'ui._detail', table, title: row.title, ...(fields ? { fields } : {}) },
            ...(children ? [{ type: 'ui.list', title: '内容', source: `${children} where ${fkTo(api, children, table)} = \${row.id} order by pos`, _children: null, _childOf: table }] : []),
          ],
          toolbar: [{ label: '編集', tap: `go:${id}.edit` }],
        },
        [`${id}.edit`]: { type: 'sheet', template: 'T07', recipe: id, title: '${row ? "編集" : "追加"}', body: [fields ? { type: 'ui.form', bind: table, fields, submit: `write:${table}` } : { type: 'ui._edit', table }] },
        [`${id}.trash`]: { type: 'stack', template: 'T01', title: '最近削除した項目', body: [{ type: 'ui.list', source: `${table} where deleted_at is not null order by deleted_at desc`, row, _trash: true }] },
      }),
      actions: { run: () => api.exec(`go:${id}.list`) },
    };
  },
});
function fkTo(api, child, parent) {
  const cols = api.runtime.def.data?.tables?.[child] || {};
  for (const [c, s] of Object.entries(cols)) if (String(s).includes(`fk(${parent})`)) return c;
  return `${parent.replace(/s$/, '')}_id`;
}
