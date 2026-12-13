// ペルソナ 10（家電操作・home_control）のフィクスチャと記号。tools/make-fixtures.mjs から呼ぶ（単独でも node tools/fixtures/p10.mjs で動く）。
// 作る物:
//   fixtures/rec/home_control/taps.json            機器のタイルを押した録画（連打・応答なし・失敗して戻るを含む）
//   fixtures/rec/home_control/scene_undo.json      場面「おやすみ」を押して 2 秒後に取り消した録画
//   fixtures/rec/home_control/bedroom_cooling.json 寝室の室温が下がっていく 30 分の記録（途中で一度戻る）
//   shared/home/house_v1.json                      模擬の家（機器・場面・自動実行・履歴の初期の行）
//   src/blocks/ui/ext/p10/icons-data.js            家電の記号（Lucide の一部。土台の記号表に無い物）
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = 'home_control';
const started = '2026-12-13T07:40:00+09:00';

function writeRec(name, rec) {
  const f = join(root, 'fixtures', 'rec', APP, `${name}.json`);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(rec));
  console.log(`${f}  ${(JSON.stringify(rec).length / 1024).toFixed(0)}KB  ラベル ${rec.labels.length}`);
}

/** 押した録画。target は dev:<機器の slug> / scene:<場面の slug> / undo */
function taps() {
  const samples = [
    { t: 1000, target: 'dev:liv_light' },     // 照明を消す
    { t: 1080, target: 'dev:liv_light' },     // 送信中の連打（送らない）
    { t: 3000, target: 'dev:liv_curtain' },   // カーテンを閉める
    { t: 5000, target: 'dev:liv_tv' },        // ハブが一度だけ応答しない → 元に戻る
    { t: 8000, target: 'dev:ent_light' },     // 応答なしの機器（送らず、理由を出す）
    { t: 10000, target: 'dev:bed_aircon' },   // 寝室のエアコンを入れる
  ];
  return {
    format: 'dodai-rec/1', app: APP, name: 'taps', started_at: started, duration_ms: 14000,
    streams: { touch: { kind: 'touch', samples } },
    labels: [
      { t: 1000, text: 'リビングの照明', kind: 'tap' }, { t: 1080, text: 'もう一回押しちゃった', kind: 'tap' },
      { t: 3000, text: 'カーテン', kind: 'tap' }, { t: 5000, text: 'テレビ、点かない', kind: 'tap' },
      { t: 8000, text: '玄関は反応しない', kind: 'tap' }, { t: 10000, text: '寝室のエアコン', kind: 'tap' },
    ],
  };
}

function sceneUndo() {
  return {
    format: 'dodai-rec/1', app: APP, name: 'scene_undo', started_at: started, duration_ms: 9000,
    streams: { touch: { kind: 'touch', samples: [{ t: 1000, target: 'scene:goodnight' }, { t: 3000, target: 'undo' }] } },
    labels: [{ t: 1000, text: 'おやすみ', kind: 'tap' }, { t: 3000, text: 'やっぱり取り消す', kind: 'tap' }],
  };
}

/** 寝室の温湿度計（bed_climate）の 30 分。18℃ を 4 分で下回り、7 分で一度 18.1℃ に戻る（続いた時間はやり直し）。
 *  9 分から下回り続け、19 分で暖房が入る想定。その後は暖房で上がる（家の実際の記録の形） */
function bedroomCooling() {
  const samples = [];
  let seed = 3;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let s = 0; s <= 30 * 60; s += 10) {
    const m = s / 60;
    let temp;
    if (m < 4) temp = 18.4 - m * 0.11;
    else if (m < 6) temp = 17.96 - (m - 4) * 0.02;
    else if (m < 7.5) temp = 17.92 + (m - 6) * 0.13;          // 戸を開けて少し戻る
    else if (m < 9) temp = 18.12 - (m - 7.5) * 0.12;
    else if (m < 19) temp = 17.94 - (m - 9) * 0.03;
    else temp = 17.64 + (1 - Math.exp(-(m - 19) / 9)) * 4.2; // 暖房で上がる
    const noise = (rnd() - 0.5) * 0.02;
    const hum = 52 - (m > 19 ? (m - 19) * 0.6 : 0) + (rnd() - 0.5) * 0.4;
    samples.push({ t: s * 1000, dev: 'bed_climate', temp: Math.round((temp + noise) * 100) / 100, hum: Math.round(hum * 10) / 10 });
  }
  return {
    format: 'dodai-rec/1', app: APP, name: 'bedroom_cooling', started_at: started, duration_ms: 30 * 60 * 1000,
    streams: { climate: { kind: 'climate', samples } },
    labels: [{ t: 18.5 * 60000, text: '寒くなったので暖房が入った', kind: 'auto_fire' }],
  };
}

