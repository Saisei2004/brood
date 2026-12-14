// ペルソナ p04（姿勢トレ pose_fitness）専用の処理系の部品の入口。この担当だけが編集する。
// 土台の部品を pose_fitness の時だけ包む（registerBlock の { app }）。Node の試験でも動く（DOM を使わない）。
//   - proc.cue_scheduler: 指摘を「聞いてすぐ直せる言葉」に言い換える（§13.3）。状態の言葉は detail に残す
//   - recipe.set_progress: 出口 sets_left（このメニューの残りのセット数）を足す（結果の「メニューを終える（残りNセット）」）
//   - recipe.history: 履歴を「その日のメニュー 1 行」にまとめた画面にする（押すとセットの内訳）。メニューを終えた時のまとめ（history_done）も作る
//   - input.camera: 腕立て伏せ・プランクの時は、映像の人物を床の種目の動きにする（p04/sim.js。録画はスクワットだけのため）
//   - proc.form_rules: 種目の規則に angle_min（角度が小さすぎる＝腕立ての腰の落ち）を足す
//   - proc.hold_timer: 出口 holding（今、姿勢を保てているか）を足す（プランクの時計が止まったことを画面と声で知らせる）
import { registerBlock, getBlock } from '../../core/registry.js';
import { joint, tiltFromVertical } from '../_pose.js';
import { pushupPose, plankPose } from './p04/sim.js';

const APP = 'pose_fitness';

// 状態を言う指摘 → 体を直す言葉（主）。元の文（状態）は detail に回す。もともと直し方の文（「もう少し深く」など）はそのまま
const REPHRASE = {
  '膝が前に出ています': 'お尻を後ろに引いてください',
  'お尻が落ちています': 'お尻を上げて、体をまっすぐに',
};
const spNode = (rt) => [...rt.nodes.values()].find((n) => n.cfg.type === 'recipe.set_progress');
const nodeOf = (rt, type) => [...rt.nodes.values()].find((n) => n.cfg.type === type);

// プランクの崩れ（holder.broken）は中身に文が無い。腰が肩と足首を結ぶ線より上か下かで、直す向きを言う
function holdBreakCue(rt) {
  const p = nodeOf(rt, 'proc.smooth')?.out.person;
  const sh = joint(p, 'shoulder', 'left'), hip = joint(p, 'hip', 'left'), an = joint(p, 'ankle', 'left');
  if (!sh || !hip || !an) return { rule: 'hold', message: '体をまっすぐに戻してください' };
  const u = (hip.x - sh.x) / ((an.x - sh.x) || 1e-6);
  const lineY = sh.y + (an.y - sh.y) * u;
  return hip.y < lineY ? { rule: 'hold_high', message: 'お尻を下げてください', detail: 'お尻が上がって、時計を止めました' }
    : { rule: 'hold_low', message: 'お尻を上げてください', detail: 'お尻が落ちて、時計を止めました' };
}

registerBlock('proc.cue_scheduler', {
  primary: 'current',
  create(api) {
    const last = new Map();
    let clearAt = 0;
    api.set('current', null); api.set('detail', null);
    api.onFrom((p, ref) => {
      if (String(ref).endsWith('.broken')) p = holdBreakCue(api.runtime);
      if (!p || !p.message) return;
      const t = api.now();
      if (t - (last.get(p.rule) ?? -1e9) < 10000) return;
      last.set(p.rule, t);
      const say = REPHRASE[p.message] || p.message;
      const detail = p.detail || (say !== p.message ? p.message : null);
      api.set('current', say); api.set('detail', detail); api.set('rule', p.rule);
      clearAt = t + 3000;
      api.signal('say', { text: say, rule: p.rule });
    });
    return { update(t) { if (clearAt && t >= clearAt) { clearAt = 0; api.set('current', null); api.set('detail', null); } } };
  },
}, { app: APP });

