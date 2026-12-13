// p08 曲を当てる（input.song_recognize）。録画の song の話題（いま流れている曲の目録 id）を模擬の時計で聴き、
// 同じ曲を need ms 聴けたら「探している」→「見つけた」。15 秒（max）で見つからなければ「見つかりませんでした」。
// 割れる（うるさい）時は 1 回だけ extend_on_noisy 延ばす。30 分以内の同じ曲は新しい行を作らず回数を増やす。
// 出口: state（idle|listening|searching|found|none）・level（0〜1）・elapsed・limit・hint・auto・result・found_auto
// 出来事: start・match（新しい曲。data.write が書く）・repeat・none
import { sampleStream } from '../../../sim/recording.js';
import { claim, nodeOfType } from './claim.js';
import { CATALOG } from './catalog.js';

const dur = (v, d) => { const m = /^([0-9.]+)(ms|s|min|h)$/.exec(String(v ?? '')); return m ? +m[1] * { ms: 1, s: 1000, min: 60000, h: 3600000 }[m[2]] : d; };
const SEARCH_MS = 900;          // 署名を送って照合している間（模擬）
const AUTO_MAX = 3600e3;        // 自動で聴き続けるのは最大 1 時間
const REPEAT_WINDOW = 30 * 60e3;

claim('input.song_recognize', {
  primary: 'result',
  create(api) {
    const rt = api.runtime;
    const maxMs = dur(api.raw('max'), 15000), ext = dur(api.raw('extend_on_noisy'), 8000);
    let heard = { id: null, ms: 0 }, searchUntil = 0, pending = null, noisy = false, extended = false, hintUntil = 0, lastAutoId = null;
    const set = (k, v) => api.set(k, v);
    set('state', 'idle'); set('level', 0); set('elapsed', 0); set('limit', maxMs); set('auto', false); set('count', 0); set('found_auto', []);
    api.on('ready', () => markScreens(rt));

    function begin(auto) {
      if (rt.perm.microphone === false) { set('state', 'denied'); return; }
      heard = { id: null, ms: 0 }; noisy = false; extended = false; pending = null;
      set('state', 'listening'); set('elapsed', 0); set('limit', maxMs); set('hint', null); set('result', null); set('t0', rt.t);
      set('auto', !!auto);
      if (auto) { set('found_auto', []); lastAutoId = null; set('auto_t0', rt.t); }
      nodeOfType(rt, 'input.location')?.inst.actions?.run?.();
      api.signal('start', { auto: !!auto });
    }
    function cancel() { set('state', 'idle'); set('auto', false); set('level', 0); set('hint', null); }
    function none() {
      const amb = nodeOfType(rt, 'input.sound_classify');
      set('state', 'none'); set('level', 0);
      set('heard_instead', (amb?.out.top || []).filter((x) => x.score >= 0.3).slice(0, 2).map((x) => x.name));
      api.signal('none', { noisy });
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
        if (st === 'listening') {
          const mic = nodeOfType(rt, 'input.mic')?.out || {};
          set('level', mic.level || 0);
          set('elapsed', api.out.elapsed + dt);
          const s = sampleStream(api.replay('song'), t);
          let id = s?.id || null;
          if (api.out.auto && id === lastAutoId) id = null;
          if (id && id === heard.id) heard.ms += dt; else heard = { id, ms: id ? dt : 0 };
          // 聴き取りの補足（割れ・話し声・小さすぎ）。ちらつかないよう 1.5 秒は残す
          const speech = nodeOfType(rt, 'input.sound_classify')?.out.top?.find((x) => x.label === 'speech')?.score || 0;
          const h = mic.clip ? 'loud' : speech > 0.6 ? 'speech' : (mic.db ?? -60) < -50 ? 'quiet' : null;
          if (h) { set('hint', h); hintUntil = t + 1500; if (h === 'loud') noisy = true; } else if (t > hintUntil) set('hint', null);
          if (heard.id && heard.ms >= (s?.need || 4000)) { pending = heard.id; searchUntil = t + SEARCH_MS; set('state', 'searching'); return; }
          if (api.out.auto) { if (t - api.out.auto_t0 > AUTO_MAX) { cancel(); rt.effect({ type: 'notify', text: '自動で聴くのを 1 時間で止めました', title: rt.def.meta.name }); } return; }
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

// ---- 画面の型の指定（模擬だけの回り道）----
// 土台の inferTemplate は T10 を推さないため、起動の後に画面定義へ見えない印（列挙されない template）を付ける。
// 定義の中身（JSON にした時）は変えない。REQUESTS.md「T10 の推定」を参照。
function markScreens(rt) {
  const mark = (sd, tpl, variant) => {
    if (!sd) return;
    Object.defineProperty(sd, 'template', { value: tpl, enumerable: false, configurable: true, writable: true });
    if (variant) Object.defineProperty(sd, 'variant', { value: variant, enumerable: false, configurable: true, writable: true });
  };
  for (const [id, sd] of Object.entries(rt.def.screens || {})) {
    const body = sd.body || [];
    if (body.some((b) => b.type === 'ui.button' && b.prominence === 'half_screen')) mark(sd, 'T10');
    else if (body.some((b) => b.type === 'ui.card' && b.kind === 'header' && b.source === 'row')) mark(sd, 'T10', 'result');
    else if (body.some((b) => b.type === 'ui.choice') && body.some((b) => b.type === 'ui.list')) mark(sd, 'p08.history');
    else if (body.some((b) => /^start:/.test(String(b.tap || '')))) mark(sd, 'p08.ambient');
    void id;
  }
  // recipe.teach が作る画面（土台では姿勢向けの文言）を、音を教える流れの型に差し替える
  for (const n of rt.nodes.values()) {
    if (n.cfg.type !== 'recipe.teach') continue;
    rt.virtualScreens[n.id] = { type: 'stack', title: '新しい音を教える', template: 'p08.teach', recipe: n.id, body: [] };
  }
}
