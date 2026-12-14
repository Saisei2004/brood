<h1 align="center">Brood</h1>

<p align="center">
  「こういうアプリが欲しい」「いまこれをしたい」と話すと、その場で小さなアプリができて、蜂の巣のホームに並ぶ。<br>
  ふだんは AI にコードを書かせず、決まった部品をつながせる。部品で足りない時だけ、コードを書かせて檻の中で動かす。
</p>

<p align="center">
  <img src="docs/media/make.gif" width="300" alt="蜂の巣のホームで「猫のごはんをあげたか家族で分かるようにしたい」と頼むと、AI が質問を 2 つ返し、巣房が孵ってアイコンが現れ、開くとすぐ記録できる">
</p>

<p align="center">
  <a href="https://github.com/Saisei2004/brood/actions/workflows/ci.yml"><img src="https://github.com/Saisei2004/brood/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
  <a href="README.en.md">English</a>
</p>

---

Brood は、自分のスマホの中に「もう一つのホーム画面」を持つアプリの土台です。小アプリは App Store から入れるのではなく、話して作ります。名前の brood は、蜂の巣で育つ幼虫のこと。頼むと空いた巣房に斜線が入り、組み立て・検査が進むと縁が埋まり、できると孵ります。

上の 28 秒は、ブラウザで動くシミュレーターの録画です。「猫のごはんをあげたか家族で分かるようにしたい」と頼むと、AI が「何匹？」「誰があげたかも残す？」と聞き返し、9 秒ほどで小アプリが届きます。中身は次の YAML 1 枚です。

<table>
<tr>
<td width="56%" valign="top">

```yaml
spec: brood/1
meta:
  id: cat_feeder
  name: 猫ごはん
  icon: pawprint
  accent: orange
  entry: home

data:
  tables:
    feedings:
      giver: text
      fed_at: ts
      kind: enum(dry|wet|snack)

nodes:
  today_count:
    type: proc.aggregate
    source: "feedings where fed_at >= ${today}"
    op: count

screens:
  today_screen:
    title: 猫ごはん
    body:
      - {type: ui.metric, label: 今日の回数（回）,
         value: "${today_count.value}"}
      - {type: ui.button, label: 記録,
         role: primary, tap: "sheet:add_feed"}
  # …履歴・設定のタブ、入力シート
```

</td>
<td width="44%" valign="top" align="center">
<img src="docs/media/cat.png" width="280" alt="猫ごはんの画面。今日の回数 1 回、自分があげました ウェット 18:40、記録ボタン、今日・履歴・設定のタブ">
<br><sub>gzip で 0.8 KB。生成 8.7 秒・約 1.6 円（Gemini 3.8 Flash）</sub>
</td>
</tr>
</table>

画面の並べ方、色、余白、空のときの文言、設定画面、履歴のグラフは、AI が決めていません。土台が部品の組み合わせから型（T01〜T12）を選び、共通のデザインシステムで描きます。AI の仕事は「何を記録して、何を数えて、どの画面に何を置くか」を決めることだけです。

## 3 つの作り方

| | 何を書くか | いつ使うか | 守り方 |
|---|---|---|---|
| **定義**（`brood/1`） | 部品をつないだ YAML 1 枚 | 記録・集計・通知・地図など、ほとんどの頼み | スキーマと型で事前に弾く。式は `eval` を使わない小さなパーサー |
| **コード小アプリ**（`brood-bundle/1`） | HTML と JS のフォルダ | ゲーム・Bluetooth・NFC・カメラの連写・声のやりとり・Postgres など、部品で表せない物 | 別の生まれの枠（`sandbox`、`fetch` を止める CSP）。外の機能は橋 `window.brood` を通す |
| **部品を足す**（`brood-module/1`） | JS 1 本の部品 | 何度も同じコードを書いている物を、定義から使える部品に昇格させる | 字面の検査と、権限を絞った node での `selfTest`。檻ではないので、自分と自分の作る役が足す物として扱う |

作る役（既定は Claude Code）が、頼みを読んでどれにするかを決めます。まず部品で作れないかを考え、無理な時だけコードを書きます。理由は 4 つです。

- **壊れ方が読める。** 部品の組み合わせなら、動かす前に弾けます。コードは動かすまで分かりません。
- **試験できる。** 部品の入力は差し替えられるので、カメラ・GPS・マイクの代わりに録画を流して、同じ定義を何度でも同じ結果で試せます。いま 40 本の録画試験が CI で回っています。
- **小さい。** 定義は上限が生 16 KB・gzip 6 KB です。
- **見た目がそろう。** 型とデザインシステムを土台が持つので、どの小アプリも同じ手触りになります。

