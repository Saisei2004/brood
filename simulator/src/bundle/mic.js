// 録音と文字起こし（brood.mic・brood.speech の土台側）。
// マイクの音を 16 kHz・16 bit に落として貯め、live なら 0.25 秒ごとに PC の /api/speech/live へ流す。
// 届いた文は、決まりで単語を探して keyword の知らせも出す（AI を使わないので速い）。
// 実機では AVAudioEngine（iOS）・AudioRecord（Android）が同じ形の PCM を作る。

const RATE = 16000;

export class Mic {
  constructor({ emit, log }) { this.emit = emit; this.log = log || (() => {}); this.chunks = []; this.text = ''; }

  async start({ live = false, keywords = [], lang = 'ja', level = true } = {}) {
    if (this.stream) throw Object.assign(new Error('もう録音しています'), { code: 'Busy' });
    this.keywords = (keywords || []).map(String).filter(Boolean).slice(0, 50);
    this.found = new Map();
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    const proc = this.ctx.createScriptProcessor(4096, 1, 1);
    const ratio = this.ctx.sampleRate / RATE;
    let pending = [];
    let lastLevel = 0;
    proc.onaudioprocess = (e) => {
      const x = e.inputBuffer.getChannelData(0);
      const n = Math.floor(x.length / ratio);
      const out = new Int16Array(n);
      let sum = 0;
      for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, x[Math.floor(i * ratio)])); out[i] = v * 32767; sum += v * v; }
      this.chunks.push(out);
      if (live) pending.push(out);
      const now = performance.now();
      if (level && now - lastLevel > 100) { lastLevel = now; this.emit('level', { rms: Math.round(Math.sqrt(sum / Math.max(1, n)) * 1000) / 1000 }); }
    };
    src.connect(proc); proc.connect(this.ctx.destination);   // 出力は 0（ScriptProcessor を動かすためだけにつなぐ。何も鳴らない）
    this.proc = proc; this.t0 = performance.now();
    if (live) {
      const r = await fetch('/api/speech/live/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang }) });
      const d = await r.json();
      if (!r.ok) { this.log('speech', `その場の文字起こしが使えません: ${d.error}`); this.emit('transcript', { text: '', final: true, error: d.error }); }
      else {
        this.sid = d.sid;
        this.sendTimer = setInterval(() => {
          if (!pending.length) return;
          const all = concat(pending); pending = [];
          fetch(`/api/speech/live/${this.sid}/audio`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pcm_base64: b64(new Uint8Array(all.buffer)) }) }).catch(() => {});
        }, 250);
        this.poll();
      }
    }
    return { recording: true, live: !!this.sid, rate: RATE };
  }

  async poll() {
    let since = 0;
    while (this.sid) {
      const sid = this.sid;
      const d = await fetch(`/api/speech/live/${sid}/events?since=${since}`).then((r) => r.json()).catch(() => null);
      if (!d || sid !== this.sid) break;
      since = d.rev;
      for (const ev of d.events || []) {
        if (ev.type === 'transcript') { this.text += ev.text; this.emit('transcript', { text: ev.text, final: true, all: this.text, at: ev.at }); this.match(ev.text, ev.at); }
        if (ev.type === 'error') this.emit('transcript', { text: '', final: true, error: ev.message });
      }
      if (d.closed) break;
    }
  }

  // 決まりで単語を探す（大文字小文字・全角半角をそろえる）
  match(text, at) {
    const norm = (s) => s.normalize('NFKC').toLowerCase();
    const t = norm(text);
    for (const k of this.keywords) {
      if (!t.includes(norm(k))) continue;
      const i = t.indexOf(norm(k));
      const hit = { word: k, sentence: text, at: at ?? Math.round(performance.now() - this.t0), context: text.slice(Math.max(0, i - 20), i + k.length + 20) };
      this.found.set(k, (this.found.get(k) || 0) + 1);
      this.emit('keyword', hit);
    }
  }

  async stop({ transcribe = false, keywords } = {}) {
    if (!this.stream) return { wav_base64: '', ms: 0, text: '' };
    clearInterval(this.sendTimer);
    this.proc?.disconnect();
    this.stream.getTracks().forEach((t) => t.stop());
    await this.ctx?.close().catch(() => {});
    const ms = Math.round(performance.now() - this.t0);
    const pcm = concat(this.chunks);
    this.stream = null; this.chunks = [];
    let text = this.text;
    if (this.sid) {
      const sid = this.sid;
      const d = await fetch(`/api/speech/live/${sid}/stop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json()).catch(() => ({}));
      this.sid = null;
      // 止めた後に届いた分も拾う
      if (d.text && d.text.length > this.text.length) { const rest = d.text.slice(this.text.length); this.text = d.text; text = d.text; this.emit('transcript', { text: rest, final: true, all: d.text }); this.match(rest); }
    }
    const wav_base64 = b64(wav(pcm));
    if (transcribe && !text) {
      if (keywords) this.keywords = keywords;
      const r = await transcribeAudio({ audio_base64: wav_base64, type: 'audio/wav' });
      text = r.text; this.match(text);
    }
    return { wav_base64, type: 'audio/wav', ms, text, keywords: Object.fromEntries(this.found || []) };
  }

  dispose() {
    // 録音中なら止める（stop が Live も閉じる）。録音していなくても Live が残っていれば閉じる
    if (this.stream) { this.stop().catch(() => {}); return; }
    if (this.sid) { fetch(`/api/speech/live/${this.sid}/stop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', keepalive: true }).catch(() => {}); this.sid = null; }
  }
}

/** 録った音を文字にする（PC の Gemini Flash-Lite） */
export async function transcribeAudio({ audio_base64, type = 'audio/wav', lang = 'ja', hint }) {
  const r = await fetch('/api/speech/transcribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ base64: audio_base64, type, lang, hint }) });
  const d = await r.json();
  if (!r.ok) throw Object.assign(new Error(d.error || '文字起こしに失敗しました'), { code: 'Service' });
  return d;
}

/** 音の簡単な分析（決まりで。AI は使わない）: 長さ・音量・声のありそうな割合・高さ（自己相関） */
export function analyzeWav(base64) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const dv = new DataView(bytes.buffer);
  const rate = dv.getUint32(24, true);
  const pcm = new Int16Array(bytes.buffer.slice(44));
  const frame = Math.floor(rate * 0.03);
  const frames = [];
  for (let i = 0; i + frame <= pcm.length; i += frame) {
    let s = 0; for (let j = 0; j < frame; j++) { const v = pcm[i + j] / 32768; s += v * v; }
    frames.push(Math.sqrt(s / frame));
  }
  const loud = frames.filter((r) => r > 0.02);
  const pitches = [];
  for (let f = 0; f < frames.length; f += 3) {
    if (frames[f] <= 0.02) continue;
    const off = f * frame; let best = 0, bestLag = 0;
    for (let lag = Math.floor(rate / 400); lag < Math.floor(rate / 70); lag++) {
      let c = 0; for (let j = 0; j < frame; j++) c += (pcm[off + j] || 0) * (pcm[off + j + lag] || 0);
      if (c > best) { best = c; bestLag = lag; }
    }
    if (bestLag) pitches.push(rate / bestLag);
  }
  pitches.sort((a, b) => a - b);
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  return {
    seconds: Math.round((pcm.length / rate) * 100) / 100,
    rms: Math.round(avg(frames) * 1000) / 1000,
    peak: Math.round(Math.max(0, ...frames) * 1000) / 1000,
    voiced_ratio: Math.round((loud.length / Math.max(1, frames.length)) * 100) / 100,
    pitch_hz: pitches.length ? Math.round(pitches[Math.floor(pitches.length / 2)]) : null,
    levels: frames.filter((_, i) => i % Math.max(1, Math.floor(frames.length / 60)) === 0).map((r) => Math.round(r * 1000) / 1000).slice(0, 60),
  };
}

function concat(list) { const n = list.reduce((a, c) => a + c.length, 0); const out = new Int16Array(n); let o = 0; for (const c of list) { out.set(c, o); o += c.length; } return out; }
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
function wav(pcm) {
  const buf = new ArrayBuffer(44 + pcm.length * 2), dv = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, RATE, true); dv.setUint32(28, RATE * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
  new Int16Array(buf, 44).set(pcm);
  return new Uint8Array(buf);
}
