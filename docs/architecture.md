# 設計

README の「仕組み」を、コードの場所と一緒にもう一段だけ詳しく書きます。全体の構想は [concept.md](concept.md)、部品の一覧は [blocks.md](blocks.md)、見た目の決まりは [design-system.md](design-system.md) にあります。

- [アプリ定義（brood/1）](#アプリ定義brood1)
- [ランタイム](#ランタイム)
- [画面: 型とデザインシステム](#画面-型とデザインシステム)
- [録画での試験](#録画での試験)
- [生成のパイプライン](#生成のパイプライン)
- [PC 側](#pc-側)
- [決めたこと・決めていないこと](#決めたこと決めていないこと)

## アプリ定義（brood/1）

小アプリは YAML 1 枚です。上の段は 7 つだけです。

| 鍵 | 中身 |
|---|---|
| `meta` | 名前・アイコン・色・権限（理由つき）・最初の画面 |
| `settings` | 利用者が変えられる値。設定画面は土台が自動で作る |
| `data.tables` | 端末内の SQLite の表。列の型は `text・int・real・bool・ts・date・json・file・enum(a\|b)` |
| `nodes` | 部品（入力・処理・出力）。`from` でつなぐとデータフローになる |
| `screens` | 画面。`body` に画面部品を並べる。型は書かない（後述） |
| `rules` | `when`（出来事・時刻）→ `if`（式）→ `do`（動作） |
| `tests` | 録画での試験。大きさの予算には数えない |

ほかに `assets`（作るときに生成する挿絵。8 枚まで）と `scripts`（逃げ道のスクリプト本体）があります。

正本は [`spec/blocks.yaml`](../spec/blocks.yaml) で、部品 172 個の入力・出力・設定・iOS / Android での実装の当てを持っています。ここから 2 つを生成します。

- [`spec/app-definition.schema.json`](../spec/app-definition.schema.json): JSON Schema（2020-12）。`spec/tools/gen.py`
- [`spec/catalog.md`](../spec/catalog.md): AI に渡す部品目録。共有の実装がある部品だけを載せ、使い方の注記（[`catalog-notes.yaml`](../spec/tools/catalog-notes.yaml)）を足す。`spec/tools/catalog.py`

YAML を直して生成し忘れると、CI の `spec is up to date` が落ちます。

### 式

`${today_count.value}` のような式は、[`simulator/src/core/expr.js`](../simulator/src/core/expr.js) の小さな言語です。字句解析と Pratt 構文解析で木を作って評価します。`eval` や `Function` は使いません。

- 書けるのは、参照（`a.b.c`・`a[0]`）、四則と `%`、比較、`and / or / not`、`??`、三項演算子、許した関数の呼び出しです。
- 時間は `300ms`・`1.5s`・`2min` と書けます。
- `__proto__`・`prototype`・`constructor` は名前の段階で弾きます。

表の簡易クエリ（`feedings where fed_at >= ${today} order by fed_at desc limit 5`）は、[`db.js`](../simulator/src/core/db.js) がプレースホルダーつきの SQL に直します。列名は表の宣言と照らし、宣言に無い名前は通しません。

## ランタイム

[`simulator/src/core/runtime.js`](../simulator/src/core/runtime.js) は DOM に依存しません。ブラウザのシミュレーターでも、Node の試験の実行器でも、同じ物が動きます。

- **時計は模擬です。** ブラウザは `requestAnimationFrame` から、試験はループから `advance(ms)` を呼びます。そのため、30 秒の録画を 30 秒待たずに試せます。
- **部品**は [`registry.js`](../simulator/src/core/registry.js) に `registerBlock(type, impl)` で登録します。共有の実装と、特定のアプリだけの実装（`{ app }`）を分けて持てます。部品が受け取る `api` は `get / set / emit / onFrom / effect / db / now / replay / warn` などに絞っています。
- **動作**（`go:` `sheet:` `run:` `write:` `notify:` `speak:` …）は 30 種ほどです。副作用のあるもの（通知・読み上げ・振動・書き出し）は `effect` として外に出すだけにしています。描くのは画面の側で、試験の側は記録して数えます。

## 画面: 型とデザインシステム

画面の定義に、レイアウトの種類は書きません。[`infer.js`](../simulator/src/app/infer.js) が中身から型を選びます。

| 中身 | 型 |
|---|---|
| `type: camera` | T03 カメラ（映像は全面、主ボタンは下端） |
| `ui.map` | T02 地図（`follow: heading` なら進む向きが上） |
| `type: sheet`・`ui.form` | T07 シート・入力 |
| `ui.timer` | T11 大きな数字 |
| `ui.device_card`、大きな数字と目盛り | T06 ダッシュボード |
| それ以外 | T01 一覧 |

型が、主ボタンの位置・余白・状態バーの文字の色（映像の上なら白）まで決めます。色・文字・余白・角丸・動きの値は [`tokens.css`](../simulator/src/styles/tokens.css) にあり、[design-system.md](design-system.md) の数字と対応しています。

こうしたのは、AI に見た目を決めさせないためです。生成した 15 本を並べても、どれも同じ作法で並びます。

## 録画での試験

入力部品（カメラ・マイク・GPS・IMU・タッチ）は、録画（`brood-rec/1`、MCAP にも変換できる）の再生に差し替えられます。試験は定義の中に書きます。

```yaml
tests:
  - id: T-COUNT-01
    recording: "rec://pose_fitness/squat_side_30"
    replay: [cam]
    expect:
      - "abs(count(reps) - label.count) <= 1"      # 30 回のスクワットを ±1 で数える
      - "exact_rate(sets) >= 0.75"
  - id: T-LAT-01
    recording: "rec://pose_fitness/squat_side_30"
    replay: [cam]
    expect: "p95(speak.start - counter.rep) <= 300ms" # 数えてから声が出るまで
```

録画の中で喋った言葉（「いち」「に」…）がラベルになり、`label.count` として正解に使われます。実行器は [`simulator/tools/run-test.mjs`](../simulator/tools/run-test.mjs) で、ブラウザを使いません。`npm run test:runtime` で 40 本を回します。

## 生成のパイプライン

入口は [`simulator/gen/make.mjs`](../simulator/gen/make.mjs) です。

```
頼み ──▶ 理解（足りない点を最大 2 問）──▶ 組み立て ──▶ 検査 ──┬─▶ 配置
                                           ▲               │
                                           └── 指摘（最大 3 回）┘
```

### 検査（[`validate.mjs`](../simulator/gen/validate.mjs)・[`open-check.mjs`](../simulator/gen/open-check.mjs)）

段階を分けて、安い物から順に当てます。

1. **YAML とスキーマ。** 指摘は日本語の短い文にして、そのまま作る役に返します。
2. **大きさの予算。** 生 16 KB・gzip 6 KB まで。
3. **読み込んで 3 秒動かす。** 部品の警告、存在しない出口（`timer.done` は出来事、`timer.elapsed_s` は値。書き間違いが多い）、無い絵の名前を拾います。
4. **開いて押す。** Playwright で開き、主なボタン・保存・2 つ目のタブを押して撮ります。画面の文字に `NaN`・`undefined`・`[object Object]`、値の抜けた「授乳 回」のような文が出たら不合格です。

4 は 2 回目の計測の反省から足しました。1〜3 を通った定義でも、開くと壊れている物がありました。

### 作る役

| | Claude Code（既定） | Gemini |
|---|---|---|
| 形 | ヘッドレスのセッション（`claude -p`） | API を直接呼ぶ |
| 渡す物 | 作業フォルダに `GUIDE.md`（決まり・目録・見本）・`request.md`・`check.mjs` | 同じ中身をプロンプトに |
| 道具 | `Read`・`Write`・`Edit`・`node check.mjs` だけ | なし（定義を返すだけ） |
| 直し方 | 自分で `check.mjs` を回して、合格まで直す | 検査の指摘を返して、もう一度書かせる |
| 聞き返し | `questions.json` に書かせ、答えは `--resume` で同じセッションに渡す | 理解の段で JSON を返させる |

実装は [`claude-code.mjs`](../simulator/gen/claude-code.mjs) と `make.mjs` の `makeGemini` です。

### 絵

定義の `assets` に書いた挿絵は、配置のときに PC が生成します（[`image.mjs`](../simulator/gen/image.mjs)）。頼み・画風・比率のハッシュで保存するので、同じ絵は作り直しません。使うときに絵を作る部品（`proc.image_generate`）も、PC の `/api/image` を通します。API キーはブラウザに渡しません。

## PC 側

[`pc-server/`](../pc-server/) は 2 つの入口を持ち、同じ保存先（`store/`）を読み書きするだけで、互いには通信しません。

- **受信口（HTTP）**: スマホから録画と行の控えを受け取ります。録画は分割して送り、途中から再開でき、sha256 を確かめてから受領を返します。待ち受けるのは `127.0.0.1` と Tailscale のアドレスだけです。
- **MCP サーバー（stdio）**: PC の Claude が使う 15 の道具を出します。定義は版で持ち、差分と巻き戻しができます。検査は `spec/tools/check.py` を呼びます。

## 決めたこと・決めていないこと

決めたこと:

- AI はコードを書かない。部品で足りない所は、逃げ道 2 つ（スクリプト部品・自由画面）だけ。
- PC でローカル LLM は動かさない。PC の役目は受信・MCP・小さなモデルの学習。
- 権限は使う物だけを、理由と一緒に求める。
- 生成の失敗は、利用者に分かる言葉で返す（「大きすぎます。画面と部品を減らしてください」）。

決めていないこと:

- ネイティブの土台（SwiftUI / Compose）での描き方の細部。いまはブラウザのランタイムが参照実装です。
- アプリ専用の拡張を、どの時点で共有の部品に昇格させるか。
- 録画からの小さなモデルの学習と、端末への配置の流れ。
