# app-factory 模擬（mock）

アプリ定義（`dodai/1` の YAML）を、iPhone 17 Pro 相当の枠の中でそのまま動かす模擬。
DESIGN-SYSTEM.md の値（色・文字・余白・動き・型・部品）だけで画面を作り、入力は録画（`dodai-rec/1`）の再生で動く。

## 起動

```
cd mock
npm install                 # 初回だけ（js-yaml・playwright・sql.js・lucide-static）
node serve.mjs              # http://127.0.0.1:5180/
```

Claude のプレビューからは `.claude/launch.json` の `app-factory-mock`。

| URL | 内容 |
|---|---|
| `/` | ランチャーから始める |
| `/?app=pose_fitness` | 小アプリを直接開く |
| `/?scenario=pose_fitness` | 台本を再生（scenarios/pose_fitness.json） |
| `/?theme=dark` `&panel=0` `&rec=walk_out` `&speed=2` | ダーク／解説パネルなし／別の録画／模擬の時計の速さ |
| `/gallery.html?theme=dark` | 部品の一覧と状態（§4・§4.0） |

音は出さない（声は字幕、音・振動は解説パネルの記録と端末の揺れで見せる）。

## 構成

```
serve.mjs                依存なしの静的サーバー（/spec/ は ../spec）。POST /api/recordings で録画を out/rec/ に保存
index.html / gallery.html
apps/index.json          ランチャーに並ぶ小アプリ（定義の無い物は並びの見本。押すと「見本」と出る）
scenarios/*.json         台本
shared/**                共有パック（種目の判定値・文言・テンプレート）
fixtures/rec/<app>/*.json  録画のフィクスチャ（dodai-rec/1）。tools/make-fixtures.mjs で作る
src/core/                実行系（DOM 非依存。Node でも同じに動く）
  expr.js                式（${...}）の評価器。eval は使わない（Pratt 構文解析＋許可した関数だけ）
  schema.js              JSON Schema（2020-12 の使う部分）の検査。日本語の指摘
  db.js                  表（sql.js の SQLite）。簡易クエリ "表 where … order by … limit n" → SQL
  runtime.js             部品（nodes）のデータフロー（from）、規則（when→do）、動作 26 種、画面の移動
  registry.js / loader.js
src/blocks/*.js          処理系の部品（1 部品 1 ファイル。input.* proc.* recipe.* output.* data.*）
src/blocks/ui/*.js       画面部品（ui.*。ブラウザだけ）
src/app/                 型（templates.js: T01〜T12）と画面の積み方（view.js）
src/ui/                  部品の見た目（kit.js・chart.js・camera-view.js・overlays.js・dom.js・アイコン）
src/render/              模擬の映像（scene.js: 部屋と人物・料理）と地図（map.js: 種から決まる街）
src/sim/                 録画の読み書き（recording.js）とスクワットの骨格の生成（fixtures/squat.js）
src/shell/               端末の枠（phone.js）とランチャー（launcher.js）
src/modes/               修正モード（edit-mode.js）・録画モード（record-mode.js）
src/stage/               舞台（main.js）・台本の再生（director.js）・部品の一覧（gallery.js）
src/styles/              tokens.css（§2 の値）・shell・components・launcher
tools/                   run-test.mjs・shoot.mjs・shoot-gallery.mjs・make-fixtures.mjs・gen-icons.mjs
shots/core/              確認用のスクリーンショット
```

## 型（画面のレイアウト）

画面定義に型の ID は書かない（スキーマが許さない）。土台が画面の `type` と部品から推す（`templates.js` の `inferTemplate`）。
`camera` → T03（記録中の T04 を重ねた形）、`map` → T02、`sheet` → T07、`settings` → T09（自動で作る）、
`ui.timer` か `ui.card kind: numbers` → T11、先頭が `ui.chart` → T05、それ以外 → T01。
部品の置き場所・主ボタンの位置・余白は型が決める。例: カメラの型では大きな数字は右上、目盛りは右端、一時の文字は下の帯、
進行のレシピ（`recipe.set_progress`）があれば状態の帯・一時停止・長押しで終了を土台が足す。

## 部品の足し方

1. 処理系なら `src/blocks/<type>.js`、画面部品なら `src/blocks/ui/<type>.js` を作る。
2. `registerBlock('<type>', {...})` で登録し、`src/blocks/index.js`（または `ui/index.js`）に import を 1 行足す。

処理系の部品:

```js
registerBlock('proc.example', {
  primary: 'value',                 // 部品名だけで参照された時の出口
  create(api) {                     // api: cfg, get(key, scope), input(), set(port, v), emit(evt, payload), signal, on, exec, now, warn, db, replay(topic)
    return {
      update(t, dt) { const v = api.input(); api.set('value', v * 2); },   // 30fps の刻みで呼ばれる
      actions: { run(scope) {} },   // 動作 run:/start:/stop: で呼ばれる
      screens() { return {} },      // レシピが画面を作る時
    };
  },
});
```

画面部品: `render(item, c)` が要素を返す。`c.val(式)`・`c.act(item, scope)`（tap を実行）・`c.live(fn)`（毎フレーム）・`c.onData(fn)`（表の変更）。
見た目は `src/ui/kit.js` の部品とトークンだけを使う。未実装の部品は「この部品はまだ模擬にありません」の札と警告で代わりに動く。

