// ペルソナ 10（家電操作）の機器の模型。処理系（device_control・device_event）と画面（タイル・詳細）が共に使う。DOM は使わない。
// 機器の状態は devices.state（json）に持つ。種類ごとに「押した時の 1 動作」「状態の文」「危険な操作」を決める。

export const ROOMS = ['リビング', '寝室', '書斎', '玄関'];
export const MODES = { heat: '暖房', cool: '冷房', dry: '除湿', fan: '送風', auto: '自動' };
export const ROUTE = { switchbot_cloud: 'クラウド', switchbot_ble: 'Bluetooth', homekit: 'ホーム（家の中）', pc_agent: 'PC の常駐ソフト', ir: '赤外線（ハブ経由）' };
// 経路ごとの応答の速さ（ms）。実機の目安: 家の中 0.3〜0.5 秒、クラウド 1 秒前後、赤外線はハブ経由で 1 秒強
export const LATENCY = { homekit: 450, switchbot_cloud: 950, switchbot_ble: 1400, pc_agent: 700, ir: 1150 };

const r1 = (v) => Math.round(v * 10) / 10;
export const fmtTemp = (v) => (v == null ? '—' : `${r1(v).toFixed(1)}℃`);

/** 種類ごとの決まり。icon は意味アイコン名（SF Symbols の名前。p10 の記号表で Lucide に対応） */
export const KIND = {
  light: {
    icon: 'lightbulb', iconOff: 'lightbulb.slash',
    on: (s) => !!s.power,
    text: (s) => (s.power ? `オン ${s.level ?? 100}%` : 'オフ'),
    primary: (s) => ({ set: { power: !s.power }, what: s.power ? '消す' : '点ける' }),
  },
  aircon: {
    icon: 'air.conditioner',
    on: (s) => !!s.power,
    text: (s) => (s.power ? `${MODES[s.mode] || ''} ${s.set}℃` : 'オフ'),
    primary: (s) => ({ set: { power: !s.power }, what: s.power ? '止める' : `${MODES[s.mode] || ''}${s.set}℃で入れる` }),
  },
  curtain: {
    icon: 'blinds',
    on: (s) => (s.pos ?? 0) > 50,
    text: (s) => ((s.pos ?? 0) >= 95 ? '開いている' : (s.pos ?? 0) <= 5 ? '閉まっている' : `${s.pos}%開`),
    primary: (s) => ((s.pos ?? 0) > 50 ? { set: { pos: 0 }, what: '閉める' } : { set: { pos: 100 }, what: '開ける' }),
  },
  tv: {
    icon: 'tv',
    on: (s) => !!s.power,
    text: (s) => (s.power ? 'オン' : 'オフ'),
    primary: (s) => ({ set: { power: !s.power }, what: s.power ? '消す' : '点ける' }),
  },
  audio: {
    icon: 'hifispeaker',
    on: (s) => !!s.power,
    text: (s) => (s.power ? `オン 音量${s.vol ?? 12}` : 'オフ'),
    primary: (s) => ({ set: { power: !s.power }, what: s.power ? '電源を切る' : '電源を入れる' }),
  },
  // 暖房器具のプラグ: 入れるのは危険な操作（詳細で長押し）。切るのはすぐ
  heater: {
    icon: 'heater', danger: 'on',
    on: (s) => !!s.power,
    text: (s) => (s.power ? 'オン' : 'オフ'),
    primary: (s) => (s.power ? { set: { power: false }, what: '切る' } : null),
  },
  // 鍵: 施錠はすぐ、解錠は詳細で長押し
  lock: {
    icon: 'lock', iconOff: 'lock.open', danger: 'unlock',
    on: (s) => !s.locked,
    text: (s) => (s.locked ? '施錠中' : '解錠中'),
    primary: (s) => (s.locked ? null : { set: { locked: true }, what: '施錠する' }),
  },
  // PC: 押すとスリープ／起こす。シャットダウンは詳細で長押し
  pc: {
    icon: 'desktopcomputer', iconOff: 'desktopcomputer.slash',
    on: (s) => s.power === 'on',
    text: (s) => (s.power === 'off' ? '電源オフ' : s.power === 'sleep' ? 'スリープ中' : s.locked ? 'ロック中' : '使用中'),
    primary: (s) => (s.power === 'on' ? { set: { power: 'sleep' }, what: 'スリープ' } : s.power === 'sleep' ? { set: { power: 'on', locked: true }, what: '起こす' } : { set: { power: 'on', locked: true }, what: '起動（Wake on LAN）' }),
  },
  sensor: {
    icon: 'thermometer',
    on: () => false,
    text: (s) => `${fmtTemp(s.temp)}　${s.hum == null ? '—' : Math.round(s.hum)}%`,
    primary: () => null,
  },
};

export function kindOf(dev) { return KIND[dev?.kind] || KIND.light; }
export function fullName(dev) { return dev.name.startsWith(dev.room) || dev.kind === 'sensor' ? dev.name : `${dev.room}の${dev.name}`; }
export function route(dev) { return dev.spec?.ir ? 'ir' : dev.driver; }
export function latencyOf(dev) { return LATENCY[route(dev)] ?? 900; }

