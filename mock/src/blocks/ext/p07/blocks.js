// ペルソナ 07（なにこれ）の処理系の部品。すべて visual_lens のときだけ効く（claim.js）。
//   input.image_classify  映像の物を見つける（det）／自分で教えたモデル（mine: model: own）
//   input.text            文字の行を読む（ocr）
//   input.barcode         商品コードを読む（codes）
//   proc.translate        行を訳して枠に収める（tr）。収まらない枠の数 overflow を出す
//   proc.ask_ai           写真について質問（VLM の模擬。答えを少しずつ流す）
//   recipe.capture_ask    レンズの流れ（live → 止める → 結果 → 範囲の選び直し → 保存）
//   recipe.teach          固定カメラで物を教える（声で名前 → 録画 → PC が足りない向きを頼む → 学習 → 配置）
import { claim } from './claim.js';
import { SCENES, linesOf, blocksOf, fitJa, overlap, sectorOf, SECTORS, HANDLE_SECTORS, QA, parseCode, CODE_KIND, answerFree } from './world.js';
import { sampleStream } from '../../../sim/recording.js';

const camClock = (api) => Math.max(0, api.now() - (api.runtime.cameraT0 ?? 0));
const nodeOfType = (rt, type) => [...rt.nodes.values()].find((n) => n.cfg.type === type);
// 遅れのばらつき（決まった値。試験が毎回同じになるように）
const jitter = (k, n) => { let x = 0; for (const ch of String(k)) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return (x % 1000) / 1000 * n; };

// ---------------------------------------------------------------- 見つける
claim('input.image_classify', {
  primary: 'objects',
  create(api) {
    let scene = null, since = 0, found = false;
    const own = (api.get('model') || 'system') === 'own';
    return {
      update(t) {
        const f = api.input() || {};
        const s = f.scene || 'desk';
        if (s !== scene) { scene = s; since = t; found = false; api.set('objects', []); api.set('top', null); if (!own) api.signal('changed', { scene: s }); }
        if (own) {
          const teach = nodeOfType(api.runtime, 'recipe.teach');
          const ok = teach?.out.state === 'deployed' && SCENES[s]?.objects.some((o) => o.teachable);
          const o = ok ? SCENES[s].objects.find((x) => x.teachable) : null;
          api.set('objects', o ? [{ ...o, id: 'own_mug', label: teach.out.label, conf: 0.94, own: true }] : []);
          api.set('top', o ? teach.out.label : null);
          return;
        }
        const lat = 240 + jitter(s, 140);
        if (!found && t - since >= lat) {
          const k = Number(api.get('top_k') ?? 5), min = Number(api.get('min_confidence') ?? 0.3);
          const objs = (SCENES[s]?.objects || []).filter((o) => o.conf >= min).sort((a, b) => b.conf - a.conf).slice(0, Math.min(5, k));
          api.set('objects', objs);
          api.set('top', objs[0]?.label ?? null);
          found = true;
          api.signal('found', { scene: s, n: objs.length });
        }
      },
    };
  },
});

// ---------------------------------------------------------------- 文字
claim('input.text', {
  primary: 'lines',
  create(api) {
    let scene = null, since = 0, done = false;
    return {
      update(t) {
        const s = (api.input() || {}).scene || 'desk';
        if (s !== scene) { scene = s; since = t; done = false; api.set('lines', []); }
        if (!done && t - since >= 200 + jitter(s + 'ocr', 120)) {
          done = true;
          const ls = linesOf(s);
          api.set('lines', ls);
          api.set('text', ls.map((l) => l.text).join('\n'));
          if (ls.length) api.signal('found', { n: ls.length });
        }
      },
    };
  },
});

// ---------------------------------------------------------------- 商品コード
claim('input.barcode', {
  primary: 'codes',
  create(api) {
    let scene = null, since = 0, done = false;
    return {
      update(t) {
        const s = (api.input() || {}).scene || 'desk';
        if (s !== scene) { scene = s; since = t; done = false; api.set('codes', []); }
        const need = 150 + Number(api.get('stable_frames') ?? 2) * 33;
        if (!done && t - since >= need) {
          done = true;
          const c = SCENES[s]?.code;
          const o = SCENES[s]?.objects.find((x) => x.kind === 'code');
          const codes = c && o ? [{ ...c, box: o.box }] : [];
          api.set('codes', codes);
          if (codes.length) api.signal('read', codes[0]);
        }
      },
    };
  },
});

