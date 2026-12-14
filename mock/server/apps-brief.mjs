// ランチャーに並ぶ小アプリの要約（id・名前・説明・色）。command.mjs をコマンドで回す時に、ブラウザと同じ材料を作る。
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as yamlLoad } from 'js-yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const spec = resolve(root, '..', 'spec');

export async function parse() {
  const index = JSON.parse(readFileSync(join(root, 'apps', 'index.json'), 'utf8'));
  const out = [];
  for (const a of index.apps) {
    if (!a.definition || a.status !== 'ready') continue;
    const def = yamlLoad(readFileSync(a.definition.replace(/^\/spec\//, `${spec}/`), 'utf8'));
    const m = def.meta || {};
    out.push({ id: a.id, name: a.name || m.name, about: a.about || m.description || '', accent: a.accent || m.accent, icon: a.icon || m.icon });
  }
  return out;
}
