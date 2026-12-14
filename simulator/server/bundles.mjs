// シミュレーターの server でコード小アプリを扱う道（serve.mjs から呼ぶ）。中身は pc-server の物をそのまま使う。
//   GET  /sdk/brood-sdk.js                 橋
//   GET  /bundles/index.json               配置中のコード小アプリ
//   GET  /bundles/<id>/<file>              中身（入口の HTML に土台の橋を差し込む。CSP でネットワークに出させない）
//   GET  /modules/index.json・/modules/<type>.js   足した部品
//   POST /api/service  {app, use, op, args}  外の機能（許可を確かめる）
//   GET/POST /api/grants                   許可（土台の画面で出す・消す）
//   GET/POST /api/share                    LAN の共有（start・stop・list と QR）
//   GET/POST /api/room/<app>               持ち主の room（共有の口が動いていればそこへ、無ければこの server の中）
// 見本（simulator/bundles/<id>/）は、起動した時に store へ取り込んで配置する（中身が変わった時だけ）。
import { readFile, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { loadConfig } from '../../pc-server/src/config.mjs';
import { Bundles, listFiles } from '../../pc-server/src/bundles.mjs';
import { Modules } from '../../pc-server/src/modules.mjs';
import { createServices } from '../../pc-server/src/services/index.mjs';
import { Room, TYPES, injectSdk } from '../../pc-server/src/share-core.mjs';
import { Shares, isPrivateV4, lanAddresses, selfAddresses } from '../../pc-server/src/share.mjs';
import { sha256Buf } from '../../pc-server/src/util.mjs';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = loadConfig();
const bundles = new Bundles(cfg), modules = new Modules(cfg), services = createServices(cfg), shares = new Shares(cfg);
const sdkFile = path.join(cfg.root, 'sdk', 'brood-sdk.js');
// 土台の中の小アプリ: ネットワークには出られない（connect-src 'none'）。読み込みは同じ server（self）からだけ
const HOST_CSP = "sandbox allow-scripts allow-forms allow-modals allow-pointer-lock; default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
const localRooms = new Map();

/** 見本を store に入れる（同じ中身ならそのまま） */
export async function seedSamples() {
  const dir = path.join(here, 'bundles');
  if (!existsSync(dir)) return [];
  const out = [];
  for (const id of await readdir(dir)) {
    const src = path.join(dir, id);
    if (!existsSync(path.join(src, 'brood.json'))) continue;
    // 目録の version は PC が振るので比べない
    const manifestOf = (d) => { const m = JSON.parse(readFileSync(path.join(d, 'brood.json'), 'utf8')); delete m.version; return m; };
    const digest = (d) => sha256Buf(JSON.stringify([manifestOf(d), listFiles(d).filter((f) => f.path !== 'brood.json').map((f) => [f.path, sha256Buf(readFileSync(path.join(d, f.path)))])]));
    const cur = bundles.deployedDir(id);
    if (cur && digest(cur) === digest(src)) continue;
    const latest = bundles.list().find((b) => b.id === id)?.latest;
    const r = bundles.put(src, { base_version: latest, note: '見本（simulator/bundles）' });
    if (!r.saved) { console.warn(`見本 ${id} を取り込めません: ${r.errors.join(' / ')}`); continue; }
    bundles.deploy(id);
    out.push(id);
  }
  return out;
}

const json = (res, status, obj) => res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(obj));
async function body(req, max = 1024 * 1024) {
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error('大きすぎます'), { status: 413 }); parts.push(c); }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('JSON が読めません'), { status: 400 }); }
}

