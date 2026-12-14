// 必要な所だけ AI に聞く（brood.ai.ask と、相棒の言葉の読み取り）。鍵はこの PC の中だけで使い、ブラウザへは返さない。
// 既定は速さ優先の Flash-Lite。fast: false なら Flash。schema を渡すと JSON で返す。
import { execFileSync } from 'node:child_process';

export const FAST_MODEL = process.env.BROOD_FAST_MODEL || 'gemini-3.5-flash-lite';
export const SMART_MODEL = process.env.BROOD_COMMAND_MODEL || 'gemini-3.8-flash';

let KEY;
export function apiKey() {
  if (KEY !== undefined) return KEY;
  KEY = process.env.GEMINI_API_KEY || null;
  if (!KEY && process.platform === 'win32') {
    try { KEY = execFileSync('powershell', ['-NoProfile', '-Command', "[Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User')"], { encoding: 'utf8', windowsHide: true }).trim() || null; } catch { KEY = null; }
  }
  return KEY;
}

/** { prompt, image?: data URL, schema?, fast?, system? } → { text | json, model, ms } */
export async function askAi({ prompt, image, schema, fast = true, system }) {
  const key = apiKey(); if (!key) throw new Error('GEMINI_API_KEY がありません');
  prompt = String(prompt || '').slice(0, 4000);
  if (!prompt) throw new Error('prompt がありません');
  const parts = [{ text: prompt }];
  if (image) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(String(image));
    if (!m) throw new Error('image は data:image/jpeg;base64,… の形にしてください');
    if (m[2].length > 1.5 * 1024 * 1024) throw new Error('絵が大きすぎます（約 1 MB まで）');
    parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
  }
  const model = fast ? FAST_MODEL : SMART_MODEL;
  const body = {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 1024, thinkingConfig: { thinkingLevel: 'minimal' }, ...(schema ? { responseMimeType: 'application/json', responseSchema: schema } : {}) },
  };
  const t0 = Date.now();
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gemini ${model} ${r.status}: ${d?.error?.message || ''}`.slice(0, 300));
  const text = (d.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  const out = { model, ms: Date.now() - t0 };
  if (schema) { try { out.json = JSON.parse(text); } catch { throw new Error('AI の答えが JSON になっていません'); } } else out.text = text;
  return out;
}
