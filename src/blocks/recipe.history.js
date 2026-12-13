// レシピ: 振り返り画面（期間の切り替え・日ごとのグラフ・一覧）。画面 <id> を作る。§5.15 の型。
import { registerBlock } from '../core/registry.js';

registerBlock('recipe.history', {
  create(api) {
    const id = api.id, table = api.raw('table'), date = api.raw('date'), value = api.raw('value');
    const chart = api.raw('chart') || 'bar', period = api.raw('period') || 'week';
    return {
      screens: () => ({
        [id]: {
          type: 'stack', template: 'T12', recipe: id,
          body: [
            { type: 'ui._history', table, date, value, chart, period, tap: api.raw('tap') },
          ],
        },
      }),
    };
  },
});
