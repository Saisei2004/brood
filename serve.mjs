// 依存なしの静的サーバー。mock/ を根にし、/spec/ は ../spec を、/node_modules/ は mock/node_modules を返す。
// 使い方: node serve.mjs [port]   （既定 5180）
import { createServer } from 'node:http';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('.', import.meta.url)));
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
    // 録画モードの「保存して PC に送る」: dodai-rec/1 の JSON を out/rec/<app>/<name>.json に書く（PC 側はここを拾う）
    if (req.method === 'POST' && path === '/api/recordings') {
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 64 * 1024 * 1024) { res.writeHead(413).end('too large'); return; } chunks.push(c); }
      const doc = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (doc?.format !== 'dodai-rec/1' || !/^[a-z0-9_]+$/.test(doc.app || '') || !/^[a-z0-9_-]+$/.test(doc.name || '')) { res.writeHead(400).end('bad recording'); return; }
      const dir = join(here, 'out', 'rec', doc.app);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${doc.name}.json`), JSON.stringify(doc));
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, path: `out/rec/${doc.app}/${doc.name}.json` }));
      return;
    }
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
    });
    res.end(body);
  } catch (e) {
    res.writeHead(500).end(String(e));
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`app-factory mock: http://127.0.0.1:${port}/`);
});
