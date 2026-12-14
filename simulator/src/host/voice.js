// 土台の声。小アプリの brood.voice.say と相棒の返事は、全部ここを通る。
// 普段は良い声（録った声 → 置いた声 → Gemini を流しながら）。端末の読み上げはネットも PC も無い時だけ。
// 実機（iPhone）も同じ順番で、最後の手段は AVSpeechSynthesizer のプレミアムの声。
let ctx = null;
const blobs = new Map();          // 先に作った声: キー -> AudioBuffer
let current = null;               // 鳴っている物（止めるため）

function audio() { ctx ||= new AudioContext({ sampleRate: 24000 }); if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx; }
const keyOf = (text, voice = '') => `${voice}|${text}`;

/** 止める */
export function hush() {
  if (current) { for (const s of current.nodes) { try { s.stop(); } catch {} } current.abort?.abort(); current.done?.('stopped'); current = null; }
  try { speechSynthesis.cancel(); } catch {}
}

/** 先に作って手元に置く（合図・掛け声など、待たせたくない言葉） */
export async function prepare(texts, { voice } = {}) {
  const got = await Promise.all(texts.map(async (t) => {
    const k = keyOf(t, voice); if (blobs.has(k)) return 'ready';
    const r = await fetch('/api/voice/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: t, voice }) }).catch(() => null);
    if (r?.status !== 200) return 'device';
    blobs.set(k, await audio().decodeAudioData(await r.arrayBuffer()));
    return r.headers.get('x-brood-engine');
  }));
  return got;
}

function playBuffer(buf, nodes) {
  const c = audio(), s = c.createBufferSource(); s.buffer = buf; s.connect(c.destination); s.start(); nodes.push(s);
  return new Promise((r) => { s.onended = () => r(); });
}

/** 話す。{ engine: recorded|prepared|cloud|local|device, first_ms } を返す（wait なら話し終わってから） */
export async function speak(text, { voice, wait = true, onEngine } = {}) {
  text = String(text || '').trim().slice(0, 300); if (!text) return { engine: 'none' };
  hush();
  const t0 = performance.now();
  const me = { nodes: [], abort: new AbortController() };
  let finish; const done = new Promise((r) => { finish = r; }); me.done = finish;
  current = me;
  const buf = blobs.get(keyOf(text, voice));
  let engine = 'prepared', first = 0;
  if (buf) { playBuffer(buf, me.nodes).then(() => finish('prepared')); }
  else {
    const r = await fetch('/api/voice/stream', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, voice }), signal: me.abort.signal }).catch(() => null);
    if (r?.status === 200 && r.headers.get('content-type') === 'audio/wav') {
      engine = r.headers.get('x-brood-engine') || 'cloud';
      const b = await audio().decodeAudioData(await r.arrayBuffer());
      blobs.set(keyOf(text, voice), b);
      first = performance.now() - t0;
      playBuffer(b, me.nodes).then(() => finish(engine));
    } else if (r?.status === 200) {
      // 流しながら鳴らす: 16 ビットの PCM を少しずつ AudioBuffer にして、途切れないように並べる
      engine = 'cloud';
      const c = audio(), rate = Number(r.headers.get('x-brood-rate')) || 24000;
      let at = 0, carry = null, last = null;
      const rd = r.body.getReader();
      (async () => {
        for (;;) {
          const { done: end, value } = await rd.read().catch(() => ({ done: true }));
          if (end || current !== me) break;
          let bytes = value;
          if (carry) { const m = new Uint8Array(carry.length + bytes.length); m.set(carry); m.set(bytes, carry.length); bytes = m; carry = null; }
          if (bytes.length % 2) { carry = bytes.slice(-1); bytes = bytes.slice(0, -1); }
          const n = bytes.length / 2; if (!n) continue;
          const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          const ab = c.createBuffer(1, n, rate), ch = ab.getChannelData(0);
          for (let i = 0; i < n; i++) ch[i] = dv.getInt16(i * 2, true) / 32768;
          const s = c.createBufferSource(); s.buffer = ab; s.connect(c.destination);
          at = Math.max(at, c.currentTime + 0.05); s.start(at); at += ab.duration; me.nodes.push(s); last = s;
          if (!first) first = performance.now() - t0;
        }
        if (last) last.onended = () => finish('cloud'); else finish('cloud');
      })();
    } else {
      // ネットも PC も無い時だけ、端末の読み上げ。自動の試験（navigator.webdriver）では鳴らさない（OS の読み上げはブラウザの消音が効かない）
      engine = 'device';
      if (navigator.webdriver) { setTimeout(() => finish('device'), 300 + text.length * 60); }
      else try {
        const u = new SpeechSynthesisUtterance(text); u.lang = 'ja-JP';
        const ja = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('ja'));
        u.voice = ja.find((v) => /premium|enhanced|natural|online/i.test(v.name)) || ja[0] || null;
        u.onend = u.onerror = () => finish('device'); speechSynthesis.speak(u);
      } catch { finish('device'); }
      setTimeout(() => finish('device'), 600 + text.length * 170);
    }
  }
  onEngine?.(engine);
  if (!wait) return { engine };
  await done;
  if (current === me) current = null;
  return { engine, first_ms: Math.round(first) };
}
