// 骨格の計算の共通関数（部品ではない。名前が _ で始まるファイルはレジストリに載らない）
export const ASPECT = 9 / 19.5; // 映像の幅 / 高さ（縦長の iPhone 画面いっぱい）

/** 'knee' と side（'left'|'right'）から関節の点。side が無ければ確信度の高い側 */
export function joint(person, name, side) {
  if (!person) return null;
  if (person[name]) return person[name];
  const l = person['l_' + name], r = person['r_' + name];
  if (side === 'left') return l; if (side === 'right') return r;
  if (!l) return r; if (!r) return l;
  return (l.c ?? 0) >= (r.c ?? 0) ? l : r;
}
/** 映像の縦横比をそろえた座標（高さ 1 の単位） */
export const px = (p) => ({ x: p.x * ASPECT, y: p.y });

/** a-b-c の b での角度（度） */
export function angle3(a, b, c) {
  if (!a || !b || !c) return null;
  const A = px(a), B = px(b), C = px(c);
  const v1 = { x: A.x - B.x, y: A.y - B.y }, v2 = { x: C.x - B.x, y: C.y - B.y };
  const d = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (!d) return null;
  return Math.acos(Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / d))) * 180 / Math.PI;
}
/** a→b の線が鉛直からどれだけ傾いているか（度） */
export function tiltFromVertical(a, b) {
  if (!a || !b) return null;
  const A = px(a), B = px(b);
  return Math.atan2(Math.abs(A.x - B.x), Math.abs(A.y - B.y)) * 180 / Math.PI;
}
export const meanConf = (person) => { if (!person) return 0; const v = Object.values(person); return v.reduce((s, p) => s + (p.c || 0), 0) / (v.length || 1); };
