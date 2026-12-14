// アプリ定義の版管理: 検査（spec/tools/check.py）・保存・差分・巻き戻し・配置。
// store/apps/<id>/index.json と versions/v0001.yaml …、配置中の版は deployed.json（JSON に直した定義）。
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { APP_ID, ensureDir, exists, need, readJson, sha256Buf, writeJson } from './util.mjs';

const vname = v => `v${String(v).padStart(4, '0')}.yaml`;

export class Apps {
  constructor(cfg) {
    this.cfg = cfg;
    this.root = ensureDir(path.join(cfg.store, 'apps'));
  }

  // ---------- 検査 ----------
  async check(yamlText) {
    need(typeof yamlText === 'string' && yamlText.trim(), 'yaml（定義の本文）が空です');
    const doc = YAML.parseDocument(yamlText);
    if (doc.errors.length) return { ok: false, errors: doc.errors.map(e => `YAML: ${e.message}`), warnings: [] };
    const js = doc.toJS();
    if (!js || typeof js !== 'object') return { ok: false, errors: ['YAML の一番上が物（鍵: 値）になっていません'], warnings: [] };
    const dir = mkdtempSync(path.join(tmpdir(), 'dodai-check-'));
    const file = path.join(dir, `${(js.meta?.id && APP_ID.test(js.meta.id)) ? js.meta.id : 'app'}.yaml`);
    writeFileSync(file, yamlText, 'utf8');
    try {
      const r = await run(this.cfg.python, [this.cfg.checkPy, file], { cwd: this.cfg.root });
      if (r.error) return { ok: false, errors: [`検査器を起動できません（${this.cfg.python} ${this.cfg.checkPy}）: ${r.error}`], warnings: [] };
      const lines = r.stdout.split(/\r?\n/);
      const errors = lines.filter(l => /^\s+NG /.test(l)).map(l => l.trim().slice(3));
      const warnings = lines.filter(l => /^\s+注意 /.test(l)).map(l => l.trim().slice(3));
      const sizeLine = lines.find(l => /大きさ:/.test(l))?.trim();
      if (r.code !== 0 && !errors.length) errors.push(sizeLine?.includes('予算超え') ? `大きさの予算超え: ${sizeLine}` : `検査器が失敗しました: ${(r.stderr || r.stdout).trim().slice(-800)}`);
      return { ok: r.code === 0, errors, warnings, size: sizeLine?.replace(/^大きさ:\s*/, ''), id: js.meta?.id, meta_version: js.meta?.version };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }

  // ---------- 読む ----------
  list() {
    const ids = exists(this.root) ? readdirNames(this.root) : [];
    return ids.map(id => this.#index(id)).filter(Boolean).map(ix => ({
      id: ix.id, name: ix.name, latest: ix.latest, deployed: ix.deployed?.version ?? null,
      updated_at: ix.versions.at(-1)?.saved_at, size: ix.versions.at(-1)?.size,
    }));
  }

  get(id, version) {
    const ix = this.#mustIndex(id);
    const v = version ?? ix.latest;
    const rec = ix.versions.find(x => x.v === v);
    need(rec, `${id} に版 ${v} はありません（ある版: ${ix.versions.map(x => x.v).join(', ')}）`, 404);
    return { id, version: v, latest: ix.latest, deployed: ix.deployed?.version ?? null, saved_at: rec.saved_at, note: rec.note, size: rec.size,
      path: path.join(this.root, id, 'versions', vname(v)), yaml: readFileSync(path.join(this.root, id, 'versions', vname(v)), 'utf8'),
      history: ix.versions.map(x => ({ v: x.v, saved_at: x.saved_at, note: x.note })) };
  }

  // ---------- 書く ----------
  async put(yamlText, { base_version, note } = {}) {
    const doc = YAML.parseDocument(String(yamlText ?? ''));
    need(!doc.errors.length, `YAML が読めません: ${doc.errors.map(e => e.message).join(' / ')}`);
    const id = doc.getIn(['meta', 'id']);
    need(APP_ID.test(String(id ?? '')), 'meta.id が無いか形が違います（例: journal、英小文字・数字・_・-）');
    const ix = this.#index(id);
    if (ix) {
      need(base_version !== undefined && base_version !== null,
        `${id} は既にあります（最新は版 ${ix.latest}）。上書きするなら base_version: ${ix.latest} を付けてください`, 409, { latest: ix.latest });
      need(Number(base_version) === ix.latest,
        `版が衝突しています: base_version ${base_version} ですが最新は ${ix.latest}。app_get で最新を読み、app_diff で差を見てから直してください`, 409, { latest: ix.latest });
    }
    const v = (ix?.latest ?? 0) + 1;
    return this.#save(id, setVersion(doc, v), v, note, ix);
  }

  async rollback(id, to_version, { note } = {}) {
    const ix = this.#mustIndex(id);
    const old = this.get(id, Number(to_version));
    const v = ix.latest + 1;
    return this.#save(id, setVersion(YAML.parseDocument(old.yaml), v), v, note || `版 ${to_version} に戻した`, ix);
  }

  async deploy(id, version) {
    const ix = this.#mustIndex(id);
    const g = this.get(id, version ?? ix.latest);
    const c = await this.check(g.yaml);
    need(c.ok, `版 ${g.version} は検査に通りません。配置しません: ${c.errors.join(' / ')}`, 422);
    const def = YAML.parse(g.yaml);
    const sha256 = sha256Buf(g.yaml);
    const deployed = { id, version: g.version, sha256, deployed_at: new Date().toISOString() };
    writeJson(path.join(this.root, id, 'deployed.json'), { ...deployed, definition: def });
    ix.deployed = deployed;
    writeJson(path.join(this.root, id, 'index.json'), ix);
    return { ...deployed, url: `/v1/apps/${id}`, size: c.size };
  }

  deployed(id) {
    if (!APP_ID.test(String(id))) return null;
    return readJson(path.join(this.root, id, 'deployed.json'), null);
  }

  deployedList() {
    return readdirNames(this.root).map(id => this.deployed(id)).filter(Boolean)
      .map(d => ({ id: d.id, version: d.version, sha256: d.sha256, deployed_at: d.deployed_at, name: d.definition?.meta?.name, icon: d.definition?.meta?.icon }));
  }

  // ---------- 差分 ----------
  diff(id, { from, to, yaml } = {}) {
    const ix = this.#mustIndex(id);
    let a, b, la, lb;
    if (yaml !== undefined) {           // 案（まだ保存していない本文）と最新（または from）を比べる
      const base = this.get(id, from ?? ix.latest);
      a = base.yaml; b = String(yaml); la = `版 ${base.version}`; lb = '案';
    } else {
      const t = to ?? ix.latest, f = from ?? t - 1;
      need(f >= 1, `${id} には版が 1 つしかありません`);
      a = this.get(id, f).yaml; b = this.get(id, t).yaml; la = `版 ${f}`; lb = `版 ${t}`;
    }
    let sa = {}, sb = {};
    try { sa = YAML.parse(a) || {}; sb = YAML.parse(b) || {}; } catch {}
    return { id, from: la, to: lb, summary: structDiff(sa, sb), diff: lineDiff(a, b, la, lb) };
  }

  // ---------- 内部 ----------
  async #save(id, text, v, note, ix) {
    const c = await this.check(text);
    if (!c.ok) return { saved: false, id, errors: c.errors, warnings: c.warnings, size: c.size, hint: '直してから app_put をもう一度。版は上がっていません' };
    const dir = ensureDir(path.join(this.root, id, 'versions'));
    writeFileSync(path.join(dir, vname(v)), text, 'utf8');
    const name = YAML.parse(text)?.meta?.name;
    const next = ix || { id, name, latest: 0, deployed: null, versions: [] };
    next.name = name; next.latest = v;
    next.versions.push({ v, saved_at: new Date().toISOString(), note: note || '', sha256: sha256Buf(text), size: c.size });
    writeJson(path.join(this.root, id, 'index.json'), next);
    return { saved: true, id, version: v, warnings: c.warnings, size: c.size, deployed: next.deployed?.version ?? null,
      hint: next.deployed ? `配置中は版 ${next.deployed.version}。スマホに出すなら deploy` : 'まだ配置していません。試験（test_run）の後に deploy' };
  }
  #index(id) { return APP_ID.test(String(id)) ? readJson(path.join(this.root, id, 'index.json'), null) : null; }
  #mustIndex(id) {
    const ix = this.#index(id);
    need(ix, `アプリ ${id} はありません。apps_list で id を確かめてください`, 404);
    return ix;
  }
}

