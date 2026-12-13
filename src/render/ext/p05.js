// 写真編集（ペルソナ 05）の見本の写真。画像生成で作った写真の素材（fixtures/img/p05・p06）を読み込む。
// 編集できる 4 枚は「写真」「通行人を消した背景」「範囲（空・人・通行人・物）」を同じ大きさで持つ（模擬のマスク。本物は Vision）。
//   getPhoto(id) -> { id, info, w, h, image, clean, blur, blurClean, maskA, maskB, meta, boxes, version }
//     maskA: R=空 G=主役の人 B=通行人1   maskB: R=通行人2 G=物（ボール） B=0
//   getThumb(id, size) -> 正方形の縮小（写真を選ぶ画面用）
//   photosReady: 全部の素材を読み終えたら解決する。読み終える前の getPhoto は空の canvas を返し、読み終えたら中身を描いて version を上げる。
// 範囲の数値（空の割合など）は recipe.js の PHOTO_META にも持つ（Node の試験用）。素材の作り方は fixtures/img/p05/README.txt。

const BASE = new URL('../../../fixtures/img/', import.meta.url);

/** 写真の目録。edit: true の 4 枚は範囲を持つ。ほかはカメラロールの残り（範囲なし。空・人の道具は「見つかりません」になる） */
export const LIBRARY = [
  { id: 'street_night', title: '夜の通り', aspect: 896 / 1200, taken: '2026-11-28T19:20', place: '谷中', edit: true },
  { id: 'street_dusk', title: '夕方の街角', aspect: 896 / 1200, taken: '2026-11-28T16:51', place: '谷中', edit: true },
  { id: 'park_tree', title: '公園の木', aspect: 1200 / 896, taken: '2026-10-05T13:10', place: '代々木公園', edit: true },
  { id: 'beach_portrait', title: '海辺', aspect: 896 / 1200, taken: '2026-08-14T16:42', place: '由比ヶ浜', edit: true },
  { id: 'roll_sky1', file: 'p06/sky1.jpg', title: '朝の空', aspect: 1, taken: '2026-12-13T07:12' },
  { id: 'roll_cafe0', file: 'p06/cafe0.jpg', title: '喫茶店', aspect: 1, taken: '2026-12-12T10:05' },
  { id: 'roll_river1', file: 'p06/river1.jpg', title: '冬の川', aspect: 1, taken: '2026-12-12T17:20' },
  { id: 'roll_night', file: 'p06/night.jpg', title: '駅前', aspect: 1, taken: '2026-12-11T21:06' },
  { id: 'roll_food', file: 'p06/food.jpg', title: '鍋', aspect: 1, taken: '2026-12-10T19:00' },
  { id: 'roll_park', file: 'p06/park.jpg', title: '公園', aspect: 1, taken: '2026-12-05T11:00' },
  { id: 'roll_snow', file: 'p06/snow.jpg', title: '霜の屋根', aspect: 1, taken: '2026-12-01T07:45' },
  { id: 'roll_rain', file: 'p06/rainwin.jpg', title: '雨の窓', aspect: 1, taken: '2026-11-24T18:36' },
  { id: 'roll_leaves1', file: 'p06/leaves1.jpg', title: '石段', aspect: 1, taken: '2026-11-23T14:10' },
  { id: 'roll_leaves0', file: 'p06/leaves0.jpg', title: '落ち葉', aspect: 1, taken: '2026-11-15T16:20' },
  { id: 'roll_river0', file: 'p06/river0.jpg', title: '川沿い', aspect: 1, taken: '2026-11-15T16:40' },
  { id: 'roll_book', file: 'p06/book.jpg', title: '文庫本', aspect: 1, taken: '2026-11-13T21:10' },
  { id: 'roll_cafe2', file: 'p06/cafe2.jpg', title: 'コーヒー', aspect: 1, taken: '2026-11-10T13:00' },
  { id: 'roll_sky0', file: 'p06/sky0.jpg', title: '夕方の空', aspect: 1, taken: '2026-11-07T16:58' },
];
// 素材から測った範囲（build の meta.json と同じ値。uv の外接は消去の候補の枠に使う）
const MEASURED = {
  beach_portrait: { skyArea: 0.431, subjectArea: 0.044, p1: [0.881, 0.493, 0.923, 0.565], p2: [0.943, 0.488, 0.999, 0.565] }, // 枠は体だけ（濡れた砂の映り込みは範囲に入れるが枠に入れない）
  street_dusk: { skyArea: 0.14, subjectArea: 0.034, p1: [0.373, 0.547, 0.445, 0.658], p2: null },
  street_night: { skyArea: 0, subjectArea: 0.044, p1: [0.675, 0.478, 0.737, 0.598], p2: null },
  park_tree: { skyArea: 0.368, subjectArea: 0, p1: [0.752, 0.722, 0.796, 0.819], p2: null },
};

