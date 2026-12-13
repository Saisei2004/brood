// 食事記録の日付まわりの画面部品: 今日の画面の日付の行（前後の日・暦を開く）、月の暦（日ごとの合計が目標内か）、
// 栄養成分表示を読んだ数字を確かめる札（商品表に無かった市販品）。
import { claim } from '../../../ext/p09/claim.js';
import { h, icon, pressable } from '../../../../ui/dom.js';
import { section } from '../../../../ui/kit.js';

const comma = (n) => (n == null ? '—' : Math.round(n).toLocaleString('ja-JP'));
const pad = (n) => String(n).padStart(2, '0');
const ymdOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

// ---------- 今日の画面: 日付の行 ----------
// 左に日付（押すと暦のシート）、右に前の日・次の日。前の日を見ている間は「今日」に戻るボタン
export function dayNav(item, c) {
  const node = () => c.rt.nodes.get('day')?.out || {};
  const label = h('span', { class: 'dn-label' });
  const pick = h('button', { class: 'p09-dn-pick', 'aria-label': '日付を選ぶ' }, label, icon('chevron.down'));
  pressable(pick, () => c.exec('sheet:day_pick'));
  const back = h('button', { class: 'p09-dn-today' }, '今日');
  pressable(back, () => c.exec('call:day.today'));
  const prev = h('button', { class: 'p09-dn-step', 'aria-label': '前の日' }, icon('chevron.left'));
  const next = h('button', { class: 'p09-dn-step', 'aria-label': '次の日' }, icon('chevron.right'));
  pressable(prev, () => c.exec('call:day.shift', { d: -1 }));
  pressable(next, () => { if (node().back) c.exec('call:day.shift', { d: 1 }); });
  const el = h('div', { class: 'p09-daynav', role: 'group', 'aria-label': '表示する日' }, pick, h('span', { class: 'dn-sp' }), back, prev, next);
  let key = '';
  const apply = () => {
    const d = node();
    const k = `${d.date_label}|${d.back}`; if (k === key) return; key = k;
    label.textContent = d.date_label || '今日';
    back.hidden = !d.back;
    next.disabled = !d.back; next.setAttribute('aria-disabled', String(!d.back));
    prev.disabled = d.can_prev === false;
    el.classList.toggle('past', !!d.back);
  };
  apply(); c.live(apply);
  return el;
}

