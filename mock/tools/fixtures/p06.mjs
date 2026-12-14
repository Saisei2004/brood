// p06 ひび帳のフィクスチャを作る（tools/make-fixtures.mjs から 1 行で呼ぶ。単独でも node tools/fixtures/p06.mjs で動く）。
//   shared/journal/samples_ja_v1.json   見本の記録（約 30 日分。sample: true。画面では「見本」と出し、設定や帯から消せる）
//   fixtures/rec/journal/search_queries.json  検索の試験（語と、独立に数えた正解の記録 ID）
//   fixtures/rec/journal/voice_evening.json   声で書く試験（話した言葉の流れ）
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const P = {
  home: { name: '富士見台', x: -520, y: 640 }, lab: { name: '研究室', x: 380, y: -610 }, komorebi: { name: '喫茶 こもれび', x: -152.2, y: 873.4 },
  tomoshibi: { name: '珈琲 ともしび', x: 52.7, y: 794.3 }, tsumugi: { name: 'カフェ つむぎ', x: -352.8, y: 509.4 }, river: { name: '早緑川緑地', x: -250, y: -283.5 },
  park: { name: '弥生町中央公園', x: -107.7, y: 87.9 }, aoba: { name: '青葉神社', x: 145.2, y: 1264.3 }, gym: { name: '市民体育館', x: 377.3, y: 821.4 },
};
// [日付 時刻, 場所, 天気, 気温, 気分, 題名, 本文, タグ, 写真, 声（区切り）]
const E = [
  ['2026-11-13 21:10', 'home', 'cloudy', 11, 3, null, '研究室の帰りに、中央駅の本屋に寄った。買うつもりのなかった文庫を一冊。\n帰ってから湯船にお湯をためて、半分くらい読んだ。来週はゼミの発表があるので、土日のどちらかで資料の骨組みだけ作っておきたい。', ['本'], ['book']],
  ['2026-11-14 10:30', 'komorebi', 'sunny', 13, 4, 'こもれびで資料づくり', '朝のうちに喫茶こもれびへ。窓際の席が空いていた。\n発表資料の章立てを紙に書き出したら、言いたいことが3つしかないと分かって少し安心した。ブレンドを2杯。帰りに花屋の前を通ったら、もうシクラメンが並んでいた。', ['ゼミ'], ['cafe']],
  ['2026-11-15 16:40', 'river', 'sunny', 14, 5, null, '川沿いを1時間ほど歩いた。イチョウがちょうど見ごろで、足もとまで黄色い。\n歩きながら、発表の最初の一言を決めた。机の前で考えるより、歩いているときのほうが言葉が出てくる。', ['散歩'], ['leaves', 'river']],
  ['2026-11-17 22:05', 'home', 'rain', 9, 2, '雨と実験のやり直し', '一日中雨。測定のデータが先週と合わず、条件を見直したら温度の記録を取り忘れていた。明日もう一度やり直す。\n帰りの電車で靴下まで濡れた。今日は早く寝る。', ['研究室'], []],
  ['2026-11-18 19:30', 'lab', 'cloudy', 10, 4, null, 'やり直しの測定はうまくいった。温度を記録表のいちばん上の欄に移したので、もう忘れないと思う。\n先輩に資料の流れを見てもらい、2枚目と3枚目を入れ替えたほうがいいと言われた。言われてみるとその通り。', ['研究室', 'ゼミ'], []],
  ['2026-11-19 07:50', 'home', 'sunny', 6, 3, null, '', [], [], ['朝。けっこう冷え込んで、布団から出るのに時間がかかった', '今日は午後からゼミなので、午前中に最後の練習をする']],
  ['2026-11-19 18:20', 'lab', 'cloudy', 9, 4, 'ゼミの発表', '発表は15分の予定が18分かかった。質問は3つ。いちばん答えにくかったのは、比較の条件をどうそろえたかという質問で、うまく説明できなかった。\n次までに、条件の表を1枚にまとめておく。終わったあと、同期と駅前のラーメン屋に行った。', ['ゼミ'], ['desk']],
  ['2026-11-20 21:40', 'home', 'cloudy', 8, 3, null, '条件の表を作り始めた。作ってみると、そろっていない所が2か所あった。昨日の質問は正しかった。\n母から電話。年末はいつ帰るのかと聞かれ、まだ決めていないと答えた。', ['研究室', '家族'], []],
  ['2026-11-23 14:00', 'aoba', 'sunny', 12, 5, '青葉神社', '勤労感謝の日。散歩のついでに青葉神社まで足をのばした。境内の銀杏がすっかり散って、石段が黄色い絨毯のようだった。\n帰りに甘味処わかばでぜんざい。店の人が、来週から焼き芋も始めると言っていた。', ['散歩'], ['shrine', 'leaves']],
  ['2026-11-24 20:15', 'home', 'rain', 10, 3, null, '雨の音を聞きながら論文を2本読んだ。1本目は方法の章がとても丁寧で、自分の条件の表の参考になりそう。\n夕食は鍋。白菜を半分使い切った。', ['研究室'], ['food']],
  ['2026-11-25 19:05', 'lab', 'cloudy', 9, 2, null, '装置の予約が重なってしまい、今日は測定できなかった。予定表を見落としていたのは自分のほう。\n空いた時間で表のまとめを進めたので、まるごと無駄ではなかった。', ['研究室'], []],
  ['2026-11-26 22:30', 'home', 'cloudy', 7, 3, null, '', [], [], ['今日はあまり書くことがない', '研究室で一日データの整理', '夜に少し走ろうと思ったけど寒くてやめた', '明日は走る']],
  ['2026-11-28 09:20', 'gym', 'sunny', 8, 4, '走った', '宣言どおり朝に走った。体育館の周りを3周、だいたい4キロ。最後の1周は歩いた。\n帰りに青果まるたでみかんを一袋。今年初めてのみかん。', ['運動'], ['sky']],
  ['2026-11-29 15:30', 'tsumugi', 'cloudy', 10, 4, null, 'カフェつむぎで、友だちと半年ぶりに会った。お互い仕事と研究の話ばかりになって、気づいたら3時間たっていた。\n来月、みんなで鍋をしようという話になった。日程は友だちが決めてくれるらしい。', ['友だち'], ['cafe']],
  ['2026-11-30 21:00', 'home', 'cloudy', 6, 3, '11月のおわり', '11月が終わる。振り返ると、ゼミの発表と測定のやり直しで、ほとんど研究室にいた気がする。\n12月は、毎日少しでいいから書く。それと、週に2回は走る。', ['振り返り'], []],
  ['2026-12-01 07:45', 'home', 'sunny', 3, 3, null, '今朝は今シーズンいちばんの冷え込み。窓の外の屋根が白かった。\n12月の目標を手帳の最初のページに書いた。毎日書く、週2回走る、年末までに条件の表を仕上げる。', ['振り返り'], ['snow']],
  ['2026-12-02 19:40', 'lab', 'cloudy', 7, 4, '表が1枚になった', '条件の表がやっと1枚に収まった。先生に見せたら、これなら比較の話が通じると言ってもらえた。\n帰り道、中央駅のイルミネーションが始まっていた。', ['研究室'], ['night']],
  ['2026-12-03 22:10', 'home', 'rain', 8, 2, null, '雨。夕方から頭が重くて、研究室を早めに出た。\n温かいうどんを作って食べたら少し楽になった。今日は何もしないで寝る。', [], []],
  ['2026-12-04 08:10', 'home', 'cloudy', 6, 3, null, '', [], [], ['だいぶ良くなった', '念のため午前中は家で作業して、午後から研究室に行く']],
  ['2026-12-05 11:00', 'park', 'sunny', 9, 5, '公園で日なたぼっこ', '久しぶりに晴れた土曜日。弥生町中央公園のベンチで、持ってきた本を読んだ。日なたにいると上着がいらないくらい暖かい。\n子どもたちが落ち葉を集めて山にしていた。', ['本', '散歩'], ['park']],
  ['2026-12-06 18:30', 'home', 'cloudy', 8, 4, null, '部屋の大掃除の前半。本棚を整理して、もう読まない本を紙袋2つ分まとめた。\n夜は友だちから鍋の日程の連絡。12月の第3土曜日に決まった。', ['友だち'], []],
  ['2026-12-07 20:50', 'gym', 'cloudy', 6, 4, null, '夜に走った。体育館の周りは街灯が明るくて走りやすい。今日は4周。\n走ったあとの夕食がおいしい。', ['運動'], []],
  ['2026-12-08 19:15', 'lab', 'rain', 9, 3, '次のゼミの準備', '来週のゼミに向けて、前回の質問への答えを1枚にまとめた。前回は質問に答えきれなかったので、今回は先に答えを置いておく。\n夕方から雨。研究室の窓から見る駅の明かりがにじんでいた。', ['ゼミ', '研究室'], ['rainwin']],
  ['2026-12-09 21:30', 'home', 'cloudy', 7, 3, null, '', ['家族'], [], ['今日は声で残しておく', '夕方、母とまた電話した', '年末は28日に帰ることにした', '切符は週末に取る']],
  ['2026-12-10 13:00', 'tomoshibi', 'sunny', 10, 4, null, '昼休みに珈琲ともしびへ。浅煎りの豆を初めて試した。酸味が強いかと思ったら、果物みたいな香りで飲みやすい。\n豆を100g買って帰った。', [], ['cafe']],
  ['2026-12-11 22:00', 'home', 'cloudy', 5, 3, null, '年末の切符を取った。28日の昼の電車。\n今週は毎日書けている。短くても書くと、一日の終わりに区切りがつく気がする。', ['振り返り'], []],
  ['2026-12-12 17:20', 'river', 'sunny', 7, 5, '冬の川', '夕方の早緑川を歩いた。イチョウはもう全部散って、枝の向こうに夕焼けが見えた。\n先月ここを歩いたときは、発表のことで頭がいっぱいだった。今日は何も考えずに歩けた。', ['散歩'], ['river', 'sky']],
  ['2025-12-13 20:30', 'komorebi', 'cloudy', 6, 4, '引っ越して一か月', '富士見台に引っ越してちょうど一か月。近所のパン屋と喫茶店を覚えた。\n今日は喫茶こもれびで初めてモーニングを頼んだ。厚切りのトーストに、ゆで卵がついていた。', [], ['cafe']],
  ['2024-12-13 22:15', null, 'rain', 7, 2, null, '卒業論文の中間発表が終わった。準備が足りなかったのは自分でも分かっている。\n帰り道、雨のなかで、来年の今ごろはもう少し落ち着いて発表できるようになっていたいと思った。', [], []],
];

