// p08 おとしるべ: 模擬の「曲の目録」と音の名前。DOM に依存しない（録画の生成 tools/fixtures/p08.mjs でも使う）。
// 曲名・歌手名はすべて架空。実在の曲・歌手・サービスとは関係ない。ジャケットは art の数（種）から抽象の図柄を描く。

export const CATALOG = {
  'c-0412': { title: 'ガラス越しの午後', artist: '灯台モノクローム', album: '港の方角', year: 2024, art: 412 },
  'c-0733': { title: '冬の時刻表', artist: '七番目のカナリア', album: '冬の時刻表', year: 2023, art: 733 },
  'c-1088': { title: 'ミルクティー・ドライブ', artist: 'さざなみ電気', album: '週末の発電所', year: 2025, art: 1088 },
  'c-1250': { title: 'Paper Moon Signal', artist: 'Lowtide Atlas', album: 'Night Ferry', year: 2022, art: 1250 },
  'c-1391': { title: '遠回りのワルツ', artist: '霧島セクステット', album: '六人の午後', year: 2021, art: 1391 },
  'c-1520': { title: '夜明けの改札', artist: '灯台モノクローム', album: '港の方角', year: 2024, art: 1520 },
  'c-1677': { title: '鉛筆とラジオ', artist: '小鳥遊みなと', album: '机の上の天気', year: 2025, art: 1677 },
};

/** 内蔵の音の分類の識別子 → 画面の名前（label_map: sound_labels_ja） */
export const SOUND_JA = {
  baby_crying: '赤ちゃんの泣き声', door_bell: 'ドアチャイム', smoke_alarm: '火災報知器', dog_bark: '犬の声', knock: 'ノック',
  speech: '話し声', music: '音楽', dishes: '食器の音', tv: 'テレビの音', vacuum: '掃除機', kettle: 'やかん', microwave: '電子レンジ',
  air_conditioner: '空調', footsteps: '足音', laughter: '笑い声', custom: '自作の音',
};
/** 音の種類の記号（SF Symbols の名前） */
export const SOUND_ICON = {
  baby_crying: 'figure.and.child', door_bell: 'bell', smoke_alarm: 'flame', dog_bark: 'pawprint', knock: 'hand.raised',
  speech: 'person.wave', music: 'music.note', dishes: 'fork.knife', tv: 'desktopcomputer', vacuum: 'fan', kettle: 'flame', microwave: 'clock',
  air_conditioner: 'fan', footsteps: 'figure.walk', laughter: 'person.wave', custom: 'waveform',
};
export const soundName = (label, custom = {}) => custom[label] || SOUND_JA[label] || label;

// 模擬の街（src/render/map.js の createCity(7)）の座標 m と緯度経度の換算。原点は架空の (35.0, 135.0)。
export const GEO0 = { lat: 35.0, lon: 135.0, mx: 91200, my: 111000 };
export const toXY = (lat, lon) => ({ x: (lon - GEO0.lon) * GEO0.mx, y: -(lat - GEO0.lat) * GEO0.my });
export const toLatLon = (x, y) => ({ lat: +(GEO0.lat - y / GEO0.my).toFixed(6), lon: +(GEO0.lon + x / GEO0.mx).toFixed(6) });

/** 決まった種の乱数 */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
