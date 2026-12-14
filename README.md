<h1 align="center">dodai（土台）</h1>

<p align="center">
  「こういうアプリが欲しい」と言うと、その場で小さなアプリができて、ホーム画面に並ぶ。<br>
  AI はコードを書かない。決まった部品を選んで、つなぐだけ。
</p>

<p align="center">
  <img src="docs/media/make.gif" width="300" alt="ランチャーで「猫のごはんをあげたか家族で分かるようにしたい」と頼むと、AI が質問を 2 つ返し、アイコンが現れ、開くとすぐ記録できる">
</p>

<p align="center">
  <a href="https://github.com/Saisei2004/dodai/actions/workflows/ci.yml"><img src="https://github.com/Saisei2004/dodai/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
  <a href="README.en.md">English</a>
</p>

---

上の 28 秒は、ブラウザで動くシミュレーターの録画です。「猫のごはんをあげたか家族で分かるようにしたい」と頼むと、AI が「何匹？」「誰があげたかも残す？」と聞き返し、9 秒ほどで小アプリが届きます。中身は次の YAML 1 枚です。

<table>
<tr>
<td width="56%" valign="top">

```yaml
spec: dodai/1
meta:
  id: cat_feeder
  name: 猫ごはん
  icon: pawprint
  accent: orange
  entry: home

settings:
  giver_name: {type: str, default: 自分, label: あなたの呼び名}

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
  history: {type: recipe.history, table: feedings,
            date: fed_at, value: count}

screens:
  home:
    type: tabs
    tabs:
      - {screen: today_screen, label: 今日, icon: pawprint}
      - {screen: history, label: 履歴, icon: calendar}
      - {screen: settings, label: 設定, icon: gearshape}
  today_screen:
    title: 猫ごはん
    body:
      - {type: ui.metric, label: 今日の回数（回）,
         value: "${today_count.value}"}
      - {type: ui.list, ...}            # 今日の記録
      - {type: ui.button, label: 記録,
         role: primary, tap: "sheet:add_feed"}
  add_feed: ...                          # 入力シート
```

</td>
<td width="44%" valign="top" align="center">
<img src="docs/media/cat.png" width="280" alt="猫ごはんの画面。今日の回数 1 回、自分があげました ウェット 18:40、記録ボタン、今日・履歴・設定のタブ">
<br><sub>gzip で 0.8 KB。生成 8.7 秒・約 1.6 円（Gemini 3.8 Flash）</sub>
</td>
</tr>
</table>

画面の並べ方、色、余白、空のときの文言、設定画面、履歴のグラフは、AI が決めていません。土台が部品の組み合わせから型（T01〜T12）を選び、共通のデザインシステムで描きます。AI の仕事は「何を記録して、何を数えて、どの画面に何を置くか」を決めることだけです。

## なぜ AI にコードを書かせないのか

AI に Swift などのコードを書かせて、頼まれるたびにビルドする作り方もあります。そうしない理由は 4 つです。

- **壊れ方が読めない。** 生成したコードは、動かすまで何が起きるか分かりません。部品の組み合わせなら、スキーマと型で事前に弾けます。式の言語（`${today_count.value}`）も `eval` を使わない小さなパーサーで、許した関数しか呼べません（[`expr.js`](simulator/src/core/expr.js)）。
- **試験できない。** 部品の入力は差し替えられるので、カメラ・GPS・マイクの代わりに録画を流して、同じ定義を何度でも同じ結果で試せます。いま 40 本の録画試験が CI で回っています。
- **小さくない。** 定義は上限が生 16 KB・gzip 6 KB です。端末に何十本並べても、配るのも差分を見るのも軽い。
- **見た目がそろわない。** AI に UI を書かせると、アプリごとにボタンの位置も余白も変わります。型とデザインシステムを土台が持つことで、どのアプリも同じ手触りになります。

代わりに失うのは自由度です。部品で表せない物は作れません。そのため、逃げ道を 2 つ（入出力の決まった小さなスクリプト部品と、WebView の自由画面）だけ用意し、何度も逃げ道で書いた物は正式な部品に昇格させる方針にしています。