// ---------- 月の暦 ----------
// 記録のある日に丸: 目標内 = アクセントの丸、超えた日 = 警告の色の丸、今日 = 輪。見ている日は塗り。
// 押すとその日の「今日」の画面へ（まとめの暦）／その日を見る（日付のシート）
claim('ui.calendar', {
  render(item, c) {
    const isPick = item.id === 'pick';
    const box = h('section', { class: `section p09-cal ${isPick ? 'pick' : ''}` });
    const now = new Date(c.rt.now());
    let ym = isPick ? (() => { const v = c.rt.nodes.get('day')?.out.view; const d = new Date(v || c.rt.now()); return [d.getFullYear(), d.getMonth()]; })() : [now.getFullYear(), now.getMonth()];
    let key = '';
    const apply = () => {
      const day = c.rt.nodes.get('day')?.out || {};
      const goal = day.goal?.kcal || 1980;
      const [y, m] = ym;
      const from = ymdOf(y, m, 1), to = ymdOf(y, m, new Date(y, m + 1, 0).getDate());
      const rows = c.rt.db.all('SELECT date, SUM(kcal) AS kcal, MAX(sample) AS sample FROM meals WHERE date >= ? AND date <= ? GROUP BY date', [from, to]);
      const k = JSON.stringify([ym, rows, goal, day.date]); if (k === key) return; key = k;
      const byDate = Object.fromEntries(rows.map((r) => [r.date, r]));
      const today = ymdOf(now.getFullYear(), now.getMonth(), now.getDate());
      const grid = h('div', { class: 'pc-grid', role: 'grid' }, ...'日月火水木金土'.split('').map((w) => h('div', { class: 'wd', 'aria-hidden': 'true' }, w)));
      const lead = new Date(y, m, 1).getDay();
      for (let i = 0; i < lead; i++) grid.append(h('div', { class: 'd out' }));
      const nDays = new Date(y, m + 1, 0).getDate();
      for (let d = 1; d <= nDays; d++) {
        const date = ymdOf(y, m, d), r = byDate[date];
        const future = date > today;
        const st = r ? (r.kcal <= goal ? 'ok' : 'over') : '';
        const cell = h('button', { class: `d ${st} ${date === today ? 'today' : ''} ${isPick && date === day.date ? 'sel' : ''} ${future ? 'future' : ''}`,
          'aria-label': `${m + 1}月${d}日${r ? `、${comma(r.kcal)}キロカロリー、${r.kcal <= goal ? '目標内' : '目標超え'}` : '、記録なし'}` },
          h('span', { class: 'n' }, String(d)), h('i', { 'aria-hidden': 'true' }));
        if (future) cell.disabled = true;
        else pressable(cell, () => { c.exec('call:day.pick', { date }); c.exec(isPick ? 'close' : 'go:today'); });
        grid.append(cell);
      }
      // 月の送り（過去 2 か月まで。先の月には行かない）
      const nav = (dm, a) => {
        const t = new Date(y, m + dm, 1);
        const ok = dm > 0 ? t <= new Date(now.getFullYear(), now.getMonth(), 1) : t >= new Date(now.getFullYear(), now.getMonth() - 2, 1);
        const b = h('button', { class: 'p09-dn-step', 'aria-label': a }, icon(dm > 0 ? 'chevron.right' : 'chevron.left'));
        if (!ok) b.disabled = true; else pressable(b, () => { ym = [t.getFullYear(), t.getMonth()]; apply(); });
        return b;
      };
      const full = rows.filter((r) => r.date !== today);
      const within = full.filter((r) => r.kcal <= goal).length;
      const avg = full.length ? full.reduce((a, r) => a + r.kcal, 0) / full.length : null;
      const head = h('div', { class: 'pc-head' }, h('div', { class: 'pc-month' }, `${y}年${m + 1}月`), nav(-1, '前の月'), nav(1, '次の月'));
      const legend = h('div', { class: 'pc-legend' }, h('span', { class: 'ok' }, h('i'), '目標内'), h('span', { class: 'over' }, h('i'), '目標超え'));
      const sum = avg == null ? null : h('div', { class: 'pc-sum' }, h('span', {}, '記録した日 ', h('strong', {}, `${full.length}`), '日'), h('span', {}, '目標内 ', h('strong', {}, `${within}`), '日'), h('span', {}, '平均 ', h('strong', {}, comma(avg)), ' kcal'));
      const sample = rows.some((r) => r.sample) ? h('div', { class: 'p09-sample-note' }, '見本の記録を含みます') : null;
      box.replaceChildren(...[isPick ? null : h('h2', { class: 'section-h' }, item.title || '月の記録'), h('div', { class: isPick ? 'pc-card' : 'inset pc-card' }, ...[head, grid, legend, isPick ? null : sum, isPick ? null : sample].filter(Boolean))].filter(Boolean));
    };
    apply(); c.live(apply); c.onData(() => { key = ''; apply(); });
    return box;
  },
});

// ---------- 栄養成分表示を読んだ数字 ----------
// 名前・量の単位・5 つの数字を欄で出し、違っていれば直せる。読んだ場所（端末内）を小さく添える
export function labelCard(item, c) {
  const box = h('div', { class: 'p09-label' });
  let key = '';
  const apply = () => {
    const L = c.rt.nodes.get('code')?.out.label;
    const k = L ? `${L.barcode}` : ''; if (k === key) return; key = k;
    if (!L) { box.replaceChildren(); return; }
    const set = (k2, v) => c.exec('call:code.set_label', { key: k2, value: v });
    const num = (k2, label, unit, step = 0.1) => {
      const inp = h('input', { class: 'lb-in', type: 'text', inputmode: 'decimal', value: String(L[k2]), 'aria-label': `${label}（${unit}）` });
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('change', () => { const v = parseFloat(inp.value.replace(/[，,]/g, '.')); if (Number.isFinite(v)) set(k2, Math.round(v / step) * step); else inp.value = String(c.rt.nodes.get('code')?.out.label?.[k2] ?? ''); });
      return h('label', { class: 'lb-row' }, h('span', { class: 'k' }, label), h('span', { class: 'v' }, inp, h('small', {}, unit)));
    };
    const name = h('input', { class: 'lb-name', type: 'text', value: L.name, placeholder: '商品の名前', 'aria-label': '商品の名前' });
    name.addEventListener('change', () => set('name', name.value));
    box.replaceChildren(
      section(h('div', { class: 'inset lb-card' },
        h('label', { class: 'lb-row name' }, h('span', { class: 'k' }, '名前'), name),
        h('div', { class: 'lb-row' }, h('span', { class: 'k' }, '量'), h('span', { class: 'v plain' }, `${L.serving}（${L.serving_g} g）当たり`)),
        num('kcal', 'エネルギー', 'kcal', 1), num('p', 'たんぱく質', 'g'), num('f', '脂質', 'g'), num('c', '炭水化物', 'g'), num('salt', '食塩相当量', 'g')),
      { header: '読み取った数字', footer: `端末内で読み取りました。違う所は押して直せます。番号 ${L.barcode} は次からバーコードだけで出ます` }));
  };
  apply(); c.live(apply);
  return box;
}
