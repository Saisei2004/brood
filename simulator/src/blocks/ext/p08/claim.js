// p08 の部品を、共有の型名（input.mic・proc.threshold など）に「おとしるべ（sound_id）の時だけ」使う実装として登録する
// （土台の registerBlock の app 指定）。
import { registerBlock } from '../../../core/registry.js';

export const APP_ID = 'sound_id';
export const isMine = (api) => api?.runtime?.def?.meta?.id === APP_ID;
export function claim(type, impl) { registerBlock(type, impl, { app: APP_ID }); }

/** 実行系の中から型で部品を探す */
export const nodeOfType = (rt, type) => [...rt.nodes.values()].find((n) => n.cfg.type === type) || null;
/** マイクを使っている部品があるか（曲を聞いている・見守り中・少しだけ聞いている・教えている） */
export function micInUse(rt) {
  for (const n of rt.nodes.values()) {
    const o = n.out;
    if (n.cfg.type === 'input.song_recognize' && (o.state === 'listening' || o.state === 'searching' || o.auto)) return true;
    if (n.cfg.type === 'ctrl.background' && ((o.on && !o.paused) || (o.peek_until && rt.t < o.peek_until))) return true;
  }
  return !!rt.ui?.p08_teach?.recording;
}
export const hm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
/** 知らせる感度（設定）→ 内部の境目。画面には数字を出さない */
export function aboveOf(rt) {
  const s = rt.settings?.sensitivity;
  if (s === '敏感') return 0.6;
  if (s === '控えめ') return 0.8;
  return Number(rt.settings?.threshold ?? 0.7);
}
