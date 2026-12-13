// p04 姿勢トレ: カメラ以外の画面の部品（pose_fitness の時だけ土台の描き方を差し替える）。
//   ui.list（cards）: 始める画面のメニュー。行全体を押せる行、右端は chevron、始める印は線の記号（主ボタンを 3 つに見せない）。
//                     「前回」は記録（sessions）から出す（記録が無いのに「前回 2日前」と出さない）。
//   ui._detail: メニューの詳細の主ボタンを「始める」に（§13.3 の 8 字以内）。
//   ui.card（numbers）: セットの結果。主役は「12 / 12回」と横の「編集」。点数をやめ、深さと指摘を言葉で。
//   ui.chart: 深さのグラフに「この線より下なら十分」の線（種目の十分な深さ）。
//   ui.timer: 休憩の輪に下地の輪、声で操作できることを添える。
//   ui._p04_history / ui._p04_session: 履歴は「その日のメニュー 1 行」、押すとセットの内訳。
import { registerBlock } from '../../../../core/registry.js';
import { h, icon, pressable, jpDate, hm } from '../../../../ui/dom.js';
import { list, section, emptyState, metric } from '../../../../ui/kit.js';
import { chart } from '../../../../ui/chart.js';
import { childSummary, estimateMinutes, showValue, fkName, runQuery } from '../../_shared.js';

const APP = 'pose_fitness';
const DAY = 86400000;
const sod = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const spNode = (rt) => [...rt.nodes.values()].find((n) => n.cfg.type === 'recipe.set_progress');
const spec = (row) => { const s = row?.spec; if (!s) return {}; if (typeof s === 'string') { try { return JSON.parse(s); } catch { return {}; } } return s; };
const RULE_PART = { knee_forward: '膝', trunk: '上体', back: '背中', hips: '腰', elbow: '肘', hold_high: '腰の高さ', hold_low: '腰の高さ' };
// 回数を数える角度の関節 → グラフの題名と説明（種目ごと）
const DEPTH_TEXT = {
  knee: ['一番しゃがんだ時の膝の角度', '角度が小さいほど深くしゃがめています'],
  elbow: ['一番下ろした時の肘の角度', '角度が小さいほど深く下ろせています'],
  hip: ['一番曲げた時の腰の角度', '角度が小さいほど深く曲げられています'],
};
const isHold = (ex) => ex?.kind === 'hold';
const amount = (ex, r) => (isHold(ex) ? `${Math.round((r.hold_ms ?? 0) / 1000)}秒` : `${r.reps_corrected ?? r.reps ?? 0}回`);

// ---------- 始める: メニューの行 ----------
registerBlock('ui.list', {
  render(item, c, base) {
    if (item.style !== 'cards') return base(item, c);
    const rt = c.rt;
    const box = h('div', { class: 'ui-list' });
    const draw = () => {
      const rows = rt.db.all(`SELECT * FROM menus${rt.db.tables.menus?.withDeleted ? ' WHERE deleted_at IS NULL' : ''} ORDER BY last_used_at DESC NULLS LAST`, [], 'menus');
      if (!rows.length) {
        box.replaceChildren(emptyState({ iconName: 'list.bullet', title: 'メニューがここに並びます', body: '種目と回数を決めておくと、離れて立つだけで順に進みます', action: { label: 'メニューを作る', onTap: () => c.exec('go:menus_ui.edit') } }));
        return;
      }
      const items = rows.map((r) => {
        const sum = childSummary(rt, 'menus', r);
        const mins = sum ? estimateMinutes(sum.kids) : null;
        const last = rt.db.all('SELECT MAX(started_at) AS t FROM sessions WHERE menu_id = ?', [r.id])[0]?.t;
        const meta = [sum?.count ? `${sum.count}種目` : null, mins ? `約${mins}分` : null, last ? `前回${showValue(rt, 'sessions', 'started_at', last)}` : 'まだ使っていません'].filter(Boolean).join('　');
        return {
          title: r.name ?? '',
          subtitle: [sum?.names.join('・'), meta].filter(Boolean).join('\n'),
          lead: { icon: 'play', cls: 'p04-go' },
          a11y: `${r.name}を始める。${sum?.names.join('、') ?? ''}。${meta}`,
          onTap: () => c.act(item, { row: r }),
          dataset: { rowId: r.id },
        };
      });
      const el = list(items, { header: 'メニュー' });
      el.classList.add('p04-menus');
      box.replaceChildren(el);
    };
    draw();
    c.onData(draw);
    return box;
  },
}, { app: APP });

