// 同じネットワークへの共有。store/shares.json に「何を・いつまで」を書くと、常駐（server.mjs）が口を開く。
// MCP（別のプロセス）からも同じファイルを書くだけで共有できる（2 つの入口は通信しない決まりのまま）。
//   http://<LAN のアドレス>:8791/s/<合言葉>/  … お客の画面（合言葉・期限つき）
//   http://127.0.0.1:8791/r/<app>             … 持ち主（土台）が同じ room を読む・書く。127.0.0.1 から、持ち主の鍵（x-brood-owner）つきでだけ
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { readFileSync, unwatchFile, watchFile } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { Bundles } from './bundles.mjs';
import { Room, makeBundleHandler } from './share-core.mjs';
import { APP_ID, ensureDir, need, readJson, writeJson } from './util.mjs';

const TOKEN = /^[A-Za-z0-9_-]{22,64}$/;

/** 私的な IPv4（10/8・172.16/12・192.168/16。iPhone のテザリング 172.20.10.0/28 も入る） */
export function isPrivateV4(a) {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a);
  if (!m) return false;
  const [x, y] = [Number(m[1]), Number(m[2])];
  return x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168);
}
/** この PC の全部のアドレス（WSL・Hyper-V・docker の口も含む）。「この PC 自身か」の判定に使う */
export function selfAddresses() {
  return [...new Set(Object.values(networkInterfaces()).flat().filter(Boolean).map((a) => a.address))];
}
export function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal && isPrivateV4(a.address) && !/vEthernet|WSL|Hyper-V|docker/i.test(name)) out.push(a.address);
  }
  return [...new Set(out)];
}

export class Shares {
  constructor(cfg) { this.cfg = cfg; this.file = path.join(cfg.store, 'shares.json'); this.bundles = new Bundles(cfg); }
  #read() { return (readJson(this.file, { shares: [] }).shares || []).filter(s => Date.parse(s.expires_at) > Date.now()); }
  list() {
    const hosts = lanAddresses(), port = this.cfg.sharePort;
    return this.#read().map(s => ({ ...s, urls: hosts.map(h => `http://${h}:${port}/s/${s.token}/`), local: `http://127.0.0.1:${port}/s/${s.token}/` }));
  }
  start(app, { minutes = 120 } = {}) {
    need(APP_ID.test(String(app)), 'app の形が違います');
    const d = this.bundles.deployed(app);
    need(d, `${app} は配置されたコード小アプリではありません（共有できるのはコード小アプリだけ）`, 404);
    need(d.manifest?.share?.lan, `${app} の目録に "share": {"lan": true} がありません。共有してよい小アプリだけを共有します`, 403);
    need(Number.isFinite(minutes) && minutes >= 1 && minutes <= 24 * 60, 'minutes は 1〜1440');
    const shares = this.#read().filter(s => s.app !== app);   // 1 つの小アプリにつき 1 本
    const s = { token: randomBytes(18).toString('base64url'), app, name: d.manifest.name, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + minutes * 60000).toISOString() };
    shares.push(s);
    writeJson(this.file, { shares });
    return this.list().find(x => x.token === s.token);
  }
  stop({ app, token } = {}) {
    const before = this.#read();
    const shares = before.filter(s => !(token ? s.token === token : s.app === app));
    writeJson(this.file, { shares });
    return { stopped: before.length - shares.length };
  }
  find(token) { return TOKEN.test(token) ? this.#read().find(s => s.token === token) || null : null; }
}

/**
 * 共有の口。共有が 1 本でもある間だけ LAN に開き、無くなったら閉じる（127.0.0.1 は持ち主の room 用にずっと開く）。
 * 返り値の close() で止める。
 */