// ---- 記号（Lucide の icon-nodes.json から、使う物だけ）----
const ICONS = [
  'lightbulb', 'lightbulb-off', 'air-vent', 'blinds', 'tv', 'plug', 'droplets', 'heater', 'lock', 'lock-open', 'monitor', 'monitor-off',
  'thermometer', 'thermometer-snowflake', 'house', 'moon', 'door-open', 'power', 'snowflake', 'flame', 'sun', 'sun-snow', 'wind', 'fan', 'speaker', 'monitor-speaker', 'thermometer-sun',
  'clock', 'chevron-right', 'chevron-up', 'chevron-down', 'chevron-left', 'triangle-exclamation-point', 'wifi-off', 'router', 'refresh-cw',
  'undo-2', 'camera', 'scan', 'check', 'circle-check', 'circle-x', 'cloud', 'bluetooth', 'hand', 'zap', 'volume-2', 'volume-1', 'volume-x',
  'list', 'log-in', 'arrow-left', 'eye', 'timer', 'map-pin', 'list-checks', 'minus', 'plus', 'x', 'info', 'bell', 'circle-dot',
  'radio-tower', 'image', 'shield-check', 'smartphone', 'pointer', 'ellipsis', 'layout-grid', 'circle-question-mark', 'calendar-clock', 'house-plug',
  'sunrise', 'link-off', 'rotate-ccw-clock', 'battery-low', 'circle-pause', 'arrow-up-down', 'workflow', 'cpu',
];
function icons() {
  const nodes = JSON.parse(readFileSync(join(root, 'node_modules', 'lucide-static', 'icon-nodes.json'), 'utf8'));
  const out = {}, missing = [];
  for (const n of ICONS) { if (nodes[n]) out[n] = nodes[n].map(([tag, attrs]) => [tag, Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== 'key'))]); else missing.push(n); }
  const f = join(root, 'src', 'blocks', 'ui', 'ext', 'p10', 'icons-data.js');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, '// 自動生成（tools/fixtures/p10.mjs）。Lucide Icons（ISC/MIT）https://lucide.dev の記号の一部。手で直さない。\n' +
    '// 土台の記号表（src/ui/icon-map.js）に家電の記号が入ったら、こちらは消す（REQUESTS.md）。\nexport const P10_ICONS = ' + JSON.stringify(out) + ';\n');
  console.log(`${f}  記号 ${Object.keys(out).length} 個`, missing.length ? `無い: ${missing.join(', ')}` : '');
}