// ---------- メニューの詳細: 主ボタンの文言 ----------
registerBlock('ui._detail', {
  render(item, c, base) {
    const el = base(item, c);
    const rt = c.rt;
    const fix = () => {
      el.querySelectorAll('.btn .label').forEach((l) => { if (l.textContent === 'このメニューで始める' || l.textContent === 'この種目で始める') l.textContent = '始める'; });
      // 「前回」は記録（sessions）から。記録が無いのに見本の日付を出さない（始める画面と合わせる）
      if (item.table === 'menus' && c.scope.row?.id) {
        const last = rt.db.all('SELECT MAX(started_at) AS t FROM sessions WHERE menu_id = ?', [c.scope.row.id])[0]?.t;
        el.querySelectorAll('.row').forEach((r) => {
          if (r.querySelector('.title')?.textContent !== '前回') return;
          const v = r.querySelector('.value'); const t = last ? showValue(rt, 'sessions', 'started_at', last) : 'まだ使っていません';
          if (v && v.textContent !== t) v.textContent = t;
        });
      }
    };
    fix();
    new MutationObserver(fix).observe(el, { childList: true, subtree: true });
    return el;
  },
}, { app: APP });

// ---------- セットの結果 ----------
registerBlock('ui.card', {
  render(item, c, base) {
    if (item.kind !== 'numbers') return base(item, c);
    const rt = c.rt;
    const box = h('div', { class: 'ui-card p04-result' });
    const draw = () => {
      const row = (rt.db.all(`SELECT * FROM sets WHERE id = ?`, [c.val('${sets.set.id}')], 'sets') || [])[0] || c.scope.row;
      if (!row) { box.replaceChildren(); return; }
      const sp = spNode(rt);
      const ex = rt.db.get('exercises', row.exercise_id);
      const target = sp?.out.target;
      if (isHold(ex)) { box.replaceChildren(...holdResult(rt, row, ex, target, sp), auto); return; }
      const reps = row.reps_corrected ?? row.reps ?? 0;
      const edit = h('button', { class: 'p04-edit', 'aria-label': '回数を直す' }, '編集');
      pressable(edit, () => { stopAuto(); c.exec('sheet:fix_count'); });
      const num = h('div', { class: 'p04-r-num', role: 'group', 'aria-label': `回数 ${reps}${target ? `、目標${target}` : ''}回` },
        h('span', { class: 'n num' }, String(reps)), target ? h('span', { class: 'of num' }, `/ ${target}`) : null, h('span', { class: 'u' }, '回'), edit);
      const kicker = sp ? `${sp.out.set_no}セット目　おつかれさまでした` : '';
      const note = row.reps_corrected != null ? h('div', { class: 'p04-r-note' }, `自動で数えた回数 ${row.reps}（直した回数を記録に使います）`) : null;
      // 深さと指摘（点数の代わりに、言葉で）
      const tries = (row.reps ?? 0) + (row.partial ?? 0);
      const deep = row.reps ?? 0;
      const ev = rt.db.all('SELECT rule, COUNT(*) AS n FROM form_events WHERE set_id = ? GROUP BY rule', [row.id]).filter((e) => e.rule !== 'depth');
      const notes = ev.map((e) => `${RULE_PART[e.rule] || 'フォーム'} ${e.n}回`).join('・');
      const facts = list([
        // 回数と食い違って見えないよう、浅くて数えなかった回は分けて書く（CRITIQUE-r2 U-30）
        { title: '深さ', value: !tries ? '—' : row.partial ? `十分 ${deep}回・浅い ${row.partial}回（数えていません）` : `${deep}回とも十分` },
        { title: '指摘', value: notes || 'なし' },
      ]);
      box.replaceChildren(h('div', { class: 'hero p04-hero' }, h('div', { class: 'h-kicker' }, kicker), h('div', { class: 'h-title' }, ex?.name ?? ''), num, note), facts, auto);
    };
    // 次のセットが残っていれば、10 秒で自動で休憩に入る（2m 先から押しに来なくてよい。§10 P04・設計 C-5）。
    // 「止める」か「編集」で止まり、あとは下の「次のセット」で進む
    const autoT = h('span', { class: 'p04-auto-t' }), autoBar = h('i');
    const autoStop = h('button', { class: 'p04-auto-x' }, '止める');
    const auto = h('div', { class: 'p04-auto', role: 'timer', style: { display: 'none' } }, h('div', { class: 'p04-auto-row' }, autoT, autoStop), h('div', { class: 'p04-auto-bar' }, autoBar));
    let until = null, stopped = false;
    const stopAuto = () => { stopped = true; auto.style.display = 'none'; };
    pressable(autoStop, stopAuto);
    c.live(() => {
      const sp = spNode(rt)?.out || {};
      const on = !stopped && sp.state === 'summary' && sp.sets_left > 0 && !rt.nav?.sheet;
      if (!on) { if (auto.style.display !== 'none') auto.style.display = 'none'; if (sp.state !== 'summary') until = null; return; }
      until ??= rt.t + 10000;
      const left = Math.max(0, Math.ceil((until - rt.t) / 1000));
      if (auto.style.display) auto.style.display = '';
      const tx = `${left}秒後に休憩に入ります`;
      if (autoT.textContent !== tx) { autoT.textContent = tx; autoBar.style.width = `${(1 - (until - rt.t) / 10000) * 100}%`; }
      if (rt.t >= until) { stopped = true; c.exec('emit:next'); }
    });
    draw();
    c.onData(draw);
    return box;
  },
}, { app: APP });

