// 声（読み上げ）。小アプリの brood.voice.say は土台を通ってここに来る。
// 普段は良い声を使い、端末の機械的な声は最後の手段にする。順番:
//   1. 録っておいた声（store/voice/library/。利用者が自分で録った言葉・選んで残した言葉）… そのまま流す
//   2. 置いてある声（store/voice/<hash>.wav）… 一度合成した言葉は合成し直さない。prepare で先に作れば待ち 0
//   3. クラウド（Gemini の読み上げ、既定 gemini-3.8-flash-tts）… 流しながら返すので最初の音まで約 0.5 秒（2026-12-14 の実測）
//   4. ローカル（VOICEVOX、http://127.0.0.1:50021）… ネットが無い時。動いていれば使う
// どれも無ければ 204 を返し、土台は端末の読み上げ（iPhone は AVSpeechSynthesizer のプレミアムの声）に落とす。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export const TTS_MODEL = process.env.BROOD_TTS_MODEL || 'gemini-3.8-flash-tts';
const VOICEVOX = process.env.BROOD_VOICEVOX || 'http://127.0.0.1:50021';
// 声の名前（Gemini の声）。明るい・落ち着いた・はきはき、の 3 つだけ出す
export const VOICES = { bright: 'Leda', calm: 'Charon', crisp: 'Puck' };
const VOICEVOX_SPEAKER = { bright: 2, calm: 13, crisp: 8 };

let KEY;
function apiKey() {
  if (KEY !== undefined) return KEY;
  KEY = process.env.GEMINI_API_KEY || null;
  if (!KEY && process.platform === 'win32') {
    try { KEY = execFileSync('powershell', ['-NoProfile', '-Command', "[Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User')"], { encoding: 'utf8', windowsHide: true }).trim() || null; } catch { KEY = null; }
  }
  return KEY;
}

function wav(pcm, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function viaVoicevox(text, voice) {
  const sp = VOICEVOX_SPEAKER[voice] ?? 2;
  const q = await fetch(`${VOICEVOX}/audio_query?speaker=${sp}&text=${encodeURIComponent(text)}`, { method: 'POST', signal: AbortSignal.timeout(1500) }).catch(() => null);
  if (!q?.ok) return null;
  const s = await fetch(`${VOICEVOX}/synthesis?speaker=${sp}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: await q.text(), signal: AbortSignal.timeout(8000) });
  if (!s.ok) return null;
  return Buffer.from(await s.arrayBuffer());
}

async function viaGemini(text, voice, style) {
  const key = apiKey(); if (!key) return null;
  const say = style ? `${style}: ${text}` : text;
  const body = { contents: [{ parts: [{ text: say }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICES[voice] || VOICES.bright } } } } };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gemini ${TTS_MODEL} ${r.status}: ${d?.error?.message || ''}`.slice(0, 200));
  const part = d.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
  if (!part) return null;
  const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType || '')?.[1]) || 24000;
  return wav(Buffer.from(part.inlineData.data, 'base64'), rate);
}

/** 言葉を声にする。{ audio: Buffer|null, engine, ms, cached } */
export async function synthesize(dir, { text, voice = 'bright', style = '', engine = 'auto' }) {
  text = String(text || '').trim().slice(0, 300);
  if (!text) throw new Error('text がありません');
  voice = VOICES[voice] ? voice : 'bright';
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const rec = libraryFile(dir, text);
  if (rec) return { audio: readFileSync(rec), engine: 'recorded', ms: Date.now() - t0, cached: true };
  for (const eng of engine === 'auto' ? ['cloud', 'local'] : [engine]) {
    const file = path.join(dir, `${createHash('sha1').update(`${eng}|${voice}|${style}|${text}`).digest('hex').slice(0, 16)}.wav`);
    if (existsSync(file)) return { audio: readFileSync(file), engine: eng, ms: Date.now() - t0, cached: true };
    const audio = eng === 'local' ? await viaVoicevox(text, voice) : eng === 'cloud' ? await viaGemini(text, voice, style) : null;
    if (audio) { writeFileSync(file, audio); return { audio, engine: eng, ms: Date.now() - t0, cached: false }; }
  }
  return { audio: null, engine: 'device', ms: Date.now() - t0, cached: false };
}

