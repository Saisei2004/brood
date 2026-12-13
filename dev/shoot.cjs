// scene-preview を開いてスクリーンショットを撮る（開発用）
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const port = process.argv[2] || 5182;
  const dpr = Number(process.argv[3] || 2);
  const out = path.join(__dirname, '..', 'shots', 'core');
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 760, height: 900 }, deviceScaleFactor: dpr });
  const errors = [];
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await p.goto(`http://127.0.0.1:${port}/dev/scene-preview.html?dpr=${dpr}`);
  await p.waitForFunction(() => window.__scene);
  const labels = await p.evaluate(() => window.__scene.labels);
  const r5 = labels.reps[4], r9 = labels.reps[8], r2 = labels.reps[1];
  const shots = [
    ['scene-out-of-frame', { mode: 'pose', t: 1.0 }],
    ['scene-standing', { mode: 'pose', t: 6.0 }],
    ['scene-descending', { mode: 'pose', t: (r2.t_start + r2.t_bottom) / 2 }],
    ['scene-bottom', { mode: 'pose', t: r2.t_bottom }],
    ['scene-shallow', { mode: 'pose', t: r5.t_bottom }],
    ['scene-knee-forward', { mode: 'pose', t: r9.t_bottom }],
    ['scene-mirror-dim', { mode: 'pose', t: r2.t_bottom, mirror: true, dim: 0.5 }],
    ['scene-room', { mode: 'room', mirror: false, dim: 0 }],
    ['scene-food', { mode: 'food', t: 1 }],
  ];
  const skel = process.argv[4] !== 'noskel';
  for (const [name, o] of shots) {
    await p.evaluate((o) => window.__scene.set(Object.assign({ mirror: false, dim: 0, skel: true }, o)), { ...o, skel });
    await p.locator('#stage').screenshot({ path: path.join(out, name + '.png') });
  }
  await p.evaluate(() => window.__scene.set({ mode: 'pose', mirror: false, dim: 0 }));
  const bench = await p.evaluate(() => window.__scene.bench(90, 8));
  const benchFood = await p.evaluate(() => { window.__scene.set({ mode: 'food' }); return window.__scene.bench(30, 1); });
  console.log(JSON.stringify({ dpr, bench, benchFood, errors }, null, 1));
  await b.close();
})();
