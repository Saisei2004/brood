// 部品のレジストリ。1 部品 1 ファイル（src/blocks/<型名>.js）で registerBlock を呼ぶ。
// 実行系は型名からここを引く。無い型は「未実装の部品」として空の部品に差し替え、警告を出す。
//
// 小アプリ単位の実装: registerBlock(type, impl, { app: '<meta.id>' }) で、そのアプリの時だけ使う実装を登録できる。
// 引く時は getBlock(type, appId)。アプリの実装が無ければ共有の実装（app を付けずに登録した物）を返す。
// アプリの実装に無い物（create・render・primary など）は共有の実装から引き継ぐ。
// 画面部品の render には 3 つ目の引数で共有の描き方（base(item, c)。無ければ null）が渡る。一部だけ作り替える時に使う。

const shared = new Map();      // type -> impl
const perApp = new Map();      // app -> Map(type -> impl)
const merged = new Map();      // `${app}\u0000${type}` -> 合わせた実装（作り直しを避ける）

/**
 * @param {string} type 部品の型名（例 'proc.rep_counter'、'ui.list'）
 * @param {object} impl
 *   処理系の部品（input/proc/output/data/ctrl/recipe）:
 *     { primary?: '既定の出口名', create(api) -> { update?(t, dt), actions?: {start, stop, run, ...}, screens?(), dispose?() } }
 *   画面部品（ui.*）:
 *     { render(item, c, base?) -> HTMLElement, slot?: 'media' }
 *     slot: 'media' の部品は、カメラの型（T03/T04）で映像と同じく画面の全面に置かれる
 * @param {{app?: string}} [o] app を付けると、その小アプリ（meta.id）の時だけ使う実装になる
 */
export function registerBlock(type, impl, { app = null } = {}) {
  if (app) {
    if (!perApp.has(app)) perApp.set(app, new Map());
    const m = perApp.get(app);
    if (m.has(type)) console.warn(`部品 ${type}（${app}）を上書きします`);
    m.set(type, { type, app, ...impl });
  } else {
    if (shared.has(type)) console.warn(`部品 ${type} を上書きします`);
    shared.set(type, { type, ...impl });
  }
  merged.clear();
}

/** 型名の実装。app（meta.id）を渡すと、そのアプリの実装を優先する */
export function getBlock(type, app = null) {
  const own = app ? perApp.get(app)?.get(type) : null;
  const base = shared.get(type) || null;
  if (!own) return base;
  const key = `${app}\u0000${type}`;
  let m = merged.get(key);
  if (m) return m;
  m = { ...(base || {}), ...own };
  if (own.primary == null && base?.primary != null) m.primary = base.primary;
  if (!own.create && base?.create) m.create = base.create;
  if (own.render) {
    const baseRender = base?.render ? (item, c) => base.render(item, c) : null;
    m.render = (item, c) => own.render(item, c, baseRender);
  }
  merged.set(key, m);
  return m;
}
export function hasBlock(type, app = null) { return !!getBlock(type, app); }
export function listBlocks(app = null) { return [...new Set([...shared.keys(), ...(app ? [...(perApp.get(app)?.keys() || [])] : [])])].sort(); }
/** その小アプリが自分の実装を登録している型名 */
export function appBlocks(app) { return [...(perApp.get(app)?.keys() || [])].sort(); }
