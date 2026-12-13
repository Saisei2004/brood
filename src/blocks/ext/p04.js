// ペルソナ p04（姿勢トレ pose_fitness）専用の処理系の部品の入口。この担当だけが編集する。
// 土台の部品を pose_fitness の時だけ包む（registerBlock の { app }）。Node の試験でも動く（DOM を使わない）。
//   - proc.cue_scheduler: 指摘を「聞いてすぐ直せる言葉」に言い換える（§13.3）。状態の言葉は detail に残す
//   - recipe.set_progress: 出口 sets_left（このメニューの残りのセット数）を足す（結果の「メニューを終える（残りNセット）」）
//   - recipe.history: 履歴を「その日のメニュー 1 行」にまとめた画面にする（押すとセットの内訳）
import { registerBlock, getBlock } from '../../core/registry.js';

const APP = 'pose_fitness';

// 状態を言う指摘 → 体を直す言葉（主）。元の文（状態）は detail に回す。もともと直し方の文（「もう少し深く」など）はそのまま
const REPHRASE = {
  '膝が前に出ています': 'お尻を後ろに引いてください',
};

registerBlock('proc.cue_scheduler', {
  primary: 'current',
  create(api) {
    const last = new Map();
    let clearAt = 0;
    api.set('current', null); api.set('detail', null);
    api.onFrom((p) => {
      if (!p || !p.message) return;
      const t = api.now();
      if (t - (last.get(p.rule) ?? -1e9) < 10000) return;
      last.set(p.rule, t);
      const say = REPHRASE[p.message] || p.message;
      api.set('current', say); api.set('detail', say !== p.message ? p.message : null); api.set('rule', p.rule);
      clearAt = t + 3000;
      api.signal('say', { text: say, rule: p.rule });
    });
    return { update(t) { if (clearAt && t >= clearAt) { clearAt = 0; api.set('current', null); api.set('detail', null); } } };
  },
}, { app: APP });

registerBlock('recipe.set_progress', {
  create(api) {
    const inner = getBlock('recipe.set_progress').create(api);
    let lastKey = '';
    const left = () => {
      const o = api.out || {};
      const st = o.state;
      if (!st || st === 'idle' || st === 'done') return 0;
      const s = o.session, item = o.item;
      if (!item) return 0;
      const here = Math.max(0, (item.sets ?? 1) - (o.set_no ?? 1));
      if (!s?.menu_id) return here;
      const items = api.db.all('SELECT sets FROM menu_items WHERE menu_id = ? ORDER BY pos', [s.menu_id]);
      const idx = (o.item_no ?? 1) - 1;
      return here + items.slice(idx + 1).reduce((a, r) => a + (r.sets ?? 1), 0);
    };
    return {
      ...inner,
      update(t, dt) {
        inner.update?.(t, dt);
        const o = api.out || {};
        const key = `${o.state}|${o.set_no}|${o.item_no}|${o.session?.id}`;
        if (key !== lastKey) { lastKey = key; api.set('sets_left', left()); }
      },
    };
  },
}, { app: APP });

registerBlock('recipe.history', {
  create(api) {
    const id = api.id;
    return {
      screens: () => ({
        [id]: { type: 'stack', template: 'T01', recipe: id, body: [{ type: 'ui._p04_history', table: api.raw('table') }] },
        [`${id}_session`]: { type: 'stack', template: 'T01', recipe: id, detail: true, title: '', body: [{ type: 'ui._p04_session' }] },
      }),
    };
  },
}, { app: APP });
