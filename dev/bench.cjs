// 描画時間の計測（開発用）
const { chromium } = require('playwright');
(async () => {
  const port = process.argv[2] || 5182, dpr = Number(process.argv[3] || 2);
  const b = await chromium.launch({ args: process.argv[4] === 'gpu' ? ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] : [] });
  const p = await b.newPage({ viewport: { width: 760, height: 900 }, deviceScaleFactor: dpr });
  await p.goto(`http://127.0.0.1:${port}/dev/scene-preview.html?dpr=${dpr}`);
  await p.waitForFunction(() => window.__scene);
  const r = await p.evaluate(() => {
    window.__flush = true;
    const out = {};
    window.__scene.set({ mode: 'room' }); out.room = window.__scene.bench(30, 8);
    window.__scene.set({ mode: 'pose' }); out.pose = window.__scene.bench(60, 8);
    return out;
  });
  const gpu = await p.evaluate(() => { const c = document.createElement('canvas').getContext('webgl'); const d = c && c.getExtension('WEBGL_debug_renderer_info'); return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'none'; });
  console.log(dpr, gpu, JSON.stringify(r));
  await b.close();
})();
