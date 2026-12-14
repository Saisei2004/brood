// 画像を作る（PC 側）。Gemini の画像模型で絵を作り、webp（長辺 768px）にして置く。鍵はこの PC の中だけで使う。
//   作るとき: 定義の assets（{名前: {prompt, style}}）の絵を、配置の時に作る（同じ頼みは作り直さない）。
//   使うとき: 小アプリの proc.image_generate が POST /api/image で頼む。
//   Claude Code のセッション: 作業場所の `node image.mjs <名前> "<頼み>"` で作り、絵を見て確かめられる。
// 模型: BROOD_IMAGE_MODEL（既定 gemini-3.1-flash-image）。
// 決まり: 実在の人物・ブランド・ロゴ・著作物のキャラクターは描かない。人の顔を大写しにしない。文字を入れない。
import { mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const mockRoot = resolve(here, '..');
export const IMAGE_MODEL = process.env.BROOD_IMAGE_MODEL || 'gemini-3.1-flash-image';
export const IMAGE_DIR = join(mockRoot, 'out', 'gen', 'images');
// 1 枚の料金の概算（USD）。公開の値が無いので flash-image の値で見積もる
const USD_PER_IMAGE = 0.039;

const STYLE = {
  illustration: 'flat vector illustration, soft muted colors, simple shapes, plenty of empty background, no outlines heavier than 2px',
  photo: 'natural photograph, soft daylight, shallow depth of field, realistic colors',
  icon: 'single simple object, centered, flat illustration, plain light background',
  sketch: 'pencil sketch, light paper texture, monochrome',
};
const RULES = 'No text, letters, numbers, logos, brand names, watermarks. No real people or celebrities, no faces in close-up. No copyrighted characters. Calm, uncluttered composition suitable for a mobile app.';

function key() {
  const k = process.env.GEMINI_API_KEY;
  if (!k) throw new Error('GEMINI_API_KEY がありません（Windows のユーザー環境変数に入れてください）');
  return k;
}

export function imageKey(prompt, style = 'illustration', aspect = '1:1') {
  return createHash('sha1').update(`${IMAGE_MODEL}|${style}|${aspect}|${prompt}`).digest('hex').slice(0, 16);
}

/** 頼みから絵を作る。同じ頼み（模型・画風・比）は作り直さない。→ { src（/out/gen/images/…webp）, file, cached, usd } */
export async function generateImage(prompt, { style = 'illustration', aspect = '1:1', signal } = {}) {
  if (!prompt || !String(prompt).trim()) throw new Error('絵の頼みがありません');
  mkdirSync(IMAGE_DIR, { recursive: true });
  const id = imageKey(prompt, style, aspect);
  const file = join(IMAGE_DIR, `${id}.webp`);
  const src = `/out/gen/images/${id}.webp`;
  if (existsSync(file)) return { src, file, cached: true, usd: 0 };
  const text = `${prompt}\n\nStyle: ${STYLE[style] || STYLE.illustration}. Aspect ratio ${aspect}. ${RULES}`;
  const body = { contents: [{ role: 'user', parts: [{ text }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: aspect } } };
  let res, data;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${IMAGE_MODEL}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key() }, body: JSON.stringify(body), signal,
    });
    data = await res.json().catch(() => ({}));
    if (res.ok) break;
    if (![429, 500, 503].includes(res.status)) break;
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
  }
  if (!res.ok) throw new Error(`画像 ${IMAGE_MODEL} ${res.status}: ${data?.error?.message || ''}`.slice(0, 300));
  const part = (data.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
  if (!part) throw new Error(`絵が返りませんでした（${data.candidates?.[0]?.finishReason || '理由なし'}）`);
  const raw = join(IMAGE_DIR, `${id}.src`);
  writeFileSync(raw, Buffer.from(part.inlineData.data, 'base64'));
  // webp（長辺 768px）にする。PIL が無ければそのまま置く
  const py = spawnSync(process.env.PYTHON || 'python', ['-c', `import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert('RGB')\nim.thumbnail((768,768))\nim.save(sys.argv[2],'WEBP',quality=82)`, raw, file], { encoding: 'utf8', windowsHide: true });
  if (py.status !== 0 || !existsSync(file)) writeFileSync(file, readFileSync(raw));
  rmSync(raw, { force: true });
  return { src, file, cached: false, usd: USD_PER_IMAGE };
}

/** 定義の assets の絵をそろえる → { 名前: src }。失敗した絵は入れない（画面は記号で代わりに出す） */
export async function buildAssets(def, { onError = () => {} } = {}) {
  const out = {};
  for (const [name, a] of Object.entries(def?.assets || {})) {
    try { out[name] = (await generateImage(a.prompt, { style: a.style || 'illustration', aspect: a.aspect || '1:1' })).src; }
    catch (e) { onError(name, e); }
  }
  return out;
}

/** 定義の文に assets の src を入れて返す（絵を作る）。assets が無ければそのまま。→ { yamlText, made, usd, errors } */
export async function attachAssets(yamlText) {
  const yaml = await import('js-yaml');
  let def;
  try { def = yaml.load(yamlText); } catch { return { yamlText, made: 0, usd: 0, errors: [] }; }
  if (!def?.assets || !Object.keys(def.assets).length) return { yamlText, made: 0, usd: 0, errors: [] };
  let made = 0, usd = 0; const errors = [];
  for (const [name, a] of Object.entries(def.assets)) {
    try {
      const r = await generateImage(a.prompt, { style: a.style || 'illustration', aspect: a.aspect || '1:1' });
      a.src = r.src; usd += r.usd; if (!r.cached) made++;
    } catch (e) { errors.push(`${name}: ${e.message}`); delete a.src; }
  }
  // assets の節だけを書き直す（他の行・書き方はそのまま）
  const lines = yamlText.split(/\r?\n/);
  const start = lines.findIndex((l) => /^assets:\s*(#.*)?$/.test(l) || /^assets:\s*\{/.test(l));
  if (start < 0) return { yamlText, made, usd, errors };
  let end = start + 1;
  if (!/^assets:\s*\{/.test(lines[start])) while (end < lines.length && (/^\s/.test(lines[end]) || lines[end] === '')) end++;
  while (end > start + 1 && lines[end - 1] === '') end--;
  const block = yaml.dump({ assets: def.assets }, { lineWidth: -1, flowLevel: 2 }).trimEnd().split('\n');
  lines.splice(start, end - start, ...block);
  return { yamlText: lines.join('\n'), made, usd, errors };
}

// node gen/image.mjs <名前> "<頼み>" [--style illustration|photo|icon|sketch] [--aspect 1:1|4:3|16:9] [--out <フォルダ>]
//   --out を付けると、そのフォルダの assets/<名前>.webp にも写す（Claude Code のセッションが絵を見て確かめる用）
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
  const [name, prompt] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
  const r = await generateImage(prompt, { style: opt('style', 'illustration'), aspect: opt('aspect', '1:1') });
  const outDir = opt('out', null);
  if (outDir) { mkdirSync(join(outDir, 'assets'), { recursive: true }); writeFileSync(join(outDir, 'assets', `${name}.webp`), readFileSync(r.file)); }
  console.log(JSON.stringify({ name, src: r.src, cached: r.cached, file: outDir ? join(outDir, 'assets', `${name}.webp`) : r.file }));
}
