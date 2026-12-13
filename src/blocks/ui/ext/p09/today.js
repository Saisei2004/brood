// 食事記録の画面部品（今日・振り返り・体重）: 合計と目標の大きな数字、三大栄養素の棒、目標線つきの棒、栄養の積み上げ、体重の線。
// 見本の履歴を含む時は「見本」の札を付ける（AI-14）。
import { claim } from '../../../ext/p09/claim.js';
import { h, fmtNumber } from '../../../../ui/dom.js';
import { chart } from '../../../../ui/chart.js';
import { segment, progressRing } from '../../../../ui/kit.js';
import { defineTileAdapter } from '../../../../app/tpl/T06.js';
import { isMine } from '../../../ext/p09/claim.js';

export const sampleTag = (txt = '見本') => h('span', { class: 'p09-tag' }, txt);
const comma = (n) => (n == null ? '—' : Math.round(n).toLocaleString('ja-JP'));

// 大きな数字: 今日の摂取（目標と残り・進みの棒）／体重の 7 日平均（前の週との差・目標）
claim('ui.metric', {
  render(item, c) {
    const el = h('section', { class: 'p09-hero', role: 'group' });
    const isWeight = item.id === 'kg';
    let key = '';
    const apply = () => {
      const node = c.rt.nodes.get(isWeight ? 'wt' : 'day')?.out || {};
      const k = JSON.stringify(isWeight ? [node.avg7, node.delta, node.target, node.latest] : [node.kcal, node.goal, node.count]);
      if (k === key) return; key = k;
      el.replaceChildren(...(isWeight ? weightHero(node) : kcalHero(node)));
      el.setAttribute('aria-label', isWeight ? `7日平均 ${node.avg7} キログラム` : `摂取 ${node.kcal} キロカロリー、目標 ${node.goal?.kcal}`);
    };
    apply(); c.live(apply);
    return el;
  },
});
function kcalHero(d) {
  const goal = d.goal?.kcal || 1980, v = d.kcal || 0, left = goal - v;
  const p = Math.min(1, v / goal), over = v > goal;
  return [
    h('div', { class: 'h-row' },
      h('div', { class: 'h-num' }, h('span', { class: 'v' }, comma(v)), h('span', { class: 'u' }, `/ ${comma(goal)} kcal`)),
      h('div', { class: `h-left ${over ? 'over' : ''}` }, h('span', { class: 'k' }, over ? '超過' : '残り'), h('span', { class: 'n' }, comma(Math.abs(left))), h('span', { class: 'k' }, 'kcal'))),
    h('div', { class: `p09-bar big ${over ? 'over' : ''}`, role: 'progressbar', 'aria-valuenow': Math.round(p * 100) }, h('i', { style: { width: `${p * 100}%` } })),
  ];
}
function weightHero(d) {
  const delta = d.delta;
  return [
    h('div', { class: 'h-label' }, '7日平均', d.sample ? sampleTag() : null),
    h('div', { class: 'h-row' },
      h('div', { class: 'h-num' }, h('span', { class: 'v' }, d.avg7 != null ? d.avg7.toFixed(1) : '—'), h('span', { class: 'u' }, 'kg')),
      h('div', { class: 'h-left' }, h('span', { class: 'k' }, '目標'), h('span', { class: 'n' }, Number(d.target).toFixed(1)), h('span', { class: 'k' }, 'kg'))),
    h('div', { class: 'h-sub' }, delta == null ? '1 週間分たまると増減が出ます' : `前の週から ${delta > 0 ? '+' : delta < 0 ? '−' : '±'}${Math.abs(delta).toFixed(1)} kg・最新 ${d.latest?.toFixed(1)} kg`),
  ];
}

