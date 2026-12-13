// p01（位置ゲーム）の部品を「この小アプリの時だけ」差し込む道具。
// スキーマの部品名は全員で共有なので（input.location・ui.map など）、他の担当の実装を消さないよう、
// 登録済みの部品はその場で包み（この小アプリなら p01 の実装、それ以外は元の実装）、未登録なら登録する。
// 他の担当の入口が後から読まれて上書きしても残るよう、読み込みの直後（setTimeout 0）にもう一度確かめる。
// コアの直しの依頼: REQUESTS.md「p01: 小アプリ単位の部品の差し替え」。
import { getBlock, registerBlock } from '../../../core/registry.js';

export const APP_ID = 'location_game';
export const isMine = (rt) => rt?.def?.meta?.id === APP_ID;

const MARK = Symbol.for('p01.own');

/**
 * @param type 部品名
 * @param impl { create?(api), render?(item, c, prev), primary? }  prev は元の描き方（無ければ null）
 */
export function ownFor(type, impl) {
  const install = () => {
    const cur = getBlock(type);
    if (cur && cur[MARK]) return;
    if (!cur) {
      registerBlock(type, { ...impl, render: impl.render && ((item, c) => impl.render(item, c, null)), [MARK]: true });
      return;
    }
    const prevCreate = cur.create, prevRender = cur.render;
    if (impl.create) cur.create = function (api) { return isMine(api.runtime) ? impl.create(api) : prevCreate ? prevCreate.call(this, api) : {}; };
    if (impl.render) { const prev = prevRender && ((item, c) => prevRender.call(cur, item, c)); cur.render = function (item, c) { return isMine(c.rt) ? impl.render(item, c, prev) : prev ? prev(item, c) : null; }; }
    if (impl.primary && !cur.primary) cur.primary = impl.primary;
    cur[MARK] = true;
  };
  install();
  setTimeout(install, 0);
}
