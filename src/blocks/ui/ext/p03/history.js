// 画面部品（p03 の内部）: 履歴（T01）と週・月の振り返り。
// 週: 要約の 1 文 → この 7 日の距離の棒（整数の目盛り、今日だけアクセント）と合計、記録の件数・時間・平均ペース。
// 月: 日ごとの距離の濃さの暦（凡例「濃いほど長い距離」）と月の合計。
// 自己ベスト（ランの 1km・5km・10km の最速と日付。押すとその記録の詳細）。
// 下に記録の一覧（先頭に経路の縮小地図）。種目が 2 つ以上あれば、一覧の上のチップで絞る。押すと詳細。
import { registerBlock } from '../../../../core/registry.js';
import { h, svg, jpDate, relDay } from '../../../../ui/dom.js';
import { segment, list, section, emptyState, calendar, chips } from '../../../../ui/kit.js';
import { routeSVG } from './_map.js';
import { paceText, clock, SPORT } from '../../../ext/p03/_util.js';

const DAY = 86400000;
/** 週の距離の棒（ヘルスケアの週のグラフの作法）: 目盛りは整数 0・5・10…（3〜4 本）＋右に km、
 *  今日以外は灰色（--label-tertiary 40%）、今日だけアクセント。値 0 の日は短い印だけ */
function weekBars(data, { width = 346, height = 160 } = {}) {
  const padR = 34, padT = 8, padB = 22, iw = width - padR, ih = height - padT - padB;
  const max = Math.max(1, ...data.map((d) => d.y));
  const step = max <= 10 ? 5 : max <= 30 ? 10 : 20;
  const top = Math.max(step * 2, Math.ceil(max / step) * step);
  const Y = (v) => padT + ih - (v / top) * ih;
  const s = svg('svg', { class: 'p03-wk', viewBox: `0 0 ${width} ${height}`, height, role: 'img', 'aria-label': `この7日の距離。${data.map((d) => `${d.label}${d.y}km`).join('、')}` });
  for (let v = 0; v <= top; v += step) {
    s.append(svg('line', { class: 'g', x1: 0, x2: iw, y1: Y(v), y2: Y(v) }));
    s.append(svg('text', { class: 'tick', x: iw + 6, y: Y(v) + 4 }, document.createTextNode(v === top ? `${v} km` : String(v))));
  }
  const bw = (iw / data.length) / 1.6;
  data.forEach((d, i) => {
    const x = (iw / data.length) * (i + 0.5) - bw / 2;
    const today = i === data.length - 1;
    const hgt = d.y > 0 ? Math.max(3, Y(0) - Y(d.y)) : 0;
    if (hgt) { const r = Math.min(4, bw / 2, hgt); const y = Y(0) - hgt; s.append(svg('path', { class: today ? 'b today' : 'b', d: `M${x},${Y(0)}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${Y(0)}Z` })); }
    s.append(svg('text', { class: `tick ${today ? 'now' : ''}`, x: x + bw / 2, y: height - 4, 'text-anchor': 'middle' }, document.createTextNode(d.label)));
  });
  return s;
}

const sod = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