// ---------------------------------------------------------------- 訳す
// live: 文字が見つかったら端末内で訳して重ねる（ready）。止めた時はもう一度ていねいに訳す（done）。
claim('proc.translate', {
  primary: 'blocks',
  create(api) {
    let scene = null, pendingAt = null, pendingKind = null;
    const lensNode = () => nodeOfType(api.runtime, 'recipe.capture_ask');
    const run = (s) => {
      const bs = blocksOf(s).map((b) => ({ ...b, fit: fitJa(b.ja, b.box, { maxPx: Math.min(44, b.srcPx * 1.15) }) }));
      api.set('blocks', bs);
      api.set('lines', bs.reduce((a, b) => a + b.lines, 0));
      api.set('overflow', bs.filter((b) => b.fit.overflow).length);
      api.set('from_lang', bs.length ? 'en' : null);
      api.set('to', api.get('to') || 'ja');
    };
    let bound = false;
    const bind = () => {
      const ln = lensNode();
      if (!ln) return;
      bound = true;
      api.on(`${ln.id}.frozen`, () => {
        if (ln.out.mode !== 'translate') return;
        pendingAt = api.now() + 380 + jitter(ln.out.scene, 220); pendingKind = 'done';
      });
    };
    return {
      update(t) {
        if (!bound) bind();
        const lines = api.input() || [];
        const s = lensNode()?.out.state === 'frozen' ? lensNode().out.scene : (nodeOfType(api.runtime, 'input.camera')?.out.frame?.scene);
        if (s !== scene) { scene = s; api.set('blocks', []); api.set('lines', 0); if (lines.length) { pendingAt = t + 260; pendingKind = 'ready'; } }
        if (pendingAt == null && lines.length && !(api.out.blocks || []).length) { pendingAt = t + 260; pendingKind = 'ready'; }
        if (pendingAt != null && t >= pendingAt) { pendingAt = null; run(scene); api.signal(pendingKind, { lines: api.out.lines, overflow: api.out.overflow }); }
      },
    };
  },
});

// ---------------------------------------------------------------- 質問（VLM の模擬）
claim('proc.ask_ai', {
  primary: 'answer',
  create(api) {
    let job = null;
    api.set('state', 'idle');
    const cancel = () => { job = null; api.set('state', 'idle'); api.set('answer', ''); };
    return {
      actions: {
        run(scope) {
          const obj = scope.obj || 'page', q = String(scope.q || '');
          const ex = (QA[obj] || []).find((x) => x.q === q);
          // 例の質問はその答え。文字・声で聞いた質問は、断る質問を見分けてから近い例を探す
          const hit = ex || answerFree(obj, q);
          const answer = hit.a;
          job = { at: api.now(), answer, q };
          api.set('q', q); api.set('answer', ''); api.set('state', 'thinking'); api.set('refused', !!hit.refuse);
          api.set('source', 'クラウドで推定（Claude）');
          api.signal('asked', { q });
        },
        cancel,
      },
      update(t) {
        if (!job) return;
        const dt = t - job.at - 900; // 送って考えるまで 0.9 秒
        if (dt < 0) return;
        const n = Math.min(job.answer.length, Math.floor(dt / 1000 * 46));
        api.set('answer', job.answer.slice(0, n));
        if (api.out.state === 'thinking') { api.set('state', 'streaming'); api.signal('first_token'); }
        if (n >= job.answer.length) { api.set('state', 'done'); api.signal('done'); job = null; }
      },
    };
  },
});

