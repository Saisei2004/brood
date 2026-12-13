// 写真編集（p05）の手順（レシピ）の型。Node でも動く（DOM を使わない）。
// 手順は非破壊: 元の写真は変えず、手順の列から毎回描き直す。1 つずつ外せる・消せる。
//
// 手順の種類（kind）
//   auto    自動補正         params: {exposure, contrast, highlights, shadows, saturation, warmth}
//   adjust  調整（1 つの値）  key, value（-100〜100。exposure だけ -100〜100 を ±2 段に読む）
//   filter  フィルタ          name, amount（0〜1）
//   geom    切り抜き・回転     aspect（'free'|'1:1'|'4:5'|'3:4'|'16:9'）, straighten（度）, quarter（0〜3）, flip（真偽）
//   subject 人の切り抜き       bg（'keep'|'blur'|'mono'|'clear'）
//   erase   消去              targets（['p1','p2']）
//   local   部分補正          region（'sky'|'subject'|'background'|'radial'|'brush'）, shape, params, source（'hand'|'ai'）
//   curve   トーンカーブ       points（[[x,y]…] 0..1。両端を含む 5 点。中の 3 点の y だけ動かす）
//   text    文字              text, x, y（出力の uv 0..1）, size（写真の短辺に対する比）, font, color, style（'outline'|'shadow'|'band'|'none'）
// 手順は at（壁の時計 ms）を持つ（記録の画面が日ごとに数える）。

export const ADJUST_KEYS = [
  { key: 'exposure', label: '明るさ' },
  { key: 'contrast', label: 'コントラスト' },
  { key: 'highlights', label: 'ハイライト' },
  { key: 'shadows', label: '影' },
  { key: 'saturation', label: '彩度' },
  { key: 'warmth', label: '暖かさ' },
  { key: 'tint', label: '色合い' },
  { key: 'vignette', label: '周辺光量' },
];
export const ADJUST_LABEL = Object.fromEntries(ADJUST_KEYS.map((a) => [a.key, a.label]));

/** トーンカーブ: 既定の 5 点（直線）。中の 3 点（影・中間・明るい所）の y だけを動かす */
export const CURVE_X = [0, 0.25, 0.5, 0.75, 1];
export const CURVE_LINE = CURVE_X.map((x) => [x, x]);
export const CURVE_POINT_LABEL = ['', '暗い所', '中間', '明るい所', ''];
export function isLinearCurve(points) { return !points || points.every(([x, y]) => Math.abs(x - y) < 0.004); }
/** 単調な 3 次の補間（Fritsch–Carlson）で 0..1 の x の y を返す関数 */
export function curveFn(points) {
  const P = (points || CURVE_LINE).slice().sort((a, b) => a[0] - b[0]);
  const n = P.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= P[0][0]) return P[0][1];
    if (x >= P[n - 1][0]) return P[n - 1][1];
    let i = 0; while (x > P[i + 1][0]) i++;
    const hh = P[i + 1][0] - P[i][0], t = (x - P[i][0]) / hh, t2 = t * t, t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * P[i][1] + (t3 - 2 * t2 + t) * hh * m[i] + (-2 * t3 + 3 * t2) * P[i + 1][1] + (t3 - t2) * hh * m[i + 1];
    return Math.max(0, Math.min(1, y));
  };
}

/** 文字: 書体・色・見せ方 */
export const TEXT_FONTS = [
  { key: 'round', label: '丸ゴシック', css: '"Hiragino Maru Gothic ProN", "Zen Maru Gothic", "M PLUS Rounded 1c", "BIZ UDPGothic", sans-serif', weight: 700 },
  { key: 'gothic', label: 'ゴシック', css: '"Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", "Meiryo", sans-serif', weight: 700 },
  { key: 'mincho', label: '明朝', css: '"Hiragino Mincho ProN", "Noto Serif JP", "Yu Mincho", "MS PMincho", serif', weight: 600 },
  { key: 'mono', label: '等幅', css: '"SF Mono", "Menlo", "Consolas", "BIZ UDGothic", monospace', weight: 600 },
];
export const TEXT_COLORS = [
  { key: 'white', label: '白', css: '#FFFFFF' },
  { key: 'black', label: '黒', css: '#111111' },
  { key: 'cream', label: '生成り', css: '#F4E7C8' },
  { key: 'coral', label: '朱', css: '#F05A3C' },
  { key: 'sea', label: '藍', css: '#1F4E8C' },
];
export const TEXT_STYLES = [{ key: 'outline', label: '縁取り' }, { key: 'shadow', label: '影' }, { key: 'band', label: '帯' }, { key: 'none', label: 'なし' }];
export const TEXT_DEFAULT = { text: '', x: 0.5, y: 0.82, size: 0.07, font: 'round', color: 'white', style: 'shadow' };

