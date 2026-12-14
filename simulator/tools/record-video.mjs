// 台本を実時間で再生した様子を録る（Playwright の recordVideo → ffmpeg で H.264 の mp4、無音）。
// 映すのは電話の枠と字幕だけ（解説パネルは出さない）。縦長 1080×1920。
// 使い方: node tools/record-video.mjs <台本名> [--theme light] [--out out/video] [--name ファイル名] [--max 90] [--url 追加のクエリ]
//   {shot} の合図では止まらない（台本から shot を抜いて再生する）。頭に 0.8 秒、終わりに 1.5 秒の間を足す。
//   1 本が --max 秒（既定 90）を超えたら、{speed: 2}（模擬の時計を 2 倍）で録り直す。それでも超える時は、
//   早送り（advanceSim）の区間だけを書き出しの時に速めて縮める（早送りは計算の重さで実時間が決まり、{speed} では縮まないため）。
//   出力: <out>/<name>.mp4 と <out>/<name>.json（各動作の始まりの時刻＝動画の秒。総集編の切り出しに使う）
import { chromium } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const scenario = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
if (!scenario) { console.error('台本名を指定してください（例 node tools/record-video.mjs pose_fitness）'); process.exit(2); }
const theme = opt('theme', 'light');
const out = join(root, opt('out', 'out/video'));
const name = opt('name', scenario);
const maxSec = Number(opt('max', 90));
const extra = opt('url', '');
mkdirSync(out, { recursive: true });

// recordVideo は CSS の画素で撮る（deviceScaleFactor は効かない）ので、窓を 1080×1920 にして電話を CSS で拡大する
const W = 1080, H = 1920;
const LEAD_MS = 800, TAIL_MS = 1500;

// 空いている番号を OS に選ばせる（決め打ちの範囲だと、ほかの物が使っていて 503 になることがある）
const port = await new Promise((r) => { const sv = createServer(); sv.listen(0, '127.0.0.1', () => { const p = sv.address().port; sv.close(() => r(p)); }); });
const server = spawn(process.execPath, [join(root, 'serve.mjs'), String(port)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));
const browser = await chromium.launch({ args: ['--mute-audio'] });

const raw = JSON.parse(readFileSync(join(root, 'scenarios', `${scenario}.json`), 'utf8'));

/** 台本を録画用に直す: shot を抜く・頭と終わりに間・速さ */
function prepare(script, speed) {
  const steps = (script.steps || script).map((s) => { const c = { ...s }; delete c.shot; return c; }).filter((s) => Object.keys(s).length);
  const head = [{ wait: LEAD_MS }];
  if (speed > 1) head.unshift({ speed });
  return { ...(Array.isArray(script) ? {} : script), steps: [...head, ...steps, { wait: TAIL_MS }] };
}