// ---------------------------------------------------------------- レンズの流れ
claim('recipe.capture_ask', {
  primary: 'result',
  create(api) {
    const rt = api.runtime;
    const o = api.out;
    o.mode = rt.settings?.mode || 'look';
    o.state = 'live'; o.scene = null; o.selected = null; o.region = null; o.result = null; o.lines_sel = [];
    o.saved = false; o.recognizing = false; o.history_n = 0;
    const det = () => [...rt.nodes.values()].find((n) => n.cfg.type === 'input.image_classify' && (n.cfg.model || 'system') !== 'own');
    const mine = () => [...rt.nodes.values()].find((n) => n.cfg.type === 'input.image_classify' && n.cfg.model === 'own');
    const liveScene = () => nodeOfType(rt, 'input.camera')?.out.frame?.scene || 'desk';
    let recogAt = null, captureId = null;

    // 「違ってた」で直した名前（物ごとに最後の 1 件）。次に同じ物を映した時はこの名前で出す
    const fixes = new Map();
    const loadFixes = () => {
      const t = api.get('save_to');
      if (!t || !rt.db.has(t)) return;
      fixes.clear();
      for (const r of rt.db.all(`SELECT obj, fix FROM ${t} WHERE verdict = 'wrong' AND fix IS NOT NULL AND obj IS NOT NULL ORDER BY created_at`, [], t)) fixes.set(r.obj, r.fix);
    };
    try { loadFixes(); } catch { /* 古い表（verdict の無い定義）では直した名前を使わない */ }
    const withFix = (x) => {
      const f = fixes.get(x.id);
      if (!f || x.kind === 'code') return x;
      return { ...x, label: f, conf: Math.max(x.conf, 0.9), fixed: { from: x.label }, cands: [[x.label, x.conf], ...(x.cands || []).filter(([n]) => n !== f)],
        text: `前に「${x.label}」から「${f}」に直した物と似ています。${x.text}` };
    };
    o.fixes = fixes;
    const objectsOf = (scene) => {
      const own = mine()?.out.objects || [];
      return (SCENES[scene]?.objects || []).map((x) => (x.teachable && own.length ? { ...x, own: true, label: own[0].label, conf: own[0].conf, base: x.label, cands: [[x.label, 0.9]], text: `${new Date(rt.now()).getMonth() + 1}月${new Date(rt.now()).getDate()}日に教えた物です。${x.text}` } : withFix(x)));
    };
    const resultFor = (obj) => {
      if (!obj) return { kind: 'none', title: 'この範囲には何も見つかりません', conf: 0, text: '範囲を広げるか、物に近づいて撮り直してください。', cands: [] };
      return {
        kind: obj.kind === 'code' ? 'code' : 'object', id: obj.id, title: obj.label, conf: obj.conf, text: obj.text, cat: obj.cat, own: !!obj.own,
        cands: (obj.cands || []).map(([title, conf]) => ({ title, conf })), web: obj.web, box: obj.box,
        product: obj.kind === 'code' ? SCENES[o.scene]?.code?.product : null, teachable: !!obj.teachable && !obj.own,
        code: obj.kind === 'code' ? parseCode(SCENES[o.scene]?.code?.value || obj.label, SCENES[o.scene]?.code?.sym) : null,
        fixed: obj.fixed || null,
      };
    };
    const record = () => {
      const r = o.result;
      const table = api.get('save_to');
      if (!table || !rt.db.has(table) || !r) return;
      const title = o.mode === 'look' ? r.title : o.mode === 'text' ? (linesOf(o.scene)[0]?.text || '文字') : (blocksOf(o.scene)[0]?.ja || '訳');
      const cd = r.code;
      const detail = o.mode === 'look' ? (r.kind === 'code' ? (cd?.kind === 'product' ? `JAN ${r.title}` : `QRコード・${CODE_KIND[cd?.kind] || '文字'}`) : r.cat || '') : o.mode === 'text' ? `${linesOf(o.scene).length}行の文字` : `英語から日本語・${blocksOf(o.scene).length}か所`;
      const row = rt.db.insert(table, { mode: o.mode, title: r.kind === 'code' ? (r.product || (cd && cd.kind !== 'product' ? cd.head + cd.rest : r.title)) : title, detail, conf: r.conf ?? 1, scene: o.scene, region: o.region, obj: r.id || null, pinned: false });
      captureId = row.id;
      o.history_n++;
    };
    const recognize = (ms = 0) => { o.recognizing = true; recogAt = api.now() + ms; };
    const finishRecognize = () => {
      o.recognizing = false;
      if (o.mode === 'look') {
        const objs = objectsOf(o.scene);
        let pick = objs.find((x) => x.id === o.selected);
        if (o.region && !pick) {
          const scored = objs.map((x) => ({ x, s: overlap(x.box, o.region) })).filter((v) => v.s > 0.35).sort((a, b) => b.s - a.s || b.x.conf - a.x.conf);
          pick = scored[0]?.x || null;
        }
        o.result = resultFor(pick);
        o.selected = pick?.id || null;
      } else {
        o.result = { kind: o.mode, title: o.mode === 'text' ? '文字' : '訳', conf: 1, id: (SCENES[o.scene]?.objects || [])[0]?.id };
      }
      o.saved = false;
      api.signal('result', { kind: o.result.kind, title: o.result.title });
      record();
    };
    const freeze = ({ scene, select = null, region = null }) => {
      o.scene = scene || liveScene();
      o.state = 'frozen'; o.selected = select; o.saved = false;
      const objs = objectsOf(o.scene);
      if (!region && o.mode === 'look') {
        // 押した物が無ければ、確からしい物（大きく中央にある物）を選ぶ
        const pick = select ? objs.find((x) => x.id === select) : [...objs].sort((a, b) => b.conf * Math.sqrt(b.box.w * b.box.h) - a.conf * Math.sqrt(a.box.w * a.box.h))[0];
        o.selected = pick?.id || null;
        region = pick ? pad(pick.box, 0.012) : { x: 0.2, y: 0.25, w: 0.6, h: 0.35 };
      }
      if (!region) region = { x: 0.05, y: 0.12, w: 0.9, h: 0.66 };
      o.region = region;
      o.lines_sel = o.mode === 'text' ? linesOf(o.scene).map((l) => l.i) : [];
      api.signal('frozen', { mode: o.mode, scene: o.scene });
      recognize(o.mode === 'look' ? 320 : 0);
    };
    const actions = {
      mode(scope) { const v = scope.value; if (!['look', 'text', 'translate'].includes(v)) return; o.mode = v; if (o.state !== 'live') actions.again(); api.signal('mode', { mode: v }); },
      shutter() { if (o.state === 'live') freeze({}); },
      pick(scope) { if (o.state === 'live' || o.mode !== 'look') { if (o.mode !== 'look') o.mode = 'look'; freeze({ select: scope.id }); } else { o.selected = scope.id; const x = objectsOf(o.scene).find((y) => y.id === scope.id); if (x) o.region = pad(x.box, 0.012); recognize(260); } },
      photo(scope) { freeze({ scene: scope.scene }); },
      region(scope) { if (o.state !== 'frozen') return; o.region = scope.box; o.selected = null; recognize(380); api.signal('region', scope.box); },
      candidate(scope) { if (!o.result) return; const c = o.result.cands.find((x) => x.title === scope.title); if (!c) return; const prev = { title: o.result.title, conf: o.result.conf }; o.result = { ...o.result, title: c.title, conf: c.conf, cands: [prev, ...o.result.cands.filter((x) => x !== c)], picked: true, text: '' }; actions.feedback({ verdict: 'wrong', fix: c.title, guess: prev.title }); },
      // 合ってた／違ってた（＋正しい名前）。履歴の行に残し、違ってた物は次から直した名前で出す
      feedback(scope) {
        const r = o.result; if (!r || r.kind !== 'object' || r.own) return;
        const verdict = scope.verdict === 'wrong' ? 'wrong' : 'right';
        const fix = verdict === 'wrong' ? String(scope.fix || '').trim() || null : null;
        const guess = scope.guess || r.title;
        if (verdict === 'wrong' && fix && fix !== r.title) o.result = { ...r, title: fix, conf: 1, cands: [{ title: guess, conf: r.conf }, ...r.cands.filter((x) => x.title !== fix && x.title !== guess)], picked: true, text: '' };
        o.result = { ...o.result, verdict, guess: verdict === 'wrong' ? guess : null };
        const table = api.get('save_to');
        if (captureId && rt.db.has(table)) rt.db.update(table, captureId, verdict === 'wrong' && fix ? { verdict, fix, title: fix } : { verdict });
        if (verdict === 'wrong' && fix && r.id) fixes.set(r.id, fix);
        api.signal('feedback', { verdict, fix });
      },
      lines(scope) { o.lines_sel = scope.sel || []; },
      save() {
        const table = api.get('save_to');
        if (captureId && rt.db.has(table)) rt.db.update(table, captureId, o.mode === 'look' && o.result?.kind === 'object' && o.result.picked ? { pinned: true, title: o.result.title } : { pinned: true });
        o.saved = true; api.signal('saved');
      },
      again() { o.state = 'live'; o.selected = null; o.region = null; o.result = null; o.recognizing = false; recogAt = null; captureId = null; api.signal('live'); },
    };
    // 録画の指の操作（試験の実行器では画面が無いので、土台が録画の touch を replay.touch として流す）
    api.on('replay.touch', (e) => actions[e.act]?.({ value: e.value, id: e.value, box: e.box, scene: e.value }));
    return {
      actions,
      update(t) {
        if (recogAt != null && t >= recogAt) { recogAt = null; finishRecognize(); }
        if (o.state === 'live') o.scene = liveScene();
        o.live_scene = liveScene();
        const own = mine()?.out.objects || [];
        o.objects = (det()?.out.objects || []).map((x) => (x.teachable && own.length ? { ...x, own: true, label: own[0].label, conf: own[0].conf } : withFix(x)));
      },
    };
  },
});
const pad = (b, p) => ({ x: Math.max(0, b.x - p), y: Math.max(0, b.y - p), w: Math.min(1, b.w + 2 * p), h: Math.min(1, b.h + 2 * p) });

