// p08 曲を当てる（input.song_recognize）。録画の song の話題（いま流れている曲の目録 id）を模擬の時計で聞き、
// 同じ曲を need ms 聞けたら「探している」→「見つけた」。15 秒（max）で見つからなければ「見つかりませんでした」。
// 割れる（うるさい）時は 1 回だけ extend_on_noisy 延ばす。30 分以内の同じ曲は新しい行を作らず回数を増やす。
// 出口: state（idle|listening|searching|found|none）・level（0〜1）・elapsed・limit・hint・auto・result・found_auto
// 出来事: start・match（新しい曲。data.write が書く）・repeat・none・pending（オフラインで音の特徴だけ保存）・resolved（つながって照合できた）
// オフライン（録画の net の話題か、舞台のオフラインの帯 rt.ui.p08_offline）の時は 12 秒聞いて「照合待ち」の行を残し、
// つながったら順に照合して通知する。設定「見つからなかった記録も残す」がオンなら、見つからなかった時も行を残す（status: no_match）。
import { sampleStream } from '../../../sim/recording.js';
import { defineLayoutRule } from '../../../app/infer.js';
import { claim, nodeOfType } from './claim.js';
import { CATALOG } from './catalog.js';

const hm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

const dur = (v, d) => { const m = /^([0-9.]+)(ms|s|min|h)$/.exec(String(v ?? '')); return m ? +m[1] * { ms: 1, s: 1000, min: 60000, h: 3600000 }[m[2]] : d; };
const SEARCH_MS = 900;          // 署名を送って照合している間（模擬）
const AUTO_MAX = 3600e3;        // 自動で聞き続けるのは最大 1 時間
const REPEAT_WINDOW = 30 * 60e3;
const OFFLINE_MS = 12000;       // オフラインの時に音の特徴を取る長さ
const RESOLVE_MS = 2000;        // つながってから照合し終えるまで（模擬）

