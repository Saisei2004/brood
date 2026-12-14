// 常駐の入口: node src/server.mjs（start.cmd から起動）
import { listen } from './http.mjs';
import { startShareServer } from './share.mjs';
import { startSlackSocket } from './slack-socket.mjs';
import { listenHosts, loadConfig, loadKey, makeLogger } from './config.mjs';
import { ensureDir } from './util.mjs';
import path from 'node:path';

const cfg = loadConfig();
const log = makeLogger(cfg, 'server');
for (const d of ['recordings', 'sync', 'models', 'apps', 'inbox', 'bundles', 'modules', 'requests']) ensureDir(path.join(cfg.store, d));
const key = loadKey(cfg);
const hosts = listenHosts(cfg);
log(`保存先 ${cfg.store}`);
log(`鍵: ${cfg.keyFromEnv ? '環境変数 BROOD_PC_KEY' : cfg.secretFile}`);
if (hosts.length === 1) log('Tailscale のアドレスが見つかりません。127.0.0.1 だけで待ちます（Tailscale を起動したら再起動）');

try {
  const srv = await listen(cfg, key, hosts, log);
  // 共有の口（127.0.0.1 は常に。LAN は共有がある間だけ）と、Slack からの受け取り（鍵がある時だけ）
  const share = await startShareServer(cfg, log);
  const slack = startSlackSocket(cfg, log);
  if (!slack) log('Slack: 鍵（SLACK_APP_TOKEN・SLACK_BOT_TOKEN）が無いので受け取りはしません');
  const stop = async () => { log('終了します'); slack?.close(); await share.close(); await srv.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (e) {
  log('ERROR 起動できません:', e.code === 'EADDRINUSE' ? `ポート ${cfg.port} が使用中です（既に起動していませんか。別のポートは BROOD_PC_PORT）` : e.message);
  process.exit(1);
}