コード小アプリも同じ検査を通ります。作る役は `node check-bundle.mjs` で、目録・大きさ・外の URL を確かめ、土台の中で実際に開いて 5 秒動かし、ボタンを押し、撮った画面を自分で見てから出します。

<p align="center">
  <img src="docs/media/bundles.jpg" alt="コード小アプリの見本。六角の盤に欠片を置くパズル、家の買い物リスト、同じ Wi-Fi の家族が開いた同じリスト、PC の Postgres に残った買い物の記録">
  <br><sub>コード小アプリの見本。左から、蜜詰め（パズル）・家の買い物・同じ Wi-Fi の家族が開いた画面・Postgres に残った記録</sub>
</p>

## 相棒と「いまやること」

呼び名（既定は「ブルード」）で話しかけると、相棒が応えます。アプリにするほどでもない「いまこうしたい」は、その場でやって終わりです。気に入ったら、終わった後に「アプリとして残しますか？」で残せます。

> ブルード、5 人で集合写真を撮りたい。掛け声は「いくよー」で

<p align="center">
  <img src="docs/media/moment.jpg" alt="相棒が「集合写真ですね」と答え、カメラが 4 人を数え、合図で連写し、全員の目と笑顔に丸がついた 1 枚を選ぶ。最後は買い物リストを作ってと頼むと、もうある「家の買い物」を開くか改造するかを聞く">
</p>

1. 相棒が人数と掛け声を読み取り、カメラを開いて全員が入るのを待つ。
2. 「いいよ」の声で、「撮ります。3、2、1」と言って 6 枚連写する。
3. 1 枚ずつ、全員の目・顔の向き・笑顔を見る。だめなら「左から二番目の方、目を閉じていました。もう一枚撮ります」と言って撮り直す。
4. 一番いい 1 枚を見せ、共有シートで LINE や AirDrop に送る。

**遅いと使えないので、速さの置き場所を決めています。**

- 相棒が何をするかは、まず端末の中の決まり（言葉の型と、並んでいる小アプリの名前）で決めます。待ちは 0 です。決まらない時だけ Flash-Lite に聞きます（実測 0.6〜1.2 秒）。
- 顔の判定は端末の中（iPhone は Core Image と Vision、Android は ML Kit）。1 枚あたり数十ミリ秒です。
- 声は良い声を使います。録っておいた声 → 一度作った声（2 回目は待ち 0）→ Gemini の読み上げを流しながら（最初の音まで実測 0.57〜0.6 秒）→ PC の VOICEVOX → 端末の声、の順です。決まった言葉（掛け声など）は開いた時に全部先に声にしておきます。

「〜のアプリを作って」と頼まれた時に、もう近い物が並んでいれば、相棒は「開く・これを元に改造・それでも新しく作る」を出します。改造を選ぶと、元の小アプリを作る役の作業フォルダに写し、同じ形のまま直させます。

## 端末どうし

Bluetooth の機器、交通系 IC や NFC タグ、同じ Wi-Fi の機器、近くの Brood、AirDrop を、小アプリから同じ橋で使えます。

<p align="center">
  <img src="docs/media/devices.jpg" alt="Bluetooth の心拍ベルトにつないで 67 回/分を出す画面、近くの端末と一言をやりとりして AirDrop で届いたメモを出す画面、NFC の「スキャンの準備ができました」、交通系 IC の残高 1,834 円と履歴、共有シート">
</p>

```js
const [belt] = await brood.ble.scan({ services: ['180d'] });          // 心拍ベルト
await brood.ble.connect(belt.id);
await brood.ble.subscribe(belt.id, '180d', '2a37');
const card = await brood.nfc.read({ felica: { system: '0003', services: ['090f'] } });   // 残高と履歴
await brood.share.sheet({ title: '集合写真', file: { name: 'group.jpg', type: 'image/jpeg', base64 } });
```

できないことも書いておきます。iPhone を Suica のように「かざして払う」側にはできません（カードのふり＝HCE は、iOS では承認を受けた事業者にしか開かれていません）。読むことと、NFC タグに書くことまでです。LINE のアルバムに直接入れる公開の仕組みもありません。

## 外の機能と、同じネットワークへの公開

