// 文字起こし。小アプリの brood.speech.* は土台を通ってここに来る。鍵はこの PC の中だけで使う。
//   録った音を文字に（POST /api/speech/transcribe）… Gemini Flash-Lite に音をそのまま渡す
//   その場で文字に（/api/speech/live/…）… Gemini の Live（文字起こし専用 gemini-3.5-transcribe-live）に 16 kHz の PCM を流し、
//     話の区切り（0.25 秒の無音）ごとに文が届く。実測で文の終わりから約 0.5〜1 秒（2026-12-14）
// 実機（iPhone）は、端末の中の SFSpeechRecognizer（requiresOnDeviceRecognition）を先に使い、ここは「良い文字起こし」の段になる。
import { randomBytes } from 'node:crypto';
import { apiKey, FAST_MODEL } from './ai.mjs';

export const LIVE_MODEL = process.env.BROOD_LIVE_MODEL || 'gemini-3.5-transcribe-live';
const sessions = new Map();   // sid -> { ws, events, rev, text, closed, waiters, t0 }

const json = (res, status, obj) => res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(obj));
async function body(req, max) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > max) throw Object.assign(new Error('大きすぎます'), { status: 413 }); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function push(s, ev) {
  s.rev++; s.events.push({ rev: s.rev, at: Date.now() - s.t0, ...ev });
  if (s.events.length > 500) s.events.splice(0, s.events.length - 500);
  for (const w of s.waiters.splice(0)) w();
}

const MAX_LIVE = 2;                 // 同時に開けるその場の文字起こし
const MAX_TRANSCRIBE_PER_HOUR = 120; // 録った音の文字起こしの回数（前払いの残高を守る）
const recent = [];
function startLive({ lang = 'ja' } = {}) {
  const key = apiKey(); if (!key) throw new Error('GEMINI_API_KEY がありません');
  if (sessions.size >= MAX_LIVE) throw Object.assign(new Error(`その場の文字起こしは同時に ${MAX_LIVE} つまでです`), { status: 429 });
  const sid = randomBytes(9).toString('base64url');
  const s = { sid, events: [], rev: 0, text: '', closed: false, waiters: [], t0: Date.now(), ready: null };
  s.ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${key}`);
  s.ready = new Promise((resolve, reject) => {
    s.ws.onopen = () => s.ws.send(JSON.stringify({ setup: {
      model: `models/${LIVE_MODEL}`, generationConfig: { responseModalities: ['TEXT'] }, inputAudioTranscription: {},
      realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: 250, endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH' } },
    } }));
    s.ws.onmessage = async (e) => {
      let d; try { d = JSON.parse(typeof e.data === 'string' ? e.data : Buffer.from(await e.data.arrayBuffer()).toString()); } catch { return; }
      if (d.setupComplete) return resolve();
      const t = d.serverContent?.inputTranscription?.text;
      if (t) { const text = t.replace(/(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー。、0-9]) (?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー。、0-9])/gu, ''); s.text += text; push(s, { type: 'transcript', text, final: true }); }
    };
    s.ws.onerror = () => { reject(new Error('Live につながりません')); };
    s.ws.onclose = (e) => { s.closed = true; if (e.code !== 1000 && e.code !== 1005) push(s, { type: 'error', message: `Live が切れました（${e.code} ${String(e.reason || '').slice(0, 80)}）` }); push(s, { type: 'closed' }); };
    setTimeout(() => reject(new Error('Live の準備が時間切れです')), 8000);
  });
  sessions.set(sid, s);
  // 10 分で自動で閉じる（閉じ忘れの課金を防ぐ）
  setTimeout(() => stopLive(sid).catch(() => {}), 10 * 60 * 1000);
  return s;
}

async function stopLive(sid) {
  const s = sessions.get(sid); if (!s) return { text: '' };
  if (!s.closed && s.ws.readyState === 1) {
    s.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    const before = s.rev;
    await new Promise((r) => { const t = setTimeout(r, 2500); s.waiters.push(() => { if (s.rev > before) { clearTimeout(t); setTimeout(r, 300); } }); });
    s.ws.close(1000);
  }
  sessions.delete(sid);
  return { text: s.text };
}

/** 録った音を文字にする。{ text, model, ms } */
export async function transcribe({ base64, type = 'audio/wav', lang = 'ja', hint = '' }) {
  const key = apiKey(); if (!key) throw new Error('GEMINI_API_KEY がありません');
  const now = Date.now(); while (recent.length && recent[0] < now - 3600e3) recent.shift();
  if (recent.length >= MAX_TRANSCRIBE_PER_HOUR) throw Object.assign(new Error(`文字起こしは 1 時間に ${MAX_TRANSCRIBE_PER_HOUR} 回までです`), { status: 429 });
  recent.push(now);
  if (!/^audio\/(wav|x-wav|webm|ogg|mp4|mpeg|aac|flac)$/.test(type)) throw new Error('type は audio/wav などにしてください');
  if (!base64 || base64.length > 14 * 1024 * 1024) throw new Error('音が無いか、大きすぎます（約 10 MB まで）');
  const t0 = Date.now();
  const prompt = `この音声を${lang === 'ja' ? '日本語で' : ''}そのまま文字に起こしてください。話していない所は書かず、説明や前置きは付けないでください。話していなければ空文字だけを返してください。${hint ? `\n出てきそうな言葉: ${hint}` : ''}`;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${FAST_MODEL}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, signal: AbortSignal.timeout(60000),
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: type === 'audio/x-wav' ? 'audio/wav' : type, data: base64 } }] }], generationConfig: { temperature: 0, thinkingConfig: { thinkingLevel: 'minimal' } } }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gemini ${FAST_MODEL} ${r.status}: ${d?.error?.message || ''}`.slice(0, 200));
  const text = (d.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
  return { text, model: FAST_MODEL, ms: Date.now() - t0 };
}

export async function handleSpeech(req, res, p) {
  try {
    if (p === '/api/speech/transcribe' && req.method === 'POST') return json(res, 200, await transcribe(await body(req, 15 * 1024 * 1024))), true;
    if (p === '/api/speech/live/start' && req.method === 'POST') {
      const b = await body(req, 4096);
      const s = startLive(b);
      await s.ready;
      return json(res, 200, { sid: s.sid, model: LIVE_MODEL }), true;
    }
    const m = /^\/api\/speech\/live\/([A-Za-z0-9_-]{8,})\/(audio|events|stop)$/.exec(p);
    if (!m) return false;
    const s = sessions.get(m[1]);
    if (m[2] === 'stop') return json(res, 200, await stopLive(m[1])), true;
    if (!s) return json(res, 404, { error: 'この文字起こしは終わっています' }), true;
    if (m[2] === 'audio' && req.method === 'POST') {
      const b = await body(req, 512 * 1024);
      if (!s.closed && s.ws.readyState === 1) s.ws.send(JSON.stringify({ realtimeInput: { audio: { data: String(b.pcm_base64 || ''), mimeType: 'audio/pcm;rate=16000' } } }));
      return json(res, 200, { ok: !s.closed }), true;
    }
    if (m[2] === 'events') {
      const since = Number(new URL(req.url, 'http://x').searchParams.get('since') || 0);
      if (s.rev <= since && !s.closed) await new Promise((r) => { const t = setTimeout(r, 15000); s.waiters.push(() => { clearTimeout(t); r(); }); });
      return json(res, 200, { rev: s.rev, closed: s.closed, events: s.events.filter((e) => e.rev > since) }), true;
    }
    return false;
  } catch (e) {
    return json(res, e.status || 502, { error: e.message }), true;
  }
}
