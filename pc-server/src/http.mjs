// 受信口（HTTP）。スマホ（今はモック）から録画・行の控えを受け取り、依頼と定義を配る。
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import YAML from 'yaml';
import { Apps } from './apps.mjs';
import { isTailscale } from './config.mjs';
import { Recordings } from './recordings.mjs';
import { Inbox, Sync } from './store.mjs';
import { UserError, need } from './util.mjs';

const h = s => createHash('sha256').update(String(s)).digest();
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.localhost|100\.\d+\.\d+\.\d+|[a-z0-9-]+\.[a-z0-9-]+\.ts\.net)(:\d+)?$/i;

export function createHandler(cfg, key, log = () => {}) {
  need(key && key.length >= 16, '共有の鍵が短すぎます（16 字以上）');
  const keyHash = h(key);
  const recs = new Recordings(cfg), sync = new Sync(cfg), inbox = new Inbox(cfg), apps = new Apps(cfg);

  const routes = [
    ['GET', /^\/v1\/health$/, async () => ({ ok: true, service: 'brood-pc', time: new Date().toISOString() }), { open: true }],
    ['POST', /^\/v1\/recordings$/, async (req) => recs.init(await readJson(req, cfg.jsonMax))],
    ['GET', /^\/v1\/recordings\/uploads\/([^/]+)$/, async (req, m) => recs.status(m[1])],
    ['PUT', /^\/v1\/recordings\/uploads\/([^/]+)$/, async (req, m, url) => {
      const offset = Number(url.searchParams.get('offset') ?? req.headers['x-offset'] ?? NaN);
      return recs.putChunk(m[1], offset, await readBody(req, cfg.chunkMax));
    }],
    ['POST', /^\/v1\/recordings\/uploads\/([^/]+)\/complete$/, async (req, m) => recs.complete(m[1])],
    ['POST', /^\/v1\/sync\/([^/]+)\/([^/]+)$/, async (req, m) => sync.push(m[1], m[2], await readJson(req, cfg.jsonMax))],
    ['GET', /^\/v1\/sync\/([^/]+)\/([^/]+)$/, async (req, m, url) => sync.pull(m[1], m[2], { since: url.searchParams.get('since') || undefined })],
    ['GET', /^\/v1\/inbox$/, async (req, m, url) => ({ items: inbox.list({ app: url.searchParams.get('app') || undefined, status: url.searchParams.get('status') || 'pending' }) })],
    ['POST', /^\/v1\/inbox\/([^/]+)\/ack$/, async (req, m) => inbox.ack(m[1], await readJson(req, 64 * 1024, true))],
    ['GET', /^\/v1\/apps$/, async () => ({ apps: apps.deployedList() })],
    ['GET', /^\/v1\/apps\/([^/]+)$/, async (req, m, url, res) => {
      const d = apps.deployed(m[1]);
      need(d, `アプリ ${m[1]} は配置されていません`, 404);
      const etag = `"${d.sha256}"`;
      res.setHeader('ETag', etag);
      if (req.headers['if-none-match'] === etag) return { status: 304 };
      if (url.searchParams.get('format') === 'yaml') return { raw: YAML.stringify(d.definition, { lineWidth: 0 }), type: 'text/yaml; charset=utf-8' };
      return d;
    }],
  ];

  return async (req, res) => {
    const t0 = Date.now();
    const url = new URL(req.url, 'http://x');
    const origin = req.headers.origin;
    if (origin && LOCAL_ORIGIN.test(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Brood-Key, X-Offset, If-None-Match');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
      res.setHeader('Access-Control-Expose-Headers', 'ETag');
    }
    let status = 200;
    try {
      if (req.method === 'OPTIONS') { status = 204; res.writeHead(204).end(); return; }
      const hit = routes.map(([meth, re, fn, opt]) => ({ meth, m: re.exec(url.pathname), fn, opt })).filter(r => r.m);
      need(hit.length, `知らない道です: ${url.pathname}`, 404);
      const r = hit.find(x => x.meth === req.method);
      need(r, `${req.method} は使えません（使えるのは ${hit.map(x => x.meth).join(', ')}）`, 405);
      if (!r.opt?.open) {
        const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.headers['x-brood-key'] || '';
        need(got && timingSafeEqual(h(got), keyHash), '鍵が違うか、ありません（Authorization: Bearer <鍵>）', 401);
      }
      const out = await r.fn(req, r.m, url, res);
      if (out?.status === 304) { status = 304; res.writeHead(304).end(); return; }
      if (out?.raw !== undefined) { res.writeHead(200, { 'Content-Type': out.type }).end(out.raw); return; }
      send(res, 200, out);
    } catch (e) {
      status = e instanceof UserError ? e.status : 500;
      if (status === 500) log('ERROR', req.method, url.pathname, e.stack || String(e));
      send(res, status, { error: e.message, ...(e.extra || {}) });
    } finally {
      log(req.method, url.pathname, status, `${Date.now() - t0}ms`, req.socket.remoteAddress);
    }
  };
}

function send(res, status, obj) {
  if (res.headersSent) return;
  const body = JSON.stringify(obj ?? {});
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(body);
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length'] || 0);
    if (len > max) { req.resume(); return reject(new UserError(`本文が大きすぎます（${max} バイトまで）`, 413)); }
    const parts = []; let n = 0;
    req.on('data', d => {
      n += d.length;
      if (n > max) { reject(new UserError(`本文が大きすぎます（${max} バイトまで）`, 413)); req.destroy(); return; }
      parts.push(d);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

async function readJson(req, max, allowEmpty = false) {
  const b = await readBody(req, max);
  if (!b.length && allowEmpty) return {};
  try { return JSON.parse(b.toString('utf8')); } catch { throw new UserError('本文が JSON として読めません'); }
}

// 127.0.0.1 と Tailscale のアドレスだけで待つ。返り値は閉じる関数。
export async function listen(cfg, key, hosts, log) {
  const handler = createHandler(cfg, key, log);
  const servers = [];
  for (const host of hosts) {
    const s = createServer(handler);
    s.requestTimeout = 10 * 60 * 1000;
    await new Promise((resolve, reject) => { s.once('error', reject); s.listen(cfg.port, host, resolve); });
    servers.push(s);
    log(`待ち受け開始 http://${host.includes(':') ? `[${host}]` : host}:${s.address().port}${isTailscale(host) ? '（Tailscale）' : ''}`);
  }
  return { servers, port: servers[0]?.address().port, close: () => Promise.all(servers.map(s => new Promise(r => s.close(r)))) };
}
