// 設定: 場所・鍵・待ち受けるアドレス。環境変数で上書きできる（試験は一時フォルダを使う）。
import { existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig(env = process.env) {
  const root = path.resolve(env.BROOD_ROOT || path.join(PC_DIR, '..'));
  return {
    root,                                            // app-factory
    pcDir: PC_DIR,
    store: path.resolve(env.BROOD_STORE || path.join(root, 'store')),
    specDir: path.join(root, 'spec'),
    checkPy: path.join(root, 'spec', 'tools', 'check.py'),
    blocksYaml: path.join(root, 'spec', 'blocks.yaml'),
    runTest: path.join(root, 'simulator', 'tools', 'run-test.mjs'),
    python: env.BROOD_PYTHON || 'python',
    port: Number(env.BROOD_PC_PORT || 8790),
    hosts: env.BROOD_PC_HOSTS ? env.BROOD_PC_HOSTS.split(',').map(s => s.trim()).filter(Boolean) : null,
    secretFile: env.BROOD_SECRET_FILE || path.join(PC_DIR, 'secret.local'),
    keyFromEnv: env.BROOD_PC_KEY || '',
    logDir: env.BROOD_LOG_DIR || path.join(PC_DIR, 'logs'),
    sharePort: Number(env.BROOD_SHARE_PORT || 8791),  // 同じネットワークへの共有の口
    pgUrl: env.BROOD_CHECK === '1' ? '' : (env.BROOD_PG_URL || readLocal(path.join(PC_DIR, 'pg.local'))),   // 検査中は本物の Postgres を使わない   // npm run pg が書く
    slackBotToken: env.SLACK_BOT_TOKEN || '',
    slackAppToken: env.SLACK_APP_TOKEN || '',
    slackApi: env.BROOD_SLACK_API || 'https://slack.com/api',
    notionToken: env.NOTION_TOKEN || '',
    githubToken: env.BROOD_GITHUB_TOKEN || '',
    discordWebhooks: (() => { try { return JSON.parse(env.DISCORD_WEBHOOKS || '{}'); } catch { return {}; } })(),
    haUrl: env.HA_URL || '',
    haToken: env.HA_TOKEN || '',
    gcloud: env.BROOD_GCLOUD || 'gcloud',
    gcpProject: env.BROOD_CHECK === '1' ? '' : (env.BROOD_GCP_PROJECT || ''),
    check: env.BROOD_CHECK === '1',
    gcpRegion: env.BROOD_GCP_REGION || 'asia-northeast1',
    chunkMax: 16 * 1024 * 1024,                      // 1 回の PUT の上限
    jsonMax: 8 * 1024 * 1024,                        // JSON 本文の上限
  };
}

function readLocal(p) { try { return readFileSync(p, 'utf8').trim(); } catch { return ''; } }

// 共有の鍵: 環境変数 BROOD_PC_KEY → secret.local → 無ければ作って secret.local に書く。
export function loadKey(cfg, { create = true } = {}) {
  if (cfg.keyFromEnv) return cfg.keyFromEnv;
  if (existsSync(cfg.secretFile)) {
    const k = readFileSync(cfg.secretFile, 'utf8').trim();
    if (k) return k;
  }
  if (!create) return '';
  const k = randomBytes(32).toString('base64url');
  writeFileSync(cfg.secretFile, k + '\n', { encoding: 'utf8', mode: 0o600 });
  return k;
}

// Tailscale のアドレス: 100.64.0.0/10 と fd7a:115c:a1e0::/48
export function isTailscale(addr) {
  if (/^fd7a:115c:a1e0:/i.test(addr)) return true;
  const m = /^100\.(\d+)\./.exec(addr);
  return !!m && Number(m[1]) >= 64 && Number(m[1]) <= 127;
}

export function listenHosts(cfg) {
  if (cfg.hosts) return cfg.hosts;
  const hosts = ['127.0.0.1'];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list || []) if (isTailscale(a.address)) hosts.push(a.address);
  }
  return [...new Set(hosts)];
}

export function makeLogger(cfg, name, { stderrOnly = false } = {}) {
  try { mkdirSync(cfg.logDir, { recursive: true }); } catch {}
  return (...args) => {
    const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);   // 手元の時刻で書く
    const line = `${d.toISOString().slice(0, 23)} ${args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ')}`;
    try { appendFileSync(path.join(cfg.logDir, `${name}-${line.slice(0, 10)}.log`), line + '\n'); } catch {}
    if (stderrOnly) process.stderr.write(line + '\n'); else console.log(line);
  };
}
