// p02（道帳 maps）の部品を「この小アプリの時だけ」差し込む道具。
// 部品の型名（input.location・proc.place_search など）は全員で共有なので、先に登録された実装は消さずに包む:
// この小アプリなら p02 の実装、それ以外は元の実装。まだ無ければ p02 の実装をそのまま登録する。
// 他の担当の入口が後から読まれて上書きしても残るよう、読み込みの直後（setTimeout 0）にもう一度確かめる。
// 既定の出口（primary）は先に登録した担当の物になりうるので、定義では出口を必ず名前で書く（loc.location など）。
// 依頼: REQUESTS.md「p02: 小アプリ単位の部品の差し替え」（p01 の ownFor と同じ考え）。
import { getBlock, registerBlock } from '../../../core/registry.js';

export const APP_ID = 'maps';
export const isMine = (rt) => rt?.def?.meta?.id === APP_ID;
const MARK = Symbol.for('p02.own');

export function own(type, impl) {
  const install = () => {
    const cur = getBlock(type);
    if (cur && cur[MARK]) return;
    if (!cur) { registerBlock(type, { ...impl, [MARK]: true }); return; }
    const prevCreate = cur.create;
    cur.create = function (api) { return isMine(api.runtime) ? impl.create(api) : prevCreate ? prevCreate.call(this, api) : {}; };
    cur[MARK] = true;
  };
  install();
  setTimeout(install, 0);
}
