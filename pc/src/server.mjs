// 常駐の入口: node src/server.mjs（start.cmd から起動）
import { listen } from './http.mjs';
import { listenHosts, loadConfig, loadKey, makeLogger } from './config.mjs';
import { ensureDir } from './util.mjs';
import path from 'node:path';

const cfg = loadConfig();
const log = makeLogger(cfg, 'server');
for (const d of ['recordings', 'sync', 'models', 'apps', 'inbox']) ensureDir(path.join(cfg.store, d));
const key = loadKey(cfg);
const hosts = listenHosts(cfg);
log(`保存先 ${cfg.store}`);
log(`鍵: ${cfg.keyFromEnv ? '環境変数 DODAI_PC_KEY' : cfg.secretFile}`);
if (hosts.length === 1) log('Tailscale のアドレスが見つかりません。127.0.0.1 だけで待ちます（Tailscale を起動したら再起動）');

try {
  const srv = await listen(cfg, key, hosts, log);
  const stop = async () => { log('終了します'); await srv.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (e) {
  log('ERROR 起動できません:', e.code === 'EADDRINUSE' ? `ポート ${cfg.port} が使用中です（既に起動していませんか。別のポートは DODAI_PC_PORT）` : e.message);
  process.exit(1);
}
