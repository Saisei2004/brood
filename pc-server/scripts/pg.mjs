// 手元に Postgres を立てる（Docker）。接続先は pc-server/pg.local に書く（.gitignore 済み。鍵と同じ扱い）。
//   npm run pg          … 立てる（あれば起こす）
//   npm run pg -- stop  … 止める
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = 'brood-pg', PORT = Number(process.env.BROOD_PG_PORT || 54329), IMAGE = 'postgres:17-alpine';
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'pg.local');
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

if (process.argv[2] === 'stop') { try { docker('stop', NAME); console.log('止めました'); } catch { console.log('動いていません'); } process.exit(0); }

let url = existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
const state = (() => { try { return docker('inspect', '-f', '{{.State.Running}}', NAME); } catch { return 'none'; } })();
if (state === 'none') {
  const pass = randomBytes(18).toString('base64url');
  // 127.0.0.1 にだけ出す（LAN には出さない）。データは名前つきの volume に残る
  docker('run', '-d', '--name', NAME, '-e', 'POSTGRES_USER=brood', '-e', `POSTGRES_PASSWORD=${pass}`, '-e', 'POSTGRES_DB=brood',
    '-p', `127.0.0.1:${PORT}:5432`, '-v', 'brood-pg-data:/var/lib/postgresql/data', '--restart', 'unless-stopped', IMAGE);
  url = `postgres://brood:${pass}@127.0.0.1:${PORT}/brood`;
  writeFileSync(file, url + '\n', { mode: 0o600 });
} else if (state === 'false') docker('start', NAME);
for (let i = 0; i < 60; i++) {
  try { docker('exec', NAME, 'pg_isready', '-U', 'brood'); console.log(`Postgres が動いています（127.0.0.1:${PORT}）。接続先は ${file}`); process.exit(0); } catch {}
  await new Promise(r => setTimeout(r, 1000));
}
console.error('Postgres が起きません: docker logs brood-pg を見てください');
process.exit(1);