// 三大栄養素の棒（3 本で 1 つの枠）。目標の線より先は濃い色で「超え」を示す
claim('ui.gauge', {
  render(item, c, base) {
    if (item.kind !== 'bar') return base(item, c);
    const el = h('div', { class: 'p09-pfc', role: 'group' });
    const name = h('span', { class: 'n' }, item.label), val = h('span', { class: 'v' });
    const bar = h('div', { class: 'p09-bar' }, h('i'), h('b'));
    el.append(h('div', { class: 'row1' }, name, val), bar);
    let key = '';
    const apply = () => {
      const v = Number(c.val(item.value)) || 0, t = Number(c.val(item.target)) || 1;
      const k = `${v}|${t}`; if (k === key) return; key = k;
      val.replaceChildren(h('strong', {}, fmtNumber(v, 'int')), ` / ${fmtNumber(t, 'int')} g`);
      const p = Math.min(1, v / t);
      bar.children[0].style.width = `${p * 100}%`;
      bar.children[1].style.width = v > t ? `${Math.min(1, (v - t) / t) * 100}%` : '0';
      el.classList.toggle('over', v > t * 1.1);
      el.setAttribute('aria-label', `${item.label} ${Math.round(v)} グラム、目標 ${Math.round(t)} グラム`);
    };
    apply(); c.live(apply);
    return el;
  },
});

// グラフ: 週のエネルギー（目標の破線）・栄養の内訳（積み上げ）・体重（点と 7 日平均の線）
claim('ui.chart', {
  render(item, c) {
    const box = h('section', { class: 'section p09-chart' });
    let key = '';
    const apply = () => {
      const isW = item.id === 'kg_line';
      const node = c.rt.nodes.get(isW ? 'wt' : 'week')?.out || {};
      const days = node.days || [];
      const k = JSON.stringify([days, node.goal?.kcal]); if (k === key) return; key = k;
      let fig, foot = null, head = null;
      if (item.id === 'week_kcal') {
        fig = chart({ kind: 'bar', title: 'エネルギー', unit: 'kcal', goal: node.goal?.kcal, data: days.map((d) => ({ label: d.label, y: d.kcal })), summary: node.avg != null ? { value: comma(node.avg), unit: ' kcal／日' } : null, width: 340, height: 190, emptyText: '2 日分たまると棒が出ます' });
        foot = '今日は途中までの値です';
      } else if (item.id === 'week_pfc') {
        fig = chart({ kind: 'stacked_bar', title: '栄養の内訳（エネルギー比）', unit: 'kcal', series: [{ name: 'たんぱく質' }, { name: '脂質' }, { name: '炭水化物' }], data: days.map((d) => ({ label: d.label, ys: d.kcal ? [d.p_kcal, d.f_kcal, d.c_kcal] : [null, null, null] })), width: 340, height: 170 });
        const r = node.ratio;
        if (r) head = h('div', { class: 'p09-ratio' }, ratioCell('たんぱく質', r.p, '13〜20'), ratioCell('脂質', r.f, '20〜30'), ratioCell('炭水化物', r.c, '50〜65'));
      } else {
        fig = chart({ kind: 'line', title: '体重', unit: 'kg', format: 'num1', series: [{ name: '毎日' }, { name: '7日平均' }], goal: node.target, data: days.map((d, i) => ({ label: (i % 6 === 0 && i <= days.length - 4) || i === days.length - 1 ? d.label : '', ys: [d.kg, d.avg7] })), width: 340, height: 190 });
      }
      const sample = node.sample ? h('div', { class: 'p09-sample-note' }, sampleTag(), '見本の記録を含みます') : null;
      box.replaceChildren(h('div', { class: 'inset p09-chart-card' }, fig, head, foot ? h('div', { class: 'p09-foot' }, foot) : null, sample));
    };
    apply(); c.onData(() => { key = ''; apply(); }); c.live(apply);
    return box;
  },
});
function ratioCell(label, v, range) {
  return h('div', { class: 'cell' }, h('span', { class: 'k' }, label), h('span', { class: 'v' }, `${v}%`), h('span', { class: 'r' }, `目安 ${range}%`));
}

// 選ぶ（バーコードの量: 半分・1個・2個）
claim('ui.choice', {
  render(item, c) {
    const opts = (item.items || item.options || []).map((o) => (typeof o === 'string' ? o : o.label));
    const value = c.rt.ui[item.id]?.value ?? opts[1] ?? opts[0];
    if (c.rt.ui[item.id]?.value == null) c.act(item, null, 'change', value);
    return h('div', { class: 'p09-choice' }, h('div', { class: 'k' }, '量'), segment(opts, { value, onChange: (v) => c.act(item, null, 'change', v) }));
  },
});

