// 全台本をライトとダークで撮る（並べて動かす）。エラーの数をまとめる。
// 使い方: node tools/shoot-all.mjs [--out shots/core] [--par 4] [--only a,b] [--themes light,dark]
import { spawn } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const out = opt('out', 'shots/core');
const par = Number(opt('par', 4));
const only = opt('only', '') ? opt('only', '').split(',') : null;
const themes = opt('themes', 'light,dark').split(',');
const names = readdirSync(join(root, 'scenarios')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((n) => !only || only.includes(n));
const jobs = names.flatMap((n) => themes.map((t) => [n, t]));
const results = [];
async function run([n, t]) {
  return new Promise((res) => {
    const p = spawn(process.execPath, [join(root, 'tools', 'shoot.mjs'), n, '--theme', t, '--out', out], { cwd: root, windowsHide: true });
    let s = '';
    p.stdout.on('data', (d) => { s += d; });
    p.stderr.on('data', (d) => { s += d; });
    p.on('close', (code) => {
      let r; try { r = JSON.parse(s.slice(s.indexOf('{'))); } catch { r = { scenario: n, theme: t, errors: ['出力を読めない: ' + s.slice(0, 300)] }; }
      r.code = code; results.push(r);
      console.log(`${code ? 'NG' : 'ok'} ${n} ${t} 写真${r.shots ?? 0} ${r.seconds ?? '?'}秒 ${[...(r.errors || []), ...(r.warnings || [])].join(' / ').slice(0, 200)}`);
      res();
    });
  });
}
const queue = [...jobs];
await Promise.all(Array.from({ length: par }, async () => { while (queue.length) await run(queue.shift()); }));
const bad = results.filter((r) => r.code || (r.warnings || []).length);
writeFileSync(join(root, out, '_summary.json'), JSON.stringify({ total: results.length, bad: bad.length, shots: results.reduce((a, r) => a + (r.shots || 0), 0), results }, null, 1));
console.log(`合計 ${results.length} 本、問題 ${bad.length} 本、写真 ${results.reduce((a, r) => a + (r.shots || 0), 0)} 枚`);
process.exit(bad.length ? 1 : 0);