function readdirNames(d) {
  try { return readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; }
}

// meta.version を書き換える（コメントと書き方は残す）
function setVersion(doc, v) {
  doc.setIn(['meta', 'version'], v);
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}

function run(cmd, args, { cwd }) {
  return new Promise(resolve => {
    let stdout = '', stderr = '';
    let p;
    try { p = spawn(cmd, args, { cwd, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }, windowsHide: true }); }
    catch (e) { return resolve({ error: e.message }); }
    const timer = setTimeout(() => p.kill(), 60000);
    p.stdout.on('data', d => stdout += d);
    p.stderr.on('data', d => stderr += d);
    p.on('error', e => { clearTimeout(timer); resolve({ error: e.message }); });
    p.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}

// 部品・画面・規則・設定・表の増減と変更
function structDiff(a, b) {
  const out = {};
  const cmpMap = (name, x = {}, y = {}) => {
    const add = Object.keys(y).filter(k => !(k in x));
    const del = Object.keys(x).filter(k => !(k in y));
    const chg = Object.keys(y).filter(k => k in x && JSON.stringify(x[k]) !== JSON.stringify(y[k]));
    if (add.length || del.length || chg.length) out[name] = { added: add, removed: del, changed: chg };
  };
  cmpMap('meta', a.meta, b.meta);
  cmpMap('settings', a.settings, b.settings);
  cmpMap('tables', a.data?.tables, b.data?.tables);
  cmpMap('nodes', a.nodes, b.nodes);
  cmpMap('screens', a.screens, b.screens);
  cmpMap('scripts', a.scripts, b.scripts);
  const ra = (a.rules || []).map(r => JSON.stringify(r)), rb = (b.rules || []).map(r => JSON.stringify(r));
  if (JSON.stringify(ra) !== JSON.stringify(rb)) out.rules = { before: ra.length, after: rb.length, added: rb.filter(r => !ra.includes(r)).length, removed: ra.filter(r => !rb.includes(r)).length };
  const ta = (a.tests || []).map(t => t.id), tb = (b.tests || []).map(t => t.id);
  if (JSON.stringify(a.tests) !== JSON.stringify(b.tests)) out.tests = { added: tb.filter(t => !ta.includes(t)), removed: ta.filter(t => !tb.includes(t)) };
  return out;
}

// 行の差分（LCS）。前後 2 行の文脈つきの unified 形式。
export function lineDiff(a, b, la = 'a', lb = 'b', ctx = 2) {
  const A = a.split(/\r?\n/), B = b.split(/\r?\n/);
  if (A.length * B.length > 4e6) return `（大きすぎるので行の差分は省略: ${A.length} 行 / ${B.length} 行）`;
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { ops.push([' ', A[i], i, j]); i++; j++; }
    else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) { ops.push(['-', A[i], i, j]); i++; }
    else { ops.push(['+', B[j], i, j]); j++; }
  }
  const keep = ops.map((o, k) => o[0] !== ' ' || ops.slice(Math.max(0, k - ctx), k + ctx + 1).some(x => x[0] !== ' '));
  if (!ops.some(o => o[0] !== ' ')) return '（差はありません）';
  const lines = [`--- ${la}`, `+++ ${lb}`];
  let prev = true;
  ops.forEach((o, k) => {
    if (!keep[k]) { if (prev) lines.push('…'); prev = false; return; }
    if (!prev || k === 0) lines.push(`@@ ${la} ${o[2] + 1}行目 / ${lb} ${o[3] + 1}行目 @@`);
    prev = true;
    lines.push(`${o[0]}${o[1]}`);
  });
  return lines.join('\n');
}