// ---- 模擬の家（shared/home/house_v1.json）。機器・場面・自動実行・昨夜からの履歴 ----
function house() {
  const T = (s) => Date.parse(`2026-12-${s}:00+09:00`);
  const dev = (pos, slug, name, room, kind, driver, state, o = {}) => ({ pos, slug, name, room, kind, driver, tile: o.tile || 's', reach: o.reach || 'ok', state, spec: o.spec || {} });
  const devices = [
    dev(5, 'liv_climate', 'リビングの温湿度', 'リビング', 'sensor', 'switchbot_cloud', { temp: 20.6, hum: 44 }, { tile: 'l' }),
    dev(1, 'liv_light', '照明', 'リビング', 'light', 'switchbot_cloud', { power: true, level: 80, ct: 3500 }),
    dev(2, 'liv_aircon', 'エアコン', 'リビング', 'aircon', 'switchbot_cloud', { power: true, mode: 'heat', set: 22 }, { spec: { ir: true, est: true } }),
    dev(3, 'liv_curtain', 'カーテン', 'リビング', 'curtain', 'switchbot_ble', { pos: 100 }),
    dev(4, 'liv_tv', 'テレビ', 'リビング', 'tv', 'switchbot_cloud', { power: false }, { spec: { ir: true, est: true, fail_first: 1, keys: ['電源', '音量＋', '音量−', 'チャンネル＋', 'チャンネル−', '入力切替', '消音'] } }),
    dev(6, 'bed_climate', '寝室の温湿度', '寝室', 'sensor', 'switchbot_cloud', { temp: 18.4, hum: 52 }, { tile: 'w' }),
    dev(7, 'bed_light', '照明', '寝室', 'light', 'homekit', { power: false, level: 30, ct: 2700 }),
    dev(8, 'bed_aircon', 'エアコン', '寝室', 'aircon', 'switchbot_cloud', { power: false, mode: 'heat', set: 20 }, { spec: { ir: true, est: true } }),
    dev(9, 'bed_heater', 'ヒーター', '寝室', 'heater', 'switchbot_cloud', { power: false }, { spec: { plug: true, watt: 1200 } }),
    dev(10, 'desk_pc', 'PC', '書斎', 'pc', 'pc_agent', { power: 'on', locked: false, vol: 30 }),
    dev(11, 'desk_light', 'デスクライト', '書斎', 'light', 'homekit', { power: false, level: 100, ct: 5000 }),
    dev(12, 'ent_light', '照明', '玄関', 'light', 'switchbot_cloud', { power: false, level: 100 }, { reach: 'unreachable', spec: { hub: '玄関のハブ', last_seen: T('13T05:12') } }),
    dev(13, 'ent_lock', '鍵', '玄関', 'lock', 'switchbot_ble', { locked: true }, { spec: { battery: 64 } }),
  ];
  const scenes = [
    { pos: 1, slug: 'come_home', name: '帰宅', icon: 'house', actions: [{ dev: 'ent_light', set: { power: true } }, { dev: 'liv_light', set: { power: true, level: 80 } }, { dev: 'liv_aircon', set: { power: true, mode: 'heat', set: 22 } }] },
    { pos: 2, slug: 'goodnight', name: 'おやすみ', icon: 'moon', actions: [{ dev: '*light', set: { power: false } }, { dev: 'liv_aircon', set: { power: false } }, { dev: 'liv_tv', set: { power: false } }, { dev: 'liv_curtain', set: { pos: 0 } }, { dev: 'bed_aircon', set: { power: true, mode: 'heat', set: 20 } }, { dev: 'ent_lock', set: { locked: true } }] },
    { pos: 3, slug: 'leave', name: '外出', icon: 'door.left.hand.open', actions: [{ dev: '*all', set: { power: false } }, { dev: 'ent_lock', set: { locked: true } }] },
    { pos: 4, slug: 'all_off', name: 'すべて消す', icon: 'lightbulb.slash', actions: [{ dev: '*light', set: { power: false } }] },
  ];
  const wk = ['mon', 'tue', 'wed', 'thu', 'fri'];
  const automations = [
    { pos: 1, name: '朝の暖房', trigger: { kind: 'time', at: '06:50', days: wk }, action: { dev: 'liv_aircon', set: { power: true, mode: 'heat', set: 22 } }, enabled: true, last_run: T('11T06:50') },
    { pos: 2, name: '帰ってきたら', trigger: { kind: 'arrive' }, action: { scene: 'come_home' }, enabled: true, last_run: T('12T18:42') },
    { pos: 3, name: '寝室が冷えたら暖房', trigger: { kind: 'temp', dev: 'bed_climate', below: 18, for_min: 10 }, action: { dev: 'bed_aircon', set: { power: true, mode: 'heat', set: 20 } }, enabled: true, last_run: T('10T05:31') },
    { pos: 4, name: '夜のおやすみ', trigger: { kind: 'time', at: '23:30', days: [] }, action: { scene: 'goodnight' }, enabled: false },
  ];
  const cmd = (at, dev, name, what, o = {}) => ({ created_at: T(at), updated_at: T(at), dev, name, what, status: o.status || 'ok', source: o.source || 'tap', via: o.via || 'クラウド', reason: o.reason || null, scene: o.scene || null, auto: o.auto || null, why: o.why || null, ms: o.ms ?? 900 });
  const commands = [
    cmd('12T18:42', 'ent_light', '玄関の照明', '点ける', { source: 'auto', auto: '帰ってきたら', scene: '帰宅', why: '家に近づいた（200m）', status: 'failed', reason: '玄関のハブが応答しませんでした' }),
    cmd('12T18:42', 'liv_light', 'リビングの照明', '点ける', { source: 'auto', auto: '帰ってきたら', scene: '帰宅', why: '家に近づいた（200m）' }),
    cmd('12T18:42', 'liv_aircon', 'リビングのエアコン', '暖房22℃で入れる', { source: 'auto', auto: '帰ってきたら', scene: '帰宅', why: '家に近づいた（200m）', via: '赤外線（ハブ経由）', ms: 1180 }),
    cmd('12T21:05', 'liv_tv', 'リビングのテレビ', '点ける', { via: '赤外線（ハブ経由）', ms: 1220 }),
    cmd('12T22:10', 'liv_tv', 'リビングのテレビ', '消す', { status: 'failed', via: '赤外線（ハブ経由）', reason: 'リビングのハブが応答しませんでした', ms: 8000 }),
    cmd('12T22:10', 'liv_tv', 'リビングのテレビ', '消す', { source: 'retry', via: '赤外線（ハブ経由）', ms: 1150 }),
    cmd('12T23:41', 'liv_light', 'リビングの照明', '消す', { source: 'scene', scene: 'おやすみ' }),
    cmd('12T23:41', 'liv_aircon', 'リビングのエアコン', '止める', { source: 'scene', scene: 'おやすみ', via: '赤外線（ハブ経由）', ms: 1160 }),
    cmd('12T23:41', 'liv_curtain', 'リビングのカーテン', '閉める', { source: 'scene', scene: 'おやすみ', via: 'Bluetooth', ms: 1420 }),
    cmd('12T23:42', 'bed_aircon', '寝室のエアコン', '暖房20℃で入れる', { source: 'scene', scene: 'おやすみ', via: '赤外線（ハブ経由）', ms: 1130 }),
    cmd('13T06:58', 'liv_curtain', 'リビングのカーテン', '開ける', { via: 'Bluetooth', ms: 1380 }),
    cmd('13T07:02', 'liv_light', 'リビングの照明', '点ける', {}),
    cmd('13T07:05', 'liv_aircon', 'リビングのエアコン', '暖房22℃で入れる', { via: '赤外線（ハブ経由）', ms: 1170 }),
    cmd('13T07:31', 'desk_pc', '書斎のPC', '起こす', { via: 'PC の常駐ソフト', ms: 650 }),
  ];
  const automation_runs = [
    { created_at: T('10T05:31'), name: '寝室が冷えたら暖房', why: '寝室の温湿度が18℃を下回って10分続いた（17.8℃）', result: '寝室のエアコンを暖房20℃で入れた' },
    { created_at: T('11T06:50'), name: '朝の暖房', why: '平日 06:50', result: 'リビングのエアコンを暖房22℃で入れた' },
    { created_at: T('12T18:42'), name: '帰ってきたら', why: '家に近づいた（200m）', result: '帰宅を実行（1件は応答なし）' },
  ];
  const pack = {
    about: 'ペルソナ 10（家電操作）の模擬の家。機器 13・場面 4・自動実行 4 と、昨夜からの操作の履歴。時刻は 2026-12-13 07:40 を今とした値',
    tables: { devices, scenes, automations, commands, automation_runs },
    labels: { name: '名前', room: '部屋', what: '操作', status: '結果', via: '経路' },
  };
  const f = join(root, 'shared', 'home', 'house_v1.json');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(pack, null, 1));
  console.log(`${f}  機器 ${devices.length}`);
}

export default function makeP10() {
  house();
  writeRec('taps', taps());
  writeRec('scene_undo', sceneUndo());
  writeRec('bedroom_cooling', bedroomCooling());
  icons();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) makeP10();
