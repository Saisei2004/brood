// spec/blocks.yaml から部品を探す。言葉はスペース区切りで全部含むものを点数順に返す。
import { readFileSync, statSync } from 'node:fs';
import YAML from 'yaml';

let cache = { path: '', mtime: 0, blocks: null };

export function loadBlocks(file) {
  const mtime = statSync(file).mtimeMs;
  if (cache.path !== file || cache.mtime !== mtime) {
    const doc = YAML.parse(readFileSync(file, 'utf8')) || {};
    cache = { path: file, mtime, blocks: Object.entries(doc).filter(([k, v]) => /^[a-z]+\.[a-z0-9_]+$/.test(k) && v && typeof v === 'object').map(([name, v]) => ({ name, ...v })) };
  }
  return cache.blocks;
}

export function searchBlocks(file, { query = '', category, tier, persona, limit = 10 } = {}) {
  const all = loadBlocks(file);
  const exact = all.find(b => b.name === query.trim());
  if (exact) return { count: 1, blocks: [detail(exact)] };
  const words = query.toLowerCase().split(/[\s　,、]+/).filter(Boolean);
  const hits = [];
  for (const b of all) {
    if (category && !b.name.startsWith(category.replace(/\.?$/, '.'))) continue;
    if (tier && b.tier !== tier) continue;
    if (persona && !(b.p || []).includes(Number(persona))) continue;
    const fields = {
      name: b.name.toLowerCase(), desc: String(b.desc || '').toLowerCase(),
      ports: JSON.stringify([b.in, b.out]).toLowerCase(), cfg: JSON.stringify(b.cfg || {}).toLowerCase(),
      impl: `${b.ios || ''} ${b.android || ''}`.toLowerCase(),
    };
    let score = 0, all_ok = true;
    for (const w of words) {
      const s = (fields.name.includes(w) ? 10 : 0) + (fields.desc.includes(w) ? 5 : 0) + (fields.cfg.includes(w) ? 2 : 0) + (fields.ports.includes(w) ? 2 : 0) + (fields.impl.includes(w) ? 1 : 0);
      if (!s) { all_ok = false; break; }
      score += s;
    }
    if (!all_ok) continue;
    score += { core: 3, ext: 1, later: 0 }[b.tier] ?? 0;   // 同点なら中核を先に
    hits.push({ b, score });
  }
  hits.sort((x, y) => y.score - x.score || x.b.name.localeCompare(y.b.name));
  const lim = Math.max(1, Math.min(50, limit));
  return {
    count: hits.length,
    blocks: hits.slice(0, lim).map(h => hits.length <= 3 ? detail(h.b) : brief(h.b)),
    hint: hits.length === 0 ? '見つかりません。言葉を減らすか、category（input/proc/output/data/ctrl/ui/recipe）だけで一覧してください。later の部品はスキーマに無いので使えません'
      : hits.length > 3 ? '設定値の全体は query に部品名そのもの（例: proc.rep_counter）を入れると出ます' : undefined,
  };
}

const brief = b => ({ name: b.name, tier: b.tier, desc: b.desc, in: b.in, out: b.out, cfg: b.cfg ? Object.keys(b.cfg) : undefined });
const detail = b => ({ ...b, usable: b.tier !== 'later', note: b.tier === 'later' ? 'later（後回し）はスキーマに入っていないので定義に書けません' : undefined });
