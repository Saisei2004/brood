// 処理系の部品: output.device_control（家電操作。SwitchBot・HomeKit・PC。経路の選び方と再送は中で）。ペルソナ 10。
// 模擬: 命令は経路ごとの遅れ（model.LATENCY）のあとで機器の状態（devices.state）に反映する。
//   - 送信中に同じ機器を押しても送らない（連打の防止）。詳細の操作は最後の値にまとめて送る
//   - spec.fail_first の回数だけ「ハブが応答しない」で失敗し、元の状態に戻る
//   - reach が unreachable の機器には送らない（場面では「応答なし」として履歴に残す）
//   - 場面は 0.3 秒ずつずらして送る。undo で、まだ送っていない物は取り消し、送った物は元の値に戻す
//   - 自動実行（automations）: 時刻・帰宅・室温（下回って N 分続いたら）を見て動かす。動いた理由を履歴に残す
//   - 録画の touch（dev:<slug> / scene:<slug> / undo）を押した事として再生する（試験用）
//   - リモコンの写真から操作画面を作る流れ（撮る → ぼかす → 送る → ボタンを読む → 命令と照合 → 下書き）
//   - 声の操作: 画面（ui の声のシート）が意図を確かめてから send する。録画の speech は試験用にそのまま意図に直して送る
//     （確認の要る操作・曖昧な指示は送らない）
//   - PC のスリープ・シャットダウンは 5 秒待ってから送る（その間に取り消せる。PC 側にも数え下げが出る想定）
// 出口: pending / flash / sent / failed / ignored / unreachable_taps / undone / auto_runs / lit / last_scene / scan / state /
//       countdown / voice_sent / voice_unclear / voice_asked / voice_refused
// 動作（call:<id>.<名前>）: tap send scene undo retry timer auto_toggle auto_save arrive scene_save scan_start scan_shoot scan_save scan_cancel
import { registerBlock } from '../../../core/registry.js';
import { kindOf, describe, fullName, route, ROUTE, latencyOf, sceneCommands, triggerText, parseVoice } from './model.js';

const STAGGER = 300;
const FAIL_MS = 1600;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const COUNTDOWN = 5000;

