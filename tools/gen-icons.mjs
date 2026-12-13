// src/ui/icon-map.js の対応表で使う Lucide の記号だけを src/ui/icons-data.js に書き出す。
// node tools/gen-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { ICON_MAP, ICON_PREFIX, BASE_ICONS } from '../src/ui/icon-map.js';
const nodes = JSON.parse(readFileSync(new URL('../node_modules/lucide-static/icon-nodes.json', import.meta.url), 'utf8'));
const want = new Set([...Object.values(ICON_MAP), ...Object.values(ICON_PREFIX), ...BASE_ICONS]);
const out = {}, missing = [];
for (const n of [...want].sort()) { if (nodes[n]) out[n] = nodes[n].map(([tag, attrs]) => [tag, Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== 'key'))]); else missing.push(n); }
writeFileSync(new URL('../src/ui/icons-data.js', import.meta.url),
  '// 自動生成（tools/gen-icons.mjs）。Lucide Icons（ISC/MIT）https://lucide.dev の記号の一部。手で直さない。\nexport const ICONS = ' + JSON.stringify(out) + ';\n');
console.log(`${Object.keys(out).length} 個を書き出し`, missing.length ? `無い: ${missing.join(', ')}` : '');