// プランクの結果: 主役は保てた秒数（目標つき）。崩れて時計が止まった回数を言葉で
function holdResult(rt, row, ex, target, sp) {
  const secs = Math.round((row.hold_ms ?? 0) / 1000);
  const ev = rt.db.all('SELECT rule, COUNT(*) AS n FROM form_events WHERE set_id = ? GROUP BY rule', [row.id]);
  const stops = ev.reduce((a, e) => a + (String(e.rule).startsWith('hold') ? e.n : 0), 0);
  const num = h('div', { class: 'p04-r-num', role: 'group', 'aria-label': `保てた時間 ${secs}秒${target ? `、目標${target}秒` : ''}` },
    h('span', { class: 'n num' }, String(secs)), target ? h('span', { class: 'of num' }, `/ ${target}`) : null, h('span', { class: 'u' }, '秒'));
  const kicker = sp ? `${sp.out.set_no}セット目　おつかれさまでした` : '';
  const facts = list([
    { title: '時計が止まった', value: stops ? `${stops}回（腰の高さ）` : 'なし' },
  ]);
  return [h('div', { class: 'hero p04-hero' }, h('div', { class: 'h-kicker' }, kicker), h('div', { class: 'h-title' }, ex?.name ?? ''), num), facts];
}

// ---------- 深さのグラフ（十分な深さの線つき）----------
registerBlock('ui.chart', {
  render(item, c, base) {
    const ys = Array.isArray(item.y) ? item.y : [item.y];
    if (ys.length !== 1 || ys[0] !== 'min_angle') return base(item, c);
    const rt = c.rt;
    const box = h('div', { class: 'ui-chart' });
    const draw = () => {
      const rows = runQuery(c, item.source) || [];
      const set = rows[0] ? rt.db.get('sets', rows[0].set_id) : null;
      const ex = set ? rt.db.get('exercises', set.exercise_id) : null;
      const bottom = spec(ex).count?.bottom ?? null;
      const exNow = ex || (c.scope.row?.exercise_id ? rt.db.get('exercises', c.scope.row.exercise_id) : rt.db.get('exercises', spNode(rt)?.out.item?.exercise_id));
      if (isHold(exNow)) { box.replaceChildren(); return; }   // プランクは回ごとの深さが無い
      const [title, foot] = DEPTH_TEXT[spec(exNow).angles?.primary?.[1]] || DEPTH_TEXT.knee;
      const data = rows.map((r) => ({ label: r.idx, y: Math.round(r.min_angle) }));
      const ch = chart({ kind: 'line', data, unit: '°', height: 150, title, goal: bottom, highlight: 'none', emptyText: '2回以上数えるとグラフが出ます', a11y: `膝の角度。${bottom ? `${bottom}度より小さければ十分な深さ` : ''}` });
      const g = ch.querySelector('.goal-t');
      if (g) g.textContent = 'この線より下なら十分';
      box.replaceChildren(section(h('div', { class: 'chart-card p04-depth-chart' }, ch), { footer: `横軸は何回目か。${foot}` }));
    };
    draw();
    c.onData(draw);
    return box;
  },
}, { app: APP });