registerBlock('output.device_control', {
  primary: 'state',
  create(api) {
    const db = () => api.db;
    const out = api.out;
    Object.assign(out, { state: 'idle', pending: {}, flash: {}, sent: 0, failed: 0, ignored: 0, unreachable_taps: 0, undone: 0, auto_runs: 0, lit: 0, last_scene: null, scan: null, version: 0, timers: {}, countdown: {}, voice_sent: 0, voice_unclear: 0, voice_asked: 0, voice_refused: 0 });
    const waiters = {};       // slug -> [{set, meta}]（送信中に来た詳細の操作・場面・取り消し）
    const fails = {};         // slug -> 失敗させた回数
    let queue = [];           // 場面のずらし送り [{at, slug, set, meta, sceneKey}]
    const episodes = {};      // 自動実行 id -> {since, fired}
    let lastWall = null, lastAutoCheck = -1e9, touchIdx = 0, speechIdx = 0;

    const devs = () => db().all('SELECT * FROM "devices" ORDER BY pos', [], 'devices');
    const dev = (slug) => db().all('SELECT * FROM "devices" WHERE slug = ?', [slug], 'devices')[0] || null;
    const bump = () => { out.version++; out.state = Object.keys(out.pending).length ? 'sending' : 'idle'; countLit(); api.signal('changed', {}); };
    const countLit = () => { out.lit = devs().filter((d) => d.kind === 'light' && d.state?.power && d.reach !== 'unreachable').length; };
    countLit();

    /** 1 台に命令を出す。返り値: sent | busy | queued | unreachable | none */
    function issue(slug, set, meta = {}) {
      const d = dev(slug);
      if (!d || !set || !Object.keys(set).length) return 'none';
      if (d.reach === 'unreachable') {
        if (meta.source === 'tap') { out.unreachable_taps++; bump(); return 'unreachable'; }
        db().insert('commands', { dev: slug, name: fullName(d), what: meta.what || describe(d, set), status: 'skipped', source: meta.source || 'tap', via: ROUTE[route(d)], reason: `${d.spec?.hub || 'ハブ'}が応答しません`, scene: meta.scene || null, auto: meta.auto || null, why: meta.why || null });
        return 'unreachable';
      }
      if (out.pending[slug]) {
        if (meta.source === 'tap') { out.ignored++; bump(); return 'busy'; }
        const w = (waiters[slug] ||= []);
        if (meta.source === 'detail' && w.length && w.at(-1).meta.source === 'detail') w.at(-1).set = { ...w.at(-1).set, ...set };
        else w.push({ set, meta });
        return 'queued';
      }
      const before = d.state || {};
      const prev = {};
      for (const k of Object.keys(set)) prev[k] = before[k];
      const row = db().insert('commands', { dev: slug, name: fullName(d), what: meta.what || describe(d, set, before), status: 'sending', source: meta.source || 'tap', via: ROUTE[route(d)], scene: meta.scene || null, auto: meta.auto || null, why: meta.why || null });
      const failing = (d.spec?.fail_first ?? 0) > (fails[slug] ?? 0);
      const ms = failing ? FAIL_MS : latencyOf(d) + (d.kind === 'curtain' && 'pos' in set ? 1800 : 0);
      out.pending[slug] = { set, prev, since: api.now(), until: api.now() + ms, cmd: row.id, meta };
      delete out.flash[slug];
      out.sent++;
      api.after(ms, () => complete(slug, !failing, ms));
      bump();
      return 'sent';
    }

    function complete(slug, ok, ms) {
      const p = out.pending[slug];
      if (!p) return;
      delete out.pending[slug];
      const d = dev(slug);
      if (ok && d) {
        db().update('devices', d.id, { state: { ...(d.state || {}), ...p.set } });
        db().update('commands', p.cmd, { status: 'ok', ms });
        if (p.meta.scene && out.last_scene && out.last_scene.key === p.meta.sceneKey) out.last_scene.done.push({ slug, prev: p.prev });
      } else {
        fails[slug] = (fails[slug] ?? 0) + 1;
        out.failed++;
        const hub = d?.spec?.ir ? `${d.room}のハブ` : 'ハブ';
        db().update('commands', p.cmd, { status: 'failed', ms, reason: `${hub}が応答しませんでした` });
        out.flash[slug] = { text: '届きませんでした', until: api.now() + 4500, reason: `${hub}が応答しませんでした。もう一度押すと送り直します` };
        api.effect({ type: 'haptic', arg: 'error' });
      }
      const next = waiters[slug]?.shift();
      bump();
      if (next) issue(slug, next.set, next.meta);
    }

    // ---- 場面 ----
    function runScene(sc, meta = {}) {
      if (!sc) return;
      const all = devs();
      const cmds = sceneCommands(sc.actions, all);
      const key = `${sc.slug}:${api.now()}`;
      const skipped = cmds.filter((c) => c.dev.reach === 'unreachable');
      out.last_scene = { key, slug: sc.slug, name: sc.name, t: api.now(), done: [], undone: false, skipped: skipped.map((c) => fullName(c.dev)), total: cmds.length };
      cmds.forEach((c, i) => queue.push({ at: api.now() + i * STAGGER + (c.delay || 0) * 1000, slug: c.dev.slug, set: c.set, meta: { ...meta, source: meta.source || 'scene', scene: sc.name, sceneKey: key } }));
      api.signal('scene', { name: sc.name, count: cmds.length, skipped: out.last_scene.skipped });
      bump();
    }

    function undo() {
      const ls = out.last_scene;
      if (!ls || ls.undone) return;
      ls.undone = true;
      // まだ送っていない物は送らない
      const cancelled = queue.filter((q) => q.meta.sceneKey === ls.key);
      queue = queue.filter((q) => q.meta.sceneKey !== ls.key);
      // 送信中の物は、終わってから戻す（待ち行列に入れる）。送り終えた物はすぐ戻す
      for (const [slug, p] of Object.entries(out.pending)) if (p.meta.sceneKey === ls.key) (waiters[slug] ||= []).push({ set: p.prev, meta: { source: 'undo', scene: ls.name } });
      for (const d of ls.done) issue(d.slug, d.prev, { source: 'undo', scene: ls.name });
      out.undone++;
      api.signal('reverted', { name: ls.name, cancelled: cancelled.length });
      bump();
    }

    // ---- 自動実行 ----
    function fire(a, why) {
      const act = a.action || {};
      let result = '';
      if (act.scene) { const sc = db().all('SELECT * FROM "scenes" WHERE slug = ?', [act.scene], 'scenes')[0]; runScene(sc, { source: 'auto', auto: a.name, why }); result = `${sc?.name ?? ''}を実行`; }
      else if (act.dev) { const d = dev(act.dev); issue(act.dev, act.set, { source: 'auto', auto: a.name, why }); result = d ? `${fullName(d)}を${describe(d, act.set)}` : ''; }
      db().insert('automation_runs', { name: a.name, why, result });
      db().update('automations', a.id, { last_run: api.wall() });
      out.auto_runs++;
      api.effect({ type: 'notify', text: `${a.name}: ${result}` });
      // 画面を見ていても気づけるよう、なぜ・何をしたかの 1 文をトーストでも出す（通知は設定でオンにした時だけ）
      const tr = a.trigger || {};
      // トーストは 2 行に収める: 部屋が同じなら機器名だけ（「寝室が冷えたので、エアコンを暖房20℃で入れました」）
      const sd = tr.kind === 'temp' ? dev(tr.dev) : null;
      // 右上のボタンが 2 つあるとトーストは狭い。しきい値の数字は履歴に任せ、ここは「冷えたので」の 1 語にする
      const feel = tr.metric === 'hum' ? (tr.below != null ? '乾いた' : '湿ってきた') : tr.below != null ? '冷えた' : '暑くなった';
      const because = sd ? `${sd.room || sd.name}が${feel}ので、` : tr.kind === 'time' ? `${tr.at}になったので、` : tr.kind === 'arrive' ? '家に近づいたので、' : '';
      const td = act.dev ? dev(act.dev) : null;
      const short = td && sd && td.room === sd.room ? `${td.name}を${describe(td, act.set)}` : result;
      api.effect({ type: 'toast', text: `${because}${past(short)}`, icon: 'clock' });
      api.signal('auto', { name: a.name, why, result });
    }

    function checkAutos() {
      const autos = db().all('SELECT * FROM "automations" WHERE enabled = 1', [], 'automations');
      const wall = api.wall();
      for (const a of autos) {
        const tr = a.trigger || {};
        if (tr.kind === 'temp') {
          const s = dev(tr.dev)?.state;
          const val = tr.metric === 'hum' ? s?.hum : s?.temp;
          if (val == null) continue;
          const cond = tr.below != null ? val < tr.below : val > tr.above;
          const ep = (episodes[a.id] ||= { since: null, fired: false });
          if (!cond) { ep.since = null; ep.fired = false; continue; }
          if (ep.since == null) ep.since = api.now();
          if (!ep.fired && api.now() - ep.since >= tr.for_min * 60000) {
            ep.fired = true;
            const u = tr.metric === 'hum' ? '%' : '℃';
            fire(a, `${dev(tr.dev)?.name}${tr.metric === 'hum' ? 'の湿度' : ''}が${tr.below ?? tr.above}${u}を${tr.below != null ? '下回って' : '上回って'}${tr.for_min}分続いた（${tr.metric === 'hum' ? Math.round(val) : val.toFixed(1)}${u}）`);
          }
        } else if (tr.kind === 'time' && lastWall != null) {
          const [hh, mm] = String(tr.at).split(':').map(Number);
          const d = new Date(wall); d.setHours(hh, mm, 0, 0);
          const day = DAYS[d.getDay()];
          if (d.getTime() > lastWall && d.getTime() <= wall && (!tr.days?.length || tr.days.includes(day))) fire(a, triggerText(tr));
        }
      }
      lastWall = wall;
    }

    // ---- リモコンの写真から ----
    const SCAN_STEPS = [['blur', 700], ['send', 900], ['read', 1700], ['match', 1200]];
    function scanAdvance(i) {
      if (!out.scan || out.scan.phase === 'aim') return;
      if (i >= SCAN_STEPS.length) { out.scan = { ...out.scan, phase: 'draft', result: scanResult() }; bump(); return; }
      out.scan = { ...out.scan, phase: SCAN_STEPS[i][0], step: i };
      bump();
      const token = out.scan.token;
      api.after(SCAN_STEPS[i][1], () => { if (out.scan?.token === token) scanAdvance(i + 1); });
    }
    function scanResult() {
      // 模擬の VLM の下書き: 写真の中のボタンの位置と文字、ハブの赤外線の辞書（このメーカーのオーディオ）との照合
      const k = (label, x, y, w, h, code, o = {}) => ({ label, x, y, w, h, code, ...o });
      return {
        maker: '型番 RC-A70 に似たリモコン（オーディオ）', confidence: 0.82, name: 'オーディオ', room: 'リビング',
        keys: [
          k('電源', 0.5, 0.11, 0.2, 0.07, 'A70-01', { shape: 'round', primary: true }),
          k('入力', 0.25, 0.25, 0.22, 0.06, 'A70-08'), k('消音', 0.75, 0.25, 0.22, 0.06, 'A70-05'),
          k('音量＋', 0.5, 0.38, 0.26, 0.07, 'A70-03'), k('音量−', 0.5, 0.56, 0.26, 0.07, 'A70-04'),
          k('戻る', 0.25, 0.47, 0.2, 0.06, 'A70-12'), k('決定', 0.75, 0.47, 0.2, 0.06, null, { note: '辞書に無い' }),
          k('BASS', 0.3, 0.72, 0.22, 0.06, 'A70-21'), k('TREBLE', 0.7, 0.72, 0.22, 0.06, null, { note: '文字が読めない' }),
        ],
      };
    }

    // ---- 毎フレーム ----
    function update() {
      const now = api.now();
      // 場面のずらし送り
      if (queue.length) {
        const due = queue.filter((q) => q.at <= now);
        if (due.length) { queue = queue.filter((q) => q.at > now); for (const q of due) issue(q.slug, q.set, q.meta); }
      }
      // 失敗の表示を消す
      for (const [k, f] of Object.entries(out.flash)) if (f.until <= now) { delete out.flash[k]; bump(); }
      // 録画の touch（試験）
      const tr = api.replay('touch');
      if (tr?.samples) {
        while (touchIdx < tr.samples.length && tr.samples[touchIdx].t <= now) {
          const s = tr.samples[touchIdx++];
          const [kind, slug] = String(s.target).split(':');
          if (kind === 'dev') actions.tap({ slug });
          else if (kind === 'scene') actions.scene({ slug });
          else if (kind === 'undo') undo();
        }
      }
      // 録画の speech（試験）: 話した文を意図に直し、確かめの要らない操作だけ送る
      const sp = api.replay('speech');
      if (sp?.samples) while (speechIdx < sp.samples.length && sp.samples[speechIdx].t <= now) voiceRun(sp.samples[speechIdx++].text, { auto: true });
      if (now - lastAutoCheck >= 1000) { lastAutoCheck = now; checkAutos(); }
    }

    /** 声の意図を実行する。返り値は parseVoice の結果（画面が確かめ・聞き返しに使う） */
    function voiceRun(text, { auto = false, slug = null } = {}) {
      const all = devs();
      const scenes = db().all('SELECT * FROM "scenes" ORDER BY pos', [], 'scenes');
      const r = parseVoice(text, slug ? all.filter((d) => d.slug === slug) : all, scenes);
      if (r.type === 'set') { startOrCount(r.dev.slug, r.set, { source: 'voice', what: r.what, why: `「${text}」` }); out.voice_sent++; }
      else if (r.type === 'scene') { runScene(r.scene, { source: 'voice', why: `「${text}」` }); out.voice_sent++; }
      else if (r.type === 'ask') out.voice_asked++;
      else if (r.type === 'danger') out.voice_refused++;
      else out.voice_unclear++;
      if (!auto) bump();
      return r;
    }

    /** PC を寝かせる・切る時は 5 秒待つ（取り消せる）。それ以外はすぐ送る */
    function startOrCount(slug, set, meta) {
      const d = dev(slug);
      if (d?.kind === 'pc' && (set.power === 'sleep' || set.power === 'off') && d.reach !== 'unreachable' && !out.pending[slug]) {
        if (out.countdown[slug]) return 'busy';
        const token = Math.random();
        const verb = set.power === 'off' ? 'シャットダウン' : 'スリープ';
        out.countdown[slug] = { until: api.now() + COUNTDOWN, set, verb, token };
        api.after(COUNTDOWN, () => { if (out.countdown[slug]?.token !== token) return; delete out.countdown[slug]; issue(slug, set, meta); });
        api.effect({ type: 'toast', text: `5秒後に${verb}します`, icon: 'moon', undo: () => cancelCount(slug) });
        bump();
        return 'countdown';
      }
      return issue(slug, set, meta);
    }
    function cancelCount(slug) { if (!out.countdown[slug]) return false; delete out.countdown[slug]; bump(); return true; }

    const slugOf = (s) => s?.slug || s?.row?.slug || s?.dev || null;
    const actions = {
      /** タイルを押した: その機器の「最もよく使う 1 動作」 */
      tap(scope) {
        const d = dev(slugOf(scope));
        if (!d) return 'none';
        if (cancelCount(d.slug)) return 'cancelled';   // 数え下げ中にもう一度押したら取り消す
        const p = kindOf(d).primary(d.state || {});
        if (!p) return 'detail';
        return startOrCount(d.slug, p.set, { source: 'tap', what: p.what });
      },
      /** 詳細の操作。scope.set に変える値 */
      send(scope) { return startOrCount(slugOf(scope), scope.set, { source: scope.source || 'detail', what: scope.what, why: scope.why || null }); },
      cancel_countdown(scope) { cancelCount(slugOf(scope)); },
      scene(scope) {
        const slug = slugOf(scope);
        const sc = db().all('SELECT * FROM "scenes" WHERE slug = ?', [slug], 'scenes')[0];
        runScene(sc, scope?.source ? { source: scope.source, why: scope.why || null } : {});
      },
      /** 声: 話した文を意図に直して送る（画面で確かめた後）。scope.slug があればその機器に絞る（聞き返しの答え） */
      voice(scope) { return voiceRun(scope.text, { slug: scope.slug || null }); },
      /** 場面を保存（scope.draft に id があれば上書き） */
      scene_save(scope) {
        const s = scope.draft || scope;
        if (s.id) db().update('scenes', s.id, { name: s.name, icon: s.icon, actions: s.actions });
        else db().insert('scenes', { pos: db().count('scenes') + 1, slug: `scene_${Math.round(api.now())}_${db().count('scenes') + 1}`, name: s.name, icon: s.icon, actions: s.actions });
        bump();
      },
      undo,
      /** 応答なしの機器につなぎ直す／失敗した命令を送り直す */
      retry(scope) {
        const d = dev(slugOf(scope));
        if (!d) return;
        if (d.reach === 'unreachable') {
          out.pending[d.slug] = { set: {}, prev: {}, since: api.now(), until: api.now() + 2200, meta: { source: 'retry' }, probe: true };
          bump();
          api.after(2200, () => { delete out.pending[d.slug]; db().update('devices', d.id, { reach: 'ok' }); api.signal('reconnected', { name: fullName(d) }); bump(); });
          return;
        }
        const last = db().all('SELECT * FROM "commands" WHERE dev = ? ORDER BY created_at DESC LIMIT 1', [d.slug], 'commands')[0];
        const p = kindOf(d).primary(d.state || {});
        if (last?.status === 'failed' && p) issue(d.slug, p.set, { source: 'retry', what: p.what });
      },
      /** 予定: N 分後に切る（0 で取り消し） */
      timer(scope) {
        const slug = slugOf(scope), mins = Number(scope.mins) || 0;
        if (!mins) { delete out.timers[slug]; bump(); return; }
        const token = Math.random();
        out.timers[slug] = { mins, at: api.now() + mins * 60000, token };
        api.after(mins * 60000, () => {
          if (out.timers[slug]?.token !== token) return;
          delete out.timers[slug];
          const d = dev(slug);
          const off = d?.kind === 'pc' ? { power: 'sleep' } : { power: false };
          issue(slug, off, { source: 'auto', why: `${mins >= 60 ? `${mins / 60}時間` : `${mins}分`}後に切る予定` });
        });
        bump();
      },
      auto_toggle(scope) { const a = scope.row || scope; db().update('automations', a.id, { enabled: !a.enabled }); bump(); },
      auto_save(scope) {
        const a = scope.draft || scope;
        if (a.id) { db().update('automations', a.id, { name: a.name, trigger: a.trigger, action: a.action }); delete episodes[a.id]; bump(); return; }
        const pos = db().count('automations') + 1;
        db().insert('automations', { pos, name: a.name, trigger: a.trigger, action: a.action, enabled: true });
        bump();
      },
      /** 家に近づいた（位置情報の模擬） */
      arrive() { for (const a of db().all('SELECT * FROM "automations" WHERE enabled = 1', [], 'automations')) if (a.trigger?.kind === 'arrive') fire(a, '家に近づいた（200m）'); },
      scan_start() { out.scan = { phase: 'aim', token: Math.random() }; bump(); },
      scan_shoot() { if (out.scan?.phase === 'aim') { out.scan = { ...out.scan, phase: 'blur', token: Math.random() }; scanAdvance(0); } },
      scan_cancel() { out.scan = null; bump(); },
      scan_save(scope) {
        const r = out.scan?.result;
        if (!r) return;
        const keys = (scope.keys || r.keys).filter((k) => k.code).map((k) => k.label);
        const pos = db().count('devices') + 1;
        db().insert('devices', { pos, slug: `ir_${pos}`, name: scope.name || r.name, room: scope.room || r.room, kind: 'audio', driver: 'switchbot_cloud', tile: 's', reach: 'ok', state: { power: false, vol: 12 }, spec: { ir: true, est: true, keys, from_photo: true } });
        out.scan = null;
        bump();
      },
    };
    // この部品が作る画面（レシピの画面と同じ扱い。中身の部品は src/blocks/ui/ext/p10/ が描く）
    const screens = () => ({
      autos: { title: '自動', template: 'T01', toolbar: [{ label: '追加', icon: 'plus', tap: 'emit:p10_auto_new' }], body: [{ type: 'ui.p10_autos', node: api.id }] },
      scenes: { title: '場面', template: 'T01', toolbar: [{ label: '追加', icon: 'plus', tap: 'emit:p10_scene_new' }], body: [{ type: 'ui.p10_scenes', node: api.id }] },
      log: { title: '履歴', template: 'T01', body: [{ type: 'ui.p10_log', node: api.id }] },
      remote_scan: { type: 'camera', template: 'T03', title: 'リモコンを撮る', body: [{ type: 'ui.p10_scan', node: api.id }], on_open: `call:${api.id}.scan_start` },
    });
    return { update, actions, screens };
  },
});

// 「〜で入れる」「消す」→「〜で入れました」「消しました」（自動実行のトーストの文）
function past(t) {
  if (/る$/.test(t)) return t.replace(/る$/, 'ました');
  if (/す$/.test(t)) return t.replace(/す$/, 'しました');
  if (/(実行|施錠|解錠|起動|スリープ)$/.test(t)) return `${t}しました`;
  return t;
}