registerBlock('recipe.set_progress', {
  create(api) {
    const inner = getBlock('recipe.set_progress').create(api);
    let lastKey = '';
    const left = () => {
      const o = api.out || {};
      const st = o.state;
      if (!st || st === 'idle' || st === 'done') return 0;
      const s = o.session, item = o.item;
      if (!item) return 0;
      const here = Math.max(0, (item.sets ?? 1) - (o.set_no ?? 1));
      if (!s?.menu_id) return here;
      const items = api.db.all('SELECT sets FROM menu_items WHERE menu_id = ? ORDER BY pos', [s.menu_id]);
      const idx = (o.item_no ?? 1) - 1;
      return here + items.slice(idx + 1).reduce((a, r) => a + (r.sets ?? 1), 0);
    };
    // 声の案内（2m 先で画面を見ていない前提）: 種目が変わる時の置き方、休憩の残り、延長、プランクの残り
    const say = (s) => api.exec(`speak:${s}`);
    let prev = {}, holdUntil = 0;
    api.set('placing_left', 0);
    return {
      ...inner,
      update(t, dt) {
        const o0 = api.out || {};
        // 種目が変わった最初のセットは、置き直す時間（8 秒）だけ自動の開始を待つ。「スタート」と言えばすぐ始まる
        const placing = o0.state === 'ready' && t < holdUntil;
        if (!placing) inner.update?.(t, dt);
        const o = api.out || {};
        const pl = o.state === 'ready' && t < holdUntil ? Math.ceil((holdUntil - t) / 1000) : 0;
        if (pl !== o.placing_left) api.set('placing_left', pl);
        const key = `${o.state}|${o.set_no}|${o.item_no}|${o.session?.id}`;
        if (key !== lastKey) {
          lastKey = key; api.set('sets_left', left());
          const sp = o.ex?.spec || {};
          if (o.state === 'ready' && o.set_no === 1) {
            const changed = (o.item_no ?? 1) > 1;
            if (changed) holdUntil = t + 8000;
            if (sp.placement) say(`${changed ? '次は' : ''}${o.label}。${sp.placement}`);
          }
          if (o.state === 'rest' && prev.state !== 'rest') say(`休憩${o.rest_left}秒です`);
        }
        if (o.state !== 'ready') holdUntil = 0;
        if (o.state === 'rest' && prev.state === 'rest') {
          const a = prev.rest_left, b = o.rest_left;
          if (b > a + 5) say(`${b - a > 20 ? '30' : b - a}秒延長します`);
          else if (b !== a && b === 10) say('あと10秒');
          else if (b !== a && b >= 1 && b <= 3) say(String(b));
        }
        if (o.state === 'active' && o.ex?.kind === 'hold' && o.target) {
          const rem = o.target - (Number(o.progress) || 0);
          if (rem !== prev.rem) {
            if (rem === 15 && o.target >= 25) say('あと15秒');
            else if (rem >= 1 && rem <= 5) say(String(rem));
          }
          prev.rem = rem;
        } else prev.rem = null;
        prev.state = o.state; prev.rest_left = o.rest_left;
      },
    };
  },
}, { app: APP });

registerBlock('recipe.history', {
  create(api) {
    const id = api.id;
    return {
      screens: () => ({
        [id]: { type: 'stack', template: 'T01', recipe: id, body: [{ type: 'ui._p04_history', table: api.raw('table') }] },
        [`${id}_session`]: { type: 'stack', template: 'T01', recipe: id, detail: true, title: '', body: [{ type: 'ui._p04_session' }] },
        // メニューを終えた時のまとめ（規則 sets.session_done → go:history_done）
        [`${id}_done`]: { type: 'stack', template: 'T11', recipe: id, title: '', body: [{ type: 'ui._p04_done' }, { type: 'ui.button', label: '完了', role: 'primary', tap: `go:${id}` }] },
      }),
    };
  },
}, { app: APP });

// ---------- 床の種目の模擬の映像 ----------
registerBlock('input.camera', {
  create(api) {
    const inner = getBlock('input.camera').create(api);
    return {
      ...inner,
      update(t, dt) {
        inner.update?.(t, dt);
        const sp = spNode(api.runtime)?.out;
        const slug = sp?.ex?.slug;
        if (slug !== 'pushup' && slug !== 'plank') return;
        if (!['ready', 'countdown', 'active', 'paused'].includes(sp.state)) return;
        const since = sp.state === 'active' || sp.state === 'paused' ? sp.active_since : null;
        const tt = since == null ? null : t - since;
        const kp = slug === 'pushup' ? pushupPose(tt) : plankPose(tt, sp.set_no);
        const f = api.out.frame || {};
        api.set('frame', { ...f, person: kp, people: [{ id: 1, kp }] });
      },
    };
  },
}, { app: APP });