// ---------- 録っておいた声 ----------
const libKey = (t) => createHash('sha1').update(String(t).normalize('NFKC').replace(/[\s。、！!？?]/g, '')).digest('hex').slice(0, 16);
export function libraryFile(dir, text) { const f = path.join(dir, 'library', `${libKey(text)}.wav`); return existsSync(f) ? f : null; }
export function libraryList(dir) { try { return JSON.parse(readFileSync(path.join(dir, 'library', 'index.json'), 'utf8')); } catch { return []; } }
/** 録った声を言葉に結び付けて残す（wav のバイト列） */
export function libraryPut(dir, text, wavBuf) {
  text = String(text || '').trim().slice(0, 300);
  if (!text) throw new Error('text がありません');
  if (!Buffer.isBuffer(wavBuf) || wavBuf.length < 44 || wavBuf.toString('ascii', 0, 4) !== 'RIFF' || wavBuf.length > 4 * 1024 * 1024) throw new Error('wav（4 MB まで）を渡してください');
  mkdirSync(path.join(dir, 'library'), { recursive: true });
  writeFileSync(path.join(dir, 'library', `${libKey(text)}.wav`), wavBuf);
  const list = libraryList(dir).filter((x) => x.text !== text);
  list.push({ text, file: `${libKey(text)}.wav`, at: new Date().toISOString() });
  writeFileSync(path.join(dir, 'library', 'index.json'), JSON.stringify(list, null, 2));
  return { text, count: list.length };
}

/**
 * 流しながら返す（POST /api/voice/stream）。置いてある声・録った声なら wav を丸ごと、
 * 無ければ Gemini から届いた PCM（16 ビット・24 kHz・1 ch）をそのまま流し、終わったら置き場に残す
 */
export async function handleVoiceStream(req, res, { dir, noCloud = false }) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 8192) { res.writeHead(413).end(); return; } chunks.push(c); }
  let b; try { b = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { res.writeHead(400).end('bad json'); return; }
  const text = String(b.text || '').trim().slice(0, 300), voice = VOICES[b.voice] ? b.voice : 'bright', style = String(b.style || '').slice(0, 100);
  if (!text) { res.writeHead(400).end('text がありません'); return; }
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const rec = libraryFile(dir, text);
  const cached = path.join(dir, `${createHash('sha1').update(`cloud|${voice}|${style}|${text}`).digest('hex').slice(0, 16)}.wav`);
  const whole = rec || (existsSync(cached) ? cached : null);
  if (whole) { res.writeHead(200, { 'content-type': 'audio/wav', 'x-brood-engine': rec ? 'recorded' : 'cloud', 'x-brood-cached': '1' }).end(readFileSync(whole)); return; }
  const key = noCloud ? null : apiKey();
  if (!key) {
    const r = await synthesize(dir, { text, voice, style, engine: 'local' }).catch(() => ({}));
    if (r.audio) { res.writeHead(200, { 'content-type': 'audio/wav', 'x-brood-engine': 'local' }).end(r.audio); return; }
    res.writeHead(204, { 'x-brood-engine': 'device' }).end(); return;
  }
  const body = { contents: [{ parts: [{ text: style ? `${style}: ${text}` : text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICES[voice] } } } } };
  const up = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:streamGenerateContent?alt=sse`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) }).catch((e) => ({ ok: false, statusText: e.message }));
  if (!up.ok) { res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: `Gemini ${TTS_MODEL}: ${up.status || ''} ${up.statusText || ''}` })); return; }
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'x-brood-engine': 'cloud', 'x-brood-rate': '24000', 'cache-control': 'no-store' });
  const pcm = []; let buf = '', first = 0;
  const rd = up.body.getReader(), dec = new TextDecoder();
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r/g, '');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const ev = buf.slice(0, i); buf = buf.slice(i + 2);
      const m = /^data: (.*)$/m.exec(ev); if (!m) continue;
      let d; try { d = JSON.parse(m[1]); } catch { continue; }
      for (const pt of d.candidates?.[0]?.content?.parts || []) {
        if (!pt.inlineData?.data) continue;
        const chunk = Buffer.from(pt.inlineData.data, 'base64');
        if (!first) first = Date.now() - t0;
        pcm.push(chunk); res.write(chunk);
      }
    }
  }
  res.end();
  if (pcm.length) writeFileSync(cached, wav(Buffer.concat(pcm)));
}

export async function handleVoice(req, res, { dir, noCloud = false }) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 8192) { res.writeHead(413).end(); return; } chunks.push(c); }
  let b; try { b = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { res.writeHead(400).end('bad json'); return; }
  try {
    const r = await synthesize(dir, { ...b, engine: noCloud && (b.engine || 'auto') !== 'local' ? 'local' : b.engine || 'auto' });
    if (!r.audio) { res.writeHead(204, { 'x-brood-engine': 'device', 'x-brood-ms': String(r.ms) }).end(); return; }
    res.writeHead(200, { 'content-type': 'audio/wav', 'x-brood-engine': r.engine, 'x-brood-ms': String(r.ms), 'x-brood-cached': r.cached ? '1' : '0', 'cache-control': 'private, max-age=86400' }).end(r.audio);
  } catch (e) {
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: e.message }));
  }
}
