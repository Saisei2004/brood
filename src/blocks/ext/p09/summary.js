// 食事記録の集計と学習（DOM 非依存）。meal_log の時だけ動く（claim.js）。
//   proc.aggregate      source: meals / period: day → 見ている日（既定は今日）の合計・目標・区切りごと・一言の助言。日付の前後に動かせる
//                       source: meals / period: week → 7 日の棒・栄養の内訳・よく食べた物・要約の 1 文
//                       source: weights → 体重の点・7 日移動平均・目標
//   data.sample_collect 記録した料理の切り抜きを学習用の写真として積む（直した物は印つき）
//   output.pc           PC に送る→学習→Core ML に変換→端末に配置→「もう少し撮って」の依頼（PC 側の仕事の模擬）
import { claim } from './claim.js';
import { SLOTS, SLOT_LABEL, goalsOf, sumOf, ymd } from './food.js';

const WD = '日月火水木金土';
const hm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const comma = (n) => Math.round(n).toLocaleString('ja-JP');
const startOf = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
/** 日付の言い方: 今日・昨日・12月11日（木） */
export function dayLabel(ms, now) {
  const diff = Math.round((startOf(now) - startOf(ms)) / 86400000);
  const d = new Date(ms), md = `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`;
  return diff === 0 ? `今日・${md}` : diff === 1 ? `昨日・${md}` : md;
}

/** 一言の助言（ルール）。時刻に応じた目安（朝 25%・昼 60%・夕 95% までの累積）と比べ、いちばん足りない/多い栄養を 1 つだけ言う */
function adviceFor(tot, goal, now, count, past = false) {
  if (!count) return '';
  const h = new Date(now).getHours();
  const pace = past ? 1 : h < 10.5 ? 0.25 : h < 15 ? 0.6 : h < 21 ? 0.95 : 1;
  if (past) return tot.kcal > goal.kcal ? `目標を${comma(tot.kcal - goal.kcal)} kcal超えた日でした。` : `目標内の日でした（残り${comma(goal.kcal - tot.kcal)} kcal）。`;
  if (tot.kcal > goal.kcal) return `目標を${comma(tot.kcal - goal.kcal)} kcal超えました。明日の朝で調整できます。`;
  const ratio = { p: tot.p / (goal.p * pace), f: tot.f / (goal.f * pace) };
  if (ratio.f > 1.3) return '脂質がやや多めです。次の食事は揚げ物を控えると整います。';
  const leftP = Math.round(goal.p - tot.p);
  if (leftP > 0) return `たんぱく質はあと${leftP} gです。`;
  return `残りは${comma(goal.kcal - tot.kcal)} kcalです。`;
}