export async function startShareServer(cfg, log = () => {}, { sdkFile = path.join(cfg.root, 'sdk', 'brood-sdk.js'), lan = true } = {}) {
  const shares = new Shares(cfg);
  const rooms = new Map();
  const roomDir = ensureDir(path.join(cfg.store, 'rooms'));
  const roomOf = (app) => {
    if (!rooms.has(app)) {
      const f = path.join(roomDir, `${app}.json`);
      let t = null;
      rooms.set(app, new Room({ initial: readJson(f, {}), onChange: (snap) => { clearTimeout(t); t = setTimeout(() => writeJson(f, snap), 300); } }));
    }
    return rooms.get(app);
  };
  const sdkText = () => readFileSync(sdkFile, 'utf8');

  // 持ち主の room の道（/r）の鍵。起動ごとに作り直し、store/share-owner.key（この PC の中だけ）に置く。シミュレーターの server がこれを読んで付ける
  const ownerKey = randomBytes(24).toString('base64url');
  writeFileSync(path.join(ensureDir(cfg.store), 'share-owner.key'), ownerKey, { mode: 0o600 });
  const isOwner = (req) => {
    const k = Buffer.from(String(req.headers['x-brood-owner'] || '')), want = Buffer.from(ownerKey);
    return k.length === want.length && timingSafeEqual(k, want)
      && req.headers.host === `127.0.0.1:${cfg.sharePort}` && !req.headers.origin;   // 名前を偽る（DNS リバインディング）・ブラウザから送る、の両方を断る
  };
  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    try {
      let m = /^\/s\/([^/]+)\/(.*)$/.exec(url.pathname);
      if (m) {
        const s = shares.find(m[1]);
        if (!s) { res.writeHead(410, { 'content-type': 'text/plain; charset=utf-8' }).end('この共有は終わりました'); return; }
        const d = shares.bundles.deployed(s.app), dir = shares.bundles.deployedDir(s.app);
        if (!d || !dir) { res.writeHead(404).end(); return; }
        const h = makeBundleHandler({ base: `/s/${m[1]}/`, dir, manifest: d.manifest, sdkText: sdkText(), room: roomOf(s.app) });
        await h(req, res, decodeURIComponent(m[2]));
        return;
      }
      if (/^\/s\/[^/]+$/.test(url.pathname)) { res.writeHead(301, { location: url.pathname + '/' }).end(); return; }
      m = /^\/r\/([a-z][a-z0-9_-]{0,31})$/.exec(url.pathname);
      if (m && local && isOwner(req)) {
        const h = makeBundleHandler({ dir: cfg.store, manifest: {}, sdkText: '', room: roomOf(m[1]) });
        await h(req, res, 'room');
        return;
      }
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
    } catch (e) {
      log('ERROR share', e.stack || String(e));
      if (!res.headersSent) res.writeHead(500).end();
    }
  };

  const open = new Map();   // host -> server
  const listenOn = (host) => new Promise((resolve) => {
    const s = createServer(handler);
    s.once('error', (e) => { log(`共有の口を ${host}:${cfg.sharePort} で開けません: ${e.code || e.message}`); resolve(null); });
    s.listen(cfg.sharePort, host, () => { open.set(host, s); resolve(s); });
  });
  await listenOn('127.0.0.1');
  const sync = async () => {
    const want = lan && shares.list().length ? lanAddresses() : [];
    for (const [host, s] of open) if (host !== '127.0.0.1' && !want.includes(host)) { s.close(); open.delete(host); log(`共有の口を閉じました ${host}`); }
    for (const host of want) if (!open.has(host)) { if (await listenOn(host)) log(`共有の口を開きました http://${host}:${cfg.sharePort}/`); }
  };
  await sync();
  watchFile(shares.file, { interval: 1000 }, () => sync());
  const timer = setInterval(sync, 30000);   // 期限切れで閉じる
  return {
    port: cfg.sharePort, shares, sync,
    close: async () => { clearInterval(timer); unwatchFile(shares.file); await Promise.all([...open.values()].map(s => new Promise(r => { s.closeAllConnections?.(); s.close(r); }))); },
  };
}
