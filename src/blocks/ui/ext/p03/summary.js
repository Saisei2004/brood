// 画面部品（p03 の内部）: まとめ（T11）と記録の詳細。主役は経路の地図。下に値の格子、
// 自己ベスト（1 つだけ）、1km ごとのペースの棒（最速を濃く）、手動ラップの表、距離を横軸にしたグラフ（なぞると地図に印）、
// 体感のきつさ（1〜10）とメモ。題名は自動（「日曜日の朝のラン」）で、押すと直せる。
import { registerBlock } from '../../../../core/registry.js';
import { h, svg, icon, pressable, jpDate, hm } from '../../../../ui/dom.js';
import { section } from '../../../../ui/kit.js';
import { routeSVG, city, fit, pts } from './_map.js';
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

/** 手動ラップの表: 番号・距離・時間・ペース（最速のラップを濃く） */
function lapTable(laps) {
  if (!Array.isArray(laps) || laps.length < 2) return null;
  const paces = laps.map((l) => (l.m > 30 ? l.s / (l.m / 1000) : null));
  const fastest = Math.min(...paces.filter((x) => x != null));
  const box = h('div', { class: 'p03-laps', role: 'table', 'aria-label': 'ラップ' });
  box.append(h('div', { class: 'p03-lapr head', role: 'row' }, ...['', '距離', '時間', 'ペース'].map((t) => h('span', { role: 'columnheader' }, t))));
  laps.forEach((l, i) => {
    const best = paces[i] === fastest;
    box.append(h('div', { class: `p03-lapr ${best ? 'best' : ''}`, role: 'row', 'aria-label': `ラップ${l.n}、${(l.m / 1000).toFixed(2)}km、${clock(l.s)}、${paceText(paces[i])}${best ? '、最速' : ''}` },
      h('span', { class: 'n' }, String(l.n)), h('span', {}, `${(l.m / 1000).toFixed(2)}`, h('small', {}, 'km')), h('span', {}, clock(l.s)), h('span', { class: 'p' }, paceText(paces[i]))));
  });
  return box;
}