claim('proc.aggregate', {
  primary: 'value',
  create(api) {
    const rt = api.runtime, db = api.db, src = api.raw('source'), period = api.raw('period');
    let key = '';
    // 見ている日（今日から何日前か。0 = 今日）。今日の画面の日付の前後・暦で変える
    let back = 0;
    const changed = () => {
      const k = [db.versions.meals, db.versions.meal_items, db.versions.weights, rt.settings.goal_kcal, rt.settings.target_kg, ymd(rt.now()), back].join('|');
      if (k === key) return false; key = k; return true;
    };
    function today() {
      const now = rt.now(), view = startOf(now) - back * 86400000, date = ymd(view), goal = goalsOf(rt.settings);
      const meals = db.all('SELECT * FROM meals WHERE date = ? ORDER BY at', [date], 'meals');
      const tot = sumOf(meals);
      const slots = SLOTS.map((s) => {
        const ms = meals.filter((m) => m.slot === s);
        if (!ms.length) return { slot: s, date, label: SLOT_LABEL[s], empty: true, kcal: 0, title: SLOT_LABEL[s] };
        const items = db.all(`SELECT * FROM meal_items WHERE meal_id IN (${ms.map(() => '?').join(',')}) ORDER BY created_at`, ms.map((m) => m.id), 'meal_items');
        const names = items.map((i) => i.name.replace(/（.*?）/g, ''));
        const photo = ms.find((m) => m.scene);
        return { slot: s, date, label: SLOT_LABEL[s], empty: false, meal_id: ms[0].id, at: ms[0].at, time: hm(ms[0].at), kcal: Math.round(sumOf(ms).kcal), count: items.length,
          names: names.length > 3 ? `${names.slice(0, 3).join('・')} ほか${names.length - 3}品` : names.join('・'), scene: photo?.scene || null, method: ms[0].method, title: `${SLOT_LABEL[s]}　${hm(ms[0].at)}` };
      });
      Object.assign(api.out, { value: tot.kcal, kcal: tot.kcal, p: tot.p, f: tot.f, c: tot.c, salt: tot.salt, goal, left: goal.kcal - tot.kcal, slots, count: meals.length,
        advice: adviceFor(tot, goal, now, meals.length, back > 0), date, view, back, is_today: back === 0, date_label: dayLabel(view, now), can_prev: back < 60 });
    }
    function week() {
      const now = rt.now(), goal = goalsOf(rt.settings);
      const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const ms = d0.getTime() - i * 86400000, date = ymd(ms);
        const meals = db.all('SELECT * FROM meals WHERE date = ?', [date], 'meals');
        const t = sumOf(meals);
        const d = new Date(ms);
        days.push({ date, label: i === 0 ? '今日' : WD[d.getDay()], kcal: t.kcal || null, p_kcal: Math.round(t.p * 4), f_kcal: Math.round(t.f * 9), c_kcal: Math.round(t.c * 4), p: t.p, f: t.f, c: t.c, n: meals.length, sample: meals.some((m) => m.sample), today: i === 0 });
      }
      const full = days.filter((d) => d.n && !d.today);
      const avg = full.length ? full.reduce((a, d) => a + d.kcal, 0) / full.length : null;
      const within = full.filter((d) => d.kcal <= goal.kcal).length;
      const items = db.all(`SELECT name, COUNT(*) AS n, SUM(kcal) AS kcal FROM meal_items WHERE meal_id IN (SELECT id FROM meals WHERE date >= ?) GROUP BY name ORDER BY n DESC, kcal DESC LIMIT 5`, [days[0].date]);
      const pfc = full.reduce((a, d) => ({ p: a.p + d.p_kcal, f: a.f + d.f_kcal, c: a.c + d.c_kcal }), { p: 0, f: 0, c: 0 });
      const all = pfc.p + pfc.f + pfc.c || 1;
      const ratio = { p: Math.round(pfc.p / all * 100), f: Math.round(pfc.f / all * 100), c: Math.round(pfc.c / all * 100) };
      const summary = avg == null ? '1日分たまると、ここに週のまとめが出ます。' : `この${full.length}日の平均は${comma(avg)} kcal。目標内の日は${full.length}日のうち${within}日でした。`;
      Object.assign(api.out, { value: avg, avg, days, within, recorded: full.length, top: items.map((x) => ({ name: x.name, n: x.n, kcal: Math.round(x.kcal) })), ratio, summary, goal, sample: days.some((d) => d.sample) });
    }
    function weights() {
      const now = rt.now(), target = Number(rt.settings.target_kg) || 69;
      const rows = db.all('SELECT * FROM weights ORDER BY at', [], 'weights');
      const days = rows.slice(-28).map((r, i, a) => {
        const win = a.slice(Math.max(0, i - 6), i + 1);
        const d = new Date(r.at);
        return { label: `${d.getMonth() + 1}/${d.getDate()}`, kg: r.kg, avg7: Math.round(win.reduce((s, x) => s + x.kg, 0) / win.length * 10) / 10, sample: !!r.sample };
      });
      const last = days.at(-1), prev = days.at(-8);
      Object.assign(api.out, { value: last?.avg7 ?? null, latest: last?.kg ?? null, avg7: last?.avg7 ?? null, delta: last && prev ? Math.round((last.avg7 - prev.avg7) * 10) / 10 : null, target, days, sample: days.some((d) => d.sample), at: rows.at(-1)?.at ?? null, today_logged: rows.some((r) => ymd(r.at) === ymd(now)) });
    }
    const run = () => { if (!changed()) return; if (src === 'weights') weights(); else if (period === 'week') week(); else today(); };
    const go = (b) => { back = Math.max(0, Math.min(60, Math.round(b))); key = ''; run(); };
    return { update: run, actions: {
      run: () => { key = ''; run(); },
      // 日付の前後（scope.d: -1 = 前の日・+1 = 次の日）・暦から選ぶ（scope.date: "YYYY-MM-DD"）・今日に戻る
      shift: (s) => go(back - (Number(s?.d) || 0)),
      pick: (s) => { const t = Date.parse(`${s?.date}T00:00:00`); if (Number.isFinite(t)) go((startOf(rt.now()) - t) / 86400000); },
      today: () => go(0),
    } };
  },
});