function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
function loadImg(path) {
  return new Promise((res) => {
    const im = new Image(); im.decoding = 'async';
    im.onload = () => res(im); im.onerror = () => res(null);
    im.src = new URL(path, BASE).href;
  });
}

const store = new Map(); // id -> { image, clean, maskA, maskB }（読み込んだ画像）
const photos = new Map(); // id -> getPhoto の結果
const listeners = new Set();
export const photosReady = Promise.all(LIBRARY.map(async (p) => {
  const files = p.edit ? [`p05/${p.id}.jpg`, `p05/${p.id}_clean.jpg`, `p05/${p.id}_ma.webp`, `p05/${p.id}_mb.webp`] : [p.file];
  const [image, clean, maskA, maskB] = await Promise.all(files.map(loadImg));
  store.set(p.id, { image, clean: clean || image, maskA, maskB });
  const ph = photos.get(p.id); if (ph) paint(ph);
})).then(() => { for (const f of listeners) f(); listeners.clear(); });
/** 素材が読み終わったら fn を呼ぶ（もう読み終えていれば呼ばない＝描き直し不要） */
export function onPhotosReady(fn) { if (store.size < LIBRARY.length) listeners.add(fn); }
export const photosLoaded = () => store.size >= LIBRARY.length;

function paint(ph) {
  const src = store.get(ph.id); if (!src?.image) return;
  const { w: W, h: H } = ph;
  const put = (cv, im, filter = 'none') => { const g = cv.getContext('2d'); g.clearRect(0, 0, W, H); g.filter = filter; if (im) g.drawImage(im, 0, 0, W, H); g.filter = 'none'; };
  put(ph.image, src.image); put(ph.clean, src.clean);
  put(ph.maskA, src.maskA); put(ph.maskB, src.maskB);
  // 背景のぼかし（人の切り抜きの「背景をぼかす」）: 元の写真と、通行人を消した背景の両方を作る（消した人はぼけの中にも出さない）
  const r = Math.round(Math.max(W, H) * 0.012);
  put(ph.blur, src.image, `blur(${r}px)`); put(ph.blurClean, src.clean, `blur(${r}px)`);
  if (!src.maskA) { for (const c of [ph.maskA, ph.maskB]) { const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); } }
  ph.version++;
}

/** 写真 1 枚と範囲・消した後の背景・ぼかし（canvas）。long は無視（素材の大きさのまま） */
export function getPhoto(id) {
  if (photos.has(id)) return photos.get(id);
  const info = LIBRARY.find((x) => x.id === id) || LIBRARY.find((x) => x.id === 'beach_portrait');
  if (photos.has(info.id)) return photos.get(info.id);
  const long = info.edit ? 1200 : 880;
  const W = Math.round(info.aspect >= 1 ? long : long * info.aspect), H = Math.round(info.aspect >= 1 ? long / info.aspect : long);
  const m = MEASURED[info.id] || { skyArea: 0, subjectArea: 0, p1: null, p2: null };
  const ph = { id: info.id, info, w: W, h: H, image: mk(W, H), clean: mk(W, H), blur: mk(W, H), blurClean: mk(W, H), maskA: mk(W, H), maskB: mk(W, H),
    meta: { skyArea: m.skyArea, subjectArea: m.subjectArea }, boxes: { p1: m.p1, p2: m.p2 }, version: 0 };
  photos.set(info.id, ph);
  paint(ph);
  return ph;
}

const thumbs = new Map();
/** 正方形の縮小（中央を切り抜く）。size は画素 */
export function getThumb(id, size = 240) {
  const key = `${id}@${size}`;
  const ph = getPhoto(id);
  if (thumbs.has(key) && thumbs.get(key).v === ph.version) return thumbs.get(key).c;
  const out = mk(size, size), og = out.getContext('2d');
  const s = Math.min(ph.w, ph.h);
  og.imageSmoothingQuality = 'high';
  og.drawImage(ph.image, (ph.w - s) / 2, (ph.h - s) / 2, s, s, 0, 0, size, size);
  thumbs.set(key, { c: out, v: ph.version });
  return out;
}