## 台本の書き方

`scenarios/<名前>.json` の `steps` に動作を並べる。指の丸（押した跡・ドラッグの軌跡）が出て、話した言葉は端末の下に字幕で出る。

```json
[{"tap": "launcher.icon:pose_fitness"}, {"wait": 800}, {"tap": "text:脚の基本"},
 {"until": "sets.state == 'active'"}, {"say": "ストップ"}, {"advanceSim": 5000}, {"shot": "05-active"}]
```

| 動作 | 意味 |
|---|---|
| `tap` / `longPress` / `drag`(`dx`,`dy`) / `touch` | 対象を押す／長押し／ドラッグ／修正モードで触れる |
| `say` | 話す。小アプリの声の入力（`sim.speech`）、修正モード・録画モードでは文字起こし |
| `wait` / `advanceSim` / `until` | 実時間で待つ／模擬の時計だけ早送り／式が真になるまで待つ（`screen == set_summary` も可） |
| `shot` / `note` / `mode` / `home` / `theme` / `speed` | 撮影の合図／解説／`edit`・`record`・`none`／ホームへ／テーマ／速さ |

対象: `launcher.icon:<id>`・`launcher.make`・`tab:<画面>`・`text:<見えている文字>`・`button:<文字か aria-label>`・`part:<部品の札>`・`menu:<項目>`・`css:<セレクタ>`。

撮影: `node tools/shoot.mjs <台本名> [--theme dark]` → `shots/core/<台本>-<テーマ>-<名前>.png`。コンソールのエラーが 1 つでもあれば終了コード 1。

## 録画（dodai-rec/1）と試験の実行器

録画は PC 側（`pc/README.md`・`pc/src/recordings.mjs`）と同じ形:

```
{ format: "dodai-rec/1", app, name, started_at, duration_ms,
  streams: { camera: {kind, samples:[{t, brightness, scene}]}, pose: {kind:"pose", samples:[{t, people:[{id, kp:{nose:{x,y,c}, …}}]}]}, touch: … },
  labels: [{t, text, kind: "rep_end"|"bad_form"|"out", value?, rule?}] }
```

`t` は ms。関節は COCO の 17 点（`l_knee` など）で 0..1（縦長 9:19.5 の枠）。入力の再生の時計は、カメラの画面（`type: camera`）を開いた時を 0 とする。
録画モードの「保存して PC に送る」は同じ形で `out/rec/<app>/<name>.json` に書く。

試験（PC の MCP `test_run` が呼ぶ。カレントは app-factory）:

```
node mock/tools/run-test.mjs --app pose_fitness --test T-COUNT-01
→ {"ok":true,"pass":true,"expects":[{"expect":"abs(count(reps) - label.count) <= 1","pass":true,"measured":0}, …],"measured":{…}}
```

定義は `--def` > `DODAI_APP_FILE` > `$DODAI_STORE/apps/<id>/versions` の最新 > `apps/index.json` > `spec/examples`。
録画 `rec://<app>/<name>` は `$DODAI_STORE/recordings/<app>/<name>/data.json` か `fixtures/rec/<app>/<name>.json`。
合格で終了コード 0、不合格 1、実行できない 2。式の関数: `count(表)`・`exact_rate(表)`・`recall(表, label.bad_form)`・`p95/p50/mean`・`<部品>.state_at(t)`・`label.*`。

## 色の名前の対応

スキーマのアクセント 13 色を DESIGN-SYSTEM の 12 色へ: `red`→coral、`yellow`→amber、`gray`→graphite、`mint` は独自の値（#0B7558 / #4EDCA8）。
04 の定義は `accent: orange`（DESIGN-SYSTEM の P04 は teal だが、定義に従った）。

## 未実装・割り切り

- 処理系: `recipe.voice_note`・`recipe.search`・`input.mic`・`input.location`・`input.photo_pick`・`input.weather`・`proc.geocode`・`proc.ask_ai`・`data.query`・`proc.aggregate`・`ctrl.job_queue`・`output.notify`・`output.export` ほか（06 ひび帳は開くが、これらは空の部品）。
- 画面部品: `ui.audio`・`ui.image_view`・`ui.ar_view`・`ui.image_editor`・`ui.free_screen`・`ui.canvas` と later の物。T02（地図＋下シート）・T05・T06・T10 は推す規則と骨組みだけで、専用の作り込みは T01・T03/T04・T07・T09・T11・T12。
- 規則の時刻の条件（毎朝 7 時など）、通知、iPad の 2 列、Android の見た目、横向き。
- 修正モードの「案」は模擬（触れた部品と言葉から、消す・名前を変える・並びを変える・色を変える・主ボタンにする の 5 型だけ）。本物は AI が作る。
- 録画モードは模擬の映像の入力（再生中の録画）を書き出す。本物のカメラ・マイクは使わない。
- 声は字幕だけで、読み上げの音は出さない。ランチャーの「作る」と長押しの「共有」は未接続。
- ランチャーの 6 本（散歩ログ・近所の地図ほか）は並びの見本で定義は未収録（押すと「見本」と表示）。
- 文字の大きさの設定（Dynamic Type）、VoiceOver の通しの確認はしていない（aria の名前・役割は付けてある）。
