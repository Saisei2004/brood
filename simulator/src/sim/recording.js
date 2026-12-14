// 録画（dodai-rec/1。PC 側 pc-server/src/recordings.mjs と同じ形）を読む・作る・引く。DOM 非依存。
// {
//   format: "dodai-rec/1", app, name, started_at, duration_ms,
//   streams: { <話題>: { kind, samples: [{ t(ms), ...値 }] } },
//   labels:  [{ t, text, kind?, value? }],     // 喋った内容＝正解ラベル（「1」「2」…「今のは浅い」）
//   frames:  [{ t, jpeg_base64 }]               // 代表フレーム（任意）
// }
// 平らな形 {events: [{t, topic, ...}]} も読める。

export const REC_FORMAT = 'dodai-rec/1';

export function normalizeRec(doc) {
  if (!doc) return null;
  if (doc.streams) return doc;
  if (Array.isArray(doc.events)) {
    const streams = {};
    for (const e of doc.events) {
      const { topic, ...rest } = e;
      (streams[topic] ||= { kind: topic, samples: [] }).samples.push(rest);
    }
    return { ...doc, format: REC_FORMAT, streams };
  }
  throw new Error('録画の形が読めません（dodai-rec/1 ではありません）');
}

/** 話題の t ms の値。pose（骨格）はフレーム間を線形補間、それ以外は直前の値 */
export function sampleStream(stream, tMs) {
  const s = stream?.samples;
  if (!s || !s.length) return null;
  if (tMs <= s[0].t) return s[0];
  const last = s[s.length - 1];
  if (tMs >= last.t) return last;
  // 二分探索
  let lo = 0, hi = s.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m].t <= tMs) lo = m; else hi = m; }
  const A = s[lo], B = s[hi];
  if (stream.kind !== 'pose') return A;
  const a = (tMs - A.t) / (B.t - A.t || 1);
  return { t: tMs, people: A.people.map((pa, j) => lerpPerson(pa, B.people[j] || pa, a)) };
}

function lerpPerson(pa, pb, a) {
  const kp = {};
  for (const k of Object.keys(pa.kp)) {
    const x = pa.kp[k], y = pb.kp[k] || x;
    kp[k] = { x: x.x + (y.x - x.x) * a, y: x.y + (y.y - x.y) * a, c: x.c + (y.c - x.c) * a };
  }
  return { id: pa.id, kp };
}

/** 試験の式で使う label.* を録画のラベルから作る */
export function recTruth(rec) {
  const labels = rec?.labels || [];
  const reps = labels.filter((l) => l.kind === 'rep_end');
  const bad = labels.filter((l) => l.kind === 'bad_form');
  const out = labels.find((l) => l.kind === 'out');
  const truth = {
    count: reps.length ? Math.max(...reps.map((l) => Number(l.value) || 0)) : 0,
    reps: reps.map((l) => l.t),
    bad_form: bad.map((l) => ({ t: l.t, rule: l.rule })),
    out: out ? out.t : null,
    duration: rec?.duration_ms ?? 0,
    value: {},
  };
  // ほかの種類のラベル（p03 で追加）: label.<種類> = 時刻の列、label.value.<種類> = 最後の値。上の鍵は上書きしない
  for (const l of labels) {
    if (!l.kind || l.kind === 'rep_end' || l.kind === 'bad_form' || l.kind === 'out') continue;
    if (!(l.kind in truth)) truth[l.kind] = [];
    if (Array.isArray(truth[l.kind])) truth[l.kind].push(l.t);
    if (l.value != null) truth.value[l.kind] = l.value;
  }
  return truth;
}

/** スクワットのフィクスチャ（src/sim/fixtures/squat.js の形）を dodai-rec/1 にする */
export function fixtureToRec(fx, { app, name, started_at = '2026-12-13T19:00:00+09:00' } = {}) {
  const r4 = (v) => Math.round(v * 10000) / 10000;
  const pose = fx.frames.map((f) => ({
    t: Math.round(f.t * 1000),
    people: f.people.map((p) => ({ id: p.id, kp: Object.fromEntries(Object.entries(p.kp).map(([k, v]) => [k, { x: r4(v.x), y: r4(v.y), c: Math.round(v.c * 1000) / 1000 }])) })),
  }));
  const camera = fx.frames.filter((_, i) => i % 3 === 0).map((f) => ({ t: Math.round(f.t * 1000), brightness: r4(f.brightness), scene: 'room' }));
  const labels = [];
  let n = 0;
  for (const r of fx.labels.reps) {
    if (r.counted) labels.push({ t: Math.round(r.t_end * 1000), text: String(++n), kind: 'rep_end', value: n });
    if (r.depth === 'shallow') labels.push({ t: Math.round(r.t_end * 1000) + 400, text: '今のは浅い', kind: 'bad_form', rule: 'depth' });
    if (r.knee_forward) labels.push({ t: Math.round(r.t_end * 1000) + 400, text: '今のは膝が前', kind: 'bad_form', rule: 'knee_forward' });
  }
  if (fx.labels.out_at != null) labels.push({ t: Math.round(fx.labels.out_at * 1000) + 1600, text: '外に出た', kind: 'out' });
  labels.sort((a, b) => a.t - b.t);
  return {
    format: REC_FORMAT, app, name, started_at,
    duration_ms: Math.round(fx.duration_s * 1000),
    device: { model: 'iPhone（模擬）', camera: 'front', fps: fx.fps },
    streams: { camera: { kind: 'camera', samples: camera }, pose: { kind: 'pose', samples: pose } },
    labels,
  };
}
