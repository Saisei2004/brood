// 画面部品（p03 の内部）: まとめ（T11）と記録の詳細。主役は経路の地図。下に値の格子、
// 自己ベスト（1 つだけ）、1km ごとのペースの棒（最速を濃く）。題名は自動（「日曜日の朝のラン」）で、押すと直せる。
import { registerBlock } from '../../../../core/registry.js';
import { h, icon, pressable, jpDate, hm } from '../../../../ui/dom.js';
import { section } from '../../../../ui/kit.js';
import { routeSVG } from './_map.js';
import { paceText, clock, SPORT } from '../../../ext/p03/_util.js';

const KEY_NAME = { '1k': '1km', '5k': '5km', '10k': '10km' };

export function splitBars(splits, distance_m, lapM = 1000) {
  let rows = (splits || []).map((sec, i) => {
    const full = (i + 1) * lapM <= distance_m + 1;
    const km = full ? lapM / 1000 : Math.max(0.01, (distance_m - i * lapM) / 1000);
    return { n: full ? String(((i + 1) * lapM) / 1000) : `${(distance_m / 1000).toFixed(2)}`, pace: sec / km, part: !full };
  });
  // 100m に満たない端数の区間はペースが揺れるだけなので出さない
  while (rows.length && rows[rows.length - 1].part && (distance_m - (rows.length - 1) * lapM) < 100) rows.pop();
  // 1km の区間が 1 つも無い（1km 未満の記録）時は区間の段ごと出さない
  if (!rows.some((r) => !r.part)) return null;
  const full = rows.filter((r) => !r.part);
  const fastest = Math.min(...(full.length ? full : rows).map((r) => r.pace));
  const slow = Math.max(...rows.map((r) => r.pace));
  const box = h('div', { class: 'p03-splits', role: 'table', 'aria-label': '1kmごとのペース' });
  box.append(h('div', { class: 'p03-split head', role: 'row' }, h('span', { role: 'columnheader' }, 'km'), h('span', { role: 'columnheader' }, 'ペース'), h('span', { 'aria-hidden': 'true' })));
  for (const r of rows) {
    // 速いほど長い棒（遅い区間の 70% を 0 とする）
    const w = Math.max(0.12, Math.min(1, (slow * 1.08 - r.pace) / (slow * 1.08 - fastest * 0.96)));
    const best = r.pace === fastest && !r.part;
    box.append(h('div', { class: `p03-split ${best ? 'best' : ''}`, role: 'row', 'aria-label': `${r.n}km、${paceText(r.pace)}${best ? '、最速' : ''}` },
      h('span', { class: 'k' }, r.n), h('span', { class: 'p' }, paceText(r.pace)), h('span', { class: 'bar' }, h('i', { style: { width: `${Math.round(w * 100)}%` } }))));
  }
  return box;
}