コード小アプリは、PC が代わりにつなぐ外の機能を使えます。鍵は PC から出ません。

| 機能 | できること | 閉じ込め方 |
|---|---|---|
| Postgres | 小アプリごとのデータベース | 小アプリごとのスキーマとロール。毎回 `SET LOCAL ROLE`。`BROOD_PG_URL` が無ければ組み込みの PGlite |
| Slack | 投稿・読む。Slack から「〜を作って」と頼む | 目録に書いたチャンネルだけ |
| http | 外の API | 目録に書いたホストだけ、https だけ |
| Cloud Run | 小アプリを外に公開する | `gcloud` が無ければ送るコマンドだけを返す |

「共有」を押すと、同じ Wi-Fi やテザリングの相手がブラウザで開ける URL と QR が出ます。合言葉は推測できない長さで、期限が過ぎるか止めると消えます。開いた人どうしは小さな値の置き場（room）で同じ画面を見ます。上の買い物リストは、PC の常駐が配った物を別の端末で開いたところです。

何を守り、何を守らないか（残っている穴も）は [docs/advanced.md の「守ること」](docs/advanced.md#守ること何を守り何を守らないか) に表で書いています。公開前に別の目でレビューし、Postgres の分離が `set_config` で破れる穴などを見つけて塞ぎ、試験にしました。

## 仕組み

```mermaid
flowchart LR
  subgraph Phone["スマホ（いまはブラウザのシミュレーター）"]
    H[蜂の巣のホーム<br/>相棒] -->|言葉| R
    RT[定義のランタイム] --> UI[型とデザインシステム]
    BV[コード小アプリの枠] -->|橋 window.brood| HOST[土台の機能<br/>カメラ・声・BLE・NFC]
  end
  subgraph PC["PC（常駐は最低限）"]
    R[受信口 HTTP] --> S[(store)]
    M[MCP サーバー 31 個の道具] --> S
    B[作る役<br/>Claude Code / Gemini] --> V{検査<br/>開いて試す}
    V -->|指摘| B
    V -->|合格| D[配置]
    SV[外の機能<br/>Postgres・Slack・Cloud Run]
    SH[共有の口 :8791]
  end
  D --> RT
  D --> BV
  BV -.->|service.call| SV
```

PC の [MCP サーバー](pc-server/) は、PC の Claude から使う道具を 31 個出しています。定義とコード小アプリの作成・検査・版・差分・巻き戻し・配置、部品の追加、外の機能の呼び出し、共有、Cloud Run、Slack から届いた頼みの一覧などです。許可（どの小アプリにどの外の機能を使わせるか）は利用者だけが出せ、MCP からは読むだけです。

詳しくは [docs/architecture.md](docs/architecture.md)。

## どこまで作れるか

10 本の「ペルソナアプリ」を合格試験にしています。よく知られたアプリの**中心機能だけ**を、この部品で再現できるかを見るものです（名前・見た目・キャラクターは借りていません）。位置ゲーム、徒歩ナビ、ランニング記録、姿勢を見る筋トレ、写真の補正、日記、カメラで調べる・訳す、曲の聞き取り、食事の記録、家電の操作。

<p align="center">
  <img src="docs/media/personas.jpg" alt="10 本のペルソナアプリの画面">
</p>

### 頼み方の長さで、どこまで変わるか

別の 5 人（冷蔵庫の期限、自転車通勤、犬の世話、経費の領収書、赤ちゃんの記録）について、頼み方を「一言」「2〜3 文」「段落」の 3 段で書き、両方の作る役で作らせました。1 人 8 機能を決めておき、定義に入った数を数えています。

<p align="center">
  <img src="docs/media/request-length.svg" width="720" alt="一言: Claude 20.5・Gemini 18、2〜3 文: 21.5・19.5、段落: 39.5・35.5（40 点満点）">
</p>

| 作る役 | 検査に合格 | 開いて主な操作が動いた | 1 件の時間 | 1 件の費用 |
|---|---|---|---|---|
| Claude Code（sonnet） | 15 / 15 | 15 / 15 | 約 51 秒 | 約 33 円 |
| Gemini 3.8 Flash | 15 / 15 | 15 / 15 | 約 25 秒 | 約 4 円 |

<sub>定義（brood/1）での計測。費用は API の料金に直した値。</sub>

- **書いた機能は入り、書かない機能は入らない。** 一言で頼むと、一覧・入力・集計の基本形にとどまります。段落で 8 つ書くと、Claude Code はほぼ全部（40 点中 39.5）を作りました。だから相棒の側で、聞き返しと「近い物の提案」を増やしています。
- **上限を決めていたのは、モデルではなく部品目録でした。** 目録に GPS・天気・写真の列・書き出しを開けると、7 割から 9 割前後まで上がりました。部品で足りない分をコード小アプリに逃がす道を作ったのも、このためです。
- **「動かない」の原因は、AI とは限らない。** 2 回目に見つけた 5 件の不具合は、5 件とも土台か試しの道具の側でした。

計測の全記録は [docs/notes/GEN-PERSONAS2.md](docs/notes/GEN-PERSONAS2.md)。

## 動かす

Node 24 と Python 3 が要ります。

```sh
git clone https://github.com/Saisei2004/brood.git
cd brood
npm run setup          # simulator と pc-server の依存、Python の pyyaml・jsonschema
npm run dev            # http://127.0.0.1:5180/
```

| URL | 見られる物 |
|---|---|
| `/` | 蜂の巣のホーム。右の板で相棒に話しかけられる（「ブルード、集合写真を撮りたい」） |
| `/?scenario=showcase_make` | 上の GIF の台本を再生する |
| `/?app=pitto` | コード小アプリを直接開く（`kaimono`・`hexfill`・`tsunagu` も） |
| `/?app=pose_fitness&theme=dark` | 定義の小アプリを、ダークで開く |
| `/gallery.html` | 部品の一覧と状態 |

小アプリを作らせるには、Claude Code の CLI か Gemini の API キー（環境変数 `GEMINI_API_KEY`）が要ります。キーは PC の中だけで使い、ブラウザにも小アプリにも渡しません。

```sh
(cd simulator && npx playwright install chromium)   # 開いて試す検査に使う
npm run make -- "毎朝の体温を記録して、37.5 度を超えたら知らせてほしい"
npm run make -- "..." --builder gemini
```

PC の常駐（MCP・共有の口・Slack）:

```sh
cd pc-server && npm start
```

試験:

```sh
npm test               # 録画での試験 40 本 + pc-server の 38 本
npm run lint           # 定義の決まり（文言・ボタンの数・空の状態など）
```

## 中身

```
spec/            定義の形式（brood/1）。blocks.yaml が部品の正本で、スキーマと AI 向けの目録を作る
sdk/             橋（brood-sdk.js）。土台の中でも、共有で開いたブラウザでも同じ書き方で動く
simulator/       ランタイムとシミュレーター（素の ES modules、ビルドなし）
  src/core/        式・スキーマ・表（sql.js）・ランタイム
  src/blocks/      部品の実装（1 部品 1 ファイル）
  src/bundle/      コード小アプリの枠・模擬の端末（Bluetooth・NFC・カメラ）
  src/host/        相棒・声・まとめて頼む
  bundles/         コード小アプリの見本 5 本
  gen/             作る役・検査・計測
pc-server/       PC 常駐。受信口・MCP・外の機能・共有の口・Slack
docs/            構想・部品・デザインシステム・高度なアプリ・計測の記録
```

## できていないこと

- **ネイティブのアプリはまだありません。** 構想は SwiftUI（iPhone）と Compose（Android）の土台で、橋の各機能の対応先（Core Bluetooth、Core NFC、Multipeer Connectivity、AVSpeechSynthesizer など）は [docs/advanced.md](docs/advanced.md) に書いてあります。いまあるのは、同じ定義と同じ橋を動かすブラウザのシミュレーターです。カメラ・Bluetooth・NFC・近くの端末は模擬です。ローカルネットワークの機器探しと共有の口は本物です。
- 呼び名で起こすのは、シミュレーターでは書くかブラウザの音声認識です。iPhone では Brood が前に出ている間と、Siri（App Intents）・アクションボタンからになります。裏で常にマイクを開けて待つことは iOS が許していません。
- 相棒と会話を続ける（割り込んで話す）には、Gemini の Live（音声のまま往復する）を使う予定で、まだつないでいません。
- 録画モードと、触りながら喋って直す修正モードは、シミュレーターの上で形だけ動いています。

## 書いた人

[@Saisei2004](https://github.com/Saisei2004)。構想と方針は作者が決め、実装の多くは Claude Code（Anthropic）と一緒に書いています。コミットの作者が `claude` なのはそのためです。

## ライセンス

[MIT](LICENSE)
