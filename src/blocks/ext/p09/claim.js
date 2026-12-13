// ペルソナ 09（食事記録）の部品の登録。スキーマの部品名は全員で共有なので、同じ名前を他の担当も実装しうる。
// そこで「meal_log の実行系の時だけ自分の実装、それ以外は前に登録されていた実装へ回す」包みで登録する。
// 後から別の担当が同じ名前を上書きしても、meal_log の部品を作る時（create の最初）に包み直す（reclaim）。
import { registerBlock, getBlock } from '../../../core/registry.js';

export const APP_ID = 'meal_log';
const mine = new Map();
export const isMine = (rt) => rt?.def?.meta?.id === APP_ID;

function placeholder(item, c) {
  // 前の実装が無い画面部品（他のアプリで使われた時）は、土台と同じ「まだ模擬にありません」の札を出す
  if (typeof document === 'undefined') return null;
  c.rt.warnOnce(`画面部品 ${item.type} はまだ模擬にありません`);
  const d = document.createElement('div');
  d.className = 'section';
  d.innerHTML = '<div class="inset"><div class="row"><span class="main"><span class="title"></span><span class="subtitle">この部品はまだ模擬にありません</span></span></div></div>';
  d.querySelector('.title').textContent = item.label || item.type;
  return d;
}

function wrap(type) {
  const prev = getBlock(type);
  if (prev?.__p09) return;
  const impl = mine.get(type);
  const pc = prev?.create, pr = prev?.render;
  const w = prev || { type };
  w.__p09 = true;
  if (impl.primary && !prev?.primary) w.primary = impl.primary;
  if (impl.create) {
    w.create = (api) => {
      if (isMine(api.runtime)) { reclaimAll(); return impl.create(api); }
      if (pc) return pc(api);
      api.runtime.warnOnce?.(`未実装の部品 ${type}（${api.id}）は空の部品で代わりに動かします`);
      return {};
    };
  }
  const fallback = (item, c) => (pr ? pr(item, c) : placeholder(item, c));
  // 自分の実装には、元の描き方（土台の部品）を 3 つ目の引数で渡す（一部だけ作り替える時に使う）
  if (impl.render) w.render = (item, c) => (isMine(c.rt) ? impl.render(item, c, fallback) : fallback(item, c));
  // 既にある部品は同じ物を書き換える（上書きの警告を出さない）。無ければ登録する
  if (!prev) registerBlock(type, w);
}

/** type を meal_log 用に登録する。impl: { primary?, create?(api), render?(item, c, base) }。base は元の描き方 */
export function claim(type, impl) { mine.set(type, impl); wrap(type); }
/** 自分の包みが一番上に無い名前を包み直す */
export function reclaimAll() { for (const t of mine.keys()) wrap(t); }
