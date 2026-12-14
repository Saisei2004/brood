// 総集編（out/video/highlights.mp4）: 作るところと 10 本の見どころ・土台を 15〜25 秒ずつつなぐ。間に 1 秒の白地にアプリ名の札。
// 先に tools/record-video.mjs で各動画を作っておく。札は Playwright で描く（和文の書体のため）。無音・H.264・30fps。
// 使い方: node tools/make-reel.mjs
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vdir = join(root, 'out', 'video');
const tmp = join(vdir, '.tmp-reel');
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

// 見どころ: 動画の何秒目から何秒。札の番号と名前
const PICKS = [
  { file: 'showcase_make', num: '', name: '作る', from: 0.3, len: 25 },
  { file: 'location_game', num: '01', name: 'ノラリさんぽ', from: 5, len: 22 },
  { file: 'maps', num: '02', name: '道帳', from: 0.3, len: 22 },
  { file: 'activity', num: '03', name: '運動記録', from: 10, len: 22 },
  { file: 'pose_fitness', num: '04', name: '姿勢トレ', from: 1.5, len: 22 },
  { file: 'photo_editor', num: '05', name: '写真なおし', from: 2, len: 22 },
  { file: 'journal', num: '06', name: 'ひび帳', from: 1, len: 21 },
  { file: 'visual_lens', num: '07', name: 'なにこれ', from: 0.3, len: 22 },
  { file: 'sound_id', num: '08', name: 'おとしるべ', from: 0.3, len: 22 },
  { file: 'meal_log', num: '09', name: '食事記録', from: 0.3, len: 22 },
  { file: 'home_control', num: '10', name: '家電操作', from: 1, len: 22 },
  { file: 'showcase_host', num: '', name: '土台', from: 0.3, len: 25 },
];

const ENC = ['-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p', '-r', '30'];
const ff = (args) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' }); if (r.status !== 0) throw new Error('ffmpeg: ' + args.join(' ')); };

// 札（1080×1920 の白地にアプリ名）
const browser = await chromium.launch({ args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
const list = [];
for (const [i, p0] of PICKS.entries()) {
  const p = p0;
  const src = join(vdir, `${p.file}.mp4`);
  if (!existsSync(src)) { console.error(`動画がありません: ${p.file}`); continue; }
  await page.setContent(`<html><body style="margin:0;width:1080px;height:1920px;background:#fff;display:flex;flex-direction:column;justify-content:center;align-items:center;font-family:'Yu Gothic UI','Hiragino Sans','Meiryo',sans-serif;color:#1d1d1f">
    ${p.num ? `<div style="font-size:40px;font-weight:600;color:#6e6e73;letter-spacing:0.04em;font-variant-numeric:tabular-nums">${p.num}</div>` : ''}
    <div style="font-size:96px;font-weight:700;margin-top:12px">${p.name}</div></body></html>`);
  const png = join(tmp, `card${i}.png`);
  await page.screenshot({ path: png });
  const card = join(tmp, `${String(i).padStart(2, '0')}a.mp4`);
  ff(['-loop', '1', '-t', '1', '-i', png, '-vf', 'format=yuv420p', ...ENC, card]);
  const clip = join(tmp, `${String(i).padStart(2, '0')}b.mp4`);
  // 切り出し。頭と終わりを 0.25 秒ずつ白から／白へ溶かす（札とのつなぎ）
  ff(['-ss', String(p.from), '-i', src, '-t', String(p.len), '-vf', `fps=30,fade=t=in:st=0:d=0.25:color=white,fade=t=out:st=${p.len - 0.25}:d=0.25:color=white`, ...ENC, clip]);
  list.push(card, clip);
}
await browser.close();
writeFileSync(join(tmp, 'list.txt'), list.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'));
const out = join(vdir, 'highlights.mp4');
ff(['-f', 'concat', '-safe', '0', '-i', join(tmp, 'list.txt'), ...ENC, '-movflags', '+faststart', out]);
const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { encoding: 'utf8' });
const seconds = +Number(probe.stdout.trim()).toFixed(1);
writeFileSync(join(vdir, 'highlights.json'), JSON.stringify({ seconds, picks: PICKS }, null, 1));
rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify({ file: out, seconds }));
