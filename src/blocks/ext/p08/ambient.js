// p08 周りの音: 内蔵の音の分類（窓ごとの信頼度）→ しきい値を K 窓続けて超えたら確定 → 知らせる音だけ・60 秒は出さない。
//   ambient (input.sound_classify): 1.5 秒窓・50% 重なり＝0.75 秒ごとに録画の sound の窓を読み、scores を出す
//   confirm (proc.threshold):       above 以上が hold（1.5 秒＝3 窓）続いたら confirmed。届かなかった山は candidate として残す
//   alert   (proc.filter):          when（知らせる音か）と dedupe（同じ音は 60 秒出さない）
import { sampleStream } from '../../../sim/recording.js';
import { claim, micInUse } from './claim.js';
import { SOUND_JA, SOUND_ICON } from './catalog.js';

const dur = (v, d) => { const m = /^([0-9.]+)(ms|s|min|h)$/.exec(String(v ?? '')); return m ? +m[1] * { ms: 1, s: 1000, min: 60000, h: 3600000 }[m[2]] : d; };
// 場の音（ずっと鳴っている物）。確定・候補の記録には残さない
const BED = new Set(['speech', 'music', 'air_conditioner', 'tv', 'footsteps', 'vacuum', 'dishes', 'laughter']);

claim('input.sound_classify', {
  primary: 'scores',
  create(api) {
    const rt = api.runtime;
    const win = dur(api.raw('window'), 1500), hop = win * (1 - (api.raw('overlap') ?? 0.5));
    let next = 0, wasOn = false;
    api.set('top', []); api.set('timeline', []); api.set('hop', hop);
    const custom = () => (api.db?.has('custom_sounds') ? api.db.all(`SELECT * FROM "custom_sounds" WHERE status IN ('quick_ready','model_ready')`, [], 'custom_sounds') : []);
    let customRows = [];
    api.on('data', (c) => { if (c.table === 'custom_sounds') customRows = custom(); });
    return {
      update(t) {
        const on = micInUse(rt);
        if (!on) { if (wasOn) { api.set('top', []); wasOn = false; } return; }
        if (!wasOn) { wasOn = true; next = Math.ceil(t / hop) * hop; if (!customRows.length) customRows = custom(); }
        if (t < next) return;
        next += hop;
        const s = sampleStream(api.replay('sound'), t);
        const scores = { ...(s?.s || {}) };
        // 自作の音（端末内の簡易照合）: 教えた音の埋め込みに近い窓は高い一致度になる。模擬ではドアチャイムの窓から作る
        for (const c of customRows) {
          const base = scores.door_bell || 0;
          scores[`custom_${c.id}`] = base > 0.4 ? Math.min(0.97, Math.round((0.6 + base * 0.52) * 100) / 100) : Math.round(base * 0.3 * 100) / 100;
        }
        const name = (k) => (k.startsWith('custom_') ? customRows.find((c) => `custom_${c.id}` === k)?.name || '自作の音' : SOUND_JA[k] || k);
        const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
        const top = ranked.filter(([, v]) => v >= 0.15).slice(0, api.raw('top_k') ?? 3).map(([k, v]) => ({ label: k, name: name(k), score: v, bed: BED.has(k), icon: SOUND_ICON[k.startsWith('custom_') ? 'custom' : k] || 'waveform' }));
        api.set('top', top);
        api.set('quiet', !ranked.length || ranked[0][1] < 0.35);
        api.set('names', Object.fromEntries(ranked.map(([k]) => [k, name(k)])));
        // タイムライン（直近 3 分）: 0.5 以上の音を窓ごとに
        const tl = api.out.timeline.filter((x) => x.t > t - 180000);
        for (const [k, v] of ranked) if (v >= 0.5) tl.push({ t, label: k, name: name(k), score: v, bed: BED.has(k) });
        api.set('timeline', tl);
        api.emit('scores', scores);
      },
    };
  },
});