## 仕組み

```mermaid
flowchart LR
  subgraph Phone["スマホ（いまはブラウザのシミュレーター）"]
    L[ランチャー] -->|言葉・録画| R
    RT[ランタイム<br/>部品・規則・表] --> UI[型とデザインシステム]
  end
  subgraph PC["PC（常駐は最低限）"]
    R[受信口 HTTP] --> S[(store)]
    M[MCP サーバー] --> S
    B[作る役<br/>Claude Code / Gemini] --> V{検査}
    V -->|指摘| B
    V -->|合格| D[配置]
  end
  D --> RT
```

1. **理解**: 頼みを読んで、足りないことを最大 2 問だけ聞き返す。
2. **組み立て**: 部品目録（AI に渡すのは 38 部品と使い方の注記）を見て、定義の YAML を書く。
3. **検査**: スキーマ → 実際に読み込んで 3 秒動かす → 存在しない出口（`timer.done` の書き間違いなど）の検出 → Playwright で開いて主なボタンを押し、画面に `NaN` や空の値が出ないかを見る。落ちたら指摘を作る役に返して直させる（最大 3 回）。
4. **配置**: 定義に挿絵（`assets`）があれば PC で画像を生成して添え、ランチャーに並べる。

作る役は 2 つから選べます。既定は **Claude Code** で、作業フォルダに目録・決まり・検査スクリプトを置いて、ヘッドレスのセッションを立てます。使える道具は `Read`・`Write`・`Edit` と `node check.mjs` だけで、検査が通るまで自分で直します。もう 1 つは **Gemini の API** で、速くて安い代わりに部品の使い切りが甘い、という差が出ています（下の計測）。切り替えは `DODAI_GEN_BUILDER=gemini` です。

PC 側の [MCP サーバー](pc-server/) は、PC の Claude から使う道具を 15 個出しています。定義の作成・検査・版・差分・巻き戻し・配置、録画の一覧と中身（間引いた時系列と代表フレーム）、録画での試験、学習の依頼、スマホへの「もう一度撮って」の依頼です。

詳しくは [docs/architecture.md](docs/architecture.md)。

## どこまで作れるか

10 本の「ペルソナアプリ」を合格試験にしています。よく知られたアプリの**中心機能だけ**を、この部品で再現できるかを見るものです（名前・見た目・キャラクターは借りていません）。位置ゲーム、徒歩ナビ、ランニング記録、姿勢を見る筋トレ、写真の補正、日記、カメラで調べる・訳す、曲の聞き取り、食事の記録、家電の操作。

<p align="center">
  <img src="docs/media/personas.jpg" alt="10 本のペルソナアプリの画面">
</p>

この 10 本は人の手で定義を書き、足りない部品を土台に足しながら作りました（アプリ専用の拡張は `simulator/src/blocks/ext/pNN`）。AI が一から作れるのは、いまは共有の部品の範囲だけです。

### 頼み方の長さで、どこまで変わるか

別の 5 人（冷蔵庫の期限、自転車通勤、犬の世話、経費の領収書、赤ちゃんの記録）について、頼み方を「一言」「2〜3 文」「段落」の 3 段で書き、両方の作る役で作らせました。1 人 8 機能を決めておき、定義に入った数を数えています。

<p align="center">
  <img src="docs/media/request-length.svg" width="720" alt="一言: Claude 20.5・Gemini 18、2〜3 文: 21.5・19.5、段落: 39.5・35.5（40 点満点）">
</p>

| 作る役 | 検査に合格 | 開いて主な操作が動いた | 1 件の時間 | 1 件の費用 |
|---|---|---|---|---|
| Claude Code（sonnet） | 15 / 15 | 15 / 15 | 約 51 秒 | 約 33 円 |
| Gemini 3.8 Flash | 15 / 15 | 15 / 15 | 約 25 秒 | 約 4 円 |

<sub>3 回目の計測（生成の中で開いて試す検査を入れた後）。費用は API の料金に直した値。</sub>

