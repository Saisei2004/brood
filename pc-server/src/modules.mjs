// 後から足す部品（brood-module/1）の版管理。JS 1 本で、組み込みの部品（simulator/src/blocks/）と同じ形。
// store/modules/<type>/v0001.js …、配置中の版は deployed.json。土台は起動時に配置中の物を全部読み込む。
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ensureDir, exists, need, readJson, sha256Buf, writeJson } from './util.mjs';

export const MODULE_TYPE = /^ext\.[a-z][a-z0-9_]{0,40}$/;
export const KINDS = ['input', 'proc', 'output', 'data', 'ctrl', 'ui'];
// 土台が最初から橋に出す端末の機能（docs/advanced.md）。needs にこれ以外を書いた部品は「土台の更新が要る」
export const HOST_CAPS = [
  'camera.frames', 'camera.photo', 'mic.audio', 'speech.transcribe', 'location', 'heading', 'motion', 'pedometer', 'altimeter', 'proximity', 'ambient_light',
  'ar.planes', 'ar.pose', 'vision.text', 'vision.objects', 'vision.faces', 'vision.body_pose', 'vision.hand_pose', 'ml.run', 'health', 'photos', 'files',
  'notifications', 'haptics', 'nfc', 'nfc.felica', 'nfc.ndef', 'ble', 'lan.discover', 'lan.http', 'nearby', 'share.sheet', 'share.receive', 'speak', 'listen', 'vision.faces', 'ai.ask', 'sound',
];
const MAX = 64 * 1024;
const vname = v => `v${String(v).padStart(4, '0')}.js`;
const DENY = [
  [/^\s*import\s|[^.\w]import\s*\(/m, 'import は使えません（部品は 1 本で完結させる。共有の関数は api から受け取る）'],
  [/\b(fetch|XMLHttpRequest|WebSocket|EventSource|importScripts)\s*\(/, 'ネットワークには出られません（外の機能は api.service を使う）'],
  [/\beval\s*\(|\bnew\s+Function\s*\(|\bFunction\s*\(\s*['"`]/, 'eval・new Function は使えません'],
  [/\bdocument\.cookie\b|\blocalStorage\b|\bindexedDB\b|(^|[^.\w$])(parent|top)\.|\bwindow\.open\s*\(/, '土台の外の物には触れません'],
  [/(^|[^.\w$])(require\s*\(|process\.)|\bglobalThis\.(process|require)\b/, 'Node の機能は使えません'],
];

/** 字面の検査 → 別のプロセスで読み込んで、書き出した物を確かめる（selfTest があれば回す） */
export async function checkModuleText(code, { cwdTmp } = {}) {
  const errors = [], warnings = [];
  need(typeof code === 'string' && code.trim(), '部品の本文が空です');
  if (Buffer.byteLength(code) > MAX) errors.push(`大きすぎます（${Buffer.byteLength(code)} バイト。${MAX} バイトまで）`);
  for (const [re, msg] of DENY) if (re.test(code)) errors.push(msg);
  if (!/export\s+default\b/.test(code)) errors.push('export default { … } で部品を書き出してください');
  if (errors.length) return { ok: false, errors, warnings };
  const dir = ensureDir(cwdTmp);
  const file = path.join(dir, `m-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);
  writeFileSync(file, code, 'utf8');
  const probe = `const m = (await import(${JSON.stringify(pathToFileURL(file).href)})).default;
    const out = { format: m?.format, type: m?.type, version: m?.version, kind: m?.kind, primary: m?.primary, outputs: m?.outputs, cfg: m?.cfg, needs: m?.needs,
      create: typeof m?.create === 'function', render: typeof m?.render === 'function', selfTest: null };
    if (typeof m?.selfTest === 'function') { try { const r = await m.selfTest(); out.selfTest = r === false ? 'false を返しました' : true; } catch (e) { out.selfTest = String(e?.message || e); } }
    process.stdout.write(JSON.stringify(out));`;
  const r = await new Promise((resolve) => {
    // 権限を絞った node で動かす（--permission: ファイルは部品の置き場を読むだけ・書けない、子プロセス・Worker・アドオンは使えない）
    const p = spawn(process.execPath, ['--permission', `--allow-fs-read=${dir}`, '--input-type=module', '-e', probe], { windowsHide: true, env: { PATH: process.env.PATH } });
    let out = '', err = '';
    const t = setTimeout(() => p.kill(), 10000);
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('close', code => { clearTimeout(t); resolve({ code, out, err }); });
  });
  let m;
  try { m = JSON.parse(r.out); } catch { return { ok: false, errors: [`読み込めません: ${(r.err || '').trim().split(/\r?\n/).slice(-3).join(' / ') || '時間切れ'}`], warnings }; }
  if (m.format !== 'brood-module/1') errors.push('format は "brood-module/1" にしてください');
  if (!MODULE_TYPE.test(String(m.type))) errors.push(`type「${m.type}」の形が違います（ext. で始める。例: ext.qr_scan）`);
  if (!KINDS.includes(m.kind)) errors.push(`kind は ${KINDS.join('・')} のどれか`);
  if (m.kind === 'ui' ? !m.render : !m.create) errors.push(m.kind === 'ui' ? '画面部品は render(item, c) を書いてください' : 'create(api) を書いてください');
  const unknown = (m.needs || []).filter(n => !HOST_CAPS.includes(n));
  if (unknown.length) errors.push(`土台に無い機能を使っています: ${unknown.join('・')}。土台の更新が要るので、この部品は配れません`);
  if (m.selfTest && m.selfTest !== true) errors.push(`selfTest が通りません: ${m.selfTest}`);
  if (m.selfTest === null) warnings.push('selfTest() を書くと、配る前に部品の動きを確かめられます');
  return { ok: !errors.length, errors, warnings, info: m };
}

export class Modules {
  constructor(cfg) { this.cfg = cfg; this.root = ensureDir(path.join(cfg.store, 'modules')); this.tmp = path.join(cfg.store, 'tmp'); }
  #dir(type) { return path.join(this.root, type); }
  #index(type) { return MODULE_TYPE.test(String(type)) ? readJson(path.join(this.#dir(type), 'index.json'), null) : null; }

  check(code) { return checkModuleText(code, { cwdTmp: this.tmp }); }

  async put(code, { base_version, note } = {}) {
    const c = await this.check(code);
    if (!c.ok) return { saved: false, errors: c.errors, warnings: c.warnings, hint: '直してから module_put をもう一度' };
    const type = c.info.type, ix = this.#index(type);
    if (ix) need(Number(base_version) === ix.latest, `${type} は既にあります（最新は版 ${ix.latest}）。上書きするなら base_version: ${ix.latest}`, 409, { latest: ix.latest });
    const v = (ix?.latest ?? 0) + 1;
    writeFileSync(path.join(ensureDir(this.#dir(type)), vname(v)), code, 'utf8');
    const next = ix || { type, latest: 0, deployed: null, versions: [] };
    next.latest = v; next.kind = c.info.kind; next.needs = c.info.needs || [];
    next.versions.push({ v, saved_at: new Date().toISOString(), note: note || '', sha256: sha256Buf(code), size: Buffer.byteLength(code) });
    writeJson(path.join(this.#dir(type), 'index.json'), next);
    return { saved: true, type, version: v, warnings: c.warnings, hint: 'module_deploy で土台に配る' };
  }

  async deploy(type, version) {
    const ix = this.#index(type);
    need(ix, `部品 ${type} はありません`, 404);
    const v = version ?? ix.latest;
    const f = path.join(this.#dir(type), vname(v));
    need(exists(f), `${type} に版 ${v} はありません`, 404);
    const code = readFileSync(f, 'utf8');
    const c = await this.check(code);
    need(c.ok, `版 ${v} は検査に通りません: ${c.errors.join(' / ')}`, 422);
    ix.deployed = { version: v, sha256: sha256Buf(code), deployed_at: new Date().toISOString() };
    writeJson(path.join(this.#dir(type), 'index.json'), ix);
    return { type, ...ix.deployed, url: `/v1/modules/${type}.js` };
  }

  list() {
    let names = [];
    try { names = readdirSync(this.root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch {}
    return names.map(t => this.#index(t)).filter(Boolean).map(ix => ({ type: ix.type, kind: ix.kind, latest: ix.latest, deployed: ix.deployed?.version ?? null, sha256: ix.deployed?.sha256 }));
  }
  deployedCode(type) {
    const ix = this.#index(type);
    if (!ix?.deployed) return null;
    return readFileSync(path.join(this.#dir(type), vname(ix.deployed.version)), 'utf8');
  }
}