/** 扱った時は true */
export async function handleBundles(req, res, p) {
  try {
    if (p === '/sdk/brood-sdk.js') { res.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-store' }).end(await readFile(sdkFile)); return true; }
    if (p === '/bundles/index.json') {
      return json(res, 200, { bundles: bundles.deployedList().map((b) => ({ ...b, ...pick(bundles.deployed(b.id).manifest) })) }), true;
    }
    let m = /^\/bundles\/([a-z][a-z0-9_-]{0,31})\/(.*)$/.exec(p);
    if (m) {
      const d = bundles.deployed(m[1]);
      const file = d && bundles.deployedFile(m[1], m[2] || d.manifest?.entry || 'index.html');
      if (!file || /:/.test(path.basename(file)) || path.basename(file).toLowerCase().replace(/[.\s]+$/, '') === 'brood.json') { res.writeHead(404).end('not found'); return true; }   // 目録は見せない（大文字・末尾の点・NTFS の :$DATA も）
      const ext = path.extname(file).toLowerCase();
      let out = await readFile(file);
      if (ext === '.html' || ext === '.htm') out = injectSdk(out.toString('utf8'), { mode: 'host', app: m[1], safe: { top: 62, bottom: 34 } }, '/sdk/brood-sdk.js');
      res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'content-security-policy': HOST_CSP, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(out);
      return true;
    }
    if (p === '/modules/index.json') return json(res, 200, { modules: modules.list().filter((x) => x.deployed) }), true;
    m = /^\/modules\/(ext\.[a-z][a-z0-9_]*)\.js$/.exec(p);
    if (m) {
      const code = modules.deployedCode(m[1]);
      if (!code) { res.writeHead(404).end('not found'); return true; }
      res.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-store' }).end(code);
      return true;
    }
    if (p === '/api/service' && req.method === 'POST') {
      const b = await body(req);
      try { return json(res, 200, await services.call(b)), true; } catch (e) { return json(res, e.status || 500, { error: e.message, ...(e.extra || {}) }), true; }
    }
    if (p === '/api/grants') {
      if (req.method === 'POST') { const b = await body(req, 4096); return json(res, 200, services.grants.set(b.app, b.use, b.allowed)), true; }
      return json(res, 200, { grants: services.grants.all() }), true;
    }
    if (p === '/api/share') {
      if (req.method === 'POST') {
        const b = await body(req, 4096);
        if (b.stop) return json(res, 200, shares.stop({ app: b.app })), true;
        const s = shares.start(b.app, { minutes: b.minutes ?? 120 });
        const url = s.urls[0] || null;
        return json(res, 200, { ...s, url, qr: url ? await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) : null }), true;
      }
      return json(res, 200, { shares: shares.list() }), true;
    }
    m = /^\/api\/room\/([a-z][a-z0-9_-]{0,31})$/.exec(p);
    if (m) {
      // 共有の口（PC の常駐）が動いていれば、お客と同じ room を使う
      const url = `http://127.0.0.1:${cfg.sharePort}/r/${m[1]}${req.method === 'GET' ? '?since=-1' : ''}`;
      const b = req.method === 'POST' ? await body(req, 64 * 1024) : null;
      let owner = ''; try { owner = readFileSync(path.join(cfg.store, 'share-owner.key'), 'utf8').trim(); } catch {}
      const r = owner ? await fetch(url, { method: req.method, headers: { 'x-brood-owner': owner, ...(b ? { 'content-type': 'application/json' } : {}) }, body: b ? JSON.stringify(b) : undefined, signal: AbortSignal.timeout(3000) }).catch(() => null) : null;
      if (r?.ok) return json(res, 200, await r.json()), true;
      if (!localRooms.has(m[1])) localRooms.set(m[1], new Room());
      const room = localRooms.get(m[1]);
      return json(res, 200, b ? room.set(b.key, b.value) : room.snapshot()), true;
    }
    // ---------- 声（server/voice.mjs）と、必要な所だけ AI（server/ai.mjs） ----------
    if (p === '/api/voice/stream' && req.method === 'POST') { const { handleVoiceStream } = await import('./voice.mjs'); await handleVoiceStream(req, res, { dir: path.join(cfg.store, 'voice'), noCloud: process.env.BROOD_NO_GEN === '1' }); return true; }
    if (p === '/api/voice/library') {
      const v = await import('./voice.mjs'), dir = path.join(cfg.store, 'voice');
      if (req.method === 'GET') return json(res, 200, { items: v.libraryList(dir) }), true;
      if (req.method === 'POST') { const b = await body(req, 6 * 1024 * 1024); try { return json(res, 200, v.libraryPut(dir, b.text, Buffer.from(String(b.wav_base64 || ''), 'base64'))), true; } catch (e) { return json(res, 400, { error: e.message }), true; } }
    }
    if (p.startsWith('/api/speech/')) { const { handleSpeech } = await import('./speech.mjs'); if (await handleSpeech(req, res, p)) return true; }
    if (p === '/api/voice/say' && req.method === 'POST') { const { handleVoice } = await import('./voice.mjs'); await handleVoice(req, res, { dir: path.join(cfg.store, 'voice'), noCloud: process.env.BROOD_NO_GEN === '1' }); return true; }
    if (p === '/api/ai' && req.method === 'POST') {
      if (process.env.BROOD_NO_GEN === '1') return json(res, 503, { error: 'この server では AI を呼びません（BROOD_NO_GEN=1）' }), true;
      const b = await body(req, 2 * 1024 * 1024);
      const { askAi } = await import('./ai.mjs');
      try { return json(res, 200, await askAi(b)), true; } catch (e) { return json(res, 502, { error: e.message }), true; }
    }
    // 相棒の言葉の読み取り（端末の決まりで決まらなかった時だけ）
    if (p === '/api/assist' && req.method === 'POST') {
      if (process.env.BROOD_NO_GEN === '1') return json(res, 503, { error: 'この server では AI を呼びません' }), true;
      const b = await body(req, 64 * 1024);
      const { askAi } = await import('./ai.mjs');
      const apps = (b.apps || []).slice(0, 80).map((a) => `- ${a.id}: ${a.name} — ${String(a.about || '').slice(0, 80)}`).join('\n');
      const system = `あなたはスマホの相棒「Brood」。利用者の言葉を次のどれかに分ける。
- moment: いまその場でやりたいこと。使える物: ${(b.moments || []).join(', ')}（shuugou = 集合写真・記念撮影）。params に人数 people・掛け声 cue があれば入れる
- open: 並んでいる小アプリを開きたい（app に id）
- suggest: 新しく作りたいが、並んでいる物に近い物がある（app に一番近い id）
- make: アプリとして新しく作りたい
- none: どれでもない（並んだ小アプリへの設定の指示など）
reply は利用者への短い返事（話し言葉、40 字以内、です・ます）。`;
      try {
        const r = await askAi({ system, prompt: `並んでいる小アプリ:\n${apps}\n\n利用者の言葉:「${String(b.text || '').slice(0, 300)}」`, schema: { type: 'object', properties: { kind: { type: 'string', enum: ['moment', 'open', 'suggest', 'make', 'none'] }, moment: { type: 'string' }, app: { type: 'string' }, params: { type: 'object', properties: { people: { type: 'integer' }, cue: { type: 'string' } } }, reply: { type: 'string' } }, required: ['kind', 'reply'] } });
        return json(res, 200, { ...r.json, model: r.model, ms: r.ms }), true;
      } catch (e) { return json(res, 502, { error: e.message }), true; }
    }
    // ---------- ローカルネットワーク（PC が代わりに探す・取りに行く。実機では端末が自分でする） ----------
    if (p === '/api/lan/status') return json(res, 200, { addresses: lanAddresses() }), true;
    if (p === '/api/lan/discover') {
      const url = new URL(req.url, 'http://x');
      const type = url.searchParams.get('type') || '_http._tcp';
      const m2 = /^_([a-z0-9-]{1,30})\._(tcp|udp)$/.exec(type);
      if (!m2) return json(res, 400, { error: 'type は "_http._tcp" の形にしてください' }), true;
      const seconds = Math.min(10, Math.max(1, Number(url.searchParams.get('seconds')) || 3));
      const { Bonjour } = await import('bonjour-service');
      const bj = new Bonjour();
      const found = new Map();
      const br = bj.find({ type: m2[1], protocol: m2[2] }, (s) => found.set(s.fqdn || s.name, { name: s.name, host: s.host, port: s.port, addresses: (s.addresses || []).filter((a) => isPrivateV4(a)), txt: s.txt || {} }));
      await new Promise((r) => setTimeout(r, seconds * 1000));
      br.stop(); bj.destroy();
      return json(res, 200, { type, services: [...found.values()] }), true;
    }
    if (p === '/api/lan/fetch' && req.method === 'POST') {
      const b = await body(req, 64 * 1024);
      let u; try { u = new URL(String(b.url)); } catch { return json(res, 400, { error: 'url が読めません' }), true; }
      // 同じ LAN の機器だけ（私的な IPv4 か .local）。インターネットには出ない
      if (!/^https?:$/.test(u.protocol) || !(isPrivateV4(u.hostname) || /\.local$/i.test(u.hostname))) return json(res, 403, { error: '同じネットワークの機器（192.168.x.x・10.x.x.x・172.16〜31.x.x・名前.local）だけに取りに行けます' }), true;
      // 名前.local は引いた先のアドレスも確かめる（127.0.0.1 などに向けた名前で、この PC の中へ入らせない）。引いたアドレスにつなぐ
      if (!isPrivateV4(u.hostname)) {
        const { lookup } = await import('node:dns/promises');
        const a = await lookup(u.hostname, { family: 4 }).catch(() => null);
        if (!a || !isPrivateV4(a.address) || selfAddresses().includes(a.address)) return json(res, 403, { error: `${u.hostname} は同じネットワークの機器ではありません` }), true;
        u.hostname = a.address;
      } else if (selfAddresses().includes(u.hostname)) return json(res, 403, { error: 'この PC 自身には取りに行けません' }), true;
      const method = String(b.method || 'GET').toUpperCase();
      if (!['GET', 'POST', 'PUT'].includes(method)) return json(res, 400, { error: 'method は GET・POST・PUT' }), true;
      const r = await fetch(u, { method, headers: b.json !== undefined ? { 'content-type': 'application/json' } : undefined, body: b.json !== undefined ? JSON.stringify(b.json) : undefined, redirect: 'manual', signal: AbortSignal.timeout(8000) }).catch((e) => ({ error: e.message }));
      if (r.error) return json(res, 502, { error: `${u.host} につながりません: ${r.error}` }), true;
      // 1 MB を超えたら読むのをやめる（全部読んでから判定しない）
      const parts = []; let size = 0;
      for await (const c of r.body || []) { size += c.length; if (size > 1024 * 1024) { r.body.cancel?.().catch?.(() => {}); return json(res, 502, { error: '返事が大きすぎます（1 MB まで）' }), true; } parts.push(c); }
      const buf = Buffer.concat(parts.map((c) => Buffer.from(c)));
      const type = r.headers.get('content-type') || '';
      let parsed; if (/json/.test(type)) { try { parsed = JSON.parse(buf.toString('utf8')); } catch {} }
      return json(res, 200, { status: r.status, type, ...(parsed !== undefined ? { json: parsed } : { text: buf.toString('utf8') }) }), true;
    }
    return false;
  } catch (e) {
    json(res, e.status || 500, { error: e.message, ...(e.extra || {}) });
    return true;
  }
}

function pick(m = {}) { return { name: m.name, icon: m.icon, accent: m.accent, description: m.description, permissions: m.permissions || [], services: m.services || [], share: m.share || null, entry: m.entry || 'index.html', moment: !!m.moment }; }
