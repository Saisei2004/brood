// ペルソナ 07（なにこれ・visual_lens）の「映っている世界」の正解表。DOM なし（試験の実行器でも読む）。
// 映像の絵（src/render/ext/p07.js）と認識の模擬（blocks.js）が同じ表を見るので、枠と絵がずれない。
// 座標はすべて画面（402×874）に対する 0..1。手持ちの揺れ sway(t) は両方が同じ式で足す。

export const W = 402, H = 874;

// ---- 場面 ----
// objects: 調べるモードの検出。kind: object|code。conf は端末内の推定の確からしさ（0..1）。
// lines: 文字の行（読み取りの正解）。block: 訳す単位。blocks: 訳（日本語）と地の色。
export const SCENES = {
  desk: {
    label: '机の上',
    objects: [
      { id: 'pothos', label: 'ポトス', conf: 0.93, box: { x: 0.01, y: 0.127, w: 0.55, h: 0.326 }, cat: '観葉植物',
        text: 'サトイモ科のつる性の観葉植物。明るい日陰を好み、土の表面が乾いたら水をやります。',
        cands: [['フィロデンドロン', 0.04], ['アイビー', 0.02]], web: 'ポトス 育て方' },
      { id: 'mug', label: 'マグカップ', conf: 0.88, box: { x: 0.647, y: 0.256, w: 0.345, h: 0.149 }, cat: '食器',
        text: '陶器のマグカップ。白地に細い紺の線が入っています。', cands: [['コーヒーカップ', 0.09]], web: 'マグカップ 藍 線', teachable: true },
      { id: 'glasses', label: '眼鏡', conf: 0.74, box: { x: 0.754, y: 0.474, w: 0.142, h: 0.175 }, cat: '小物',
        text: '黒い枠の眼鏡。度が入っているかは映像からは分かりません。', cands: [['サングラス', 0.15], ['老眼鏡', 0.07]], web: '黒縁 眼鏡' },
      { id: 'notebook', label: 'ノート', conf: 0.9, box: { x: 0.0, y: 0.46, w: 0.71, h: 0.287 }, cat: '文房具',
        text: '方眼のノートとボールペン。', cands: [['手帳', 0.06]], web: '方眼ノート A5' },
    ],
  },
  book: {
    label: '本のページ',
    objects: [
      { id: 'page', label: '本のページ（英語）', conf: 0.95, box: { x: 0.08, y: 0.13, w: 0.84, h: 0.64 }, cat: '文書',
        text: '理科の教科書の 1 ページ。見出しと 2 つの段落があります。', cands: [['雑誌', 0.03]], web: 'How Leaves Make Food' },
    ],
    lines: [
      ['h', '4.2  How Leaves Make Food', 0.140, 0.205, 0.040, 21, 'b'],
      ['p1', 'Green plants make their own food in their', 0.140, 0.268, 0.026, 15],
      ['p1', 'leaves. They take in water through the roots', 0.140, 0.298, 0.026, 15],
      ['p1', 'and carbon dioxide from the air. Using the', 0.140, 0.328, 0.026, 15],
      ['p1', 'energy of sunlight, they turn these into sugar', 0.140, 0.358, 0.026, 15],
      ['p1', 'and give off oxygen. This process is called', 0.140, 0.388, 0.026, 15],
      ['p1', 'photosynthesis.', 0.140, 0.418, 0.026, 15],
      ['p2', 'Most of this work happens in tiny green parts', 0.140, 0.468, 0.026, 15],
      ['p2', 'of the cell called chloroplasts. A single leaf', 0.140, 0.498, 0.026, 15],
      ['p2', 'can hold millions of them.', 0.140, 0.528, 0.026, 15],
    ],
    blocks: {
      h: { ja: '4.2 葉はどうやって養分を作るか', bg: '#f3eee2', fg: '#1d1b17', bold: true },
      p1: { ja: '緑色の植物は、葉で自分の養分を作ります。根から水を、空気から二酸化炭素を取り入れ、日光のエネルギーでそれらを糖に変え、酸素を出します。このはたらきを光合成といいます。', bg: '#f3eee2', fg: '#24221d' },
      p2: { ja: 'このはたらきの多くは、細胞の中の葉緑体という小さな緑の部分で行われます。1 枚の葉に数百万個あることもあります。', bg: '#f3eee2', fg: '#24221d' },
    },
  },
  sign: {
    label: '駅の看板',
    tilt: -1.6, // 看板の傾き（度）。訳の重ね描きも同じだけ傾ける
    objects: [
      { id: 'sign', label: '案内標識', conf: 0.86, box: { x: 0.09, y: 0.19, w: 0.82, h: 0.40 }, cat: '看板',
        text: '駅の出口を示す英語の案内標識。文字モードか翻訳モードで中身を読めます。', cands: [['道路標識', 0.08]], web: 'Station Square exit' },
    ],
    lines: [
      ['l1', 'EXIT', 0.170, 0.232, 0.062, 46, 'b'],
      ['l2', 'Station Square', 0.170, 0.318, 0.034, 25, 'b'],
      ['l3', 'Lifts and toilets', 0.170, 0.373, 0.034, 25],
      ['l4', 'Please keep left on the stairs', 0.170, 0.442, 0.028, 18],
      ['l5', 'CCTV in operation', 0.170, 0.512, 0.024, 14],
    ],
    blocks: {
      l1: { ja: '出口', bg: '#1f4d3a', fg: '#ffffff', bold: true },
      l2: { ja: '駅前広場', bg: '#1f4d3a', fg: '#ffffff', bold: true },
      l3: { ja: 'エレベーター・トイレ', bg: '#1f4d3a', fg: '#ffffff' },
      l4: { ja: '階段は左側を通行してください', bg: '#1f4d3a', fg: '#ffffff' },
      l5: { ja: '防犯カメラ作動中', bg: '#1f4d3a', fg: '#e9efe9' },
    },
  },
  package: {
    label: '商品の箱',
    objects: [
      { id: 'box', label: 'グラノーラの箱', conf: 0.81, box: { x: 0.13, y: 0.13, w: 0.70, h: 0.63 }, cat: '食品',
        text: '箱の文字から「OAT CRUNCH Granola 400 g」と読めます。', cands: [['シリアルの箱', 0.12]], web: 'OAT CRUNCH Granola 400g' },
      { id: 'jan', kind: 'code', label: '4901234567894', conf: 0.99, box: { x: 0.50, y: 0.615, w: 0.29, h: 0.105 }, cat: 'JAN（EAN-13）',
        text: '商品名は箱の文字から推定しました。値段や在庫は調べません。', cands: [], web: '4901234567894' },
    ],
    lines: [
      ['b1', 'OAT CRUNCH', 0.200, 0.205, 0.052, 38, 'b'],
      ['b2', 'Granola with honey & almonds', 0.200, 0.275, 0.026, 15],
      ['b3', '400 g', 0.200, 0.655, 0.030, 19, 'b'],
    ],
    blocks: {
      b1: { ja: 'オーツクランチ', bg: '#b6462b', fg: '#fff6e8', bold: true },
      b2: { ja: 'はちみつとアーモンドのグラノーラ', bg: '#b6462b', fg: '#fff6e8' },
      b3: { ja: '400 g', bg: '#b6462b', fg: '#fff6e8', bold: true },
    },
    code: { value: '4901234567894', sym: 'ean13', product: 'オーツクランチ グラノーラ 400 g' },
  },
  // 研究室の機材の側面に貼った備品ラベル（QR は備品管理のページの URL）
  label: {
    label: '備品ラベル',
    objects: [
      { id: 'qr', kind: 'code', sym: 'qr', label: 'QRコード', conf: 0.99, box: { x: 0.155, y: 0.296, w: 0.36, h: 0.166 }, cat: 'QRコード',
        text: '端末内で読み取りました。開くまでページには接続しません。', cands: [], web: '' },
    ],
    lines: [
      ['t1', 'ROBOTICS LAB', 0.560, 0.312, 0.022, 14, 'b'],
      ['t2', 'Asset No.', 0.560, 0.352, 0.018, 11],
      ['t3', '2481', 0.560, 0.380, 0.036, 26, 'b'],
      ['t4', 'Do not remove', 0.560, 0.437, 0.017, 10.5],
    ],
    blocks: {
      t1: { ja: 'ロボット研究室', bg: '#f7f6f1', fg: '#1b1d22', bold: true },
      t2: { ja: '備品番号', bg: '#f7f6f1', fg: '#4a4d55' },
      t3: { ja: '2481', bg: '#f7f6f1', fg: '#1b1d22', bold: true },
      t4: { ja: 'はがさないで', bg: '#f7f6f1', fg: '#4a4d55' },
    },
    code: { value: 'https://inventory.example-lab.jp/item/2481', sym: 'qr' },
  },
  // 固定カメラ（スタンドに立てた端末）から見た机。マグカップを回して見せる。教える流れで使う
  mug_fixed: {
    label: '固定カメラ',
    fixed: true,
    objects: [
      { id: 'mug', label: 'マグカップ', conf: 0.9, box: { x: 0.30, y: 0.40, w: 0.40, h: 0.21 }, cat: '食器',
        text: '陶器のマグカップ。', cands: [['コーヒーカップ', 0.08]], web: 'マグカップ', teachable: true },
    ],
  },
};