// ---------- フォームの規則: angle_min を足す（ほかは土台と同じ）----------
registerBlock('proc.form_rules', {
  primary: 'joint_status',
  create(api) {
    const firedThisRep = new Set();
    const fixUntil = {};
    let repIdx = 0, prevHolding = null;
    const counterId = () => { const r = api.fromRefs().find((x) => String(x).endsWith('.rep')); return r ? String(r).split('.')[0] : 'counter'; };
    api.onFrom((p, ref) => { if (String(ref).endsWith('.rep')) { repIdx = p.idx; firedThisRep.clear(); } });
    api.on(`${counterId()}.partial`, (p) => {
      const rule = (api.get('rules') || []).find((r) => r.kind === 'partial');
      if (rule) violate(rule, p.min_angle, p.idx);
    });
    function violate(rule, value, idx) {
      if (firedThisRep.has(rule.id)) return;
      firedThisRep.add(rule.id);
      fixUntil[rule.joint || 'knee'] = api.now() + 1800;
      api.emit('violations', { rule: rule.id, value: Math.round(value * 10) / 10, rep_idx: idx ?? repIdx + 1, message: rule.message, priority: rule.priority || 'posture' });
    }
    return {
      update(t) {
        const rt = api.runtime;
        const rules = api.get('rules') || [];
        const anglesNode = String(api.fromRefs()[0]).split('.')[0];
        const side = rt.ref(`${anglesNode}.side`) || 'left';
        const an = rt.nodes.get(anglesNode);
        const f = an?.cfg.from; const person = rt.ref(Array.isArray(f) ? f[0] : f);
        const depth = rt.ref(`${counterId()}.depth`) ?? 0;
        for (const r of rules) {
          if (depth <= 0.6) break;
          if (r.kind === 'shank_tilt' && person) {
            const v = tiltFromVertical(joint(person, 'knee', side), joint(person, 'ankle', side));
            if (v != null && v > r.max) violate(r, v);
          } else if (r.kind === 'angle_max' || r.kind === 'angle_min') {
            const v = rt.ref(`${anglesNode}.${r.angle}`);
            if (v != null && (r.kind === 'angle_max' ? v > r.max : v < r.min)) violate(r, v);
          }
        }
        // プランクで時計が止まっている間は、腰を直す所として赤く
        // 崩れた瞬間は指摘として記録する（結果の「時計が止まった N 回」と履歴の内訳に出る）
        const hold = nodeOf(rt, 'proc.hold_timer');
        const holding = hold?.out.holding;
        if (hold && holding === false && spNode(rt)?.out.state === 'active') {
          fixUntil.hip = t + 200;
          if (prevHolding === true) { const b = holdBreakCue(rt); api.emit('violations', { rule: b.rule, value: 0, rep_idx: null, message: b.message, detail: b.detail, priority: 'posture' }); }
        }
        prevHolding = holding;
        const status = {};
        for (const j of ['shoulder', 'elbow', 'hip', 'knee', 'ankle']) status[j] = (fixUntil[j] || 0) > t ? 'fix' : 'good';
        api.set('joint_status', status);
      },
    };
  },
}, { app: APP });

// ---------- 保持の時間: 出口 holding を足す ----------
registerBlock('proc.hold_timer', {
  primary: 'elapsed',
  create(api) {
    // 一時停止（声・枠外）で enabled が偽になっても、同じセットの中は時間を 0 に戻さない
    let ms = 0, holding = null, setId = null;
    api.set('elapsed', 0); api.set('holding', null);
    return {
      update(t, dt) {
        const sid = spNode(api.runtime)?.out.set?.id ?? null;
        if (sid !== setId) { setId = sid; ms = 0; api.set('elapsed', 0); }
        if (!api.enabled()) { holding = null; api.set('holding', null); return; }
        let cond = api.get('condition');
        let ok = true;
        try { if (typeof cond === 'string') cond = api.runtime.resolve(cond); ok = cond == null ? true : !!cond; } catch { ok = false; }
        if (ok) ms += dt;
        if (holding && !ok) api.signal('broken', { at: ms });
        holding = ok;
        api.set('holding', ok);
        api.set('elapsed', Math.floor(ms / 1000));
      },
    };
  },
}, { app: APP });
