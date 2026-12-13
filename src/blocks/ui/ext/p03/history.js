// 画面部品（p03 の内部）: 履歴（T01）と週・月の振り返り。
// 週: この 7 日の距離の棒（今日を濃く）と合計、回数・時間・平均ペース。月: 日ごとの距離の濃さの暦と月の合計。
// 下に記録の一覧（先頭に経路の縮小地図）。押すと詳細。
import { registerBlock } from '../../../../core/registry.js';
import { h, jpDate, relDay } from '../../../../ui/dom.js';
import { segment, list, section, emptyState, calendar } from '../../../../ui/kit.js';
import { chart } from '../../../../ui/chart.js';
import { routeSVG } from './_map.js';
import { paceText, clock, SPORT } from '../../../ext/p03/_util.js';

const DAY = 86400000;
const sod = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

registerBlock('ui._p03_history', {
  render(item, c) {
    const rt = c.rt, table = item.table || 'activities', theme = c.view.theme === 'dark' ? 'dark' : 'light';
    let period = rt.ui.p03_period || 'week';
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
        head = h('div', { class: 'chart-card p03-week' },
          chart({ kind: 'bar', data, unit: 'km', height: 170, format: 'num1', title: 'この7日の距離', summary: { value: t.km.toFixed(1), unit: 'km' }, a11y: `この7日の距離、合計${t.km.toFixed(1)}km` }),
          h('div', { class: 'p03-week-note' }, prev.length ? `前の7日より${Math.abs(diff).toFixed(1)}km${diff >= 0 ? '多い' : '少ない'}` : ''),
          h('div', { class: 'p03-stats' }, stat('回数', String(t.n), '回'), stat('時間', clock(t.time), ''), stat('ランの平均', paceText(t.pace), '/km')));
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
        head = h('div', { class: 'chart-card p03-month' }, cal,
          h('div', { class: 'p03-stats' }, stat(`${m0.getMonth() + 1}月の距離`, t.km.toFixed(1), 'km'), stat('回数', String(t.n), '回'), stat('時間', clock(t.time), '')));
      }
      const items = rows.slice(0, 30).map((r) => {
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
      body.replaceChildren(section(head), list(items, { header: 'すべての記録', media: true }));
    }
    draw();
    c.onData(draw);
    return box;
  },
});
