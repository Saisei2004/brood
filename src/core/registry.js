// 部品のレジストリ。1 部品 1 ファイル（src/blocks/<型名>.js）で registerBlock を呼ぶ。
// 実行系は型名からここを引く。無い型は「未実装の部品」として空の部品に差し替え、警告を出す。

const blocks = new Map();

/**
 * @param {string} type 部品の型名（例 'proc.rep_counter'、'ui.list'）
 * @param {object} impl
 *   処理系の部品（input/proc/output/data/ctrl/recipe）:
 *     { primary?: '既定の出口名', create(api) -> { update?(t, dt), actions?: {start, stop, run, ...}, screens?(), dispose?() } }
 *   画面部品（ui.*）:
 *     { render(item, view) -> HTMLElement, slot?: 'content'|'top'|'bottom'|'media'|'overlay', template?: 'T03'... }
 */
export function registerBlock(type, impl) {
  if (blocks.has(type)) console.warn(`部品 ${type} を上書きします`);
  blocks.set(type, { type, ...impl });
}
export function getBlock(type) { return blocks.get(type) || null; }
export function hasBlock(type) { return blocks.has(type); }
export function listBlocks() { return [...blocks.keys()].sort(); }