async function record(speed) {
  const tmp = join(out, `.tmp-${name}-${speed}`);   // 録り直しでも前の録画を消さないよう、速さごとに分ける
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: tmp, size: { width: W, height: H } } });
  const page = await ctx.newPage();
  const tVideo0 = Date.now();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  await page.addInitScript(() => { window.__playwright = true; });
  const script = prepare(raw, speed);
  await page.route(`**/scenarios/${scenario}.json`, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(script) }));
  // 舞台の飾りを消し、電話を上に、字幕をその下に置く
  await page.route('**/src/styles/shell.css', async (r) => {
    const res = await r.fetch();
    const css = (await res.text()) + `
body.stage { background: #F5F5F7 !important; }
.stage-center { place-items: start center !important; }
.phone-scaler { transform: scale(1.81) !important; transform-origin: top center !important; margin-top: 44px; }
.caption-strip { bottom: 68px !important; left: 0 !important; right: 0 !important; margin: 0 auto !important; width: fit-content !important; transform: none !important; max-width: 940px !important; font-size: 38px !important; line-height: 54px !important; padding: 22px 40px !important; border-radius: 28px !important; gap: 20px !important; }
.caption-strip .who { font-size: 28px !important; padding-top: 6px !important; }
`;
    await r.fulfill({ response: res, body: css, headers: { ...res.headers(), 'content-type': 'text/css' } });
  });
  const q = `scenario=${scenario}&theme=${theme}&panel=0${extra ? '&' + extra : ''}`;
  await page.goto(`http://127.0.0.1:${port}/?${q}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const tStart = Date.now();
  const marks = [];
  let last = -1;
  try {
    for (;;) {
      const st = await page.evaluate(() => ({ step: window.__director?.step ?? -1, done: window.__scenarioDone, err: window.__scenarioError }));
      if (st.step !== last) { marks.push({ step: st.step, t: (Date.now() - tVideo0) / 1000 }); last = st.step; }
      if (st.err) throw new Error(st.err);
      if (st.done) break;
      if (Date.now() - tStart > 1200000) throw new Error('時間切れ');
      await page.waitForTimeout(40);
    }
  } catch (e) { errors.push('台本: ' + e.message); }
  const tEnd = Date.now();
  const video = page.video();
  await ctx.close();
  const webm = await video.path();
  return { webm, tmp, errors, script, marks, start: (tStart - tVideo0) / 1000, end: (tEnd - tVideo0) / 1000 };
}

let r = await record(1), speed = 1;
// 早送りを除いた長さ。早送りだけで長いなら、録り直しても縮まないので書き出しの時に縮める
const ffSec = (rec) => rec.marks.reduce((n, m, i) => n + (/^advanceSim/.test(summarize(rec.script.steps[m.step])) ? (rec.marks[i + 1]?.t ?? rec.end) - m.t : 0), 0);
if (r.end - r.start > maxSec && r.end - r.start - ffSec(r) > maxSec - 10) {
  console.error(`${name}: ${(r.end - r.start).toFixed(1)} 秒で長いので {speed: 2} で録り直します`);
  const r2 = await record(2);
  if (!r2.errors.length && r2.end - r2.start < r.end - r.start) { rmSync(r.tmp, { recursive: true, force: true }); r = r2; speed = 2; }
  else rmSync(r2.tmp, { recursive: true, force: true });
}

// 頭の読み込みを切る。動画の秒 = 録画の秒 - ss
const ss = Math.max(0, r.start - 0.05);
const len = r.end - r.start + 0.1;
const steps = r.script.steps;
const marks0 = r.marks.filter((m) => m.step >= 0).map((m) => ({ step: m.step, t: m.t - ss, do: summarize(steps[m.step]) }));
// 区間 [a, b) と速さ。まだ長ければ早送りの区間だけを速める
let segs = [{ a: 0, b: len, rate: 1 }];
if (len > maxSec) {
  const ff = marks0.map((m, i) => ({ a: m.t, b: marks0[i + 1]?.t ?? len, isFF: /^advanceSim/.test(m.do) })).filter((x) => x.isFF && x.b - x.a > 1);
  const A = ff.reduce((n, x) => n + x.b - x.a, 0), N = len - A;
  if (A > 0 && N < maxSec - 2) {
    const rate = Math.ceil((A / (maxSec - 2 - N)) * 10) / 10;
    segs = []; let t = 0;
    for (const x of ff) { if (x.a > t) segs.push({ a: t, b: x.a, rate: 1 }); segs.push({ a: x.a, b: x.b, rate }); t = x.b; }
    if (t < len) segs.push({ a: t, b: len, rate: 1 });
    console.error(`${name}: 早送りの区間（計 ${A.toFixed(1)} 秒）を ${rate} 倍にして縮めます`);
  }
}
const mapT = (t) => { let o = 0; for (const g of segs) { if (t >= g.b) o += (g.b - g.a) / g.rate; else { o += Math.max(0, t - g.a) / g.rate; break; } } return +o.toFixed(2); };

// 30fps・H.264・無音で書き出す
const mp4 = join(out, `${name}.mp4`);
const parts = segs.map((g, i) => `[0:v]trim=start=${(ss + g.a).toFixed(3)}:end=${(ss + g.b).toFixed(3)},setpts=(PTS-STARTPTS)/${g.rate}[v${i}]`);
const graph = `${parts.join(';')};${segs.map((_, i) => `[v${i}]`).join('')}concat=n=${segs.length}:v=1:a=0,fps=30,scale=1080:1920:flags=lanczos,format=yuv420p[out]`;
const ff = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', r.webm, '-filter_complex', graph, '-map', '[out]', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-movflags', '+faststart', mp4], { stdio: 'inherit' });
rmSync(r.tmp, { recursive: true, force: true });
if (ff.status !== 0) { console.error('ffmpeg に失敗'); process.exit(1); }
const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4], { encoding: 'utf8' });
const seconds = +Number(probe.stdout.trim()).toFixed(1);
const marks = marks0.map((m) => ({ ...m, t: mapT(m.t) }));
const fast = segs.filter((g) => g.rate > 1).map((g) => ({ from: mapT(g.a), to: mapT(g.b), rate: g.rate }));
writeFileSync(join(out, `${name}.json`), JSON.stringify({ scenario, theme, speed, seconds, played: +(r.end - r.start).toFixed(1), fast, errors: r.errors, marks }, null, 1));
console.log(JSON.stringify({ scenario, name, speed, seconds, fast: fast.length ? fast : undefined, errors: r.errors.length ? r.errors : undefined, file: mp4 }));
await browser.close();
server.kill();
process.exit(r.errors.length ? 1 : 0);

function summarize(s = {}) {
  const k = Object.keys(s).filter((x) => !['note', 'timeout', 'ms', 'dx', 'dy'].includes(x));
  return k.map((x) => `${x}:${typeof s[x] === 'string' ? s[x] : JSON.stringify(s[x])}`).join(' ');
}
