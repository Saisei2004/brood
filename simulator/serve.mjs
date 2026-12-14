// 依存なしの静的サーバー。simulator/ を根にし、/spec/ は ../spec を、/node_modules/ は simulator/node_modules を返す。
// POST /api/recordings（録画の保存）と POST /api/make（「作る」の生成。gen/make.mjs）も受ける。
// 使い方: node serve.mjs [port]   （既定 5180）
import { createServer } from 'node:http';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('.', import.meta.url)));
// コード小アプリ・足した部品・外の機能・共有（server/bundles.mjs。中身は pc-server と同じ）
const { handleBundles, seedSamples } = await import('./server/bundles.mjs');
const seeded = await seedSamples().catch((e) => { console.warn('見本のコード小アプリを入れられません:', e.message); return []; });
if (seeded.length) console.log(`見本のコード小アプリを配置しました: ${seeded.join(', ')}`);
const specRoot = resolve(here, '..', 'spec');
const port = Number(process.argv[2] || process.env.PORT || 5180);

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2',
};

function resolveSafe(root, rel) {
  const p = resolve(root, '.' + sep + normalize(rel));
  if (p !== root && !p.startsWith(root + sep)) return null;
  return p;
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let path = decodeURIComponent(url.pathname);
    // この server は自分の PC のブラウザ専用。/api/ は、名前が 127.0.0.1・localhost の時だけ受け（DNS リバインディング対策）、
    // 書き込み（POST）は、同じ server から開いた画面（Origin が同じ）からの JSON だけ受ける（外のサイトからの送り込み対策）
    if (path.startsWith('/api/')) {
      const host = String(req.headers.host || '');
      if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('この server は 127.0.0.1 で開いた画面からだけ使えます'); return; }
      if (req.method !== 'GET') {
        const origin = req.headers.origin;
        if (origin && origin !== `http://${host}`) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('別のサイトからは送れません'); return; }
        if (!/^application\/json\b/.test(String(req.headers['content-type'] || '')) && path !== '/api/recordings') { res.writeHead(415, { 'content-type': 'text/plain; charset=utf-8' }).end('content-type: application/json で送ってください'); return; }
      }
    }
    // 録画モードの「保存して PC に送る」: brood-rec/1 の JSON を out/rec/<app>/<name>.json に書く（PC 側はここを拾う）
    if (req.method === 'POST' && path === '/api/recordings') {
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 64 * 1024 * 1024) { res.writeHead(413).end('too large'); return; } chunks.push(c); }
      const doc = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (doc?.format !== 'brood-rec/1' || !/^[a-z0-9_]+$/.test(doc.app || '') || !/^[a-z0-9_-]+$/.test(doc.name || '')) { res.writeHead(400).end('bad recording'); return; }
      const dir = join(here, 'out', 'rec', doc.app);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${doc.name}.json`), JSON.stringify(doc));
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, path: `out/rec/${doc.app}/${doc.name}.json` }));
      return;
    }
    // 「まとめて頼む」の解釈（中身は server/command.mjs）
    if (req.method === 'POST' && path === '/api/command') { await (await import('./server/command.mjs')).handleCommand(req, res); return; }
    // 「作る」の本物の生成（gen/make.mjs）。頼む言葉 {text}、または質問への答え {job, answers} を受け、進み具合を 1 行 1 件の JSON で流す。
    // 作る役は BROOD_GEN_BUILDER（既定 claude = PC の Claude Code のセッション、gemini = Gemini の API）。鍵（GEMINI_API_KEY）はこの PC の中だけで使い、ブラウザへは返さない。
    // 使うときに絵を作る（proc.image_generate）。鍵は PC の中だけ。試しの道具の server では作らない（部品は模擬の写真で代わりにする）
    if (req.method === 'POST' && path === '/api/image') {
      if (process.env.BROOD_NO_GEN === '1') { res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }).end('この server では絵を作りません（BROOD_NO_GEN=1）'); return; }
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 8 * 1024) { res.writeHead(413).end('too large'); return; } chunks.push(c); }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { res.writeHead(400).end('bad json'); return; }
      const prompt = String(body.prompt || '').slice(0, 400);
      const style = ['illustration', 'photo', 'icon', 'sketch'].includes(body.style) ? body.style : 'illustration';
      const aspect = ['1:1', '4:3', '3:4', '16:9'].includes(body.aspect) ? body.aspect : '1:1';
      try {
        const { generateImage } = await import('./gen/image.mjs');
        const r = await generateImage(prompt, { style, aspect });
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify({ src: r.src, cached: r.cached }));
      } catch (e) { res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: String(e.message || e).slice(0, 200) })); }
      return;
    }
    if (req.method === 'POST' && path === '/api/make') {
      // 試しの道具（gen/try-app.mjs）が立てる server は BROOD_NO_GEN=1。誤って生成（有料の呼び出し）を走らせない
      if (process.env.BROOD_NO_GEN === '1') { res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }).end('この server では生成を止めています（BROOD_NO_GEN=1）'); return; }
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 64 * 1024) { res.writeHead(413).end('too large'); return; } chunks.push(c); }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { res.writeHead(400).end('bad json'); return; }
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
      const send = (e) => { const { yaml, ...rest } = e; res.write(JSON.stringify(e.type === 'done' ? { ...rest, yaml } : rest) + '\n'); };
      try {
        const { make } = await import('./gen/make.mjs');
        await make({ text: body.text, job: body.job, answers: body.answers, base: /^[a-z][a-z0-9_]{1,31}$/.test(String(body.base || '')) ? body.base : null, emit: send });
      } catch (e) { send({ type: 'failed', stage: 0, reason: '作り始められませんでした', detail: String(e.message || e) }); }
      res.end();
      return;
    }
    if (await handleBundles(req, res, path)) return;
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end('method not allowed'); return; }
    let file;
    if (path.startsWith('/spec/')) file = resolveSafe(specRoot, path.slice(6));
    else {
      if (path.endsWith('/')) path += 'index.html';
      file = resolveSafe(here, path.slice(1));
    }
    if (!file) { res.writeHead(403).end('forbidden'); return; }
    const st = await stat(file).catch(() => null);
    if (!st || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found: ' + path); return; }
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': types[extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
      'x-frame-options': 'SAMEORIGIN', 'content-security-policy': "frame-ancestors 'self'", 'x-content-type-options': 'nosniff',   // 外のサイトの枠に入れて許可を押させない
    });
    res.end(body);
  } catch (e) {
    res.writeHead(500).end(String(e));
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Brood シミュレーター: http://127.0.0.1:${port}/`);
});
