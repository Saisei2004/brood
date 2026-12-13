// 画面部品: 機器のカード（§4.14.11）。スキーマどおり source（機器の表のクエリ）の行ごとに 1 枚のタイルを出す。
// 行の列: name・icon・on（か power）・state_text（状態の文。無ければ オン/オフ）。押すと tap（scope の row はその行）。
// controls: none なら押せない（見るだけ）。title があれば見出し。
// T06 の中ではタイルの格子の一部として T06 が描く（アプリごとの作り方は defineTileAdapter）。ここは T06 の外で使う時の形。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { deviceTile, section } from '../../ui/kit.js';
import { runQuery } from './_shared.js';

registerBlock('ui.device_card', {
  render(item, c) {
    const grid = h('div', { class: 'device-grid' });
    const draw = () => {
      const rows = runQuery(c, item.source) || [];
      const ro = c.val(item.controls) === 'none';
      grid.replaceChildren(...rows.map((row) => {
        const on = !!(row.on ?? row.power);
        return deviceTile({ name: String(row.name ?? ''), iconName: row.icon || row.spec?.icon || 'powerplug', state: String(row.state_text ?? (on ? 'オン' : 'オフ')), on, onTap: ro ? null : () => c.act(item, { row }) });
      }));
    };
    draw();
    c.onData((ch) => { if (!ch || String(item.source || '').startsWith(ch.table)) draw(); });
    return section(grid, { header: item.title ? String(c.val(item.title)) : null });
  },
});
