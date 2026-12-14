// 外の機能 maps（地図）。国土地理院の地名検索・住所・地図タイル（鍵なし）。タイルは PC が代わりに取って store/tiles に貯める。
// 画面に地図を出す時は「出典: 国土地理院」を書く（attribution で返す）
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { UserError, need } from '../util.mjs';

const ATTR = '出典: 国土地理院';
const LAYERS = { std: 'png', pale: 'png', seamlessphoto: 'jpg' };
export function createMaps(cfg, { fetchImpl = fetch } = {}) {
  const get = async (url, kind) => {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'brood-pc' } }).catch((e) => { throw new UserError(`地図につながりません: ${e.message}`, 502); });
    need(r.ok, `地図が断りました: ${r.status}`, 502);
    return kind === 'json' ? r.json() : Buffer.from(await r.arrayBuffer());
  };
  return {
    ops: {
      search: async (app, a = {}) => {
        need(typeof a.q === 'string' && a.q.trim() && a.q.length <= 100, 'q は地名・住所（100 字まで）');
        const d = await get(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(a.q)}`, 'json');
        return { places: (d || []).slice(0, 10).map((p) => ({ name: p.properties?.title, lon: p.geometry?.coordinates?.[0], lat: p.geometry?.coordinates?.[1] })), attribution: ATTR };
      },
      reverse: async (app, a = {}) => {
        const lat = Number(a.lat), lon = Number(a.lon);
        need(Number.isFinite(lat) && Number.isFinite(lon), 'lat・lon は数字');
        const d = await get(`https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${lat}&lon=${lon}`, 'json');
        return { muni_code: d?.results?.muniCd || null, town: d?.results?.lv01Nm || '', attribution: ATTR };
      },
      tile: async (app, a = {}) => {
        const z = Number(a.z), x = Number(a.x), y = Number(a.y), layer = a.layer || 'std';
        need(Number.isInteger(z) && z >= 2 && z <= 18 && Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < 2 ** z && y < 2 ** z, 'z（2〜18）・x・y はタイルの番号');
        need(Object.hasOwn(LAYERS, layer), `layer は ${Object.keys(LAYERS).join('・')}`);
        const ext = LAYERS[layer];
        const file = path.join(cfg.store, 'tiles', layer, String(z), String(x), `${y}.${ext}`);
        let buf;
        if (existsSync(file)) buf = readFileSync(file);
        else { buf = await get(`https://cyberjapandata.gsi.go.jp/xyz/${layer}/${z}/${x}/${y}.${ext}`, 'bin'); mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, buf); }
        return { src: `data:image/${ext === 'jpg' ? 'jpeg' : 'png'};base64,${buf.toString('base64')}`, attribution: ATTR };
      },
    },
  };
}
