// p08 おとしるべの録画フィクスチャ（dodai-rec/1）を作る。tools/make-fixtures.mjs から呼ぶ。
// 話題（streams）:
//   mic   {t, db, clip}        入力の大きさ（dBFS の目安、10 回/秒）。clip は割れ
//   sound {t, s:{識別子:信頼度}} 内蔵の音の分類の窓（1.5 秒窓・50% 重なり＝0.75 秒ごと）
//   song  {t, id, need}        流れている曲（目録の id。null は曲なし）。need は一致までに聴く必要のある ms
//   loc   {t, lat, lon, acc}   位置（模擬の街の座標を緯度経度に直した物）
//   net   {t, online}          電波（false の間はオフライン。曲は音の特徴だけ保存して、つながったら照合する）
//   device {t, battery, charging} 電池（0〜1）と充電中か。見守りは 20% 未満で曲の認識を止め、10% 未満で止める
//   session {t, state}         マイクの使える状態（ok｜call＝通話中｜taken＝ほかのアプリが録音中）。見守りは止めて、戻れば再開
// labels: 正解。kind は event（鳴った音。value＝識別子）と song（流れた曲。value＝目録 id）。
//   周りの音の正解はラベルにも残すが、試験の式（run-test）は今は label.count などしか読めないため、
//   定義の tests は「何回知らせたか」を下の正解表の数と比べる（REQUESTS.md に記載）。
import { rng, toLatLon } from '../../src/blocks/ext/p08/catalog.js';

const HOP = 750;
const PLACES = {
  cafe: toLatLon(-352.8 + 18, 509.4 - 12),      // カフェ つむぎ の店先
  home: toLatLon(-40, 140),                    // 自宅（弥生町中央公園の近く）
};

/** 録画を 1 本作る。events: [{label, from, to, peak, bursts?, rise?}] songs: [{id, from, to, need}] */
function build({ name, seconds, seed, base, events = [], songs = [], loc = [], speechy = [], loud = [], net = null, device = null, session = null }) {
  const r = rng(seed);
  const dur = seconds * 1000;
  const mic = [], sound = [], song = [], locS = [], labels = [];
  // 曲
  let lastId;
  for (let t = 0; t <= dur; t += 500) {
    const s = songs.find((x) => t >= x.from * 1000 && t < x.to * 1000);
    const id = s ? s.id : null;
    if (id !== lastId) { song.push({ t, id, need: s ? s.need : 0 }); lastId = id; }
  }
  for (const s of songs) labels.push({ t: s.from * 1000, text: `曲 ${s.id}`, kind: 'song', value: s.id });
  // 位置
  for (const l of loc) { const p = PLACES[l.at]; locS.push({ t: l.t * 1000, lat: p.lat, lon: p.lon, acc: l.acc ?? 12, place: l.at }); }
  // 音の分類の窓
  for (let t = 0; t <= dur; t += HOP) {
    const s = {};
    for (const [k, v] of Object.entries(base)) s[k] = clamp(v + (r() - 0.5) * 0.08);
    for (const e of events) {
      const a = e.from * 1000, b = e.to * 1000;
      if (t < a || t > b) continue;
      let on = true;
      if (e.bursts) { const ph = ((t - a) / 1000) % (e.bursts[0] + e.bursts[1]); on = ph < e.bursts[0]; }
      const k = Math.floor((t - a) / HOP);
      let v = on ? e.peak - r() * (e.jitter ?? 0.05) : 0.18 + r() * 0.1;
      if (e.rise && k < e.rise.length) v = e.rise[k];
      s[e.label] = clamp(Math.max(s[e.label] || 0, v));
    }
    for (const sp of speechy) if (t >= sp[0] * 1000 && t <= sp[1] * 1000) s.speech = clamp(0.68 + r() * 0.2);
    for (const [k, v] of Object.entries(s)) s[k] = Math.round(v * 100) / 100;
    sound.push({ t, s });
  }
  for (const e of events) if (!e.noLabel) labels.push({ t: e.from * 1000, text: e.text || e.label, kind: 'event', value: e.label });
  // 入力の大きさ
  const micStep = seconds > 400 ? 500 : 100;   // 長い見守りは 2 回/秒で十分
  for (let t = 0; t <= dur; t += micStep) {
    const playing = songs.some((x) => t >= x.from * 1000 && t < x.to * 1000);
    const ev = events.some((e) => t >= e.from * 1000 && t <= e.to * 1000 && e.peak >= 0.6);
    const isLoud = loud.some((x) => t >= x[0] * 1000 && t <= x[1] * 1000);
    let db = -52 + r() * 4;
    if (playing) db = -30 + Math.sin(t / 380) * 5 + Math.sin(t / 97) * 3 + r() * 4;
    if (ev) db = Math.max(db, -26 + r() * 8);
    if (isLoud) db = -4 + r() * 3;
    if (speechy.some((sp) => t >= sp[0] * 1000 && t <= sp[1] * 1000)) db += 3;
    mic.push({ t, db: Math.round(db * 10) / 10, clip: db > -3 });
  }
  const streams = { mic: { kind: 'audio_level', samples: mic }, sound: { kind: 'sound_scores', samples: sound }, song: { kind: 'song_presence', samples: song }, loc: { kind: 'location', samples: locS } };
  // 電波・電池・マイクの使える状態（変わった時だけの点）。試験の録画の長さより後の点は、舞台（台本）で使う
  if (net) streams.net = { kind: 'network', samples: net.map(([t, online]) => ({ t: t * 1000, online })) };
  if (device) streams.device = { kind: 'device_state', samples: device.map(([t, battery, charging]) => ({ t: t * 1000, battery, charging })) };
  if (session) streams.session = { kind: 'audio_session', samples: session.map(([t, state]) => ({ t: t * 1000, state })) };
  for (const [t, online] of net || []) if (t > 0) labels.push({ t: t * 1000, text: online ? '電波が戻る' : 'オフライン', kind: 'net', value: online });
  for (const [t, state] of session || []) if (t > 0) labels.push({ t: t * 1000, text: { call: '電話がかかる', taken: 'ほかのアプリが録音', ok: 'マイクが戻る' }[state], kind: 'session', value: state });
  return {
    format: 'dodai-rec/1', app: 'sound_id', name, started_at: '2026-12-13T07:40:00+09:00', duration_ms: dur,
    streams,
    labels: labels.sort((a, b) => a.t - b.t),
  };
}
const clamp = (v) => Math.max(0, Math.min(1, v));
const CRY_RISE = [0.82, 0.91, 0.93];