// ---------- 休憩 ----------
registerBlock('ui.timer', {
  render(item, c, base) {
    if (item._cam) return holdCounter(c);
    const el = base(item, c);
    if (item.mode === 'stopwatch') return el;
    el.classList.add('p04-rest');
    const hint = h('p', { class: 'p04-rest-voice' }, icon('mic.fill'), h('span', {}, '「延長」「次」と言っても操作できます'));
    el.append(hint);
    c.live(() => { const on = c.rt.perm.microphone === true; if (hint._on !== on) { hint._on = on; hint.style.display = on ? '' : 'none'; } });
    return el;
  },
}, { app: APP });

// ---------- プランク: カメラの右上に残りの秒（回数と同じ場所・同じ大きさ）。崩れて時計が止まると橙の枠と「止めています」----------
function holdCounter(c) {
  const rt = c.rt;
  const lab = h('div', { class: 'c-label' }), num = h('span', { class: 'c-num num' }), of = h('span', { class: 'c-of' }, '秒');
  const fill = h('i');
  const el = h('div', { class: 'cam-count p04-hold', role: 'timer', 'aria-live': 'off' }, lab, h('div', {}, num, of), h('div', { class: 'p04-hold-bar' }, fill));
  let key = '';
  c.live(() => {
    const sp = spNode(rt)?.out || {};
    const hold = [...rt.nodes.values()].find((n) => n.cfg.type === 'proc.hold_timer')?.out || {};
    const target = Number(sp.target) || 0, done = Number(hold.elapsed) || 0;
    const left = Math.max(0, target - done);
    const stop = sp.state === 'active' && hold.holding === false;
    const setTxt = sp.sets_total > 1 ? `${sp.set_no}/${sp.sets_total}セット` : '';
    const k = `${left}|${stop}|${setTxt}|${target}`;
    if (k === key) return;
    key = k;
    lab.textContent = stop ? '止めています' : setTxt || 'のこり';
    num.textContent = String(left);
    fill.style.width = `${target ? Math.min(100, (done / target) * 100) : 0}%`;
    el.classList.toggle('stop', stop);
    el.setAttribute('aria-label', `残り${left}秒${stop ? '。姿勢が崩れたため時計を止めています' : ''}`);
  });
  return el;
}

// ---------- 履歴（その日のメニュー 1 行）----------
function sessionsWithSets(rt) {
  const ss = rt.db.all('SELECT * FROM sessions ORDER BY started_at DESC', [], 'sessions');
  return ss.map((s) => {
    const sets = rt.db.all('SELECT * FROM sets WHERE session_id = ? ORDER BY started_at', [s.id], 'sets');
    const reps = sets.reduce((a, r) => a + (Number(r.reps_corrected ?? r.reps) || 0), 0);
    const menu = s.menu_id ? rt.db.get('menus', s.menu_id) : null;
    const name = menu?.name ?? (sets[0] ? fkName(rt, 'sets', 'exercise_id', sets[0].exercise_id) : null) ?? '自由モード';
    return { s, sets, reps, name };
  }).filter((x) => x.sets.length);
}

