// 絵の値 → 見せる URL（土台で 1 か所）。どの部品も同じ読み方をする（ui.image_view・ui.list の thumb・ui.photo_grid・フォーム）。
//   "asset:名前"            定義の assets（作るときに PC が作った絵。配置の時に src が入る。まだ無ければ null）
//   "sim://photo/<場面>/<n>" 模擬のカメラロール（fixtures/img/p06）
//   {kind:'image', src}      作った絵・選んだ写真（src を見せる）
//   {kind:'image', scene, t} 模擬のカメラで撮った絵（場面と時刻で素材を選ぶ。同じ絵は同じ素材）
//   "/…"・"https:…"・"data:…"・"blob:…" そのまま
import { photoURL, PHOTO_SCENES } from '../render/ext/p06.js';

const POOL = ['park', 'river', 'sky', 'leaves', 'cafe', 'desk', 'book', 'night', 'snow', 'food', 'rainwin', 'shrine'];

export function isImageValue(v) {
  if (!v) return false;
  if (typeof v === 'object') return v.kind === 'image';
  return /^(asset:|sim:\/\/photo\/|data:image\/|blob:|https?:\/\/.+\.(png|jpe?g|webp|gif)|\/.+\.(png|jpe?g|webp|gif)$)/i.test(String(v));
}

export function imageUrl(v, rt) {
  if (!v) return null;
  if (typeof v === 'string' && v[0] === '{') { try { v = JSON.parse(v); } catch { return null; } }
  if (typeof v === 'object') {
    if (v.src) return imageUrl(v.src, rt);
    if (v.kind !== 'image') return null;
    const scene = PHOTO_SCENES.includes(v.scene) ? v.scene : POOL[Math.abs(Math.floor((v.t || 0) / 997)) % POOL.length];
    return photoURL(`sim://photo/${scene}/${Math.abs(Math.floor((v.t || 0) / 101)) % 7}`);
  }
  const s = String(v);
  if (s.startsWith('asset:')) return rt?.def?.assets?.[s.slice(6)]?.src || null;
  if (s.startsWith('sim://photo/')) return photoURL(s);
  if (/^(\/|https?:|data:|blob:)/.test(s)) return s;
  return null;
}

/** 絵の説明（alt）。assets の alt、無ければ空 */
export function imageAlt(v, rt) {
  if (typeof v === 'string' && v.startsWith('asset:')) return rt?.def?.assets?.[v.slice(6)]?.alt || '';
  if (v && typeof v === 'object' && v.prompt) return String(v.prompt).slice(0, 60);
  return '';
}

/** 模擬のカメラロール（写真を選ぶ時の 12 枚） */
export const ROLL = ['sky/11', 'cafe/4', 'desk/1', 'night/1', 'river/6', 'food/1', 'leaves/1', 'book/1', 'shrine/1', 'rainwin/1', 'park/1', 'snow/1']
  .map((k, i) => ({ id: `roll${i}`, file: `sim://photo/${k}` }));