/** フィルタ。値は描画（gl.js）がそのまま使う */
export const FILTERS = [
  { name: 'none', label: '元の色' },
  { name: 'vivid', label: '鮮やか', sat: 0.32, contrast: 0.1, warm: 0.02 },
  { name: 'warm', label: '暖かい', warm: 0.22, sat: 0.08, tintS: [0.02, 0.0, -0.03], tintH: [0.04, 0.02, -0.04] },
  { name: 'cool', label: '涼しい', warm: -0.2, sat: -0.02, tintS: [-0.02, 0.0, 0.03] },
  { name: 'film', label: 'フィルム', sat: -0.12, contrast: -0.06, fade: 0.07, tintS: [-0.02, 0.03, 0.02], tintH: [0.05, 0.03, -0.03] },
  { name: 'dusk', label: '夕暮れ', warm: 0.16, sat: 0.05, contrast: 0.08, tintS: [0.0, -0.02, 0.06], tintH: [0.08, 0.03, -0.05] },
  { name: 'fade', label: '退色', sat: -0.3, contrast: -0.18, fade: 0.12 },
  { name: 'mono', label: '白黒', mono: 1, contrast: 0.08 },
  { name: 'mono_hard', label: '硬調白黒', mono: 1, contrast: 0.42, fade: -0.02 },
];
export const FILTER_LABEL = Object.fromEntries(FILTERS.map((f) => [f.name, f.label]));

export const ASPECTS = [
  { key: 'free', label: '自由' },
  { key: 'orig', label: '元の比' },
  { key: '1:1', label: '正方形' },
  { key: '4:5', label: '4:5' },
  { key: '3:4', label: '3:4' },
  { key: '16:9', label: '16:9' },
];

/** 写真ごとに分かっていること（描画の範囲と同じ。Node の試験と AI の模擬が使う） */
export const PHOTO_META = {
  beach_portrait: {
    hasSky: true, skyArea: 0.43, subjects: 1, passersby: ['p1', 'p2'], tilt: 2.3, scene: '海辺',
    auto: { exposure: 14, contrast: 16, highlights: -28, shadows: 14, saturation: 10, warmth: 6 },
    note: '空が白っぽく、水平が 2.3° 傾いています',
  },
  street_dusk: {
    hasSky: true, skyArea: 0.14, subjects: 1, passersby: ['p1'], tilt: 0, scene: '街角',
    auto: { exposure: 18, contrast: 8, highlights: -14, shadows: 30, saturation: 6, warmth: 0 },
    note: '影の側が暗く沈んでいます',
  },
  street_night: {
    hasSky: false, skyArea: 0, subjects: 1, passersby: ['p1'], tilt: 0, scene: '夜の通り',
    auto: { exposure: 30, contrast: 4, highlights: -20, shadows: 38, saturation: 0, warmth: -4 },
    note: '全体が暗く、粒が目立ちます',
  },
  park_tree: {
    hasSky: true, skyArea: 0.37, subjects: 0, passersby: ['p1'], tilt: 0, scene: '公園',
    auto: { exposure: 6, contrast: 12, highlights: -18, shadows: 8, saturation: 8, warmth: 4 },
    note: '明るさは整っています',
  },
};

/** カメラロールの残りの写真（範囲を持たない） */
export const GENERIC_META = {
  hasSky: false, skyArea: 0, subjects: 0, passersby: [], tilt: 0, scene: '写真',
  auto: { exposure: 8, contrast: 10, highlights: -12, shadows: 10, saturation: 6, warmth: 0 },
  note: '明るさと影を少し整えます',
};

