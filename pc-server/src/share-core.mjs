// 共有の口の中身（依存なし）。LAN の共有（share.mjs）と Cloud Run に載せる時（gcp.mjs が写す）で同じ物を使う。
// 配る物: コード小アプリのファイル（入口の HTML には「お客」の橋を差し込む）と、皆で同じ値を見る room。
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

// お客の画面: 同じ口（self）にだけ出られる。外の URL には出られない
export const GUEST_CSP = "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/** 入口の HTML に橋を差し込む（<head> の直後。無ければ先頭） */
export function injectSdk(html, cfg, sdkSrc) {
  const tag = `<script>window.__BROOD__=${JSON.stringify(cfg).replace(/</g, '\\u003c')}</script><script src="${sdkSrc}"></script>`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${tag}`) : tag + html;
}

/** 皆で同じ値を見る置き場。値は小さく（全体 256 KB まで）。rev が変わるまで待つ長いポーリングで配る */
export class Room {
  constructor({ initial = {}, onChange = () => {} } = {}) { this.state = initial.state || {}; this.rev = initial.rev || 0; this.waiters = new Set(); this.onChange = onChange; }
  snapshot() { return { rev: this.rev, state: this.state }; }
  set(key, value) {
    if (typeof key !== 'string' || !/^[\w.:-]{1,64}$/.test(key)) throw Object.assign(new Error('key は 64 字までの英数字・_ . : - にしてください'), { status: 400 });
    const next = { ...this.state };
    if (value === null || value === undefined) delete next[key]; else next[key] = value;
    if (JSON.stringify(next).length > 256 * 1024) throw Object.assign(new Error('room が大きすぎます（256 KB まで）'), { status: 413 });
    this.state = next; this.rev++;
    for (const w of this.waiters) w();
    this.waiters.clear();
    this.onChange(this.snapshot());
    return this.snapshot();
  }
  /** since と rev が同じ間は最大 timeoutMs 待つ */
  wait(since, timeoutMs = 25000) {
    if (since !== this.rev) return Promise.resolve(this.snapshot());
    return new Promise((resolve) => {
      const done = () => { clearTimeout(t); this.waiters.delete(done); resolve(this.snapshot()); };
      const t = setTimeout(done, timeoutMs);
      this.waiters.add(done);
    });
  }
}

/**
 * 1 つのコード小アプリを配る口。base は '/s/<合言葉>/' のような前置き（末尾 /）。
 * @param o.base 前置き（'/s/<合言葉>/'）  @param o.dir 配るフォルダ  @param o.manifest 目録  @param o.sdkText 橋の中身  @param o.room Room
 */
export function makeBundleHandler(o) {
  const entry = o.manifest?.entry || 'index.html';
  return async (req, res, rel) => {
    const send = (status, body, type = 'text/plain; charset=utf-8', extra = {}) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...extra }); res.end(body); };
    if (rel === 'room') {
      if (req.method === 'GET') {
        const url = new URL(req.url, 'http://x');
        const since = Number(url.searchParams.get('since') ?? -1);
        return send(200, JSON.stringify(await o.room.wait(since)), 'application/json; charset=utf-8');
      }
      if (req.method === 'POST') {
        let size = 0; const parts = [];
        for await (const c of req) { size += c.length; if (size > 64 * 1024) return send(413, '大きすぎます（64 KB まで）'); parts.push(c); }
        try {
          const b = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
          return send(200, JSON.stringify(o.room.set(b.key, b.value)), 'application/json; charset=utf-8');
        } catch (e) { return send(e.status || 400, e.message); }
      }
      return send(405, 'GET か POST');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'GET だけです');
    if (rel === 'brood-sdk.js') return send(200, o.sdkText, TYPES['.js']);
    const file = path.resolve(o.dir, '.' + path.sep + path.normalize(rel || entry));
    if (!file.startsWith(path.resolve(o.dir) + path.sep)) return send(403, 'forbidden');
    let body;
    try { body = await readFile(file); } catch { return send(404, 'not found'); }
    const ext = path.extname(file).toLowerCase();
    const base = o.base || './';
    if (ext === '.html' || ext === '.htm') body = injectSdk(body.toString('utf8'), { mode: 'guest', app: o.manifest?.id, room: `${base}room` }, `${base}brood-sdk.js`);
    if (/:/.test(path.basename(file)) || path.basename(file).toLowerCase().replace(/[.\s]+$/, '') === 'brood.json') return send(404, 'not found');   // 目録は見せない（大文字・末尾の点・NTFS の :$DATA も）
    return send(200, body, TYPES[ext] || 'application/octet-stream', { 'content-security-policy': GUEST_CSP });
  };
}
