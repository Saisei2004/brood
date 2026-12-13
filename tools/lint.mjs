#!/usr/bin/env node
// 文言と作法の検査（src/core/lint.js）を、ランチャーに並ぶ全アプリにかける。
//   node tools/lint.mjs            全アプリ
//   node tools/lint.mjs --app maps 1 本だけ
// 落とすのは error（アプリ名の字数）。warn は直す候補として出す（終了コードは変えない）。
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setSchema, parseDefinition } from '../src/core/loader.js';
import { lintDefinition } from '../src/core/lint.js';
import { checkNeighbors } from '../src/shell/launcher.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const spec = resolve(root, '..', 'spec');
setSchema(JSON.parse(readFileSync(join(spec, 'app-definition.schema.json'), 'utf8')));
const only = process.argv.includes('--app') ? process.argv[process.argv.indexOf('--app') + 1] : null;
const index = JSON.parse(readFileSync(join(root, 'apps', 'index.json'), 'utf8'));
let errors = 0;
const tiles = [];
for (const a of index.apps) {
  if (!a.definition) { tiles.push({ name: a.name, accent: a.accent, icon: a.icon }); continue; }
  const def = parseDefinition(readFileSync(a.definition.replace(/^\/spec\//, spec + '/'), 'utf8')).def;
  tiles.push({ name: def.meta.name, accent: a.accent || def.meta.accent, icon: a.icon || def.meta.icon });
  if (only && a.id !== only) continue;
  const res = lintDefinition(def);
  console.log(`== ${a.id}（${def.meta.name}）${res.length ? '' : ' 問題なし'}`);
  for (const r of res) { console.log(`  ${r.level === 'error' ? '×' : '・'} [${r.rule}] ${r.text}`); if (r.level === 'error') errors++; }
}
if (!only) { const n = checkNeighbors(tiles); console.log(`== ランチャーの並び ${n.length ? '' : '問題なし'}`); for (const m of n) console.log(`  ・ ${m}`); }
process.exitCode = errors ? 1 : 0;
