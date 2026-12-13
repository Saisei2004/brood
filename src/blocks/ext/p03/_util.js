// p03 の部品の小道具。共有の型名（input.location など）は他の担当も登録するので、
// p01・p02 の ownFor と同じく「この小アプリ（activity）の時だけ」p03 の実装を使う（provide）。
// 登録済みならその場で包み、無ければ登録する。後から読まれた担当に上書きされても残るよう setTimeout 0 でも確かめる。
// 既定の出口（primary）は先に登録した担当の物になりうるので、定義では出口を名前で書く（gps.fix など）。
import { getBlock, registerBlock } from '../../../core/registry.js';

export const APP_ID = 'activity';
export const isMine = (rt) => rt?.def?.meta?.id === APP_ID;
const MARK = Symbol.for('p03.own');

export function provide(type, impl) {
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

// 緯度経度 ⇄ 街の座標（m。x は東、y は南）。録画の device.origin と同じ原点
export const ORIGIN = { lat: 35.6, lon: 139.6 };
const M_LAT = 110540, M_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
export const toXY = (lat, lon) => ({ x: (lon - ORIGIN.lon) * M_LON, y: (ORIGIN.lat - lat) * M_LAT });
export const toLatLon = (x, y) => ({ lat: ORIGIN.lat - y / M_LAT, lon: ORIGIN.lon + x / M_LON });

/** 録画の話題を引く（直前の値）。話題が無ければ null */
export function at(stream, t) {
  const s = stream?.samples;
  if (!s?.length || t < s[0].t) return null;
  let lo = 0, hi = s.length - 1;
  if (t >= s[hi].t) return s[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m].t <= t) lo = m; else hi = m; }
  return s[lo];
}

/** 秒 → 「5分42秒」（読み上げ用） */
export function spokenTime(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return `${h ? `${h}時間` : ''}${m ? `${m}分` : ''}${s || (!h && !m) ? `${s}秒` : ''}`;
}
/** 秒/km → 5'42" */
export function paceText(s) {
  if (s == null || !Number.isFinite(s) || s <= 0 || s > 3599) return '—';
  s = Math.round(s);
  return `${Math.floor(s / 60)}'${String(s % 60).padStart(2, '0')}"`;
}
/** 秒 → 29:51 / 1:02:03 */
export function clock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export const SPORT = { run: 'ラン', walk: 'ウォーク', ride: 'ライド' };
/** 「土曜日の朝のラン」 */
export function autoTitle(ms, sport) {
  const d = new Date(ms), h = d.getHours();
  const tod = h >= 4 && h < 10 ? '朝' : h < 15 && h >= 10 ? '昼' : h >= 15 && h < 18 ? '夕方' : '夜';
  return `${'日月火水木金土'[d.getDay()]}曜日の${tod}の${SPORT[sport] || 'ラン'}`;
}