registerBlock('ui._p04_history', {
  render(item, c) {
    const rt = c.rt;
    const box = h('div', { class: 'p04-history' });
    const draw = () => {
      const all = sessionsWithSets(rt);
      if (!all.length) {
        box.replaceChildren(emptyState({ iconName: 'chart.bar', title: 'セットの記録がここに並びます', body: '1セット終えると、日ごとの回数とフォームの指摘が残ります', action: { label: '始める', onTap: () => c.exec('go:start') } }));
        return;
      }
      const now = rt.now(), today = sod(now);
      const data = [];
      for (let i = 6; i >= 0; i--) {
        const from = today - i * DAY;
        const y = all.filter((x) => x.s.started_at >= from && x.s.started_at < from + DAY).reduce((a, x) => a + x.reps, 0);
        data.push({ label: i === 0 ? '今日' : '日月火水木金土'[new Date(from).getDay()], y });
      }
      const total = data.reduce((a, d) => a + d.y, 0);
      const days = data.filter((d) => d.y > 0).length;
      const ch = chart({ kind: 'bar', data, unit: '回', height: 170, title: 'この7日の回数', summary: { value: total.toLocaleString('ja-JP'), unit: '回' }, a11y: `この7日の回数、合計${total}回` });
      const lead = h('p', { class: 'p04-h-lead' }, `この7日で${days}日、${total}回やりました`);
      const groups = new Map();
      for (const x of all.slice(0, 40)) { const k = sod(x.s.started_at); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
      const lists = [...groups.entries()].map(([d, xs]) => list(xs.map((x) => ({
        title: x.name,
        subtitle: `${hm(x.s.started_at)}・${x.sets.length}セット`,
        value: `${x.reps}回`,
        a11y: `${x.name}、${hm(x.s.started_at)}、${x.sets.length}セット、${x.reps}回`,
        onTap: () => c.exec('go:history_session', { row: x.s }),
      })), { header: d === today ? '今日' : d === today - DAY ? '昨日' : jpDate(d) }));
      box.replaceChildren(lead, section(h('div', { class: 'chart-card' }, ch)), ...lists);
    };
    draw();
    c.onData(draw);
    return box;
  },
});

registerBlock('ui._p04_session', {
  render(item, c) {
    const rt = c.rt;
    const box = h('div', { class: 'p04-session' });
    const draw = () => {
      const s = c.scope.row?.id ? rt.db.get('sessions', c.scope.row.id) : null;
      const x = s ? sessionsWithSets(rt).find((y) => y.s.id === s.id) : null;
      if (!x) { box.replaceChildren(); return; }
      const perEx = new Map();
      const rows = x.sets.map((r) => {
        const name = fkName(rt, 'sets', 'exercise_id', r.exercise_id) ?? '';
        const n = (perEx.get(name) || 0) + 1; perEx.set(name, n);
        const ev = rt.db.all('SELECT rule, COUNT(*) AS n FROM form_events WHERE set_id = ? AND rule != ? GROUP BY rule', [r.id, 'depth']);
        const notes = ev.map((e) => `${RULE_PART[e.rule] || 'フォーム'} ${e.n}回`).join('・');
        return { title: `${name}　${n}セット目`, subtitle: `${hm(r.started_at)}${notes ? `・指摘 ${notes}` : ''}`, value: amount(rt.db.get('exercises', r.exercise_id), r), onTap: () => c.exec('go:set_detail', { row: r }) };
      });
      const mins = s.ended_at ? Math.max(1, Math.round((s.ended_at - s.started_at) / 60000)) : null;
      box.replaceChildren(
        h('div', { class: 'detail-head' }, h('div', { class: 'dh-title' }, x.name), h('div', { class: 'dh-sub' }, `${jpDate(s.started_at)} ${hm(s.started_at)}${mins ? `・${mins}分` : ''}`)),
        h('div', { class: 'metric-grid p04-s-grid' }, metric({ label: '回数', value: x.reps, unit: '回', size: 'm' }), metric({ label: 'セット', value: x.sets.length, unit: '', size: 'm' })),
        list(rows, { header: 'セットの内訳' }));
    };
    draw();
    c.onData(draw);
    return box;
  },
});

// ---------- 結果の「ここで終了」: 残りを飛ばすことを添える（何も聞かずに終わるので、押す前に分かるように）----------
registerBlock('ui.button', {
  render(item, c, base) {
    const el = base(item, c);
    if (item.label !== 'ここで終了') return el;
    const n = Number(c.val('${sets.sets_left}')) || 0;
    if (n > 0) {
      el.classList.add('p04-skip');
      el.setAttribute('aria-label', `ここで終了。残り${n}セットは行いません`);
      el.append(h('span', { class: 'p04-skip-s' }, `残り${n}セットは行いません`));
    }
    return el;
  },
}, { app: APP });

// ---------- メニューを終えた時のまとめ（T11。設計 C-11）----------
// 主役は「何をどれだけやったか」: 種目ごとの合計（回数・秒）。前回比は同じメニューの前回がある時だけ（作り物の数字を出さない）
registerBlock('ui._p04_done', {
  render(item, c) {
    const rt = c.rt;
    const box = h('div', { class: 'p04-done' });
    const draw = () => {
      const sid = spNode(rt)?.out.session?.id;
      const x = sid ? sessionsWithSets(rt).find((y) => y.s.id === sid) : null;
      if (!x) { box.replaceChildren(); return; }
      const s = x.s;
      const mins = s.ended_at ? Math.max(1, Math.round((s.ended_at - s.started_at) / 60000)) : null;
      const byEx = (sets) => {
        const m = new Map();
        for (const r of sets) {
          const ex = rt.db.get('exercises', r.exercise_id);
          const k = r.exercise_id;
          const e = m.get(k) || { ex, sets: 0, reps: 0, secs: 0, stops: 0 };
          e.sets++; e.reps += Number(r.reps_corrected ?? r.reps) || 0; e.secs += Math.round((r.hold_ms ?? 0) / 1000);
          m.set(k, e);
        }
        return m;
      };
      const now = byEx(x.sets);
      const prevS = s.menu_id ? rt.db.all('SELECT * FROM sessions WHERE menu_id = ? AND started_at < ? ORDER BY started_at DESC LIMIT 1', [s.menu_id, s.started_at], 'sessions')[0] : null;
      const prev = prevS ? byEx(rt.db.all('SELECT * FROM sets WHERE session_id = ?', [prevS.id], 'sets')) : null;
      const rows = [...now.values()].map((e) => {
        const hold = isHold(e.ex);
        const v = hold ? e.secs : e.reps, u = hold ? '秒' : '回';
        const p = prev?.get(e.ex?.id);
        const pv = p ? (hold ? p.secs : p.reps) : null;
        const diff = pv == null ? null : v - pv;
        const vs = diff == null ? null : diff === 0 ? '前回と同じ' : `前回より${diff > 0 ? '+' : '−'}${Math.abs(diff)}${u}`;
        return { title: e.ex?.name ?? '', subtitle: [`${e.sets}セット`, vs].filter(Boolean).join('・'), value: `${v}${u}` };
      });
      box.replaceChildren(
        h('div', { class: 'hero p04-hero' }, h('div', { class: 'h-kicker' }, '今日のメニューは終わりです'), h('div', { class: 'h-title' }, x.name),
          h('div', { class: 'p04-done-sub' }, `${jpDate(s.started_at)} ${hm(s.started_at)}〜${s.ended_at ? hm(s.ended_at) : ''}`)),
        h('div', { class: 'metric-grid p04-s-grid' }, metric({ label: '時間', value: mins ?? '—', unit: '分', size: 'm' }), metric({ label: 'セット', value: x.sets.length, unit: '', size: 'm' })),
        list(rows, { header: '種目ごと', footer: prevS ? `前回（${jpDate(prevS.started_at)}）の同じメニューと比べています` : null }));
    };
    draw();
    c.onData(draw);
    return box;
  },
});
