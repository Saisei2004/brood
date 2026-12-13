// src/ui/icon-map.js の対応表で使う Lucide の記号だけを src/ui/icons-data.js に書き出す。
// node tools/gen-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { ICON_MAP, ICON_PREFIX, BASE_ICONS, EXTRA_ICONS } from '../src/ui/icon-map.js';
const nodes = JSON.parse(readFileSync(new URL('../node_modules/lucide-static/icon-nodes.json', import.meta.url), 'utf8'));
const want = new Set([...Object.values(ICON_MAP), ...Object.values(ICON_PREFIX), ...BASE_ICONS, ...EXTRA_ICONS]);
const out = {}, missing = [];
// icon-nodes.json に無い名前（新しい版で増えた物）は icons/<名前>.svg から読む
const fromSvg = (v) => { try { const t = readFileSync(new URL(`../node_modules/lucide-static/icons/${v}.svg`, import.meta.url), 'utf8').split('>').slice(1).join('>'); const o = []; for (const m of t.matchAll(/<(path|rect|circle|line|polyline|polygon|ellipse)\s([^>]*?)\/>/g)) { const a = {}; for (const q of m[2].matchAll(/([a-z-]+)="([^"]*)"/g)) a[q[1]] = q[2]; o.push([m[1], a]); } return o.length ? o : null; } catch { return null; } };
for (const n of want) if (!nodes[n]) { const f = fromSvg(n); if (f) nodes[n] = f; }
for (const n of [...want].sort()) { if (nodes[n]) out[n] = nodes[n].map(([tag, attrs]) => [tag, Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== 'key'))]); else missing.push(n); }
writeFileSync(new URL('../src/ui/icons-data.js', import.meta.url),
  '// 自動生成（tools/gen-icons.mjs）。Lucide Icons（ISC/MIT）https://lucide.dev の記号の一部。手で直さない。\nexport const ICONS = ' + JSON.stringify(out) + ';\n');
console.log(`${Object.keys(out).length} 個を書き出し`, missing.length ? `無い: ${missing.join(', ')}` : '');
