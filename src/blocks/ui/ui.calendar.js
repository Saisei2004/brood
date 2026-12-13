// 画面部品: 暦（§4.13）。source の行の date 列がある日に点を打つ。押すと ui.<id>.change（値は "年-月-日"）。
import { registerBlock } from '../../core/registry.js';
import { calendar, section } from '../../ui/kit.js';
import { runQuery } from './_shared.js';

registerBlock('ui.calendar', {
  render(item, c) {
    const rows = item.source ? runQuery(c, item.source) || [] : [];
    const col = item.date || 'created_at';
    const marks = new Set(rows.map((r) => { const d = new Date(r[col]); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }));
    return section(calendar({ month: new Date(c.rt.now()), today: c.rt.now(), marks, onPick: (k) => c.act(item, null, 'change', k) }));
  },
});