/** 状態の変化を短い日本語に（履歴・トースト）。set は変える値だけ */
export function describe(dev, set, before = dev.state || {}) {
  const k = dev.kind;
  if (k === 'aircon' && set.power === true && (set.mode || set.set != null)) return `${MODES[set.mode ?? before.mode] || ''}${set.set ?? before.set}℃で入れる`;
  if (k === 'light' && set.power === true && set.level != null && Object.keys(set).length === 2) return `明るさ ${set.level}%で点ける`;
  if ('power' in set && Object.keys(set).length === 1) {
    if (k === 'pc') return { sleep: 'スリープ', on: before.power === 'sleep' ? '起こす' : '起動', off: 'シャットダウン' }[set.power] || '操作';
    if (k === 'aircon') return set.power ? `${MODES[before.mode] || ''}${before.set}℃で入れる` : '止める';
    if (k === 'heater') return set.power ? '入れる' : '切る';
    if (k === 'audio') return set.power ? '電源を入れる' : '電源を切る';
    return set.power ? '点ける' : '消す';
  }
  if ('locked' in set && k === 'lock') return set.locked ? '施錠' : '解錠';
  if ('pos' in set) return set.pos >= 95 ? '開ける' : set.pos <= 5 ? '閉める' : `${set.pos}%まで開ける`;
  if ('level' in set) return `明るさ ${set.level}%`;
  if ('ct' in set) return `色 ${set.ct}K`;
  if ('set' in set) return `設定 ${set.set}℃`;
  if ('mode' in set) return `${MODES[set.mode]}に切り替え${set.power ? 'て入れる' : ''}`;
  if ('vol' in set) return `音量 ${set.vol}`;
  if ('locked' in set) return set.locked ? '画面をロック' : 'ロックを解く';
  if ('key' in set) return `「${set.key}」を送る`;
  return '操作';
}

/** 場面の中身（scenes.actions）を、今の状態から実際に変わる命令だけにする */
export function sceneCommands(actions, devices) {
  const out = [];
  for (const a of actions || []) {
    const targets = a.dev === '*light' ? devices.filter((d) => d.kind === 'light') : a.dev === '*all' ? devices.filter((d) => ['light', 'tv', 'aircon', 'audio', 'heater'].includes(d.kind)) : devices.filter((d) => d.slug === a.dev);
    for (const d of targets) {
      const s = d.state || {};
      const set = {};
      for (const [k, v] of Object.entries(a.set)) if (s[k] !== v) set[k] = v;
      if (Object.keys(set).length) out.push({ dev: d, set });
    }
  }
  return out;
}

/** 部屋の模擬: 室温は外気（冬の朝 6℃）とエアコンの設定に引かれる。1 分あたりの変化 */
export function roomDrift(temp, { aircon, outdoor = 6, sunny = 0 }) {
  if (aircon?.power) {
    const target = aircon.mode === 'cool' ? aircon.set : aircon.mode === 'heat' ? aircon.set : temp;
    return (target - temp) * 0.06;
  }
  return (outdoor + 10 - temp) * 0.006 + sunny * 0.02; // 断熱された家: 外気+10℃ くらいへゆっくり
}

/** 24 時間の室温の記録（模擬）。部屋ごとに形を変える。now は壁の時刻、返り値は 30 分刻み */
export function syntheticDay(slug, now, cur) {
  const pts = [];
  const seed = [...slug].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  for (let i = 48; i >= 0; i--) {
    const t = now - i * 30 * 60000;
    const hr = new Date(t).getHours() + new Date(t).getMinutes() / 60;
    let base;
    const night = (hr - 23.6 + 24) % 24;          // おやすみ（23:41）からの時間
    if (slug.startsWith('liv')) {
      if (night < 7.45) base = 14.4 + (21.7 - 14.4) * Math.exp(-night / 2.6);          // 暖房を止めて冷えていく
      else if (hr < 9) base = 14.5 + (21.8 - 14.5) * (1 - Math.exp(-(hr - 7.08) / 0.45)); // 7:05 に暖房
      else base = 21.6 + Math.sin(((hr - 9) / 14.6) * Math.PI) * 0.8;
    } else {
      if (night < 0.1) base = 18.0;
      else if (night < 6.9) base = 18.0 + 1.9 * (1 - Math.exp(-night / 0.5));             // 暖房 20℃
      else if (night < 8.2) base = 19.9 - (night - 6.9) * 1.15;                             // 6:30 に止めて冷える
      else base = 18.4 + Math.sin(((hr - 8) / 15.6) * Math.PI) * 0.6;
    }
    const wob = Math.sin(i * 1.7 + seed) * 0.15;
    const hum = slug.startsWith('liv') ? 44 + Math.sin(i / 7 + seed) * 3 : 52 + Math.sin(i / 6 + seed) * 2;
    pts.push({ t, temp: r1(base + wob), hum: Math.round(hum) });
  }
  if (cur?.temp != null) { pts[pts.length - 1].temp = r1(cur.temp); if (cur.hum != null) pts[pts.length - 1].hum = Math.round(cur.hum); }
  return pts;
}

/** 自動実行の条件の文（一覧・履歴の「なぜ動いたか」） */
export function triggerText(tr, devName = (s) => s) {
  if (!tr) return '';
  if (tr.kind === 'time') {
    const days = tr.days?.length === 5 && !tr.days.includes('sat') && !tr.days.includes('sun') ? '平日' : tr.days?.length && tr.days.length < 7 ? tr.days.map((d) => ({ mon: '月', tue: '火', wed: '水', thu: '木', fri: '金', sat: '土', sun: '日' }[d])).join('') : '毎日';
    return `${days} ${tr.at}`;
  }
  if (tr.kind === 'arrive') return '家に近づいたら（200m）';
  if (tr.kind === 'leave') return '家から離れたら';
  if (tr.kind === 'temp') return `${devName(tr.dev)}が${tr.below != null ? `${tr.below}℃を下回って` : `${tr.above}℃を上回って`}${tr.for_min}分続いたら`;
  return '';
}
