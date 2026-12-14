// 共有用の絵（docs/brand/social.png）と、アイコンの PNG を書き出す: node simulator/gen/brand-render.mjs
// アイコンの PNG（iOS 1024・ホームに追加 180）と、GitHub の共有用の絵（1280×640）を書き出す
import { chromium } from 'playwright';
import fs from 'node:fs';
const B = 'D:/claude-chat/app-factory/docs/brand/';
const b = await chromium.launch({ args: ['--mute-audio'] });
const shot = async (html, w, h, out) => { const p = await b.newPage({ viewport: { width: w, height: h } }); const f = B + '_tmp.html'; fs.writeFileSync(f, html); await p.goto('file:///' + f); await p.waitForTimeout(300); await p.screenshot({ path: out }); await p.close(); fs.unlinkSync(f); };
await shot(`<body style="margin:0"><img src="icon.svg" width="1024" height="1024">`, 1024, 1024, B + 'icon-1024.png');
await shot(`<body style="margin:0"><img src="icon.svg" width="180" height="180">`, 180, 180, 'D:/claude-chat/app-factory/simulator/assets/apple-touch-icon.png');
await shot(`<body style="margin:0;width:1280px;height:640px;background:#FCF8EF;display:flex;flex-direction:column;justify-content:center;padding-left:120px;box-sizing:border-box;font-family:'Yu Gothic UI','Hiragino Sans',sans-serif;color:#2B2013;position:relative;overflow:hidden">
<img src="logo-light.svg" style="height:150px;width:auto;align-self:flex-start">
<p style="font-size:44px;margin:44px 0 0;font-weight:700;letter-spacing:.04em">それ、アプリにしといて。</p>
<p style="font-size:26px;margin:16px 0 0;color:#6E5B40">話すと、自分用のアプリがホームに並びます。</p>
<svg style="position:absolute;right:-60px;top:40px;opacity:.13" width="520" height="560" viewBox="0 0 520 560"><g fill="none" stroke="#C47A0C" stroke-width="6">${(() => { let s = ''; const R = 70, W = Math.sqrt(3) * R; for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) { const cx = c * W + (r % 2) * W / 2 + 40, cy = r * R * 1.5 + 60; s += '<path d="' + [-90, -30, 30, 90, 150, 210].map((a, i) => (i ? 'L' : 'M') + (cx + R * Math.cos(a * Math.PI / 180)).toFixed(1) + ' ' + (cy + R * Math.sin(a * Math.PI / 180)).toFixed(1)).join(' ') + 'Z"/>'; } return s; })()}</g></svg>`, 1280, 640, B + 'social.png');
await b.close();
