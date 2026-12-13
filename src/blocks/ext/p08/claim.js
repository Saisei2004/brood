// p08 の部品を、共有の型名（input.mic・proc.threshold など）で登録する道具。
// 同じ型名を他の担当が後から登録しても壊れないように、「おとしるべ（sound_id）のときだけ p08 の実装、
// それ以外は元の実装（無ければ空の部品＋警告）」に分ける。全部の部品の読み込みが終わった後（マイクロタスク）にも掛け直す。
// 共有の部品の本実装ができたら、この振り分けは外す（REQUESTS.md に記載）。
import { registerBlock, getBlock } from '../../../core/registry.js';

export const APP_ID = 'sound_id';
const mine = new Map();
export const isMine = (api) => api?.runtime?.def?.meta?.id === APP_ID;

export function claim(type, impl) { mine.set(type, impl); apply(type); }

function apply(type) {
  const impl = mine.get(type);
  const cur = getBlock(type);
  if (!cur) {
    registerBlock(type, { ...impl, _p08: true, create: (api) => (isMine(api) ? impl.create(api) : (api.warn('この部品は おとしるべ 用の模擬だけです'), {})) });
    return;
  }
  if (cur._p08) return;
  const orig = cur.create;
  cur.create = (api) => (isMine(api) ? impl.create(api) : orig ? orig.call(cur, api) : {});
  cur._p08 = true;
}
queueMicrotask(() => { for (const t of mine.keys()) apply(t); });

/** 実行系の中から型で部品を探す */
export const nodeOfType = (rt, type) => [...rt.nodes.values()].find((n) => n.cfg.type === type) || null;
/** マイクを使っている部品があるか（曲を聴いている・見守り中・教えている） */
export function micInUse(rt) {
  for (const n of rt.nodes.values()) {
    const o = n.out;
    if (n.cfg.type === 'input.song_recognize' && (o.state === 'listening' || o.state === 'searching' || o.auto)) return true;
    if (n.cfg.type === 'ctrl.background' && o.on) return true;
  }
  return !!rt.ui?.p08_teach?.recording;
}
export const hm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