registerBlock('ui._p03_history', {
  render(item, c) {
    const rt = c.rt, table = item.table || 'activities', theme = c.view.theme === 'dark' ? 'dark' : 'light';
    let period = rt.ui.p03_period || 'week';
    let only = rt.ui.p03_only || null;   // 一覧の絞り込み（run|walk|ride。null はすべて）
    const box = h('div', { class: 'p03-history' });
    const seg = segment(['週', '月'], { value: period === 'month' ? '月' : '週', a11y: '振り返りの期間', onChange: (_, i) => { period = i ? 'month' : 'week'; rt.ui.p03_period = period; draw(); } });
    const top = h('div', { class: 'p03-seg' }, seg);
    const body = h('div');
    box.append(top, body);

    const stat = (label, v, unit) => h('div', { class: 'metric m', role: 'group', 'aria-label': `${label}、${v}${unit}` }, h('div', { class: 'm-label' }, label), h('div', { class: 'm-value' }, h('span', {}, v), unit ? h('span', { class: 'm-unit' }, unit) : null));
    const totals = (rows) => {
      const d = rows.reduce((a, r) => a + (r.distance_m || 0), 0), s = rows.reduce((a, r) => a + (r.moving_s || 0), 0);
      const runs = rows.filter((r) => r.sport === 'run'), rd = runs.reduce((a, r) => a + r.distance_m, 0), rs = runs.reduce((a, r) => a + r.moving_s, 0);
      return { km: d / 1000, n: rows.length, time: s, pace: rd > 0 ? rs / (rd / 1000) : null };
    };

    function draw() {
      const rows = rt.db.all(`SELECT * FROM "${table}" ORDER BY started_at DESC`, [], table);
      if (!rows.length) {
        body.replaceChildren(emptyState({ iconName: 'figure.run', title: 'まだ記録がありません', body: '「記録」から開始すると、ここに距離と経路が並びます', action: { label: '記録を始める', onTap: () => c.exec(`go:${item.rec}_start`) } }));
        top.style.display = 'none';
        return;
      }
      top.style.display = '';
      const now = rt.now(), today = sod(now);
      let head;
      if (period === 'week') {
        const data = [];
        for (let i = 6; i >= 0; i--) {
          const from = today - i * DAY, d = new Date(from);
          const km = rows.filter((r) => r.started_at >= from && r.started_at < from + DAY).reduce((a, r) => a + r.distance_m / 1000, 0);
          data.push({ label: i === 0 ? '今日' : '日月火水木金土'[d.getDay()], y: Math.round(km * 10) / 10 });
        }
        const wk = rows.filter((r) => r.started_at >= today - 6 * DAY);
        const prev = rows.filter((r) => r.started_at >= today - 13 * DAY && r.started_at < today - 6 * DAY);
        const t = totals(wk), p = totals(prev);
        const diff = t.km - p.km;
        // 要約の 1 文をグラフの上に（§5.15）
        const verb = rows.some((r) => r.sport === 'run') ? '走りました' : '動きました';
        const lead = prev.length ? `前の7日より${Math.abs(diff).toFixed(1)}km${diff >= 0 ? '多く' : '少なく'}${verb}` : `この7日で${t.km.toFixed(1)}km${verb}`;
        head = h('div', { class: 'chart-card p03-week' },
          h('div', { class: 'p03-week-lead' }, lead),
          h('div', { class: 'p03-week-sum' }, h('span', { class: 'l' }, 'この7日の距離'), h('span', { class: 'v' }, t.km.toFixed(1), h('small', {}, 'km'))),
          weekBars(data),
          h('div', { class: 'p03-stats' }, stat('記録', String(t.n), '件'), stat('時間', clock(t.time), ''), stat('ランの平均', paceText(t.pace), '/km')));
      } else {
        const m0 = new Date(now); m0.setDate(1); m0.setHours(0, 0, 0, 0);
        const mrows = rows.filter((r) => r.started_at >= m0.getTime());
        const per = new Map();
        for (const r of mrows) { const d = new Date(r.started_at), k = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; per.set(k, (per.get(k) || 0) + r.distance_m / 1000); }
        const cal = calendar({ month: new Date(now), today: now, marks: new Set(per.keys()), onPick: () => {} });
        const max = Math.max(1, ...per.values());
        cal.querySelectorAll('.d.has').forEach((el) => {
          const k = [...per.keys()].find((key) => el.getAttribute('aria-label').startsWith(`${Number(key.split('-')[1])}月${Number(key.split('-')[2])}日`));
          const km = per.get(k) || 0;
          el.style.setProperty('--heat', String(0.25 + 0.75 * (km / max)));
          el.classList.add('p03-heat');
          el.setAttribute('aria-label', `${el.getAttribute('aria-label').split('、')[0]}、${km.toFixed(1)}km`);
        });
        const t = totals(mrows);
        const legend = h('div', { class: 'p03-legend' }, h('i', { style: { '--heat': '0.3' } }), h('i', { style: { '--heat': '0.6' } }), h('i', { style: { '--heat': '1' } }), h('span', {}, '濃いほど長い距離'));
        head = h('div', { class: 'chart-card p03-month' }, cal, legend,
          h('div', { class: 'p03-stats' }, stat(`${m0.getMonth() + 1}月の距離`, t.km.toFixed(1), 'km'), stat('記録', String(t.n), '件'), stat('時間', clock(t.time), '')));
      }
      // 自己ベスト（ランだけ。距離ごとに一番速い記録）
      const KEYN = [['1k', '1km'], ['5k', '5km'], ['10k', '10km']];
      const bestRows = KEYN.map(([k, name]) => {
        let top = null;
        for (const r of rows) { const v = r.sport === 'run' ? r.best?.[k] : null; if (v != null && (!top || v < top.v)) top = { v, r }; }
        if (!top) return null;
        const per = Number(k.replace('k', ''));
        return {
          title: name, subtitle: `${jpDate(top.r.started_at)}・${paceText(top.v / per)}/km`, value: clock(top.v),
          a11y: `${name}の自己ベスト、${clock(top.v)}、${jpDate(top.r.started_at)}`,
          onTap: () => c.exec(`go:${item.rec}_detail`, { row: top.r }),
        };
      }).filter(Boolean);
      const bests = bestRows.length ? list(bestRows, { header: '自己ベスト（ラン）' }) : null;
      // 種目の絞り込み（記録に 2 種目以上ある時だけ）
      const kinds = ['run', 'walk', 'ride'].filter((k) => rows.some((r) => r.sport === k));
      if (only && !kinds.includes(only)) only = null;
      const NAME = { run: 'ラン', walk: 'ウォーク', ride: '自転車' };
      const filt = kinds.length > 1 ? h('div', { class: 'p03-filter' }, chips(['すべて', ...kinds.map((k) => NAME[k])], {
        selected: [only ? NAME[only] : 'すべて'],
        onChange: ([v]) => { only = kinds.find((k) => NAME[k] === v) || null; rt.ui.p03_only = only; draw(); },
      })) : null;
      const shown = only ? rows.filter((r) => r.sport === only) : rows;
      const items = shown.slice(0, 30).map((r) => {
        const th = h('span', { class: 'p03-thumb', 'aria-hidden': 'true' });
        th.innerHTML = routeSVG(r.route, { width: 64, height: 64, theme, pad: 6, labels: false, key: `th:${r.id}` });
        const km = (r.distance_m || 0) / 1000;
        return {
          lead: { thumb: th }, media: true,
          title: r.title,
          subtitle: `${relDay(r.started_at, now) === jpDate(r.started_at, false) ? jpDate(r.started_at) : relDay(r.started_at, now)}・${clock(r.moving_s)}${r.sport !== 'ride' && km > 0.05 ? `・${paceText(r.moving_s / km)}/km` : ''}`,
          value: `${km.toFixed(2)}km`,
          a11y: `${r.title}、${km.toFixed(2)}km、${SPORT[r.sport] || ''}`,
          onTap: () => c.exec(`go:${item.rec}_detail`, { row: r }),
        };
      });
      const listHead = only ? `${NAME[only]}の記録` : 'すべての記録';
      const recs = list(items, { header: `${listHead}（${shown.length}件）`, media: true });
      if (filt) recs.insertBefore(filt, recs.querySelector('.inset'));   // 見出しと一覧の間に絞り込み
      body.replaceChildren(section(head), ...(bests ? [bests] : []), recs);
    }
    draw();
    c.onData(draw);
    return box;
  },
});
