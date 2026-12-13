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
    primary: (s) => (s.power === 'on' ? { set: { power: 'sleep' }, what: 'スリープ' } : s.power === 'sleep' ? { set: { power: 'on', locked: true }, what: '起こす' } : { set: { power: 'on', locked: true }, what: '起動する' }),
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
  let delay = 0;   // 「待つ」手順（{wait: 秒}）の後の命令は、その分だけ遅らせる
  for (const a of actions || []) {
    if (a.wait) { delay += Number(a.wait) || 0; continue; }
    const targets = a.dev === '*light' ? devices.filter((d) => d.kind === 'light') : a.dev === '*all' ? devices.filter((d) => ['light', 'tv', 'aircon', 'audio', 'heater'].includes(d.kind)) : devices.filter((d) => d.slug === a.dev);
    for (const d of targets) {
      const s = d.state || {};
      const set = {};
      for (const [k, v] of Object.entries(a.set)) if (s[k] !== v) set[k] = v;
      if (Object.keys(set).length) out.push({ dev: d, set, delay });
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
  if (tr.kind === 'temp') {
    const u = tr.metric === 'hum' ? '%' : '℃', who = tr.metric === 'hum' ? `${devName(tr.dev).replace(/の温湿度$/, '')}の湿度` : devName(tr.dev);
    return `${who}が${tr.below != null ? `${tr.below}${u}を下回って` : `${tr.above}${u}を上回って`}${tr.for_min}分続いたら`;
  }
  return '';
}

/** 7 日の室温の幅（日ごとの最低〜最高）。syntheticDay の形を日ごとに少しずらして作る（模擬） */
export function syntheticWeek(slug, now, cur) {
  const days = [];
  const end = new Date(now); end.setHours(23, 59, 0, 0);
  for (let i = 6; i >= 0; i--) {
    const pts = syntheticDay(slug, end.getTime() - i * 86400000, i === 0 ? cur : null).filter((p) => p.t <= now);
    const shift = Math.sin(i * 2.3 + slug.length) * 0.6;
    const ts = pts.map((p) => p.temp + (i ? shift : 0));
    if (!i && cur?.temp != null) ts.push(cur.temp);
    if (!ts.length) continue;
    const d = new Date(end.getTime() - i * 86400000);
    days.push({ label: i === 0 ? '今日' : ['日', '月', '火', '水', '木', '金', '土'][d.getDay()], lo: r1(Math.min(...ts)), hi: r1(Math.max(...ts)) });
  }
  return days;
}

/** 状態の鮮度（最後に値が届いてから）。30 分を超えたら stale */
export function freshness(at, now) {
  if (at == null) return { text: '不明', stale: true };
  const m = Math.floor((now - at) / 60000);
  return { text: m < 1 ? '今' : m < 60 ? `${m}分前` : `${Math.floor(m / 60)}時間前`, stale: m > 30 };
}

// ---------- 場面の中身 ----------
/** 場面に入れられる操作（機器の種類ごと）。危険な操作（暖房器具を入れる・解錠・シャットダウン）は入れない */
export function sceneOptions(dev) {
  const o = (label, set) => ({ label, set });
  switch (dev.kind) {
    case 'light': return [o('点ける', { power: true }), o('消す', { power: false }), o('明るさ30%で点ける', { power: true, level: 30 })];
    case 'aircon': return [o('暖房20℃で入れる', { power: true, mode: 'heat', set: 20 }), o('冷房26℃で入れる', { power: true, mode: 'cool', set: 26 }), o('止める', { power: false })];
    case 'curtain': return [o('開ける', { pos: 100 }), o('閉める', { pos: 0 })];
    case 'tv': return [o('点ける', { power: true }), o('消す', { power: false })];
    case 'audio': return [o('電源を入れる', { power: true }), o('電源を切る', { power: false })];
    case 'heater': return [o('切る', { power: false })];
    case 'lock': return [o('施錠', { locked: true })];
    case 'pc': return [o('スリープ', { power: 'sleep' }), o('画面をロック', { locked: true })];
    default: return [];
  }
}

/** 場面の 1 手順を文に（一覧の小見出し・編集の行） */
export function stepText(a, devices) {
  if (a.wait) return `${a.wait}秒待つ`;
  if (a.dev === '*light') return a.set.power ? '照明をすべて点ける' : '照明をすべて消す';
  if (a.dev === '*all') return '家電をすべて切る';
  const d = devices.find((x) => x.slug === a.dev);
  return d ? `${fullName(d)}を${describe(d, a.set, {})}` : '（外した機器）';
}

// ---------- 声の操作 ----------
const KIND_WORDS = [['デスクライト', 'light'], ['照明', 'light'], ['電気', 'light'], ['ライト', 'light'], ['エアコン', 'aircon'], ['暖房', 'aircon'], ['冷房', 'aircon'], ['カーテン', 'curtain'], ['テレビ', 'tv'], ['オーディオ', 'audio'], ['ヒーター', 'heater'], ['鍵', 'lock'], ['カギ', 'lock'], ['PC', 'pc'], ['パソコン', 'pc']];
const zen2han = (s) => s.replace(/[０-９Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));

/**
 * 話した文を操作の意図に直す（模擬。本物は端末内の音声認識＋端末内の小さな言語モデル）。
 * 返り値: {type:'set', dev, set, what, keep} | {type:'scene', scene} | {type:'ask', sensors} | {type:'ambiguous', kind, word, candidates, set?} |
 *         {type:'danger', dev, what} | {type:'unknown'}
 */
export function parseVoice(text, devices, scenes = []) {
  const t = zen2han(String(text || '')).replace(/[\s「」。、？?！!]/g, '');
  if (!t) return { type: 'unknown' };
  const room = ROOMS.find((r) => t.includes(r)) || null;
  // 状態を聞く（何度・湿度）
  if (/何度|温度は|湿度は|寒い[かの]|暑い[かの]/.test(t)) {
    const sensors = devices.filter((d) => d.kind === 'sensor' && (!room || d.room === room));
    return sensors.length ? { type: 'ask', sensors } : { type: 'unknown' };
  }
  const kw = KIND_WORDS.find(([w]) => t.includes(w));
  // 場面（機器の言葉が無い時だけ）
  if (!kw) { const sc = scenes.find((s) => t.includes(s.name)); return sc ? { type: 'scene', scene: sc } : { type: 'unknown' }; }
  const [word, kind] = kw;
  let cands = devices.filter((d) => d.kind === kind && (!room || d.room === room) && (word !== 'デスクライト' || d.name === 'デスクライト'));
  if (!cands.length) return { type: 'unknown' };
  const num = /(\d{1,3})(度|℃|%|パーセント)/.exec(t);
  const off = /消して|消す|切って|切る|止めて|止める|オフ/.test(t);
  const onW = /つけて|点けて|入れて|オン|つける|点ける/.test(t);
  const intent = (d) => {
    const s = d.state || {};
    const set = {};
    if (kind === 'aircon') {
      if (/冷房/.test(t)) set.mode = 'cool'; else if (/暖房/.test(t)) set.mode = 'heat'; else if (/除湿/.test(t)) set.mode = 'dry';
      if (num) set.set = Math.max(16, Math.min(30, Number(num[1])));
      if (off) return { set: { power: false } };
      if (onW || !s.power) set.power = true;
      return Object.keys(set).length ? { set, keep: s.power && !set.mode ? `${MODES[s.mode] || ''}のまま` : '' } : null;
    }
    if (kind === 'light') {
      if (off) return { set: { power: false } };
      if (num) return { set: { power: true, level: Math.max(1, Math.min(100, Number(num[1]))) } };
      if (/暗く/.test(t)) return { set: { power: true, level: 30 } };
      if (/明るく/.test(t)) return { set: { power: true, level: 100 } };
      if (onW) return { set: { power: true } };
      return null;
    }
    if (kind === 'curtain') return /閉め/.test(t) ? { set: { pos: 0 } } : /開け/.test(t) ? { set: { pos: 100 } } : null;
    if (kind === 'lock') return /開け|解錠/.test(t) ? { danger: true, set: { locked: false } } : /閉め|かけ|施錠/.test(t) ? { set: { locked: true } } : null;
    if (kind === 'heater') return off ? { set: { power: false } } : onW ? { danger: true, set: { power: true } } : null;
    if (kind === 'pc') return /シャットダウン|電源を切/.test(t) ? { danger: true, set: { power: 'off' } } : /スリープ|寝かせ/.test(t) ? { set: { power: 'sleep' } } : /ロック/.test(t) ? { set: { locked: true } } : /起こ|起動/.test(t) ? { set: { power: 'on', locked: true } } : null;
    if (kind === 'audio' && num) return { set: { vol: Number(num[1]) } };
    return off ? { set: { power: false } } : onW ? { set: { power: true } } : null;
  };
  const probe = intent(cands[0]);
  if (!probe) return { type: 'unknown' };
  if (cands.length > 1) return { type: 'ambiguous', kind, word, candidates: cands, text: t };
  const d = cands[0];
  if (probe.danger) return { type: 'danger', dev: d, set: probe.set, what: describe(d, probe.set) };
  return { type: 'set', dev: d, set: probe.set, what: describe(d, probe.set), keep: probe.keep || '' };
}

/** 曖昧だった時に、選んだ機器で意図を作り直す */
export function resolveVoice(text, dev) { return parseVoice(text, [dev]); }
