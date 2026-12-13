// 画面部品（p03 の内部）: 記録前（T02 の簡易版）のシートの中身。GPS の状態（準備中 → 良好）と種目の segment。
// 地図（現在地と精度の円）・浮いた主ボタン「開始」は T02 の型が置く（recipe.session_recorder の <id>_start 画面）。
import { registerBlock } from '../../../../core/registry.js';
import { h } from '../../../../ui/dom.js';
import { segment } from '../../../../ui/kit.js';

const SPORTS = [['run', 'ラン'], ['walk', 'ウォーク'], ['ride', '自転車']];

registerBlock('ui._p03_start', {
  render(item, c) {
    const rt = c.rt, rec = () => rt.nodes.get(item.rec)?.out || {};
    const pill = h('div', { class: 'pill p03-gps', role: 'status' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 'txt' }, ''));
    const hint = h('p', { class: 'p03-hint' }, '');
    const cur = SPORTS.find(([k]) => k === rt.settings.sport) || SPORTS[0];
    const seg = segment(SPORTS.map(([, l]) => l), { value: cur[1], a11y: '種目', onChange: (_, i) => c.exec(`set:sport = '${SPORTS[i][0]}'`) });
    const box = h('div', { class: 'p03-start' }, h('div', { class: 'p03-start-top' }, pill), seg, hint);
    let last = '';
    const paint = () => {
      const g = rec().gps || {};
      const st = g.ready ? 'good' : g.quality === 'good' || g.quality === 'fair' ? 'fair' : 'wait';
      if (st === last) return;
      last = st;
      pill.className = `pill p03-gps ${st}`;
      pill.querySelector('.txt').textContent = st === 'good' ? 'GPS良好' : st === 'fair' ? 'GPSを合わせています' : 'GPS準備中';
      hint.textContent = st === 'good' ? '' : '空の見える所で少し待つと、走り始めの道も正確に残ります';
      hint.style.display = st === 'good' ? 'none' : '';
    };
    paint();
    c.live(paint);
    return box;
  },
});
