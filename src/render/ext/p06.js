// p06 ひび帳の「写真」の見本。日記に貼る写真（夕焼け・川・喫茶店・机・夜の駅・落ち葉・本・神社・雨の窓・公園・霜の屋根・料理）は
// 画像生成で作った写真の素材（fixtures/img/p06/*.jpg、正方形 880px・1 枚 200KB 以下）を使う。作り方は fixtures/img/p05/README.txt（p06 の節）。
// "sim://photo/<scene>/<seed>" の scene で写真を選び、同じ scene が何度も出る物（喫茶店・川・空）は seed で別の 1 枚にする。

const BASE = new URL('../../../fixtures/img/p06/', import.meta.url);

/** scene → 素材（複数あれば seed で選ぶ） */
const FILES = {
  sky: ['sky0', 'sky1'],
  river: ['river0', 'river1'],
  cafe: ['cafe0', 'cafe1', 'cafe2', 'cafe3'],
  leaves: ['leaves0'],
  shrine: ['leaves1'],
  book: ['book'], desk: ['desk'], food: ['food'], snow: ['snow'], night: ['night'], park: ['park'], rainwin: ['rainwin'],
};
/** 見本の記録・カメラロールの seed ごとの割り当て（場面に合う 1 枚。tools/fixtures/p06.mjs と blocks.js の ROLL） */
const PICK = {
  river: { 6: 0, 18: 1, 44: 1 },            // 11/15 のイチョウの川沿い・12/12 の冬の川
  cafe: { 4: 0, 12: 1, 17: 2, 20: 3, 41: 0 }, // こもれび・つむぎ（2 人）・ともしび（浅煎り）・1 年前のこもれび
  sky: { 11: 0, 19: 1, 40: 1 },             // 夕方の電線の空・朝の空
};
export const PHOTO_SCENES = Object.keys(FILES);

/** "sim://photo/<scene>/<seed>" → 画像の URL。size・ratio は表示側（object-fit: cover）が切り抜くので使わない */
export function photoURL(file /* , size, ratio */) {
  const m = /^sim:\/\/photo\/([a-z]+)\/(\d+)/.exec(String(file || '')) || [0, 'sky', '1'];
  const list = FILES[m[1]] || FILES.sky, seed = Number(m[2]);
  const i = PICK[m[1]]?.[seed] ?? (seed % list.length);
  return new URL(`${list[i]}.jpg`, BASE).href;
}