// ---------- 今日のまとめ（T06 のタイル）----------
// 合計と目標・三大栄養素を 1 枚の大きなタイル（l）にまとめる。三大栄養素は定義の ui.gauge（kind: bar）3 つから作る。
// T06 のアダプターは部品の種類ごとに全アプリ共通なので、meal_log 以外は T06 の既定と同じ作り方に戻す（REQUESTS.md）。
const fmtT = (v, format) => { if (v == null || v === '') return '—'; const n = Number(v); if (!Number.isFinite(n)) return String(v); return format === 'num1' ? n.toFixed(1) : Math.round(n).toLocaleString('ja-JP'); };
function defaultMetric(item, c) {
  const one = (m, i) => ({ key: `${item.id || 'm'}:${i}`, size: item.prominence === 'hero' && i === 0 ? 'w' : 's', name: String(c.val(m.label) ?? item.title ?? ''), value: fmtT(c.val(m.value), m.format || item.format), unit: m.unit, icon: m.icon });
  const items = Array.isArray(item.items) ? item.items : item.items ? c.val(item.items) || [] : [{ label: item.label || item.title, value: item.value, format: item.format }];
  return items.map(one);
}
function defaultGauge(item, c) {
  const v = Number(c.val(item.value) ?? 0), lo = Number(c.val(item.min) ?? 0), hi = Number(c.val(item.max) ?? 1);
  const p = hi > lo ? (v - lo) / (hi - lo) : 0;
  const tgt = item.target ? c.val(item.target) : null;
  return [{ key: `${item.id || 'g'}`, size: 's', name: String(c.val(item.label) ?? item.title ?? ''), value: fmtT(v), unit: tgt != null ? ` / ${fmtT(tgt)}` : '', bodyKey: p.toFixed(3), body: () => progressRing({ value: p, size: 44, stroke: 6 }) }];
}
defineTileAdapter('ui.metric', (item, c) => (isMine(c.rt) ? kcalTile(item, c) : defaultMetric(item, c)));
defineTileAdapter('ui.gauge', (item, c) => (isMine(c.rt) ? [] : defaultGauge(item, c)));

function kcalTile(item, c) {
  const d = c.rt.nodes.get('day')?.out || {};
  const goal = d.goal?.kcal || 1980, v = d.kcal || 0, left = goal - v;
  const gauges = (c.screen?.body || []).filter((b) => b.type === 'ui.gauge').map((g) => ({ label: g.label, v: Number(c.val(g.value)) || 0, t: Number(c.val(g.target)) || 1 }));
  const key = JSON.stringify([v, goal, gauges.map((g) => [g.v, g.t])]);
  return [{
    key: 'p09-kcal', size: 'l', name: String(c.val(item.label) ?? '摂取'), value: comma(v), unit: ` / ${comma(goal)} kcal`,
    state: left >= 0 ? `残り ${comma(left)} kcal` : `目標を ${comma(-left)} kcal 超えました`,
    a11y: `摂取 ${v} キロカロリー、目標 ${goal}。${gauges.map((g) => `${g.label} ${Math.round(g.v)} グラム、目標 ${Math.round(g.t)} グラム`).join('、')}`,
    bodyKey: key, body: () => kcalBody(v, goal, gauges),
  }];
}
function kcalBody(v, goal, gauges) {
  const p = Math.min(1, v / goal), over = v > goal;
  const rows = gauges.map((g) => {
    const q = Math.min(1, g.v / g.t);
    return h('div', { class: `p09-pfc-row ${g.v > g.t * 1.1 ? 'over' : ''}` },
      h('div', { class: 'row1' }, h('span', { class: 'n' }, g.label), h('span', { class: 'v' }, h('strong', {}, fmtNumber(g.v, 'int')), ` / ${fmtNumber(g.t, 'int')} g`)),
      h('div', { class: 'p09-bar' }, h('i', { style: { width: `${q * 100}%` } }), h('b', { style: { width: g.v > g.t ? `${Math.min(1, (g.v - g.t) / g.t) * 100}%` : '0' } })));
  });
  return h('div', { class: 'p09-kcal-body' }, h('div', { class: `p09-bar big ${over ? 'over' : ''}`, role: 'progressbar', 'aria-valuenow': Math.round(p * 100) }, h('i', { style: { width: `${p * 100}%` } })), h('div', { class: 'p09-pfc-rows' }, rows));
}