claim('proc.threshold', {
  create(api) {
    const rt = api.runtime;
    const st = new Map();     // 識別子 -> {n, active, peak, rise_t, first_wall, low_since, cand}
    let rules = null;
    const ruleOf = (label) => {
      if (!rules) rules = api.db?.has('alert_rules') ? api.db.all('SELECT * FROM "alert_rules"', [], 'alert_rules') : [];
      return rules.find((r) => r.label === label);
    };
    api.on('data', (c) => { if (c.table === 'alert_rules') rules = null; });
    api.set('near', {}); api.set('near_total', 0); api.set('active', []);
    const amb = () => [...rt.nodes.values()].find((n) => n.cfg.type === 'input.sound_classify');
    const holdN = () => Math.round(dur(api.raw('hold'), 1500) / (amb()?.out.hop || 750)) + 1;
    const scoresRef = (Array.isArray(api.raw('from')) ? api.raw('from') : [api.raw('from')]).find((r) => /\.scores$/.test(r)) || 'ambient.scores';
    api.on(scoresRef, (scores) => {
      if (!api.enabled() || !scores) return;
      const thr = Number(api.get('above') ?? 0.7), hys = Number(api.raw('hysteresis') ?? 0.15);
      const now = rt.t, wall = rt.now(), names = amb()?.out.names || {};
      for (const label of new Set([...Object.keys(scores), ...st.keys()])) {
        const v = scores[label] ?? 0;
        if (BED.has(label)) continue;
        const rule = ruleOf(label);
        const s = st.get(label) || { n: 0, active: false, peak: 0, cand: null };
        st.set(label, s);
        if (v >= thr) {
          s.n++;
          if (s.n === 1) { s.rise_t = now; s.first_wall = wall; api.signal('rise', { label, t: now }); }
          s.peak = Math.max(s.peak, v);
          s.low_since = null;
          if (!s.active) { s.cand ||= { peak: 0, t: now, wall }; s.cand.peak = Math.max(s.cand.peak, v); }
          if (s.n >= holdN() && !s.active) {
            s.active = true; s.cand = null;
            const ev = { label, name: nameOf(label, names), status: 'confirmed', conf: Math.round(s.peak * 100) / 100, started_at: s.first_wall, enabled: !!rule?.enabled, rise_t: s.rise_t, t: now };
            api.emit('event', ev);
            ev.event_id = rt.current.sound_events?.id;
            api.signal('confirmed', ev);
            api.set('last', ev);
          }
        } else {
          s.n = 0;
          // 確定していない山（しきい値の少し下まで来た・超えたが続かなかった）は候補として 1 回だけ残す
          if (!s.active && v >= thr - 0.2) { s.cand ||= { peak: 0, t: now, wall }; s.cand.peak = Math.max(s.cand.peak, v, s.peak); }
          else if (s.cand && !s.active) { flushCandidate(label, s, names); }
          if (s.active) {
            if (v < thr - hys) { s.low_since ??= now; if (now - s.low_since > 120000) { s.active = false; s.peak = 0; } }
            else s.low_since = null;
          } else s.peak = 0;
        }
      }
      api.set('active', [...st].filter(([, s]) => s.active).map(([k]) => k));
    });
    function nameOf(label, names) { return names[label] || ruleOf(label)?.name || SOUND_JA[label] || label; }
    function flushCandidate(label, s, names) {
      const c = s.cand; s.cand = null;
      if (!ruleOf(label)) return;   // 候補は「知らせる音」の表にある音だけ残す（見逃しに気づくため）
      const near = { ...api.out.near, [label]: (api.out.near[label] || 0) + 1 };
      api.set('near', near); api.set('near_total', (api.out.near_total || 0) + 1);
      api.emit('event', { label, name: nameOf(label, names), status: 'candidate', conf: Math.round(c.peak * 100) / 100, started_at: c.wall });
    }
    return {};
  },
});

claim('proc.filter', {
  create(api) {
    const rt = api.runtime;
    const last = new Map();
    api.set('counts', {}); api.set('delay_ms', []); api.set('suppressed', 0);
    api.onFrom((ev) => {
      if (!api.enabled() || !ev) return;
      const w = api.raw('when');
      if (w && !rt.test(w, { ev })) return;
      const gap = dur(api.raw('dedupe'), 0);
      if (gap && last.has(ev.label) && rt.t - last.get(ev.label) < gap) { api.set('suppressed', api.out.suppressed + 1); return; }
      last.set(ev.label, rt.t);
      api.set('counts', { ...api.out.counts, [ev.label]: (api.out.counts[ev.label] || 0) + 1 });
      api.set('delay_ms', [...api.out.delay_ms, rt.t - (ev.rise_t ?? rt.t)]);
      if (ev.event_id && api.db.has('sound_events')) api.db.update('sound_events', ev.event_id, { notified: true });
      api.set('last', { ...ev, t: rt.t });
      api.signal('fired', ev);
    });
    return {};
  },
});