export function makeP08Fixtures(out) {
  // 1) 見本（舞台の既定）: カフェで曲 → 静か → 自動で続けて 2 曲 → 家で見守り（赤ちゃん・ドアチャイムの見逃し・犬）
  out('sound_id', 'demo_day', build({
    name: 'demo_day', seconds: 330, seed: 8,
    base: { speech: 0.22, dishes: 0.12, air_conditioner: 0.3, music: 0.05 },
    songs: [{ id: 'c-0412', from: 0, to: 40, need: 3800 }, { id: 'c-0733', from: 74, to: 108, need: 4200 }, { id: 'c-1677', from: 112, to: 132, need: 3600 }],
    speechy: [[1.5, 6]],
    events: [
      { label: 'music', from: 0, to: 40, peak: 0.86, noLabel: true }, { label: 'music', from: 74, to: 132, peak: 0.84, noLabel: true },
      { label: 'dishes', from: 44, to: 52, peak: 0.55, noLabel: true },
      { label: 'baby_crying', from: 150, to: 205, peak: 0.93, bursts: [6, 2], rise: CRY_RISE, text: '赤ちゃんが泣く（1 回）' },
      { label: 'door_bell', from: 262, to: 264.5, peak: 0.65, jitter: 0.01, text: 'ドアチャイム（0.65 で見逃し）' },
      { label: 'dog_bark', from: 290, to: 296, peak: 0.88, text: '犬（知らせない音）' },
    ],
    loc: [{ t: 0, at: 'cafe', acc: 15 }, { t: 135, at: 'home', acc: 10 }],
    // 舞台の台本（sound_id_daily）用。試験（330 秒）より後: 700 秒で電話（30 秒）、800 秒で電池 19%、870 秒で 9%
    session: [[0, 'ok'], [700, 'call'], [730, 'ok']],
    device: [[0, 0.82, false], [800, 0.19, false], [870, 0.09, false]],
  }));
  // 2) 夜の見守り 30 分（見逃しの試験）: 赤ちゃん 3 回（1 回目は 3 分続く）・火災報知器 1 回。紛らわしい音も混ぜる
  out('sound_id', 'night_monitor', build({
    name: 'night_monitor', seconds: 1800, seed: 21,
    base: { air_conditioner: 0.34, speech: 0.06, music: 0.03 },
    events: [
      { label: 'tv', from: 120, to: 400, peak: 0.8, noLabel: true }, { label: 'speech', from: 120, to: 400, peak: 0.7, noLabel: true },
      { label: 'baby_crying', from: 250, to: 251.5, peak: 0.74, jitter: 0.01, text: 'テレビの中の赤ちゃん（2 窓だけ。知らせない）', noLabel: true },
      { label: 'baby_crying', from: 500, to: 680, peak: 0.93, bursts: [7, 3], rise: CRY_RISE, text: '赤ちゃん 1 回目（3 分）' },
      { label: 'dog_bark', from: 700, to: 706, peak: 0.9 },
      { label: 'door_bell', from: 900, to: 902.5, peak: 0.65, jitter: 0.01, text: 'ドアチャイム（0.65 で見逃し）' },
      { label: 'baby_crying', from: 1000, to: 1040, peak: 0.9, bursts: [5, 2], rise: CRY_RISE, text: '赤ちゃん 2 回目' },
      { label: 'dishes', from: 1050, to: 1056, peak: 0.7, noLabel: true },
      { label: 'smoke_alarm', from: 1053, to: 1053.8, peak: 0.72, jitter: 0, noLabel: true },
      { label: 'smoke_alarm', from: 1200, to: 1230, peak: 0.96, bursts: [1, 0.5], text: '火災報知器' },
      { label: 'music', from: 1300, to: 1450, peak: 0.85, noLabel: true },
      { label: 'baby_crying', from: 1500, to: 1620, peak: 0.92, bursts: [6, 3], rise: CRY_RISE, text: '赤ちゃん 3 回目' },
    ],
    loc: [{ t: 0, at: 'home' }],
    // 1100 秒で電話（30 秒。見守りは一時停止して再開）、充電器を抜いて 1700 秒で電池 19%、1760 秒で 9%（止める）
    session: [[0, 'ok'], [1100, 'call'], [1130, 'ok']],
    device: [[0, 0.64, true], [1650, 0.21, false], [1700, 0.19, false], [1760, 0.09, false]],
  }));
  // 3) 昼の生活音 10 分（誤検知の試験）: 知らせる音は鳴らない。似た音がしきい値の近くまで来る
  out('sound_id', 'daytime_noise', build({
    name: 'daytime_noise', seconds: 600, seed: 33,
    base: { air_conditioner: 0.2, speech: 0.3, footsteps: 0.15 },
    events: [
      { label: 'vacuum', from: 30, to: 150, peak: 0.88, noLabel: true },
      { label: 'tv', from: 160, to: 420, peak: 0.78, noLabel: true },
      { label: 'baby_crying', from: 200, to: 201.5, peak: 0.76, jitter: 0, noLabel: true },
      { label: 'kettle', from: 300, to: 330, peak: 0.86, noLabel: true },
      { label: 'smoke_alarm', from: 310, to: 316, peak: 0.66, jitter: 0.02, noLabel: true },
      { label: 'microwave', from: 440, to: 443, peak: 0.84, noLabel: true },
      { label: 'door_bell', from: 441, to: 442, peak: 0.73, jitter: 0, noLabel: true },
      { label: 'laughter', from: 500, to: 560, peak: 0.7, bursts: [3, 4], noLabel: true },
      { label: 'dishes', from: 560, to: 600, peak: 0.8, noLabel: true },
    ],
    loc: [{ t: 0, at: 'home' }],
  }));
}

// 4) 地下鉄（オフラインの保留）: 電波の無い所で曲を聞き、音の特徴だけ保存 → 60 秒で電波が戻って照合する
export function makeP08Subway(out) {
  out('sound_id', 'subway', build({
    name: 'subway', seconds: 90, seed: 41,
    base: { speech: 0.3, footsteps: 0.2, music: 0.05 },
    songs: [{ id: 'c-0733', from: 0, to: 30, need: 4200 }],
    events: [{ label: 'music', from: 0, to: 30, peak: 0.8, noLabel: true }],
    loc: [{ t: 0, at: 'cafe', acc: 25 }],
    net: [[0, false], [60, true]],
  }));
}
export default (out) => { makeP08Fixtures(out); makeP08Subway(out); };
