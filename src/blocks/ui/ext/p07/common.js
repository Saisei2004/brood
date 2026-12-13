// p07 の画面部品で共通に使う小道具。記号は土台の表に無い物を P07_ICONS から足す。
import { icon, svg } from '../../../../ui/dom.js';
import { P07_ICONS } from './icons-data.js';
import { cropScene } from '../../../../render/ext/p07.js';

export function ic(name, { cls = '' } = {}) {
  const d = P07_ICONS[name];
  if (!d) return icon(name, { cls });
  const el = svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: `icon ${cls}`.trim(), 'aria-hidden': 'true' });
  for (const [tag, attrs] of d) el.append(svg(tag, attrs));
  el.dataset.icon = name;
  return el;
}
export const nodeOf = (rt, type, pred = () => true) => [...rt.nodes.values()].find((n) => n.cfg.type === type && pred(n));
export const lensNode = (rt) => nodeOf(rt, 'recipe.capture_ask');
export const teachNode = (rt) => nodeOf(rt, 'recipe.teach');
export const askNode = (rt) => nodeOf(rt, 'proc.ask_ai');
export const camNode = (rt) => nodeOf(rt, 'input.camera');
export const MODE_LABEL = { look: '調べる', text: '文字', translate: '翻訳' };
export const MODES = ['look', 'text', 'translate'];

/** 切り抜きの canvas（CSS の大きさ size） */
export function thumb(scene, box, size = 56) {
  const c = cropScene({ scene, box, size });
  c.style.width = `${size}px`; c.style.height = `${size}px`; c.style.display = 'block';
  c.setAttribute('aria-hidden', 'true');
  return c;
}
/** 確信度を言葉に（§: 0.85 以上は印なし、0.6〜0.85 は確認、0.6 未満は候補） */
export const confWord = (c) => (c >= 0.85 ? null : c >= 0.6 ? '確認してください' : '候補から選んでください');