/** 距離を横軸にしたグラフ（ペース・標高・心拍の 3 段、横軸は共有）。なぞると縦線とその距離の値、地図に印（onPick(距離 m)） */
function distCharts(series, onPick) {
  const S = (series || []).filter((p) => Array.isArray(p) && p[0] != null);
  if (S.length < 8) return null;
  const D = S[S.length - 1][0];
  if (D < 400) return null;
  // ペース: 300m の窓（前後 150m。GPS の揺れでぎざぎざにしない）
  const pace = S.map((p, i) => {
    let a = i, b = i;
    while (a > 0 && p[0] - S[a][0] < 150) a--;
    while (b < S.length - 1 && S[b][0] - p[0] < 150) b++;
    const dd = S[b][0] - S[a][0], dm = S[b][1] - S[a][1];
    return dd > 50 && dm > 0 ? dm / (dd / 1000) : null;
  });
  const rows = [
    { key: 'pace', label: 'ペース', unit: '/km', vals: pace, fmt: paceText, invert: true },
    { key: 'alt', label: '標高', unit: 'm', vals: S.map((p) => p[2]), fmt: (v) => (v == null ? '—' : String(Math.round(v))) },
    { key: 'hr', label: '心拍', unit: 'bpm', vals: S.map((p) => p[3]), fmt: (v) => (v == null ? '—' : String(Math.round(v))) },
  ].filter((r) => r.vals.filter((v) => v != null).length >= 4);
  const W = 330, RH = 56, GAP = 26, AX = 20;
  const H = rows.length * (RH + GAP) + AX;
  const X = (d) => (d / D) * W;
  const box = h('div', { class: 'p03-charts' });
  const read = h('div', { class: 'p03-chart-read', 'aria-live': 'polite' });
  const g = svg('svg', { class: 'p03-chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `距離ごとの${rows.map((r) => r.label).join('・')}のグラフ。なぞるとその地点の値` });
  rows.forEach((r, k) => {
    const top = k * (RH + GAP) + 18;
    const vs = r.vals.filter((v) => v != null);
    let lo = Math.min(...vs), hi = Math.max(...vs);
    if (r.key === 'alt' && hi - lo < 10) { const m = (hi + lo) / 2; lo = m - 5; hi = m + 5; }
    if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
    const Y = (v) => { const f = (v - lo) / (hi - lo); return top + RH - (r.invert ? 1 - f : f) * RH; };
    // 段の名前と範囲（上・下の値）
    g.append(svg('text', { class: 'lbl', x: 0, y: top - 6 }, document.createTextNode(r.label)));
    g.append(svg('text', { class: 'rng', x: W, y: top - 6, 'text-anchor': 'end' }, document.createTextNode(`${r.fmt(lo)}〜${r.fmt(hi)}${r.unit === '/km' ? '' : r.unit}`)));
    g.append(svg('line', { class: 'base', x1: 0, x2: W, y1: top + RH, y2: top + RH }));
    let d = '', area = '';
    S.forEach((p, i) => {
      const v = r.vals[i]; if (v == null) return;
      const c = `${X(p[0]).toFixed(1)},${Y(v).toFixed(1)}`;
      d += d ? `L${c}` : `M${c}`;
      area += area ? `L${c}` : `M${X(p[0]).toFixed(1)},${top + RH}L${c}`;
    });
    const lastX = X(S[S.length - 1][0]).toFixed(1);
    if (r.key === 'alt') g.append(svg('path', { class: 'area', d: `${area}L${lastX},${top + RH}Z` }));
    g.append(svg('path', { class: `ln ${r.key}`, d }));
    r.top = top; r.Y = Y;
  });
  // 横軸（1km ごと。長い記録は 2・5km ごと）
  const stepKm = D > 20000 ? 5 : D > 8000 ? 2 : 1;
  for (let km = stepKm; km * 1000 <= D; km += stepKm) {
    g.append(svg('line', { class: 'tickl', x1: X(km * 1000), x2: X(km * 1000), y1: H - AX - 2, y2: H - AX + 2 }));
    g.append(svg('text', { class: 'tick', x: X(km * 1000), y: H - 4, 'text-anchor': 'middle' }, document.createTextNode(String(km))));
  }
  g.append(svg('text', { class: 'tick', x: 0, y: H - 4 }, document.createTextNode('km')));
  // なぞる: 縦線＋各段の丸
  const cur = svg('g', { class: 'cur', style: 'display:none' });
  const vline = svg('line', { class: 'vl', y1: 10, y2: H - AX });
  const dots = rows.map(() => svg('circle', { r: 3.5 }));
  cur.append(vline, ...dots);
  g.append(cur);
  const idleText = 'なぞると、その地点の値と場所が出ます';
  read.textContent = idleText;
  const pick = (clientX) => {
    const r = g.getBoundingClientRect();
    const dx = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * D;
    let i = 0; while (i < S.length - 1 && S[i + 1][0] <= dx) i++;
    const x = X(S[i][0]);
    vline.setAttribute('x1', x); vline.setAttribute('x2', x);
    rows.forEach((row, k) => { const v = row.vals[i]; dots[k].style.display = v == null ? 'none' : ''; if (v != null) { dots[k].setAttribute('cx', x); dots[k].setAttribute('cy', row.Y(v)); } });
    cur.style.display = '';
    read.replaceChildren(h('b', {}, `${(S[i][0] / 1000).toFixed(2)}km`), ...rows.map((row) => h('span', {}, `${row.label} ${row.fmt(row.vals[i])}${row.unit === '/km' ? '/km' : row.unit}`)));
    onPick?.(S[i][0], D);
  };
  let down = false;
  g.addEventListener('pointerdown', (e) => { down = true; try { g.setPointerCapture(e.pointerId); } catch { /* 合成の指 */ } pick(e.clientX); });
  g.addEventListener('pointermove', (e) => { if (down) pick(e.clientX); });
  const up = () => { down = false; };
  g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
  box.append(read, g);
  box.pick = (d) => { const r = g.getBoundingClientRect(); pick(r.left + (d / D) * r.width); };
  return box;
}

/** 体感のきつさ 1〜10（押して選ぶ。もう一度押すと外す） */
function rpeRow(value, onChange) {
  const box = h('div', { class: 'p03-rpe', role: 'radiogroup', 'aria-label': '体感のきつさ。1は楽、10は限界' });
  const btns = [];
  for (let i = 1; i <= 10; i++) {
    const b = h('button', { class: 'p03-rpe-b', role: 'radio', 'aria-checked': String(value === i), 'aria-label': `${i}` }, String(i));
    pressable(b, () => { value = value === i ? null : i; sync(); onChange(value); });
    btns.push(b); box.append(b);
  }
  // 目盛り 10 の土台のスライダーの見た目（小さな箱を 10 個並べない。CRITIQUE-r2 V-34）。押した所に丸、左から塗り
  const WORD = ['', 'とても楽', '楽', '楽', 'ややきつい', 'ややきつい', 'きつい', 'きつい', 'とてもきつい', 'とてもきつい', '限界'];
  const val = h('span', { class: 'p03-rpe-val num' });
  function sync() {
    btns.forEach((x, j) => x.setAttribute('aria-checked', String(value === j + 1)));
    box.style.setProperty('--v', value ? String((value - 1) / 9) : '0');
    box.classList.toggle('set', !!value);
    val.textContent = value ? `${value}・${WORD[value]}` : '未入力';
  }
  sync();
  return h('div', { class: 'p03-card p03-rpe-card' }, h('div', { class: 'p03-rpe-head' }, val), box, h('div', { class: 'p03-rpe-ends', 'aria-hidden': 'true' }, h('span', {}, '楽'), h('span', {}, '限界')));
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
    // グラフをなぞった地点の印（経路の長さの割合で地図の上の点を決める）
    const rp = pts(row.route);
    const cum = [0]; for (let i = 1; i < rp.length; i++) cum.push(cum[i - 1] + Math.hypot(rp[i].x - rp[i - 1].x, rp[i].y - rp[i - 1].y));
    const mapOpts = { width: 370, height: 250, ...fit(row.route, 370, 250, 24, 1.2) };
    let marker = null;
    const markAt = (d, D) => {
      if (rp.length < 2) return;
      const target = (d / D) * cum[cum.length - 1];
      let i = 1; while (i < cum.length - 1 && cum[i] < target) i++;
      const f = (target - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
      const q = city().project(mapOpts, { x: rp[i - 1].x + (rp[i].x - rp[i - 1].x) * f, y: rp[i - 1].y + (rp[i].y - rp[i - 1].y) * f });
      const s0 = map.querySelector('svg'); if (!s0) return;
      if (!marker) { marker = svg('circle', { class: 'p03-mark', r: 7 }); s0.append(marker); }
      marker.setAttribute('cx', q.x.toFixed(1)); marker.setAttribute('cy', q.y.toFixed(1));
    };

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
    const laps = lapTable(row.laps);
    const charts = distCharts(row.series, markAt);
    // 体感のきつさとメモ（書いたらすぐ表に入る。まとめでも詳細でも直せる）
    const save = (patch) => { if (row.id) rt.db.update(table, row.id, patch); Object.assign(row, patch); };
    const rpe = rpeRow(row.rpe ?? null, (v) => save({ rpe: v }));
    const note = h('textarea', { class: 'p03-note', rows: 2, placeholder: '脚の調子・天気・靴など', 'aria-label': 'メモ', enterkeyhint: 'done' });
    note.value = row.note || '';
    const fitNote = () => { note.style.height = 'auto'; note.style.height = `${Math.max(44, note.scrollHeight)}px`; };
    note.addEventListener('input', fitNote);
    note.addEventListener('blur', () => { const v = note.value.trim(); if (v !== (row.note || '')) save({ note: v || null }); });
    note.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); note.blur(); } });
    requestAnimationFrame(fitNote);
    // まとめでは数字のすぐ下（保存の前に入れる）、詳細では振り返りの後
    const feel = h('div', { class: 'p03-feel' }, section(rpe, { header: '体感のきつさ', cls: 'p03-sec-rpe' }), section(h('div', { class: 'p03-card p03-note-card' }, note), { header: 'メモ', cls: 'p03-sec-note' }));
    const stop = row.elapsed_s && row.moving_s ? row.elapsed_s - row.moving_s : 0;
    return h('div', { class: `p03-summary ${item.detail ? 'detail' : ''}` },
      h('div', { class: 'p03-head' }, title, when),
      map, pb,
      grid,
      item.detail ? null : feel,
      bars ? section(h('div', { class: 'p03-card' }, bars), { header: '1kmごとのペース', footer: stop > 5 ? `止まっていた${clock(stop)}は時間に含めていません` : null }) : null,
      laps ? section(h('div', { class: 'p03-card' }, laps), { header: 'ラップ', footer: '「ラップ」で区切った区間です', cls: 'p03-sec-laps' }) : null,
      charts ? section(h('div', { class: 'p03-card' }, charts), { header: 'グラフ', cls: 'p03-sec-charts' }) : null,
      item.detail ? feel : null);
  },
});
