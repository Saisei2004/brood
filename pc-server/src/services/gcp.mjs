// 外の機能 gcp。コード小アプリを Cloud Run に載せる（ネットワークの外の人にも見せる）。
// 載せる物は LAN の共有と同じ中身（share-core.mjs ＋ お客の橋）。room は Cloud Run の中に持つ（1 台なら皆で同じ値）。
// gcloud のログインとプロジェクト（BROOD_GCP_PROJECT）が要る。無ければ、送るコマンドを返すだけ（dry_run）。
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bundles } from '../bundles.mjs';
import { UserError, need } from '../util.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const serviceName = (app) => `brood-${app.replace(/_/g, '-')}`.slice(0, 49);

const SERVER = `// Cloud Run の入口（Brood が書いた）。public/ のコード小アプリを、お客の橋つきで配る
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Room, makeBundleHandler } from './share-core.mjs';
const manifest = JSON.parse(readFileSync(new URL('./public/brood.json', import.meta.url), 'utf8'));
const h = makeBundleHandler({ base: '/', dir: new URL('./public/', import.meta.url).pathname.replace(/^\\/([A-Za-z]:)/, '$1'), manifest, sdkText: readFileSync(new URL('./brood-sdk.js', import.meta.url), 'utf8'), room: new Room() });
createServer((req, res) => h(req, res, decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))).listen(Number(process.env.PORT || 8080));
`;

/** 載せる中身のフォルダを作る（gcloud run deploy --source に渡す） */
export function prepareSource(cfg, app) {
  const b = new Bundles(cfg);
  const d = b.deployed(app), dir = b.deployedDir(app);
  need(d && dir, `${app} は配置されたコード小アプリではありません`, 404);
  const out = mkdtempSync(path.join(tmpdir(), `brood-run-${app}-`));
  cpSync(dir, path.join(out, 'public'), { recursive: true });
  cpSync(path.join(here, '..', 'share-core.mjs'), path.join(out, 'share-core.mjs'));
  writeFileSync(path.join(out, 'brood-sdk.js'), readFileSync(path.join(cfg.root, 'sdk', 'brood-sdk.js')));
  writeFileSync(path.join(out, 'server.mjs'), SERVER);
  writeFileSync(path.join(out, 'package.json'), JSON.stringify({ name: serviceName(app), private: true, type: 'module', engines: { node: '>=20' }, scripts: { start: 'node server.mjs' } }, null, 2));
  return { dir: out, manifest: d.manifest, version: d.version };
}

function gcloud(cfg, args, { timeoutMs = 15 * 60000 } = {}) {
  return new Promise((resolve) => {
    let out = '', err = '';
    // Windows の gcloud は .cmd なので shell を通す（引数は全部こちらで作った物だけ）
    const p = spawn(cfg.gcloud, args, { shell: process.platform === 'win32', windowsHide: true, env: process.env });
    const t = setTimeout(() => p.kill(), timeoutMs);
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('error', e => { clearTimeout(t); resolve({ code: -1, out, err: e.message }); });
    p.on('close', code => { clearTimeout(t); resolve({ code, out, err }); });
  });
}

export function createGcp(cfg) {
  const base = (a = {}) => {
    const project = cfg.gcpProject, region = a.region || cfg.gcpRegion;   // project は PC の設定に固定（引数では選ばせない）
    need(!a.region || /^[a-z]+-[a-z]+\d$/.test(a.region), 'region の形が違います（例: asia-northeast1）');
    need(!a.project || a.project === cfg.gcpProject, 'project は PC の設定（BROOD_GCP_PROJECT）に固定です', 403);
    need(!a.region || /^[a-z]+-[a-z]+\d$/.test(a.region), 'region の形が違います');
    return { project, region };
  };
  const done = (r, what) => {
    if (r.code !== 0) throw new UserError(`gcloud が失敗しました（${what}）: ${(r.err || r.out).trim().split(/\r?\n/).slice(-4).join(' / ')}`, 502);
    try { return JSON.parse(r.out); } catch { return { output: r.out.trim() }; }
  };
  return {
    ops: {
      deploy: async (app, a = {}) => {
        const { project, region } = base(a);
        const src = prepareSource(cfg, app);
        const args = ['run', 'deploy', serviceName(app), '--source', src.dir, '--region', region, '--quiet', '--format=json', '--memory=256Mi', '--max-instances=1',
          ...(project ? ['--project', project] : []), a.public ? '--allow-unauthenticated' : '--no-allow-unauthenticated'];
        if (a.dry_run || !project) return { dry_run: true, reason: project ? undefined : 'BROOD_GCP_PROJECT が無いので送っていません', command: `gcloud ${args.join(' ')}`, source: src.dir, version: src.version };
        const d = done(await gcloud(cfg, args), 'deploy');
        return { service: serviceName(app), url: d?.status?.url || d?.status?.address?.url, version: src.version, public: !!a.public };
      },
      status: async (app, a = {}) => {
        const { project, region } = base(a);
        need(project, 'BROOD_GCP_PROJECT がありません', 503);
        const d = done(await gcloud(cfg, ['run', 'services', 'describe', serviceName(app), '--region', region, '--project', project, '--format=json'], { timeoutMs: 60000 }), 'describe');
        return { service: serviceName(app), url: d?.status?.url, ready: (d?.status?.conditions || []).find(c => c.type === 'Ready')?.status === 'True' };
      },
      delete: async (app, a = {}) => {
        const { project, region } = base(a);
        need(project, 'BROOD_GCP_PROJECT がありません', 503);
        done(await gcloud(cfg, ['run', 'services', 'delete', serviceName(app), '--region', region, '--project', project, '--quiet'], { timeoutMs: 5 * 60000 }), 'delete');
        return { deleted: serviceName(app) };
      },
    },
  };
}
