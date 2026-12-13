// 画面部品: グラフ（§4.6）。source の行を x・y の列で描く。y が複数で単位が違う時は、
// 1 つの軸に混ぜず、列ごとに小さなグラフを縦に並べる（2 軸のグラフは作らない）。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { chart } from '../../ui/chart.js';
import { section } from '../../ui/kit.js';
import { runQuery } from './_shared.js';

registerBlock('ui.chart', {
  render(item, c) {
    const box = h('div', { class: 'ui-chart' });
    const draw = () => {
      const rows = runQuery(c, item.source) || [];
      const ys = Array.isArray(item.y) ? item.y : [item.y];
      const units = ys.map((y) => c.unit(y));
      const groups = units.every((u) => u === units[0]) && ys.length > 1 ? [ys] : ys.map((y) => [y]);
      box.replaceChildren(...groups.map((g, gi) => {
        let unit = c.unit(g[0]);
        // ms は秒に直して読む（0.6 秒）
        const k = unit === 'ms' ? 1 / 1000 : 1;
        if (unit === 'ms') unit = '秒';
        const conv = (v) => (v == null ? v : Math.round(v * k * 100) / 100);
        const data = rows.map((r) => (g.length > 1 ? { label: r[item.x], ys: g.map((y) => conv(r[y])) } : { label: r[item.x], y: conv(r[g[0]]) }));
        const vals = data.map((d) => d.y).filter((v) => v != null);
        const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        const avg = mean == null ? null : k !== 1 ? mean.toFixed(1) : Math.round(mean);
        // 角度は 0 から測る量ではないので線（点つき）。それ以外の量は棒
        const kind = item.kind || (unit === '°' ? 'line' : item.x === 'idx' ? 'bar' : 'line');
        const ch = chart({
          kind, data, unit, height: 150,
          series: g.length > 1 ? g.map((y) => ({ name: c.label(y) })) : null,
          title: g.length > 1 ? null : c.label(g[0]),
          summary: avg != null && g.length === 1 ? { value: `平均 ${avg}`, unit } : null,
          highlight: 'none', yMin: unit === '°' ? null : 0, format: k !== 1 ? 'num1' : 'int',
          emptyText: '2 回以上数えるとグラフが出ます',
        });
        return section(h('div', { class: 'chart-card' }, ch), { header: gi === 0 && item.title ? String(c.val(item.title)) : null, footer: item.x === 'idx' && gi === groups.length - 1 ? '横軸は何回目か' : null });
      }));
    };
    draw();
    c.onData(draw);
    return box;
  },
});