// ---------------------------------------------------------------- 教える
// 状態: idle → collect（名前を聞いて録画中）→ checking（PC の Claude が確かめる）→ request（足りない向きを頼み、続けて録画）
//       → training → report → deployed
claim('recipe.teach', {
  create(api) {
    const rt = api.runtime, o = api.out, id = api.id;
    const reset = () => Object.assign(o, { state: 'idle', label: null, seen: Array(SECTORS).fill(0), angle: 0, requests: 0, ask: null, accuracy: null, samples: 0, since: null, phase_t: 0, progress: 0, missing: [] });
    reset();
    const labels = api.get('labels') || {};
    const nameRe = new RegExp(labels.name || 'これは(.+)');
    const doneRe = new RegExp(labels.done || 'おわり|終わり');
    const useRe = new RegExp(labels.deploy || '使ってみる|使う');
    const go = (s) => { o.state = s; o.phase_t = api.now(); api.signal(s); };
    const heard = (text) => {
      // レンズの「声で質問」が聞いている間の声は、教える流れの言葉にしない
      if (rt._p07Asking) return;
      text = String(text || '');
      if (['idle', 'report', 'deployed'].includes(o.state) && nameRe.test(text) && !useRe.test(text)) {
        const m = nameRe.exec(text);
        reset(); o.label = m[1].replace(/[。、\s]+$/, ''); o.since = api.now(); go('collect');
        return;
      }
      if ((o.state === 'collect' || o.state === 'request') && doneRe.test(text)) { finishCollect(); return; }
      if (o.state === 'report' && useRe.test(text)) actions.deploy();
    };
    const finishCollect = () => {
      if (o.state === 'collect') { go('checking'); return; }
      go('training');
    };
    const actions = {
      start() { if (o.state === 'idle') { o.label = o.label || '名前のない物'; o.since = api.now(); go('collect'); } },
      finish: finishCollect,
      deploy() {
        if (o.state !== 'report') return;
        const table = api.get('produces');
        if (table && rt.db.has(table)) rt.db.insert(table, { name: o.label, base: 'マグカップ', accuracy: o.accuracy, samples: o.samples, status: 'active' });
        go('deployed');
      },
      redo() { const l = o.label; reset(); o.label = l; o.since = api.now(); go('collect'); },
      cancel() { reset(); api.signal('cancel'); },
    };
    api.onFrom((p) => heard(p?.text));
    // 録画の声（土台が録画の speech を replay.speech として流す）
    api.on('replay.speech', (e) => heard(e.text));
    // 角度: 録画に angle があればそれを、無ければ人が回す様子を作る
    const synthAngle = (t) => {
      const st = o.state;
      const dt = (t - o.phase_t) / 1000;
      if (st === 'collect') return 330 + 60 * Math.sin(Math.min(dt, 14) * 0.55) * Math.min(1, dt / 2); // 柄の側だけ左右に振る
      if (st === 'request') return dt < 2.5 ? 0 : 20 + Math.min(dt - 2.5, 9) * 34; // 頼まれてから、取っ手の側までゆっくり回す
      return o.angle;
    };
    return {
      actions,
      screens: () => ({
        [id]: { type: 'camera', title: '物を教える', body: [{ type: 'ui.camera_view', source: 'cam', overlays: [{ kind: 'guide', from: `${id}.seen` }] }] },
      }),
      update(t) {
        const cam = api.replay('camera');
        const s = sampleStream(cam, camClock(api));
        const collecting = o.state === 'collect' || o.state === 'request';
        const a = s?.angle != null ? s.angle : synthAngle(t);
        o.angle = ((a % 360) + 360) % 360;
        if (collecting) {
          o.seen[sectorOf(o.angle)] = Math.min(1, o.seen[sectorOf(o.angle)] + 1 / 24);
          o.samples = Math.round(o.seen.reduce((x, y) => x + y, 0) * 24);
          o.missing = HANDLE_SECTORS.filter((k) => o.seen[k] < 0.5);
          if (o.state === 'request' && o.missing.length === 0 && o.seen.filter((v) => v >= 0.5).length >= 9) go('training');
        }
        const el = t - o.phase_t;
        if (o.state === 'checking' && el >= 2600) {
          o.missing = HANDLE_SECTORS.filter((k) => o.seen[k] < 0.5);
          if (o.missing.length) { o.requests++; o.ask = '取っ手の側からも見せてください'; go('request'); }
          else go('training');
        }
        if (o.state === 'training') { o.progress = Math.min(1, el / 4200); if (el >= 4200) { o.accuracy = 0.94; o.tested = 32; go('report'); } }
      },
    };
  },
});

// ---------------------------------------------------------------- クラウドに送る前の加工（顔ぼかし・EXIF 削除）。模擬では素通し
claim('proc.redact', { create: (api) => { api.set('faces', 'blur'); return {}; } });