分かったことは 3 つです。

- **書いた機能は入り、書かない機能は入らない。** 一言で頼むと、一覧・入力・集計の基本形にとどまります。段落で 8 つ書くと、Claude Code はほぼ全部（40 点中 39.5）を作りました。だから土台の側で、聞き返しを増やすのが効きます。
- **上限を決めていたのは、モデルではなく部品目録でした。** 1 回目は、どちらも GPS・天気・写真の列・書き出しを作れず 7 割止まり。目録にこれらを開けると、段落の頼み方で 9 割前後まで上がりました。
- **「動かない」の原因は、AI とは限らない。** 2 回目に見つけた 5 件の不具合は、調べると 5 件とも土台（隠れている間に描いた帯が更新されない、など）か試しの道具の側でした。直したうえで、生成の途中で実際に開いて試す検査を足しています。

計測の全記録は [docs/notes/GEN-PERSONAS2.md](docs/notes/GEN-PERSONAS2.md) と [docs/evaluation.md](docs/evaluation.md) にあります。

## 動かす

Node 24 と Python 3 が要ります。

```sh
git clone https://github.com/Saisei2004/dodai.git
cd dodai
npm run setup          # simulator と pc-server の依存、Python の pyyaml・jsonschema
npm run dev            # http://127.0.0.1:5180/
```

| URL | 見られる物 |
|---|---|
| `/` | ランチャー。アイコンを押すと小アプリが開く |
| `/?scenario=showcase_make` | 上の GIF の台本を再生する |
| `/?app=pose_fitness&theme=dark` | 小アプリを直接、ダークで開く |
| `/gallery.html` | 部品の一覧と状態 |

小アプリを作らせる（生成）には、Claude Code の CLI か Gemini の API キー（環境変数 `GEMINI_API_KEY`）が要ります。キーは PC の中だけで使い、ブラウザには渡しません。

```sh
(cd simulator && npx playwright install chromium)   # 開いて試す検査に使う
npm run make -- "毎朝の体温を記録して、37.5 度を超えたら知らせてほしい"
npm run make -- "..." --builder gemini
```

試験:

```sh
npm test               # 録画での試験 40 本 + pc-server の 22 本
npm run lint           # 定義の決まり（文言・ボタンの数・空の状態など）
```

## 中身

```
spec/            アプリ定義の形式（dodai/1）
  blocks.yaml      部品 172 個の正本。ここからスキーマと AI 向けの目録を作る
  apps/            10 本のペルソナアプリの定義と録画試験
  tools/           gen.py（スキーマ）・catalog.py（目録）・check.py（検査）
simulator/       ランタイムとシミュレーター（素の ES modules、ビルドなし）
  src/core/        式・スキーマ・表（sql.js）・ランタイム。DOM に依存しないので Node でも同じに動く
  src/blocks/      部品の実装（1 部品 1 ファイル）
  src/app/         型（T01〜T12）と画面の積み方
  gen/             作る役（make.mjs）・検査（validate.mjs・open-check.mjs）・計測（eval.mjs）
  tools/           録画試験・lint・撮影・動画
pc-server/       PC 常駐。受信口（HTTP）と MCP サーバー
docs/            構想・部品の一覧・デザインシステム・ペルソナ・計測の記録
```

## できていないこと

正直に書いておきます。

- **ネイティブのアプリはまだありません。** 構想は SwiftUI（iPhone）と Compose（Android）の土台ですが、いまあるのは同じ定義を解釈するブラウザのランタイムです。カメラ・GPS・骨格推定などは、録画の再生と作った映像で模擬しています。
- 生成で作れるのは共有の部品（38 個）の範囲です。ペルソナアプリが使うアプリ専用の拡張は、まだ AI に渡していません。
- 録画モード（カメラ・音・IMU・タッチを時刻をそろえて MCAP に残す）と、触りながら喋って直す修正モードは、シミュレーターの上で形だけ動いています。
- PC での小さなモデルの学習は、依頼を積むところまでです。

## 書いた人

[@Saisei2004](https://github.com/Saisei2004)