// ---------------------------------------------------------------- 手順の名前（履歴の一覧に出す）
export function stepName(s) {
  switch (s.kind) {
    case 'auto': return '自動補正';
    case 'adjust': return `${ADJUST_LABEL[s.key] || s.key} ${signed(s.value)}`;
    case 'filter': return `${FILTER_LABEL[s.name] || s.name}${s.amount < 0.995 ? ` ${Math.round(s.amount * 100)}%` : ''}`;
    case 'geom': {
      const p = [];
      if (s.straighten) p.push(`水平 ${signedDeg(s.straighten)}`);
      if (s.quarter) p.push(`回転 ${s.quarter * 90}°`);
      if (s.flip) p.push('左右反転');
      if (s.aspect && s.aspect !== 'free' && s.aspect !== 'orig') p.push(`切り抜き ${s.aspect}`);
      return p.join('・') || '切り抜き';
    }
    case 'subject': return { blur: '背景をぼかす', mono: '背景を白黒に', clear: '背景を透明に', keep: '人を選ぶ' }[s.bg] || '人の切り抜き';
    case 'erase': return s.targets?.length > 1 ? `通行人を消す（${s.targets.length}人）` : '通行人を消す';
    case 'local': return s.name || `${REGION_LABEL[s.region] || '範囲'}を補正`;
    case 'curve': return 'トーンカーブ';
    case 'text': return `文字「${clip(s.text || '', 10)}」`;
    default: return s.kind;
  }
}
export const REGION_LABEL = { sky: '空', subject: '人物', background: '背景', radial: '円で囲んだ範囲', brush: '指で塗った範囲' };
const clip = (t, n) => { const a = [...String(t).replace(/\s+/g, ' ')]; return a.length > n ? `${a.slice(0, n).join('')}…` : a.join(''); };
const signed = (v) => (v > 0 ? `+${Math.round(v)}` : `${Math.round(v)}`).replace('-', '−');
const signedDeg = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}°`;
export { signed, signedDeg };

// ---------------------------------------------------------------- 手順の列 → 描画の状態
/** 有効な手順を順に重ねて、描画の状態を 1 つ作る */
export function compose(steps, { draft = null } = {}) {
  const st = {
    g: { exposure: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, warmth: 0, tint: 0, vignette: 0 },
    filter: { name: 'none', amount: 1 },
    geom: { aspect: 'free', straighten: 0, quarter: 0, flip: false },
    subject: 'none', erase: [], locals: [], curve: null, texts: [],
  };
  const slider = {};
  const extra = draft == null ? [] : Array.isArray(draft) ? draft : [draft];
  const list = [...steps.filter((s) => s.on !== false), ...extra];
  for (const s of list) {
    if (s.kind === 'auto') for (const [k, v] of Object.entries(s.params || {})) st.g[k] += v * (s.strength ?? 1);
    else if (s.kind === 'adjust') slider[s.key] = s.value;
    else if (s.kind === 'filter') st.filter = { name: s.name, amount: s.amount ?? 1 };
    else if (s.kind === 'geom') st.geom = { aspect: s.aspect ?? st.geom.aspect, straighten: s.straighten ?? 0, quarter: s.quarter ?? 0, flip: !!s.flip };
    else if (s.kind === 'subject') st.subject = s.bg;
    else if (s.kind === 'erase') st.erase = [...new Set([...st.erase, ...(s.targets || [])])];
    else if (s.kind === 'local') st.locals.push({ region: s.region, shape: s.shape || null, params: scaleParams(s.params, s.strength ?? 1) });
    else if (s.kind === 'curve') st.curve = isLinearCurve(s.points) ? null : s.points;
    else if (s.kind === 'text' && String(s.text || '').trim()) st.texts.push({ ...TEXT_DEFAULT, ...s });
  }
  for (const [k, v] of Object.entries(slider)) st.g[k] += v;
  for (const k of Object.keys(st.g)) st.g[k] = Math.max(-100, Math.min(100, st.g[k]));
  st.locals = st.locals.slice(-4); // 描画は 4 つまで（それより前は README の未実装）
  return st;
}
export function scaleParams(p = {}, k = 1) { const o = {}; for (const [a, v] of Object.entries(p)) o[a] = v * k; return o; }

/** 調整の今の値（スライダーに出す数字）。自動補正の分は含めない＝自分で動かした値 */
export function sliderValue(steps, key) {
  let v = 0;
  for (const s of steps) if (s.on !== false && s.kind === 'adjust' && s.key === key) v = s.value;
  return v;
}

// ---------------------------------------------------------------- 言葉 → 手順（AI の模擬）
// 本物は proc.ask_ai（端末内のモデル）に「手順の列を JSON で」と頼む。模擬は語で引く規則。
// 返す物: { ok, text, intent, steps:[手順], lines:[説明], confidence:'high'|'mid'|'low', where:'端末内で推定' }
//   できない時: { ok:false, reason, message, options:[{label, action}] }
const RULES = [
  {
    intent: 'sky_blue', words: [/空/, /(青|蒼|澄|晴)/],
    make: (m) => [{ kind: 'local', region: 'sky', source: 'ai', name: '空を青く', params: { warmth: -62, saturation: 46, exposure: -22, contrast: 12 } }],
    summary: () => '空を選んで、青く・少し暗くします',
    lines: (m) => [`空の範囲（写真の ${Math.round(m.skyArea * 100)}%）`, '色温度 −62・彩度 +46・明るさ −22'],
    needs: 'sky',
  },
  {
    intent: 'sky_sunset', words: [/空/, /(夕焼|夕日|赤く|オレンジ)/],
    make: () => [{ kind: 'local', region: 'sky', source: 'ai', name: '空を夕焼けに', params: { warmth: 55, saturation: 30, exposure: -8, tint: 12 } }],
    summary: () => '空を選んで、夕焼けの色にします',
    lines: (m) => [`空の範囲（写真の ${Math.round(m.skyArea * 100)}%）`, '色温度 +55・彩度 +30・色合い +12'],
    needs: 'sky',
  },
  {
    intent: 'blur_bg', words: [/背景/, /(ぼか|ボケ|ぼけ)/],
    make: () => [{ kind: 'subject', bg: 'blur', source: 'ai' }],
    summary: () => '人物を選んで、背景をぼかします',
    lines: () => ['人物の範囲', '人物の外側をぼかす'],
    needs: 'subject',
  },
  {
    intent: 'erase_people', words: [/(通行人|後ろの人|奥の人|他の人|人を消|人消)/],
    make: (m) => [{ kind: 'erase', targets: [...m.passersby], source: 'ai' }],
    summary: (m) => `後ろの${m.passersby.length}人を消して、周りの景色で埋めます`,
    lines: (m) => [`消せる人 ${m.passersby.length}人`, '周りの景色で埋める'],
    needs: 'passersby',
  },
  {
    intent: 'face_bright', words: [/(顔|肌|人)/, /(明る|暗い)/],
    make: () => [{ kind: 'local', region: 'subject', source: 'ai', name: '人を明るく', params: { exposure: 26, shadows: 20, warmth: 6 } }],
    summary: () => '人物を選んで、明るくします',
    lines: () => ['人物の範囲', '明るさ +26・影 +20'],
    needs: 'subject',
  },
  {
    intent: 'straighten', words: [/(水平|傾|まっすぐ|真っ直ぐ)/],
    make: (m) => [{ kind: 'geom', straighten: m.tilt || 0, aspect: 'free', quarter: 0, flip: false, source: 'ai' }],
    summary: (m) => (m.tilt ? `傾いた水平線を${m.tilt.toFixed(1)}°回して直します` : '傾きは見つかりませんでした'),
    lines: (m) => [m.tilt ? `回転 ${m.tilt.toFixed(1)}°` : '回転なし'],
  },
  {
    intent: 'warm', words: [/(暖か|温か|あたたか|夕方っぽ|ぬくもり)/],
    make: () => [{ kind: 'adjust', key: 'warmth', value: 28, source: 'ai' }],
    summary: () => '写真全体を暖かい色にします',
    lines: () => ['色温度 +28'],
  },
  {
    intent: 'cool', words: [/(涼し|冷た|青っぽ|クール)/],
    make: () => [{ kind: 'adjust', key: 'warmth', value: -28, source: 'ai' }],
    summary: () => '写真全体を涼しい色にします',
    lines: () => ['色温度 −28'],
  },
  {
    intent: 'bright', words: [/(明るく|明るい|暗い)/],
    make: () => [{ kind: 'adjust', key: 'exposure', value: 30, source: 'ai' }, { kind: 'adjust', key: 'shadows', value: 22, source: 'ai' }],
    summary: () => '写真全体を明るくします',
    lines: () => ['明るさ +30・影 +22'],
  },
  {
    intent: 'vivid', words: [/(鮮やか|色を濃|くっきり|はっきり)/],
    make: () => [{ kind: 'adjust', key: 'saturation', value: 26, source: 'ai' }, { kind: 'adjust', key: 'contrast', value: 14, source: 'ai' }],
    summary: () => '色を少し鮮やかにします',
    lines: () => ['彩度 +26・コントラスト +14'],
  },
  {
    intent: 'mono', words: [/(白黒|モノクロ)/],
    make: () => [{ kind: 'filter', name: 'mono', amount: 1, source: 'ai' }],
    summary: () => '白黒にします',
    lines: () => ['フィルター「白黒」'],
  },
  {
    intent: 'film', words: [/(フィルム|昔|レトロ|懐かし)/],
    make: () => [{ kind: 'filter', name: 'film', amount: 0.85, source: 'ai' }],
    summary: () => 'フィルムで撮ったような色にします',
    lines: () => ['フィルター「フィルム」85%'],
  },
];

export const PROMPT_SUGGESTIONS = ['空を青く', '背景をぼかして', '通行人を消して', '水平を直して', '顔を明るく'];

export function planFromText(text, photoId) {
  const m = PHOTO_META[photoId] || GENERIC_META;
  const said = String(text || '').trim();
  if (!said) return { ok: false, reason: 'empty', message: 'したいことを入れてください', options: [] };
  const rule = RULES.find((r) => r.words.every((w) => w.test(said)));
  if (!rule) {
    return {
      ok: false, reason: 'unknown', text: said,
      message: 'この言い方はまだ手順にできません。下の例から選ぶか、道具で直してください',
      options: PROMPT_SUGGESTIONS.slice(0, 3).map((s) => ({ label: s, action: 'say', text: s })),
    };
  }
  if (rule.needs === 'sky' && !m.hasSky) {
    return {
      ok: false, reason: 'no_sky', text: said, intent: rule.intent,
      message: '空が見つかりませんでした',
      options: [
        { label: '指で空を塗る', action: 'brush' },
        { label: '写真全体を青っぽくする', action: 'global_cool' },
        { label: 'やめる', action: 'cancel' },
      ],
    };
  }
  if (rule.needs === 'subject' && !m.subjects) {
    return { ok: false, reason: 'no_subject', text: said, intent: rule.intent, message: '人が見つかりませんでした', options: [{ label: '指で範囲を塗る', action: 'brush' }, { label: 'やめる', action: 'cancel' }] };
  }
  if (rule.needs === 'passersby' && !m.passersby.length) {
    return { ok: false, reason: 'no_passersby', text: said, intent: rule.intent, message: '消せる人が見つかりませんでした', options: [{ label: 'やめる', action: 'cancel' }] };
  }
  const conf = rule.needs === 'sky' ? (m.skyArea > 0.2 ? 'high' : 'mid') : rule.needs === 'passersby' ? 'mid' : 'high';
  return {
    ok: true, text: said, intent: rule.intent,
    steps: rule.make(m).map((s) => ({ ...s, by: said })),
    summary: rule.summary ? rule.summary(m) : rule.lines(m)[0],
    lines: rule.lines(m),
    confidence: conf, where: '端末内で推定',
  };
}
// 確信度（§5.14）: 高い時は何も付けない。中・低は「確認してください」
export const CONFIDENCE_LABEL = { high: '', mid: '確認してください', low: '確認してください' };
/** 弱め・標準・強め */
export const STRENGTHS = [{ key: 0.5, label: '弱め' }, { key: 1, label: '標準' }, { key: 1.5, label: '強め' }];
export function applyStrength(step, k) {
  if (k === 1) return step;
  if (step.kind === 'local') return { ...step, strength: k };
  if (step.kind === 'adjust') return { ...step, value: Math.round(step.value * k) };
  if (step.kind === 'filter') return { ...step, amount: Math.min(1, step.amount * k) };
  if (step.kind === 'auto') return { ...step, strength: k };
  return step;
}

// ---------------------------------------------------------------- 書き出し
export const EXPORT_FORMATS = [{ key: 'jpeg', label: 'JPEG' }, { key: 'heic', label: 'HEIC' }, { key: 'png', label: 'PNG' }];
export const EXPORT_SIZES = [{ key: 'full', label: '原寸', long: 4032 }, { key: 'l', label: '2048', long: 2048 }, { key: 's', label: '1080', long: 1080 }];
/** 推定のファイルの大きさ（MB） */
export function estimateSize(fmt, sizeKey, aspect = 3 / 4) {
  const long = EXPORT_SIZES.find((s) => s.key === sizeKey)?.long || 4032;
  const px = long * long * Math.min(aspect, 1 / aspect);
  const bpp = fmt === 'png' ? 11 : fmt === 'heic' ? 1.1 : 2.1;
  return (px * bpp) / 8 / 1e6;
}