claim('data.sample_collect', {
  primary: 'pending',
  create(api) {
    const db = api.db, table = api.raw('table') || 'samples';
    let v = -1;
    api.onFrom((p) => {
      for (const it of p?.items || []) db.insert(table, { food: it.food, meal_id: p.meal_id, corrected: !!it.corrected, status: 'pending' });
    });
    return {
      update() {
        if (db.versions[table] === v) return; v = db.versions[table];
        const n = (s) => db.all(`SELECT COUNT(*) AS n FROM "${table}" WHERE status = ?`, [s])[0].n;
        api.set('pending', n('pending')); api.set('corrected', db.all(`SELECT COUNT(*) AS n FROM "${table}" WHERE status = 'pending' AND corrected = 1`)[0].n);
        api.set('used', n('used') + n('sent'));
      },
    };
  },
});

claim('output.pc', {
  primary: 'stage',
  create(api) {
    const rt = api.runtime, db = api.db, o = api.out;
    Object.assign(o, { stage: 0, state: 'idle', progress: 0, detail: '', epoch: 0, epochs: 12, acc: null, sent: 0, version: null, finished_at: null });
    let t0 = 0, n = 0, base = null;
    // 学習用の写真の状態をまとめて変える（変更の知らせを出すため、1 行だけ update を通す）
    const setStatus = (from, to) => { db.all('UPDATE samples SET status = ? WHERE status = ?', [to, from]); const one = db.all('SELECT id FROM samples LIMIT 1')[0]; if (one) db.update('samples', one.id, {}); };
    const T = { send: 2600, train: 7200, deploy: 2200 };
    function finish() {
      const prev = db.all('SELECT * FROM models ORDER BY created_at DESC', [], 'models');
      const vnum = prev.filter((m) => /^v\d+$/.test(m.version)).length + 2;
      for (const m of prev) if (m.active) db.update('models', m.id, { active: false });
      const total = (prev[0]?.n || 0) + n;
      db.insert('models', { version: `v${vnum}`, top1: o.acc, n: total, active: true, deployed_at: rt.now() });
      setStatus('sent', 'used');
      // PC の AI が、写真の少ない料理を選んで追加の撮影を頼む
      const counts = Object.fromEntries(db.all("SELECT food, COUNT(*) AS n FROM samples GROUP BY food").map((r) => [r.food, r.n]));
      const cands = [['hijiki', 'ひじきの煮物'], ['ohitashi', 'ほうれん草のおひたし'], ['karaage', '鶏のから揚げ'], ['tamagoyaki', '卵焼き']]
        .filter(([f]) => !db.all("SELECT id FROM data_requests WHERE food = ? AND status = 'open'", [f]).length)
        .sort((a, b) => (counts[a[0]] || 0) - (counts[b[0]] || 0)).slice(0, 1);
      for (const [food, name] of cands) db.insert('data_requests', { food, name, need: Math.max(4, 12 - (counts[food] || 0)), got: 0, status: 'open' });
      Object.assign(o, { stage: 4, state: 'done', progress: 1, version: `v${vnum}`, finished_at: rt.now(), detail: '新しい判定に入れ替えました' });
      api.signal('deployed', { version: o.version, top1: o.acc });
      api.exec('toast:新しい判定に入れ替えました');
    }
    return {
      update() {
        if (o.state === 'idle' || o.state === 'done') return;
        const dt = api.now() - t0;
        if (dt < T.send) { o.stage = 1; o.state = 'sending'; o.progress = dt / T.send; o.detail = `${Math.round(n * o.progress)}/${n}枚を送っています`; }
        else if (dt < T.send + T.train) {
          if (o.state === 'sending') setStatus('pending', 'sent');
          o.stage = 2; o.state = 'training';
          const p = (dt - T.send) / T.train; o.progress = p;
          o.epoch = Math.min(o.epochs, Math.floor(p * o.epochs) + 1);
          o.acc = Math.round((base + (0.885 - base) * (1 - Math.exp(-4 * p))) * 1000) / 1000;
          o.detail = `PCで仕上げています（${o.epoch}/${o.epochs}）`;
        } else if (dt < T.send + T.train + T.deploy) { o.stage = 3; o.state = 'deploying'; o.progress = (dt - T.send - T.train) / T.deploy; o.detail = '端末の判定を入れ替えています'; }
        else finish();
      },
      actions: {
        run() {
          if (o.state !== 'idle' && o.state !== 'done') return;
          n = db.all("SELECT COUNT(*) AS n FROM samples WHERE status = 'pending'")[0].n;
          if (!n) { api.exec('toast:送る写真がありません'); return; }
          base = db.all('SELECT top1 FROM models WHERE active = 1')[0]?.top1 ?? 0.6;
          Object.assign(o, { state: 'sending', stage: 1, progress: 0, sent: n, epoch: 0, acc: base, detail: '' });
          t0 = api.now();
          api.signal('started', { n });
        },
      },
    };
  },
});