export const SCENE_IDS = Object.keys(SCENES);

/** 行の表（読み取りの正解）。box は 0..1 */
export function linesOf(sceneId) {
  const s = SCENES[sceneId];
  return (s?.lines || []).map(([block, text, x, y, h, px, weight], i) => ({ i, block, text, box: { x, y, w: textWidth(text, px, weight) / W, h }, px, bold: weight === 'b' }));
}

/** 英字の幅の見積もり（px）。絵はこの幅に横を合わせて描くので、枠と字が一致する */
export function textWidth(text, px, weight) {
  let w = 0;
  for (const ch of String(text)) {
    if (ch === ' ') w += 0.28;
    else if (/[A-Z]/.test(ch)) w += weight === 'b' ? 0.7 : 0.66;
    else if (/[mw]/.test(ch)) w += 0.78;
    else if (/[ijlft.,'!]/.test(ch)) w += 0.3;
    else if (/[0-9]/.test(ch)) w += 0.56;
    else w += 0.52;
  }
  return w * px;
}

/** 訳の単位ごとの枠（行の枠をまとめた物） */
export function blocksOf(sceneId) {
  const s = SCENES[sceneId];
  if (!s?.blocks) return [];
  const lines = linesOf(sceneId);
  return Object.entries(s.blocks).map(([id, b]) => {
    const ls = lines.filter((l) => l.block === id);
    const x0 = Math.min(...ls.map((l) => l.box.x)), y0 = Math.min(...ls.map((l) => l.box.y));
    const x1 = Math.max(...ls.map((l) => l.box.x + l.box.w)), y1 = Math.max(...ls.map((l) => l.box.y + l.box.h));
    return { id, ...b, src: ls.map((l) => l.text).join(' '), box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, lines: ls.length, srcPx: ls[0]?.px || 15 };
  });
}

/** 和文を枠に収める。文字の大きさを下げ、折り返し、それでも収まらなければ overflow。戻り値 {px, rows[], overflow} */
export function fitJa(text, box, { maxPx = 40, minPx = 10 } = {}) {
  const bw = box.w * W, bh = box.h * H;
  const chars = [...String(text)];
  for (let px = maxPx; px >= minPx; px -= 0.5) {
    const per = Math.max(1, Math.floor(bw / (px * 1.0)));
    const rows = [];
    for (let i = 0; i < chars.length; i += per) rows.push(chars.slice(i, i + per).join(''));
    // 行頭の句読点は前の行へ（簡易な禁則）
    for (let r = 1; r < rows.length; r++) if (/^[、。・）]/.test(rows[r])) { rows[r - 1] += rows[r][0]; rows[r] = rows[r].slice(1); }
    const lh = px * 1.32;
    if (rows.length * lh <= bh + 0.5 && Math.max(...rows.map((r) => [...r].length)) * px <= bw + px * 0.6) return { px, rows: rows.filter(Boolean), overflow: false, lh };
  }
  return { px: minPx, rows: [text], overflow: true, lh: minPx * 1.3 };
}

/** 手持ちの揺れ（px）。固定カメラの場面では 0 */
export function sway(t, sceneId) {
  if (SCENES[sceneId]?.fixed) return { x: 0, y: 0, r: 0 };
  const s = t / 1000;
  return {
    x: 3.2 * Math.sin(s * 0.83) + 1.3 * Math.sin(s * 2.1 + 0.4) + 0.4 * Math.sin(s * 7.3),
    y: 2.6 * Math.sin(s * 0.61 + 1.2) + 1.1 * Math.sin(s * 1.7) + 0.3 * Math.sin(s * 6.1 + 2),
    r: 0.0025 * Math.sin(s * 0.5 + 0.7),
  };
}

/** 枠を画面の px に（揺れ込み） */
export function boxPx(box, t, sceneId) {
  const o = sway(t, sceneId);
  return { x: box.x * W + o.x, y: box.y * H + o.y, w: box.w * W, h: box.h * H };
}

/** 2 つの枠（0..1）の重なり ÷ 選んだ枠の面積 */
export function overlap(a, b) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return i / Math.max(1e-6, Math.min(a.w * a.h, b.w * b.h));
}

// ---- 教える流れ: マグカップの向き ----
// angle 0 = 藍の線の柄が正面、90 = 取っ手が右、270 = 取っ手が左。見えた向きを 30 度ごとの 12 区画で数える。
export const SECTORS = 12;
export const sectorOf = (deg) => Math.floor((((deg % 360) + 360) % 360) / (360 / SECTORS));
/** 取っ手が見える区画（取っ手の側）。最初の録画で足りないと PC が言う */
export const HANDLE_SECTORS = [2, 3, 4, 8, 9, 10];

// ---- 質問（画像について質問。VLM の模擬の回答） ----
// 物ごとに 3 つまでの質問と答え。answer は流して出す。refuse: 判断しない質問
export const QA = {
  pothos: [
    { q: '水やりの頻度は？', a: '冬は土の表面が乾いてから 2〜3 日あけて、10 日に 1 回くらいが目安です。写真の鉢は受け皿に水が残っていないので、今は足りています。葉の先が茶色くなったら水のやり過ぎを疑ってください。' },
    { q: '日当たりは足りてる？', a: '葉の色は濃く、つるも間のびしていないので、今の明るさで足りています。直射日光は葉焼けの元になるので、窓から 1 m ほど離した今の置き場所で大丈夫です。' },
    { q: '猫がかじっても平気？', refuse: true, a: '食べて安全かどうかは判断しません。ポトスはかじると口の中が腫れることがあると言われているので、届かない高さに置き、心配なときは獣医に相談してください。' },
  ],
  mug: [
    { q: '電子レンジに入れていい？', a: '写真では金色や銀色の縁取りは見当たらないので、陶器ならたいてい使えます。ただ底の表示までは映っていないので、裏の印を確かめてください。' },
    { q: 'どこのメーカー？', a: '正面の柄だけではメーカーまでは分かりません。底に刻印があれば、それを写すと手がかりになります。' },
  ],
  glasses: [
    { q: 'レンズは汚れてる？', a: '右のレンズの左上に、光の反射とは違う曇りが少し見えます。眼鏡ふきで拭くと取れる程度です。' },
  ],
  notebook: [
    { q: '何が書いてある？', a: 'ページは白紙で、上の欄に日付を書く枠があります。ペンはノック式のボールペンです。' },
  ],
  page: [
    { q: '3 行で要約して', a: '・植物は葉で自分の養分を作る。\n・水と二酸化炭素を、日光の力で糖と酸素に変える。これが光合成。\n・その多くは葉緑体という小さな部分で行われる。' },
    { q: '難しい単語は？', a: 'photosynthesis（光合成）、chloroplast（葉緑体）、carbon dioxide（二酸化炭素）の 3 つが、この段落の要の言葉です。' },
  ],
  sign: [
    { q: 'どっちへ行けばいい？', a: '駅前広場とエレベーター・トイレは、看板の矢印のとおり右です。階段では左側を通るように書かれています。' },
  ],
  box: [
    { q: 'アレルギーの表示は？', a: '正面には「アーモンド」が入ると書かれています。小麦や乳などの表示は裏面にあるはずなので、裏を写してください。' },
    { q: '1 食あたりのカロリーは？', a: '栄養成分表は裏面なので、この写真からは読めません。裏を写すと読み取れます。' },
  ],
  jan: [
    { q: 'この番号は何？', a: '先頭の 49 は日本で登録された商品の印です。続く数字が会社と商品を表し、最後の 4 は読み間違いを見つけるための検査の数字です。' },
  ],
  own_mug: [
    { q: 'いつから使ってる？', a: '教えてもらった録画は今日の物だけなので、いつから使っているかは分かりません。' },
  ],
};
QA.qr = [
  { q: 'どこのページ？', a: '研究室の備品を管理するページの URL です。「item/2481」はラベルの備品番号 2481 と同じなので、この機材の貸し出しや点検の記録のページと考えられます。' },
];

// ---- コードの中身（QR・バーコード）を種類で分ける ----
// 戻り値 {kind: url|wifi|tel|mail|text|product, head（大きく出す所）, rest（続き）, value}
export function parseCode(value, sym = 'ean13') {
  const v = String(value || '');
  if (sym === 'ean13') return { kind: 'product', head: v, rest: '', value: v };
  let m;
  if ((m = /^https?:\/\/([^/?#]+)(.*)$/i.exec(v))) return { kind: 'url', head: m[1].toLowerCase(), rest: m[2] || '', value: v };
  if ((m = /^WIFI:.*?S:([^;]+)/i.exec(v))) return { kind: 'wifi', head: m[1], rest: '', value: v };
  if ((m = /^tel:(.+)$/i.exec(v))) return { kind: 'tel', head: m[1], rest: '', value: v };
  if ((m = /^mailto:(.+)$/i.exec(v))) return { kind: 'mail', head: m[1], rest: '', value: v };
  return { kind: 'text', head: v, rest: '', value: v };
}
export const CODE_KIND = { url: 'ウェブサイト', wifi: 'Wi-Fi', tel: '電話番号', mail: 'メール', text: '文字', product: '商品コード' };

// ---- 自由な質問（文字・声）。断る質問を先に見分け、例の質問に近ければその答え ----
const REFUSE_FOOD = /食べ|飲め|毒|口に入れ|かじ/;
const REFUSE_PERSON = /誰|だれ|この人|人物/;
const bigrams = (s) => { const a = [...String(s).replace(/[\s？?。、・]/g, '')]; const out = new Set(); for (let i = 0; i < a.length - 1; i++) out.add(a[i] + a[i + 1]); return out; };
export function answerFree(objId, q) {
  const text = String(q || '').trim();
  const qs = QA[objId] || [];
  if (REFUSE_PERSON.test(text)) return { a: '人物の特定はしません。写っている物についての質問なら答えられます。', refuse: true };
  if (REFUSE_FOOD.test(text)) {
    const hit = qs.find((x) => x.refuse);
    return hit ? { a: hit.a, refuse: true } : { a: '食べられるか・体に安全かは判断しません。気になるときは、表示や専門の人に確かめてください。', refuse: true };
  }
  const b = bigrams(text);
  let best = null, score = 0;
  for (const x of qs) { const xb = bigrams(x.q); let n = 0; for (const k of xb) if (b.has(k)) n++; const s = n / Math.max(1, Math.min(xb.size, b.size)); if (s > score) { score = s; best = x; } }
  if (best && score >= 0.34) return { a: best.a, refuse: !!best.refuse };
  return { a: 'この写真だけでは答えられません。聞きたい所に近づいて写すか、別の角度から写してください。', refuse: false, unknown: true };
}