claim('input.song_recognize', {
  primary: 'result',
  create(api) {
    const rt = api.runtime;
    const maxMs = dur(api.raw('max'), 15000), ext = dur(api.raw('extend_on_noisy'), 8000);
    let heard = { id: null, ms: 0 }, searchUntil = 0, pending = null, noisy = false, extended = false, hintUntil = 0, lastAutoId = null;
    let sig = new Map(), onlineSince = null;   // オフラインの間に聞こえた曲（音の特徴の代わり）と、つながった時刻
    const offline = () => !!rt.ui?.p08_offline || sampleStream(api.replay('net'), rt.t)?.online === false;
    const has = () => api.db.has('song_matches');
    const set = (k, v) => api.set(k, v);
    set('state', 'idle'); set('level', 0); set('elapsed', 0); set('limit', maxMs); set('auto', false); set('count', 0); set('found_auto', []);

    function begin(auto) {
      if (rt.perm.microphone === false) { set('state', 'denied'); return; }
      heard = { id: null, ms: 0 }; noisy = false; extended = false; pending = null;
      set('state', 'listening'); set('elapsed', 0); set('limit', maxMs); set('hint', null); set('result', null); set('t0', rt.t);
      set('auto', !!auto);
      set('offline', !auto && offline()); sig = new Map();
      // オフラインの帯（土台）が上に出ているので、知らせは重ねない（トーストが帯と重なる）。待受の下の行が「照合待ちの曲」になる
      if (api.out.offline) set('limit', OFFLINE_MS);
      if (auto) { set('found_auto', []); lastAutoId = null; set('auto_t0', rt.t); }
      nodeOfType(rt, 'input.location')?.inst.actions?.run?.();
      api.signal('start', { auto: !!auto });
    }
    function cancel() { set('state', 'idle'); set('auto', false); set('offline', false); set('level', 0); set('hint', null); }
    function none() {
      const amb = nodeOfType(rt, 'input.sound_classify');
      set('state', 'none'); set('level', 0);
      set('heard_instead', (amb?.out.top || []).filter((x) => x.score >= 0.3).slice(0, 2).map((x) => x.name));
      api.signal('none', { noisy });
      if (rt.settings.keep_no_match && has()) api.db.insert('song_matches', { ...where(), status: 'no_match', matched_at: rt.now(), mode: 'tap' });
    }
    function where() {
      const pl = nodeOfType(rt, 'proc.geocode')?.out.place || { place: null, precision: 'none' };
      return { lat: pl.lat ?? null, lon: pl.lon ?? null, acc_m: pl.acc_m ?? null, place: pl.place, precision: pl.precision || 'none' };
    }
    // オフライン: 聞いた分の音の特徴を「照合待ち」として残す（模擬では、いちばん長く聞こえた曲の id を特徴の代わりに持つ）
    function savePending() {
      const best = [...sig].sort((a, b) => b[1] - a[1])[0];
      const row = { ...where(), catalog_id: best && best[1] >= 2000 ? best[0] : null, status: 'pending', matched_at: rt.now(), mode: 'tap' };
      if (has()) api.db.insert('song_matches', row);
      set('state', 'idle'); set('level', 0); set('offline', false);
      api.signal('pending', row);
    }
    // つながったら、照合待ちを古い順に照合する
    function resolvePending() {
      if (!has()) return;
      for (const r of api.db.all(`SELECT * FROM "song_matches" WHERE status = 'pending' ORDER BY matched_at`, [], 'song_matches')) {
        const tr = CATALOG[r.catalog_id];
        if (tr) {
          api.db.update('song_matches', r.id, { title: tr.title, artist: tr.artist, album: tr.album, art: tr.art, status: 'matched', offset_s: 20 + (tr.art % 90) });
          api.signal('resolved', { id: r.id, title: tr.title });
          rt.effect({ type: 'notify', title: rt.def.meta.name, text: `さっきの曲は「${tr.title}」（${tr.artist}）でした`, row_id: r.id });
        } else {
          if (rt.settings.keep_no_match) api.db.update('song_matches', r.id, { status: 'no_match' }); else api.db.remove('song_matches', r.id);
          api.signal('unresolved', { id: r.id });
          rt.effect({ type: 'notify', title: rt.def.meta.name, text: `${hm(r.matched_at)}に保存した音は、曲が見つかりませんでした` });
        }
      }
    }
    function found(id) {
      const tr = CATALOG[id]; if (!tr) { none(); return; }
      const now = rt.now();
      const pl = nodeOfType(rt, 'proc.geocode')?.out.place || { place: null, precision: 'none' };
      const offset = Math.max(8, Math.round(((rt.t / 1000) * 1.7 + tr.art) % 180));
      const base = { catalog_id: id, title: tr.title, artist: tr.artist, album: tr.album, art: tr.art, year: tr.year, matched_at: now, offset_s: offset,
        lat: pl.lat ?? null, lon: pl.lon ?? null, acc_m: pl.acc_m ?? null, place: pl.place, precision: pl.precision || 'none', mode: api.out.auto ? 'auto' : 'tap' };
      let result;
      const prev = api.db.has('song_matches') ? api.db.all('SELECT * FROM "song_matches" WHERE catalog_id = ? AND matched_at > ? ORDER BY matched_at DESC LIMIT 1', [id, now - REPEAT_WINDOW], 'song_matches')[0] : null;
      if (prev) {
        const row = api.db.update('song_matches', prev.id, { repeat: (prev.repeat || 1) + 1 });
        result = { ...base, ...row, year: tr.year, repeat: row.repeat };
        api.signal('repeat', result);
      } else {
        api.signal('match', base);
        result = { ...base, id: rt.current.song_matches?.id, repeat: 1 };
      }
      result.conf = 0.97; result.source = 'catalog';
      set('latency', rt.t - api.out.t0);
      set('count', api.out.count + 1);
      if (api.out.auto) {
        lastAutoId = id;
        set('found_auto', [result, ...api.out.found_auto].slice(0, 10));
        set('state', 'listening'); set('elapsed', 0); heard = { id: null, ms: 0 };
        set('last_auto', result);
      } else { set('result', result); set('state', 'found'); set('level', 0); }
    }

    return {
      update(t, dt) {
        const st = api.out.state;
        // つながったら少し待って照合待ちを照合する
        if (offline()) onlineSince = null;
        else { onlineSince ??= t; if (t - onlineSince >= RESOLVE_MS && t - (api.out.checked_at ?? -1e9) > 1000) { set('checked_at', t); if (has() && api.db.count('song_matches', `WHERE status = 'pending'`)) resolvePending(); } }
        if (st === 'listening') {
          const mic = nodeOfType(rt, 'input.mic')?.out || {};
          set('level', mic.level || 0);
          set('elapsed', api.out.elapsed + dt);
          const s = sampleStream(api.replay('song'), t);
          let id = s?.id || null;
          if (api.out.auto && id === lastAutoId) id = null;
          if (id && id === heard.id) heard.ms += dt; else heard = { id, ms: id ? dt : 0 };
          if (api.out.offline) { if (id) sig.set(id, (sig.get(id) || 0) + dt); if (api.out.elapsed >= api.out.limit) savePending(); return; }
          // 聞き取りの補足（割れ・話し声・小さすぎ）。ちらつかないよう 1.5 秒は残す
          const speech = nodeOfType(rt, 'input.sound_classify')?.out.top?.find((x) => x.label === 'speech')?.score || 0;
          const h = mic.clip ? 'loud' : speech > 0.6 ? 'speech' : (mic.db ?? -60) < -50 ? 'quiet' : null;
          if (h) { set('hint', h); hintUntil = t + 1500; if (h === 'loud') noisy = true; } else if (t > hintUntil) set('hint', null);
          if (heard.id && heard.ms >= (s?.need || 4000)) { pending = heard.id; searchUntil = t + SEARCH_MS; set('state', 'searching'); return; }
          if (api.out.auto) { if (t - api.out.auto_t0 > AUTO_MAX) { cancel(); rt.effect({ type: 'notify', text: '自動で聞くのを1時間で止めました', title: rt.def.meta.name }); } return; }
          if (api.out.elapsed >= api.out.limit) {
            if (noisy && !extended) { extended = true; set('limit', api.out.limit + ext); set('extended', true); }
            else none();
          }
        } else if (st === 'searching') {
          set('level', Math.max(0, api.out.level - dt / 600));
          if (t >= searchUntil) found(pending);
        }
      },
      actions: {
        run() { const st = api.out.state; if (st === 'listening' || st === 'searching') cancel(); else begin(false); },
        stop: cancel,
        auto() { if (api.out.auto) cancel(); else begin(true); },
        retry: () => begin(false),
        close() { if (api.out.state === 'found' || api.out.state === 'none' || api.out.state === 'denied') { set('state', 'idle'); set('result', null); } },
      },
    };
  },
});

// ---- 画面の型（土台の defineLayoutRule。おとしるべの時だけ）----
// 曲の結果（ui.card kind: header の source: row）→ T11 の変種 result（T10.js の全画面の詳細）、
// 履歴（ui.choice と ui.list）→ T01 の変種 history、周りの音（start: で見守りを始めるボタン）→ T01 の変種 ambient。
// 待受（half_screen の主ボタン）は土台の規則で T10、教える（recipe.teach）は土台の T08 の変種 teach。
defineLayoutRule((sd) => {
  if (sd.type && sd.type !== 'stack') return null;
  const body = sd.body || [];
  if (body.some((b) => b.type === 'ui.card' && b.kind === 'header' && b.source === 'row')) return { template: 'T11', variant: 'result' };
  if (body.some((b) => b.type === 'ui.choice') && body.some((b) => b.type === 'ui.list')) return { template: 'T01', variant: 'history' };
  if (body.some((b) => /^start:/.test(String(b.tap || '')))) return { template: 'T01', variant: 'ambient' };
  return null;
}, { app: 'sound_id' });
