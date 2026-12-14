// コード小アプリ（brood-bundle/1）の版管理: 検査・保存・配置。
// store/bundles/<id>/index.json、versions/v0001/<ファイル>…、配置中の版は deployed.json。
// 中身は PC の Claude Code が書いたフォルダ。土台はネットワークに出させないので、外の URL を読み込む物は断る。
import { cpSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { APP_ID, ensureDir, exists, need, readJson, sha256Buf, writeJson } from './util.mjs';

export const LIMITS = { total: 5 * 1024 * 1024, file: 2 * 1024 * 1024, files: 400 };
export const PERMISSIONS = ['camera', 'microphone', 'speech', 'location', 'motion', 'photos', 'notifications', 'health_read', 'health_write', 'bluetooth', 'nfc', 'local_network', 'ai', 'contacts', 'calendar'];
export const SERVICES = ['postgres', 'slack', 'gcp', 'http', 'google', 'weather', 'maps', 'notion', 'github', 'discord', 'home'];
const ICON = /^[a-z0-9]+(\.[a-z0-9]+)*$/;
const ACCENTS = ['blue', 'indigo', 'purple', 'pink', 'red', 'coral', 'orange', 'yellow', 'amber', 'green', 'mint', 'teal', 'cyan', 'brown', 'gray', 'graphite'];
const TEXT = /\.(html?|m?js|css|json|svg|txt|md|webmanifest)$/i;
const ALLOWED_EXT = /\.(html?|m?js|css|json|svg|txt|md|png|jpe?g|webp|gif|avif|ico|woff2?|ttf|otf|wasm|mp3|m4a|ogg|wav|mp4|webm|glb|gltf|bin|webmanifest)$/i;
const vdir = v => `v${String(v).padStart(4, '0')}`;

/** 目録（brood.json）を確かめる。errors は配置を止める物、warnings は止めない物 */
export function checkManifest(m) {
  const errors = [], warnings = [];
  if (!m || typeof m !== 'object') return { errors: ['brood.json が物（{ }）になっていません'], warnings };
  if (m.format !== 'brood-bundle/1') errors.push('format は "brood-bundle/1" にしてください');
  if (!APP_ID.test(String(m.id ?? ''))) errors.push('id が無いか形が違います（英小文字で始まる 32 字まで。例: kanban）');
  if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 20) errors.push('name は 1〜20 字の文字列にしてください');
  if (m.icon !== undefined && !ICON.test(String(m.icon))) errors.push(`icon「${m.icon}」の形が違います（SF Symbols の名前。例: square.grid.2x2）`);
  if (m.accent !== undefined && !ACCENTS.includes(m.accent)) errors.push(`accent は ${ACCENTS.join('・')} のどれか`);
  if (m.entry !== undefined && (typeof m.entry !== 'string' || !/\.html?$/i.test(m.entry))) errors.push('entry は .html のファイルにしてください');
  for (const [i, p] of (m.permissions || []).entries()) {
    const kind = typeof p === 'string' ? p : p?.kind;
    if (!PERMISSIONS.includes(kind)) errors.push(`permissions[${i}]: 知らない権限「${kind}」（使える物: ${PERMISSIONS.join('・')}）`);
    else if (typeof p === 'string' || !p.reason) warnings.push(`permissions[${i}]: ${kind} の理由（reason）を書くと、利用者に聞く時に出せます`);
  }
  for (const [i, s] of (m.services || []).entries()) {
    if (!SERVICES.includes(s?.use)) errors.push(`services[${i}]: 知らない外の機能「${s?.use}」（使える物: ${SERVICES.join('・')}）`);
    if (s?.use === 'http' && !(Array.isArray(s.hosts) && s.hosts.length && s.hosts.every(h => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(h)))) errors.push(`services[${i}]: http は取りに行く相手を hosts に書いてください（例: ["api.open-meteo.com"]）`);
    if (s?.use === 'google' && !(Array.isArray(s.scopes) && s.scopes.length && s.scopes.every(x => ['calendar.read', 'calendar.write', 'gmail.read', 'gmail.draft', 'sheets', 'drive.read'].includes(x)))) errors.push(`services[${i}]: google は scopes に calendar.read・calendar.write・gmail.read・gmail.draft・sheets・drive.read から使う物を書く（送る範囲はありません）`);
    if (s?.use === 'slack' && s.channels && !(Array.isArray(s.channels) && s.channels.every(c => /^(#[a-z0-9_-]+|[CDG][A-Z0-9]{6,})$/.test(c)))) errors.push(`services[${i}]: slack の channels は "#名前" か チャンネル ID（C…）`);
  }
  if (m.share !== undefined && (typeof m.share !== 'object' || (m.share.lan !== undefined && typeof m.share.lan !== 'boolean'))) errors.push('share は { "lan": true } の形にしてください');
  return { errors, warnings };
}

/** フォルダを歩いて、ファイルの一覧（相対パス・大きさ）を返す。node_modules や隠しファイルは数えない */
export function listFiles(dir) {
  const out = [];
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = path.join(d, e.name), r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) out.push({ path: r, size: statSync(p).size });
    }
  };
  walk(dir, '');
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** 中身の検査（目録・大きさ・外の読み込み）。開いて動かす検査は simulator/gen/bundle-check.mjs */
export function checkBundleDir(dir) {
  const errors = [], warnings = [];
  need(exists(dir) && statSync(dir).isDirectory(), `フォルダがありません: ${dir}`, 404);
  const mPath = path.join(dir, 'brood.json');
  if (!exists(mPath)) return { ok: false, errors: ['brood.json がありません（目録。format・id・name・entry など）'], warnings };
  let manifest;
  try { manifest = JSON.parse(readFileSync(mPath, 'utf8')); } catch (e) { return { ok: false, errors: [`brood.json が JSON として読めません: ${e.message}`], warnings }; }
  const mc = checkManifest(manifest);
  errors.push(...mc.errors); warnings.push(...mc.warnings);
  const files = listFiles(dir);
  const entry = manifest.entry || 'index.html';
  if (!files.some(f => f.path === entry)) errors.push(`入口 ${entry} がありません`);
  const total = files.reduce((s, f) => s + f.size, 0);
  if (files.length > LIMITS.files) errors.push(`ファイルが多すぎます（${files.length} 個。${LIMITS.files} 個まで）`);
  if (total > LIMITS.total) errors.push(`大きすぎます（${(total / 1048576).toFixed(1)} MB。${LIMITS.total / 1048576} MB まで）。画像を小さくするか、使わない物を消してください`);
  for (const f of files) {
    if (f.size > LIMITS.file) errors.push(`${f.path} が大きすぎます（${(f.size / 1048576).toFixed(1)} MB。1 ファイル ${LIMITS.file / 1048576} MB まで）`);
    if (!ALLOWED_EXT.test(f.path)) errors.push(`${f.path}: この種類のファイルは入れられません`);
    if (!TEXT.test(f.path)) continue;
    const text = readFileSync(path.join(dir, f.path), 'utf8');
    for (const m of scanExternal(text, f.path)) errors.push(m);
    if (/\b(fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/.test(text) && /\.m?js$|\.html?$/i.test(f.path)) warnings.push(`${f.path}: fetch などで直接ネットワークに出ても土台が止めます。外の機能は brood.service.call を使ってください`);
    if (/\blocalStorage\b|\bindexedDB\b/.test(text)) warnings.push(`${f.path}: localStorage・indexedDB は小アプリを閉じると消えることがあります。残す物は brood.db か brood.kv に`);
  }
  if (!files.some(f => /\.html?$/i.test(f.path) && /brood\./.test(readFileSync(path.join(dir, f.path), 'utf8'))) && !files.some(f => /\.m?js$/i.test(f.path) && /\bbrood\./.test(readFileSync(path.join(dir, f.path), 'utf8')))) {
    warnings.push('brood（橋）を一度も使っていません。データを残すなら brood.db・brood.kv を使ってください');
  }
  return { ok: !errors.length, errors, warnings, manifest, files, total };
}

// 外の URL から読み込む書き方（script・link・img・import・@import・url()）を拾う
function scanExternal(text, file) {
  const out = [];
  const pats = [
    [/<script[^>]+src\s*=\s*["']?(https?:)?\/\//gi, 'script を外の URL から読み込んでいます'],
    [/<link[^>]+href\s*=\s*["']?(https?:)?\/\/[^"'\s>]+[^>]*>/gi, 'link で外の URL を読み込んでいます（フォントや CSS は同梱してください）'],
    [/<(img|audio|video|source|iframe)[^>]+src\s*=\s*["']?https?:\/\//gi, '画像・音・枠を外の URL から読み込んでいます（同梱してください）'],
    [/\bimport\s*(?:[\w*{}\s,]+from\s*)?["']https?:\/\//g, 'import で外の URL を読み込んでいます（同梱してください）'],
    [/@import\s+(url\()?["']?https?:\/\//g, '@import で外の CSS を読み込んでいます'],
    [/url\(\s*["']?https?:\/\//g, 'CSS の url() で外の物を読み込んでいます'],
  ];
  for (const [re, msg] of pats) {
    const m = text.match(re);
    if (!m) continue;
    // link rel=… の中で stylesheet・preload・icon・modulepreload 以外（canonical など）は読み込まないので見逃す
    if (msg.startsWith('link') && m.every(x => !/rel\s*=\s*["']?(stylesheet|preload|modulepreload|icon|manifest)/i.test(x))) continue;
    out.push(`${file}: ${msg}`);
  }
  return out;
}

export class Bundles {
  constructor(cfg) { this.cfg = cfg; this.root = ensureDir(path.join(cfg.store, 'bundles')); }

  check(dir) { return checkBundleDir(path.resolve(dir)); }

  /** フォルダを新しい版として取り込む。同じ id があれば base_version が要る（定義と同じ決まり） */
  put(dir, { base_version, note } = {}) {
    const c = this.check(dir);
    if (!c.ok) return { saved: false, errors: c.errors, warnings: c.warnings, hint: '直してから bundle_put をもう一度。版は上がっていません' };
    const id = c.manifest.id;
    const ix = this.#index(id);
    if (ix) {
      need(base_version !== undefined && base_version !== null, `${id} は既にあります（最新は版 ${ix.latest}）。上書きするなら base_version: ${ix.latest} を付けてください`, 409, { latest: ix.latest });
      need(Number(base_version) === ix.latest, `版が衝突しています: base_version ${base_version} ですが最新は ${ix.latest}`, 409, { latest: ix.latest });
    }
    const v = (ix?.latest ?? 0) + 1;
    const dest = path.join(this.root, id, 'versions', vdir(v));
    rmSync(dest, { recursive: true, force: true });
    ensureDir(dest);
    for (const f of c.files) cpSync(path.join(path.resolve(dir), f.path), path.join(dest, f.path));
    // 版の番号は PC が決める（目録の version を書き換える）
    const manifest = { ...c.manifest, version: v };
    writeJson(path.join(dest, 'brood.json'), manifest);
    const files = listFiles(dest).map(f => ({ ...f, sha256: sha256Buf(readFileSync(path.join(dest, f.path))) }));
    const next = ix || { id, name: manifest.name, latest: 0, deployed: null, versions: [] };
    next.name = manifest.name; next.latest = v;
    next.versions.push({ v, saved_at: new Date().toISOString(), note: note || '', files: files.length, total: files.reduce((s, f) => s + f.size, 0), sha256: sha256Buf(JSON.stringify(files)) });
    writeJson(path.join(this.root, id, 'index.json'), next);
    return { saved: true, id, version: v, files: files.length, total: next.versions.at(-1).total, warnings: c.warnings,
      hint: next.deployed ? `配置中は版 ${next.deployed.version}。スマホに出すなら bundle_deploy` : 'まだ配置していません。開いて試す検査（bundle_check）の後に bundle_deploy' };
  }

  list() {
    return readdirNames(this.root).map(id => this.#index(id)).filter(Boolean)
      .map(ix => ({ id: ix.id, name: ix.name, latest: ix.latest, deployed: ix.deployed?.version ?? null, updated_at: ix.versions.at(-1)?.saved_at }));
  }

  get(id, version) {
    const ix = this.#mustIndex(id);
    const v = version ?? ix.latest;
    need(ix.versions.some(x => x.v === v), `${id} に版 ${v} はありません`, 404);
    const dir = path.join(this.root, id, 'versions', vdir(v));
    return { id, version: v, latest: ix.latest, deployed: ix.deployed?.version ?? null, dir, manifest: readJson(path.join(dir, 'brood.json'), null),
      files: listFiles(dir), history: ix.versions.map(x => ({ v: x.v, saved_at: x.saved_at, note: x.note })) };
  }

  deploy(id, version) {
    const ix = this.#mustIndex(id);
    const g = this.get(id, version ?? ix.latest);
    const c = this.check(g.dir);
    need(c.ok, `版 ${g.version} は検査に通りません。配置しません: ${c.errors.join(' / ')}`, 422);
    const files = g.files.map(f => ({ ...f, sha256: sha256Buf(readFileSync(path.join(g.dir, f.path))) }));
    const deployed = { id, version: g.version, sha256: sha256Buf(JSON.stringify(files)), deployed_at: new Date().toISOString() };
    writeJson(path.join(this.root, id, 'deployed.json'), { ...deployed, manifest: g.manifest, files });
    ix.deployed = deployed;
    writeJson(path.join(this.root, id, 'index.json'), ix);
    return { ...deployed, url: `/v1/bundles/${id}`, files: files.length };
  }

  deployed(id) { return APP_ID.test(String(id)) ? readJson(path.join(this.root, id, 'deployed.json'), null) : null; }
  deployedList() {
    return readdirNames(this.root).map(id => this.deployed(id)).filter(Boolean)
      .map(d => ({ id: d.id, version: d.version, sha256: d.sha256, name: d.manifest?.name, icon: d.manifest?.icon, accent: d.manifest?.accent, deployed_at: d.deployed_at }));
  }
  /** 配置中の版のファイルの場所（無い・外に出る道なら null） */
  deployedFile(id, rel) {
    const d = this.deployed(id);
    if (!d) return null;
    const dir = path.join(this.root, id, 'versions', vdir(d.version));
    const p = path.resolve(dir, '.' + path.sep + path.normalize(rel || d.manifest?.entry || 'index.html'));
    if (!p.startsWith(dir + path.sep) || !exists(p)) return null;
    return p;
  }
  deployedDir(id) { const d = this.deployed(id); return d ? path.join(this.root, id, 'versions', vdir(d.version)) : null; }

  #index(id) { return APP_ID.test(String(id)) ? readJson(path.join(this.root, id, 'index.json'), null) : null; }
  #mustIndex(id) { const ix = this.#index(id); need(ix, `コード小アプリ ${id} はありません。bundles_list で id を確かめてください`, 404); return ix; }
}

function readdirNames(d) {
  try { return readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; }
}
