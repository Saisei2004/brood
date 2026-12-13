// spec/apps/*.yaml と spec/examples/04-pose-fitness.yaml の tests を全部 run-test.mjs で回す。
//   node tools/test-all.mjs [--par 4] [--app <id>]
import { readFileSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as yaml from 'js-yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const spec = resolve(root, '..', 'spec');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const files = [...readdirSync(join(spec, 'apps')).filter((f) => f.endsWith('.yaml')).map((f) => join(spec, 'apps', f)), join(spec, 'examples', '04-pose-fitness.yaml')];
const jobs = [];
for (const f of files) {
  const d = yaml.load(readFileSync(f, 'utf8'));
  const app = d.meta?.id;
  if (opt('app') && app !== opt('app')) continue;
  for (const t of d.tests || []) jobs.push([app, t.id]);
}
const res = [];
const run = ([app, test]) => new Promise((ok) => {
  const p = spawn(process.execPath, [join(root, 'tools', 'run-test.mjs'), '--app', app, '--test', test, '--quiet'], { cwd: root, windowsHide: true });
  let s = ''; p.stdout.on('data', (d) => { s += d; }); p.stderr.on('data', (d) => { s += d; });
  p.on('close', (code) => {
    const last = s.trim().split('\n').pop();
    let r; try { r = JSON.parse(last); } catch { r = { error: s.slice(-300) }; }
    res.push({ app, test, code, pass: code === 0 });
    console.log(`${code === 0 ? 'ok' : 'NG'} ${app} ${test}${code === 0 ? '' : ' ' + JSON.stringify(r).slice(0, 400)}`);
    ok();
  });
});
const q = [...jobs];
await Promise.all(Array.from({ length: Number(opt('par', 4)) }, async () => { while (q.length) await run(q.shift()); }));
const bad = res.filter((r) => !r.pass);
console.log(`試験 ${res.length} 件、合格 ${res.length - bad.length}、不合格 ${bad.length}`);
process.exitCode = bad.length ? 1 : 0;