const pad = (n) => String(n).padStart(2, '0');
export function buildSamples() {
  const entries = [], attachments = [];
  let seed = 3;
  E.forEach(([when, place, c, t, mood, title, body, tags, photos, voice], i) => {
    const id = `smp${pad(i + 1)}`;
    const ms = Date.parse(when.replace(' ', 'T') + ':00+09:00');
    const d = new Date(ms + 9 * 3600000);
    const local = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    let text = body;
    if (voice) text = voice.map((v) => v + '。').join('');
    entries.push({ id, status: 'saved', title, body: text, occurred_at: ms, tz: 'Asia/Tokyo', local_date: local, month_day: (d.getUTCMonth() + 1) * 100 + d.getUTCDate(),
      place: place ? { name: P[place].name, x: P[place].x, y: P[place].y } : null, weather: { c, t }, mood, starred: i === 6 || i === 26, tags, sample: true, created_at: ms, updated_at: ms });
    photos.forEach((scene, k) => attachments.push({ id: `${id}-p${k}`, entry_id: id, kind: 'photo', sort: k, file: `sim://photo/${scene}/${seed++}`, taken_at: ms - (k + 1) * 1800000, created_at: ms, updated_at: ms }));
    if (voice) {
      let at = 600; const segs = voice.map((v) => { const s = at, e = at + [...v].length * 170; at = e + 700; return { s, e, text: v + '。' }; });
      attachments.push({ id: `${id}-a0`, entry_id: id, kind: 'audio', sort: photos.length, file: `sim://audio/${id}`, duration_ms: at + 400, taken_at: ms, transcript: segs, created_at: ms, updated_at: ms });
    }
  });
  return { entries, attachments };
}