registerBlock('ui._p03_summary', {
  render(item, c) {
    const rt = c.rt, theme = c.view.theme === 'dark' ? 'dark' : 'light';
    const row0 = c.scope.row || rt.nodes.get(item.rec)?.out.last_row;
    if (!row0) return h('div', { class: 'empty' }, h('div', { class: 'e-title' }, '記録がありません'));
    const table = rt.nodes.get(item.rec)?.cfg.table || 'activities';
    const row = (row0.id && rt.db.get(table, row0.id)) || row0;
    const sport = row.sport || 'run';

    // 題名（押すと直せる）
    const titleText = h('span', {}, row.title);
    const title = h('button', { class: 'p03-title', 'aria-label': `題名 ${row.title}。押すと直せます` }, titleText, icon('pencil'));
    pressable(title, () => {
      // 枠なしの入力欄（--fill-quiet の地）＋右端の消去。キーボードの「完了」（Enter）で決まる
      const input = h('input', { class: 'p03-title-input', value: row.title, 'aria-label': '題名', enterkeyhint: 'done' });
      const clearBtn = h('button', { class: 'p03-title-clear', 'aria-label': '題名を消す' }, icon('xmark.circle'));
      const field = h('div', { class: 'p03-title-field' }, input, clearBtn);
      clearBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); input.value = ''; input.focus(); });
      let closed = false;
      const done = () => {
        if (closed) return; closed = true;
        const v = input.value.trim(); if (v && v !== row.title && row.id) { rt.db.update(table, row.id, { title: v }); row.title = v; }
        titleText.textContent = row.title; field.replaceWith(title);
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } });
      input.addEventListener('blur', done);
      // 欄の外を押しても決まる
      const outside = (e) => { if (!field.contains(e.target)) { document.removeEventListener('pointerdown', outside, true); done(); } };
      document.addEventListener('pointerdown', outside, true);
      title.replaceWith(field); input.focus(); input.select();
    });
    const when = h('div', { class: 'p03-when' }, `${jpDate(row.started_at)} ${hm(row.started_at)}・${SPORT[sport]}`);

    // 経路の地図（主役）
    const map = h('div', { class: 'p03-route', role: 'img', 'aria-label': `経路の地図。${((row.distance_m || 0) / 1000).toFixed(2)}km` });
    map.innerHTML = routeSVG(row.route, { width: 370, height: 250, theme, pad: 24, ends: true, maxZoom: 1.2, key: `sum:${row.id || row.started_at}` });

    // 自己ベスト（1 つ）
    const best = row.best || {};
    let pb = null;
    if (best.pb && best[best.pb] != null) {
      const diff = best.pb_prev != null ? best.pb_prev - best[best.pb] : null;
      pb = h('div', { class: 'p03-pb', role: 'status' }, h('span', { class: 'ic' }, icon('star')),
        h('span', { class: 'tx' }, h('span', { class: 't' }, `${KEY_NAME[best.pb]}の自己ベスト`), h('span', { class: 's' }, diff ? `これまでより${diff}秒速い` : 'はじめての記録')),
        h('span', { class: 'v' }, clock(best[best.pb])));
    } else if (best['1k'] != null) {
      pb = h('div', { class: 'p03-pb plain' }, h('span', { class: 'ic' }, icon('timer')), h('span', { class: 'tx' }, h('span', { class: 't' }, 'この記録の1kmの最速')), h('span', { class: 'v' }, clock(best['1k'])));
    }

    // 値の格子
    const km = (row.distance_m || 0) / 1000;
    const cell = (label, v, unit) => h('div', { class: 'metric m', role: 'group', 'aria-label': `${label}、${v}${unit}` }, h('div', { class: 'm-label' }, label), h('div', { class: 'm-value' }, h('span', {}, v), unit ? h('span', { class: 'm-unit' }, unit) : null));
    const grid = h('div', { class: 'metric-grid p03-grid' },
      cell('距離', km.toFixed(2), 'km'),
      cell('時間', clock(row.moving_s || 0), ''),
      sport === 'ride' ? cell('平均の速さ', row.moving_s ? (km / (row.moving_s / 3600)).toFixed(1) : '—', 'km/h') : cell('平均ペース', paceText(km > 0.05 ? row.moving_s / km : null), '/km'),
      cell('獲得標高', String(Math.round(row.ascent_m || 0)), 'm'),
      cell('消費', row.kcal != null ? String(row.kcal) : '—', 'kcal'),
      cell('平均心拍', row.avg_hr != null ? String(row.avg_hr) : '—', row.avg_hr != null ? 'bpm' : ''));

    const bars = splitBars(row.splits, row.distance_m || 0, Number(rt.settings.autolap_m || 1000));
    const stop = row.elapsed_s && row.moving_s ? row.elapsed_s - row.moving_s : 0;
    return h('div', { class: `p03-summary ${item.detail ? 'detail' : ''}` },
      h('div', { class: 'p03-head' }, title, when),
      map, pb,
      grid,
      bars ? section(h('div', { class: 'p03-card' }, bars), { header: '1kmごとのペース', footer: stop > 5 ? `止まっていた${clock(stop)}は時間に含めていません` : null }) : null);
  },
});
