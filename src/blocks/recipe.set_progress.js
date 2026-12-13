// レシピ: セット進行（準備 → 秒読み → 実施 → 一時停止 → セット終了 → 休憩 → 次）。
// 04 の状態機械 40 行を置き換える土台共通の部品。
//
// 状態 state: idle | ready | countdown | active | paused | summary | rest | done
// 出口: state, active, ex（種目の行。spec は JSON を開いた物）, item（メニューの項目）, set（sets の今の行）,
//       session, target, progress, set_no, sets_total, countdown_left, rest_left, next_label, label, pause_reason
// 出来事: set_start（セットの準備に入った）, go（秒読みが終わり数え始めた）, set_done, rest_start, rest_end, session_done, countdown
// 動作: start（scope.row がメニューならそのメニュー、種目ならその種目だけ）, stop（終える）
// 土台の決め: 全身が枠に 1 秒入ったら自動で秒読みを始める（手が届かない距離のため。§10 P04）。
//             ev.pause / ev.resume（型が付ける一時停止ボタン）と ev.again（もう 1 セット）も聞く。
import { registerBlock } from '../core/registry.js';

registerBlock('recipe.set_progress', {
  primary: 'state',
  create(api) {
    const rt = api.runtime;
    const T = {
      menus: api.raw('menus'), items: api.raw('items'), exercises: api.raw('exercises'),
      sessions: api.raw('sessions'), sets: api.raw('sets'),
    };
    let st = 'idle', items = [], idx = 0, setNo = 1, session = null, setRow = null, exMap = {};
    let cdEnd = 0, cdShown = null, restEnd = 0, inFrameSince = null, pausedAt = 0, activeSince = 0;
    const out = (k, v) => api.set(k, v);

    function publish() {
      const item = items[idx] || null;
      const ex = item ? exMap[item.exercise_id] || null : null;
      out('state', st); out('active', st === 'active');
      out('item', item); out('ex', ex); out('session', session); out('set', setRow);
      out('set_no', setNo); out('sets_total', item?.sets ?? 0);
      out('label', ex?.name ?? '');
      out('items_total', items.length); out('item_no', idx + 1);
      let target = null;
      try { target = item ? api.get('target', { item, ex }) : null; } catch { /* 種目が無い */ }
      out('target', target == null ? null : Number(target));
    }

    function loadExercises() {
      exMap = {};
      for (const e of api.db.all(`SELECT * FROM "${T.exercises}"`, [], T.exercises)) exMap[e.id] = e;
    }

    function start(scope = {}) {
      loadExercises();
      const row = scope.row;
      let menu = null;
      if (row && api.db.has(T.menus) && api.db.get(T.menus, row.id)) menu = row;
      if (row && exMap[row.id]) {
        const spec = exMap[row.id].spec || {};
        items = [{ id: 'free', exercise_id: row.id, pos: 0, sets: 1, reps: spec.default_reps ?? null, hold_s: spec.default_hold_s ?? null, rest_s: 60 }];
      } else {
        if (!menu) menu = api.db.all(`SELECT * FROM "${T.menus}" ORDER BY last_used_at DESC NULLS LAST LIMIT 1`, [], T.menus)[0];
        if (!menu) { api.warn('メニューがありません'); return; }
        items = api.db.all(`SELECT * FROM "${T.items}" WHERE menu_id = ? ORDER BY pos`, [menu.id], T.items);
        api.db.update(T.menus, menu.id, { last_used_at: api.wall() });
      }
      if (!items.length) { api.warn('メニューに種目がありません'); return; }
      session = api.db.insert(T.sessions, { menu_id: menu?.id ?? null, started_at: api.wall() });
      idx = 0; setNo = 1;
      beginSet();
    }

    function beginSet() {
      st = 'ready'; inFrameSince = null; setRow = null;
      publish();
      api.signal('set_start', { item: items[idx], set_no: setNo });
    }

    function beginCountdown() {
      if (st !== 'ready') return;
      const secs = Math.max(1, Math.round(Number(api.get('countdown') ?? 5000) / 1000));
      st = 'countdown'; cdEnd = api.now() + secs * 1000; cdShown = null;
      publish();
    }

    function goActive() {
      st = 'active'; activeSince = api.now(); out('active_since', activeSince);
      const item = items[idx];
      setRow = api.db.insert(T.sets, { session_id: session.id, exercise_id: item.exercise_id, started_at: api.wall(), reps: 0, partial: 0 });
      rt.current[T.sets] = setRow;
      publish();
      api.signal('go', { set: setRow });
      api.exec('sound:start');
    }

    function finishSet() {
      if (!['active', 'paused'].includes(st)) return;
      const progress = Number(api.get('progress') ?? 0) || 0;
      const counter = [...rt.nodes.values()].find((n) => n.cfg.type === 'proc.rep_counter');
      const partial = counter?.out.partial ?? 0;
      const reps = api.db.all('SELECT AVG(score) AS s FROM reps WHERE set_id = ?', [setRow.id]).at(0);
      const ex = exMap[items[idx].exercise_id];
      setRow = api.db.update(T.sets, setRow.id, {
        reps: ex?.kind === 'hold' ? 0 : progress, partial,
        hold_ms: ex?.kind === 'hold' ? progress * 1000 : null,
        avg_score: reps?.s != null ? Math.round(reps.s) : null,
      });
      rt.current[T.sets] = setRow;
      st = 'summary';
      publish();
      api.signal('set_done', { set: setRow });
    }

    function hasNext() { return setNo < (items[idx]?.sets ?? 1) || idx < items.length - 1; }
    function nextLabel() {
      let i = idx, n = setNo + 1;
      if (n > (items[i]?.sets ?? 1)) { i++; n = 1; }
      const it = items[i]; if (!it) return '';
      return `${exMap[it.exercise_id]?.name ?? ''} ${n}セット目`;
    }

    function startRest(again = false) {
      if (!again && !hasNext()) { finishSession(); return; }
      if (again) { /* 同じ種目をもう 1 セット */ items[idx] = { ...items[idx], sets: Math.max(items[idx].sets, setNo + 1) }; }
      const sec = Number(items[idx]?.rest_s ?? Number(api.get('rest') ?? 60000) / 1000);
      st = 'rest'; restEnd = api.now() + sec * 1000;
      out('next_label', nextLabel());
      out('rest_left', sec);
      publish();
      api.signal('rest_start', { seconds: sec });
    }

    function endRest() {
      if (st !== 'rest') return;
      setNo++;
      if (setNo > (items[idx]?.sets ?? 1)) { idx++; setNo = 1; }
      if (idx >= items.length) { finishSession(); return; }
      api.signal('rest_end', {});
      beginSet();
    }

    function finishSession() {
      if (st === 'active' || st === 'paused') finishSet();
      if (session) {
        const n = api.db.all('SELECT SUM(reps) AS r FROM sets WHERE session_id = ?', [session.id])[0]?.r ?? 0;
        session = api.db.update(T.sessions, session.id, { ended_at: api.wall(), kcal: Math.round(n * 0.45 * 10) / 10 });
      }
      st = 'done';
      publish();
      api.signal('session_done', { session });
      st = 'idle';
      publish();
    }

    function pause(reason) { if (st === 'active') { st = 'paused'; pausedAt = api.now(); out('pause_reason', reason); publish(); api.signal('paused', { reason }); } }
    function resume() { if (st === 'paused') { st = 'active'; out('pause_reason', null); publish(); api.signal('resumed', {}); } }

    api.onAny(api.raw('start_on'), () => { if (st === 'ready') beginCountdown(); else if (st === 'paused') resume(); else if (st === 'rest') endRest(); });
    api.onAny(api.raw('pause_on'), (r) => pause(r));
    api.onAny(api.raw('resume_on'), () => { if (st === 'paused' && rt.ref(pauseSource()) !== false) resume(); });
    api.onAny(api.raw('next_on'), () => { if (st === 'rest') endRest(); else if (st === 'summary') startRest(); });
    api.onAny(api.raw('extend_on'), () => { if (st === 'rest') { restEnd += 30000; } });
    api.onAny(api.raw('finish_on'), () => { if (st === 'active' || st === 'paused') finishSet(); });
    api.onAny(api.raw('end_on'), () => finishSession());
    api.on('ev.pause', () => pause('ev.pause'));
    api.on('ev.resume', () => resume());
    api.on('ev.again', () => { if (st === 'summary') startRest(true); });

    // 枠外で止めた時は、枠に戻るまで再開しない
    function pauseSource() { const f = [...rt.nodes.values()].find((n) => n.cfg.type === 'proc.in_frame_check'); return f ? `${f.id}.in_frame` : null; }

    publish();
    return {
      actions: { start, stop: () => finishSession(), run: start },
      update(t) {
        if (st === 'ready') {
          const src = pauseSource();
          const inFrame = src ? rt.ref(src) === true : true;
          if (inFrame) { inFrameSince ??= t; if (t - inFrameSince >= 1000) beginCountdown(); }
          else inFrameSince = null;
        } else if (st === 'countdown') {
          const left = Math.ceil((cdEnd - t) / 1000);
          if (left !== cdShown && left > 0) {
            cdShown = left; out('countdown_left', left);
            api.signal('countdown', { n: left });
            if (left <= 3) api.exec(`speak:${left}`);
          }
          if (t >= cdEnd) { out('countdown_left', 0); goActive(); }
        } else if (st === 'active') {
          const progress = Number(api.get('progress') ?? 0) || 0;
          out('progress', progress);
          const target = Number(api.raw('target') ? api.runtime.resolve(api.raw('target'), { item: items[idx] }) : 0);
          if (target && progress >= target && t - activeSince > 300) finishSet();
        } else if (st === 'rest') {
          const left = Math.max(0, Math.ceil((restEnd - t) / 1000));
          out('rest_left', left);
          if (t >= restEnd) endRest();
        }
      },
    };
  },
});