// 検索の正解を、実装（src/blocks/ext/p06/journal.js）とは別に数える: 全角半角・大小・カタカナとひらがなをそろえて、語をすべて含む記録
const normQ = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
function truth(samples, q) {
  const terms = normQ(q).split(/\s+/).filter(Boolean);
  return samples.entries.filter((e) => {
    const tr = samples.attachments.filter((a) => a.entry_id === e.id && a.kind === 'audio').map((a) => a.transcript.map((x) => x.text).join('')).join(' ');
    const hay = normQ([e.title, e.body, (e.tags || []).join(' '), e.place?.name, tr].join('\n'));
    return terms.every((t) => hay.includes(t));
  }).map((e) => e.id);
}

export default function make(out) {
  const samples = buildSamples();
  const pack = { about: '共有パック（読み取り専用）: ひび帳の見本の記録。約 30 日分。sample: true の行は画面に「見本」と出し、利用者の記録とは分ける（DESIGN-SYSTEM §11 AI-14）。tools/fixtures/p06.mjs が作る。', tables: samples };
  const f = join(root, 'shared', 'journal', 'samples_ja_v1.json');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(pack, null, 1));
  console.log(`${f}  記録 ${samples.entries.length}・添付 ${samples.attachments.length}`);
  const queries = ['雨', '珈琲', 'こもれび', 'コモレビ', 'イチョウ', 'いちょう', '発表 質問', '鍋', 'ゼミ', '母 電話', 'みかん', '２８日', 'ﾌﾞﾚﾝﾄﾞ', '走', 'xyz'];
  const qs = queries.map((q, i) => ({ t: 500 + i * 400, q, expect: truth(samples, q) }));
  const rec = (name, streams, duration_ms, labels = []) => ({ format: 'dodai-rec/1', app: 'journal', name, started_at: '2026-12-13T21:00:00+09:00', duration_ms, device: { model: 'iPhone（模擬）' }, streams, labels });
  out('journal', 'search_queries', rec('search_queries', { query: { kind: 'query', samples: qs } }, 500 + queries.length * 400 + 600, qs.map((x) => ({ t: x.t, text: x.q, kind: 'query', value: x.expect.length }))));
  const said = ['今日は研究室で一日データの整理をした', '夕方に先輩と次のゼミの順番を相談した', '帰り道は風が冷たかったけど星がきれいだった', '明日は朝のうちに表の続きをやる'];
  let t = 1200;
  const speech = said.map((text) => { const s = { t, text }; t += [...text].length * 170 + 900; return s; });
  out('journal', 'voice_evening', rec('voice_evening', { speech: { kind: 'speech', samples: speech } }, t + 3000, speech.map((s) => ({ t: s.t, text: s.text, kind: 'transcript' }))));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  make((app, name, r) => { const f = join(root, 'fixtures', 'rec', app, `${name}.json`); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(r)); console.log(f); });
}
