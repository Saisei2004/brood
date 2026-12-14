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
| `&perm=ask` `&perm=granted` `&perm=denied` | 権限の初めの状態: 初めて開いた時（説明→OS の確認）／許可済み／全部オフ（下の「初回の状態」） |
| `&offline=7:12` | オフラインの帯「オフライン・7:12時点の内容です」 |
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

画面定義に型の ID は書かない（スキーマが許さない）。型と変種は `src/app/infer.js` の `inferLayout(画面定義, rt, id)` が `{template, variant}` で決める。引く順:
1. 画面定義の手がかりの鍵 `template`・`variant`（レシピが作る仮想の画面だけが書ける。例 recipe.teach の画面は `T08`＋`teach`）。
2. アプリの規則 `defineLayoutRule((sd, rt, id) => ({template, variant}) | null, { app })`（app を付けるとそのアプリだけ。例 sound_id の曲の結果 → T11 の result）。
3. 内容からの規則: `camera` → T03、`map` → T02（`ui.map` が `follow: heading` なら変種 heading）、`settings` → T09（自動で作る）、`sheet` → T07、
   `ui.image_editor`・`ui.free_screen` → T05、`ui.text_editor` → T07 の変種 long（長文）、`ui.timer` か `ui.card kind: numbers` → T11、
   `prominence: half_screen` の `ui.button` → T10、`ui.device_card`、または `ui.metric`（hero）と `ui.gauge` → T06、`ui.form` → T07、それ以外 → T01。

型の描き方は `defineTemplate(id, fn, { variant, app })` で登録する。描く時は「型＋変種＋アプリ → 型＋変種 → 型＋アプリ → 型」の順に探す
（例 p01 は `defineTemplate('T02', fn, { variant: 'heading', app: 'location_game' })`、p08 は T01 の history・ambient と T08 の teach）。
型の根の要素には `data-variant` が付き、class は `tNN`・`tNN--変種` の形（部品の class は担当の接頭辞 `p02-` など）にする。
状態バーの文字の色は型が決める: 根の要素の `_onMedia`（真偽か、毎フレーム呼ぶ関数）が真なら白（カメラの型、T05 の編集中など）。

部品の置き場所・主ボタンの位置・余白は型が決める。例: カメラの型（T03）では映像（`ui.camera_view`・`ui.ar_view`・登録に `slot: 'media'` を書いた部品）は全面、
大きな数字は右上、目盛りは右端、一時の文字は下の帯、帯（banner）は上、`ui.choice` は下のモードの段、主ボタンは下端。
シャッターの段（左＝写真から・中央＝シャッター・右＝履歴）は部品が `c.t03 = {el, top, bottom, modes, left, center, right}` に入れる（入れた時だけ出る）。
進行のレシピ（`recipe.set_progress`）があれば状態の帯・一時停止・長押しで終了を土台が足す。

**T04 記録中ダッシュボード**（カメラの無い形）: [上] 帯 ／ [中] 主数字・副数字・地図やグラフ ／ [下] 操作。部品は `c.t04 = {el, top, main, bottom}` を受け取る。`slot: 'media'` の部品は画面いっぱい（p03 の記録中）。本文に `ui.camera_view` があればカメラの形（T03 と同じ描き方）。

**T07 の変種 long（長文。書く画面）**: 戻る＋小さい題名、大見出しなし、本文の部品、[下] 道具の帯。部品は `c.t07 = {el, scroll, tools}` の `tools` に帯を入れる（入れると下に浮く）。

**タブの中の画面**: 下端のボタン（`.bottom-bar`）はタブバー（83pt）の上に置く。T02 はシートの低い段と下の浮きにタブバーの高さを足す。

**T05 エディタ**（`src/app/tpl/T05.js`、担当 p05）: 本文に `ui.image_editor`（または `ui.text_editor`・`ui.free_screen`）があると、
[上の帯] キャンセル ↶ ↷ 比較 履歴 完了 ／ [中央] 写真 ／ [下] 操作パネル＋道具の列 の枠になり、編集中は暗い地に固定する。
エディタの部品は `c.t05 = {el, top, stage, panel, tools}` を受け取って帯に中身を入れ、返した要素は stage に置かれる。
ほかの部品は操作パネルの上に並ぶ。エディタの部品が無い T05 は大見出し＋中身＋下端のボタンで描く。編集中は状態バーを白にする（`_onMedia`）。

**T06 ダッシュボード**（`src/app/tpl/T06.js`、担当 p10。p09 の今日のまとめも使う）: 画面の本文を上から見て置き場所を決める。
- `ui.choice` → 見出しの下の segment（値は `ui.<id>.value`）。`ui.card`（`kind: chip`・`source` あり）→ 場面チップの横並び。押すと確認なしで `tap` を実行し、5 秒の「取り消す」トーストを出す（`tap` が `call:<部品>.<動作>` なら取り消しは `call:<部品>.undo`）。
- `ui.device_card`・`ui.metric`・`ui.gauge`・`ui.chart` → タイル。続けて並んだ物は 1 つの 2 列の格子にまとめる（小 1×1・横長 2×1・大 2×2）。`ui.button`（primary）→ 下端（タブの中ならタブバーの上）。ほかの部品はそのまま。
- タイルは押す = 最もよく使う 1 動作、長押し・右上の › = 詳細シート。送信中（`sending`）は押しても何もしない、失敗（`failed`）は理由を赤字で出して揺れる、応答なし（`unreachable`）は記号に斜線で、押すと詳細。
- 作り方の差し替え: `defineTileAdapter(type, adapter, { app })`。`adapter(item, c, fallback)` がタイルの記述 `{key, size: s|w|l, group, name, icon, state, value, unit, on, status, note, tag, body(), bodyKey, tap(), detail(api), detailTitle, detailDetent}` の配列を返す。`app`（meta.id）を付けるとそのアプリだけに効く。`fallback`／`TILE_DEFAULTS` が既定の作り方。`{tiles, empty}` の形なら、タイルが 1 枚も無い時の空の状態（`{icon, title, body}`）も出せる。`'scene_toast'` は場面チップのトーストの文。
- 詳細シートの `api`: `live(fn)`（開いている間だけ毎フレーム）・`onData(fn)`・`close()`・`refresh()`。

**T02 地図＋下シート**（`src/app/tpl/T02.js`、担当 p02。p01 位置ゲーム・p03 運動記録・p06 ひび帳も使う）: 画面の `type: map` がこの型になる。見た目は `src/styles/ext/p02.css` の `.t02-*`。
- 置き場所: 本文の最初の `ui.map` → 全面の地図。`ui.metric`（`prominence: hero`）→ 上の案内板（矢印の記号＋距離＋文）。`ui.banner` → 上に浮く帯。`ui.button`（`role: primary`・`prominence: large`）→ 下中央の色付きガラス。残りの部品 → 下シート。残りがボタンだけならシートを作らず、下に 1 枚のガラスの列にする。
- `ui.map` の項目: `pins`（`{source, title, selected, tap, deselect}`。source は表への問い合わせか `${…}` の配列。行は `x, y` と `id`／`ref`）、`track`（点の列 `[{x,y}]`、または候補の列 `[{points, selected}]`。選ばれていない線は淡く描く）、`circles`（`[{x,y,r}]`）、`follow`（`none`・`user`・`heading`）、`zoom`。現在地は `input.location`（または `proc.gps_clean`）の出口 `location`／`fix` から自動で取る。
- 地図の操作: ドラッグ・ホイール・ダブルタップ。ピンを押すと `pins.tap`（scope に row）、何も無い所を押すと `pins.deselect`。ピンを選ぶとシートの上の真ん中に来るよう地図をずらす。ピンの組が変わると全部が入るように合わせ、線が変わると線全体に合わせる。`follow` の時は現在地を追い、案内板がある時は進む向きを上にして現在地を下寄りに置く。
- 浮き（右上の 1 枚のガラス）: 現在地・地図の種類（標準／色を抑える）・北を上（回っている時だけ）。
- シートの段: low（先頭の 1〜2 個が見える高さ。中身が少なければ全部）・mid（画面の約半分）・high（上まで。地図は暗くなり触れない）。つまみでも中身でもドラッグで動き、mid までは地図も触れる。見えている部品の組（`when`）が変わった時だけ段を決め直す: 検索欄を開いた → high、ピンを選んだ・`${…}` の一覧（検索結果・候補）・`ui.card kind: header` → mid、それ以外 → low。
- シートの中の描き方: `ui.search`（右に声の記号。開いている時は「キャンセル」）、`ui.list`（`style: grid` はよく使う場所のチップ、`cards` は候補の比較、`compact`・既定は行）、`ui.card kind: header`＋閉じる、`ui.choice`（`mode` で segment）、`ui.button_row`（記号＋文字の横並び）、`photo_grid`（`kind: map` の札は地図の切り抜き）、`ui.metric` の列＋終了ボタン。ほかの部品は土台の描き方。
- 記号: 地図・乗り物・店の記号も土台の icon-map にある。`import { sym } from '../app/tpl/T02.js'` は土台の icon() と同じ。
- タブの中（`o.inTabs`）では根に `t02--tabs` が付き、シートの低い段と下の浮きをタブバーの上に置く。

**T10 1 ボタン待受**（`src/app/tpl/T10.js`、担当 p08）: 本文に `ui.button`（`prominence: half_screen`、`tap: run:<部品>`）があると、中央の大ボタン（168px）＋下の「最近」の行の画面になる。
- ボタンの見た目は対象の部品の出力で決まる: `state`（idle・listening・searching・found・none・denied）、`level`（0〜1、輪が音量に反応。動きを減らす設定では太さだけ）、`elapsed`・`limit`・`hint`、`auto`（長押しで自動で聴き続ける。上に止める札）、`result`（見つかった物）。動作は `run`・`stop`・`auto`・`retry`・`close` を呼ぶ。
- 見つからない時はヒントと「もう一度」、`when` が真のほかの `ui.button` を並べる。結果は下から出るパネル（下へ引いて閉じる。開いている間はタブバーを隠す）。
- 結果の中身（ジャケット・地図）は `registerT10Media(appId, {media(row,size), map(row,view), mount(view)})` でアプリが差し替える。T11 の変種 result（`defineTemplate('T11', …, { variant: 'result' })`。sound_id は `ui.card kind: header` の `source: row` の画面を規則で選ぶ）は全画面の詳細として同じ描き方を使う。

## 部品の足し方

1. 処理系なら `src/blocks/<type>.js`、画面部品なら `src/blocks/ui/<type>.js` を作る。
2. `registerBlock('<type>', {...})` で登録し、`src/blocks/index.js`（または `ui/index.js`）に import を 1 行足す。
3. 一つのアプリだけの実装は `registerBlock('<type>', {...}, { app: '<meta.id>' })`。そのアプリでは共有の実装より優先され、
   書かなかった鍵（primary・create・render）は共有の実装を引き継ぐ。画面部品の `render(item, c, base)` の `base` は共有の描き方（無ければ null）。
   画面部品の登録に `slot: 'media'` を書くと、カメラの型・T04 で画面いっぱいに置かれる。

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
`c.tpl`・`c.variant` は描いている画面の型と変種、`c.t03`・`c.t04`・`c.t05`・`c.t07` は型が渡す置き場所。

よく使う効果: `{toast: {text, icon, undo}}`（undo は「取り消す」で行う動作。部品からは `rt.effect({type: 'toast', text, icon, undo: () => …})`）。
`delete:<表>` の動作は「削除しました」のトーストを出し、「取り消す」で戻す。
共有の `proc.ask_ai` は模擬（state・遅れ・output の形の見本の答え）。答えの中身は `defineAiAnswer((input, ctx) => 値, { app })` で決める。
`ui.choice` は `items`・`bind`・`mode`、`ui.list` の `row` は `title・subtitle・thumb・snippet・trailing`（trailing が真偽ならスイッチ）と `group_by` を読む。
記号: SF Symbols の名前 → Lucide の対応は `src/ui/icon-map.js`（Lucide の名前で直接使う物は `EXTRA_ICONS`）。足したら `node tools/gen-icons.mjs`。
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
| `perm` / `offline` | 権限の状態を変える（`ask`・`granted`・`denied`。開いているアプリにもすぐ効く）／オフラインの帯（`"7:12"` で出す、`false` で消す） |

台本の形 `{"about": "…", "clock": "19:30", "perm": "ask", "offline": "7:12", "steps": [...]}` の `clock` で、アプリを開いた時の模擬の時刻を決める（夜の場面など。無ければ 7:40）。`perm`・`offline` は初めの状態（無ければ許可済み・オンライン）。

対象: `launcher.icon:<id>`・`launcher.make`・`tab:<画面>`・`text:<見えている文字>`・`button:<文字か aria-label>`・`part:<部品の札>`・`menu:<項目>`・`css:<セレクタ>`。

撮影: `node tools/shoot.mjs <台本名> [--theme dark]` → `shots/core/<台本>-<テーマ>-<名前>.png`。コンソールのエラーが 1 つでもあれば終了コード 1。

## 録画（dodai-rec/1）と試験の実行器

録画は PC 側（`pc-server/README.md`・`pc-server/src/recordings.mjs`）と同じ形:

```
{ format: "dodai-rec/1", app, name, started_at, duration_ms,
  streams: { camera: {kind, samples:[{t, brightness, scene}]}, pose: {kind:"pose", samples:[{t, people:[{id, kp:{nose:{x,y,c}, …}}]}]}, touch: … },
  labels: [{t, text, kind: "rep_end"|"bad_form"|"out", value?, rule?}] }
```

`t` は ms。関節は COCO の 17 点（`l_knee` など）で 0..1（縦長 9:19.5 の枠）。入力の再生の時計は、カメラの画面（`type: camera`）を開いた時を 0 とする。
録画の `touch`（`{t, act, value, …}`）と `speech`（`{t, text}`）は、実行系がこの時計で `replay.touch`・`replay.speech` の出来事として流す（部品は `api.on('replay.touch', fn)` で聞く）。
録画モードの「保存して PC に送る」は同じ形で `out/rec/<app>/<name>.json` に書く。

試験（PC の MCP `test_run` が呼ぶ。カレントは app-factory）:

```
node simulator/tools/run-test.mjs --app pose_fitness --test T-COUNT-01
→ {"ok":true,"pass":true,"expects":[{"expect":"abs(count(reps) - label.count) <= 1","pass":true,"measured":0}, …],"measured":{…}}
```

定義は `--def` > `DODAI_APP_FILE` > `$DODAI_STORE/apps/<id>/versions` の最新 > `apps/index.json` > `spec/examples`。
録画 `rec://<app>/<name>` は `$DODAI_STORE/recordings/<app>/<name>/data.json` か `fixtures/rec/<app>/<name>.json`。
合格で終了コード 0、不合格 1、実行できない 2。式の関数: `count(表)`・`count(a.ev)`（出来事の数）・`a.ev[0]`（n 番目の時刻）・`exact_rate(表)`・`recall(表, label.bad_form)`・`p95/p50/mean`・`<部品>.state_at(t)`・`label.*`。
出来事の記録はアプリを始める前から付く（`app.open` の規則が出す最初の出来事も入る）。

## 色の名前の対応

スキーマのアクセント 13 色を DESIGN-SYSTEM の 12 色へ: `red`→coral、`yellow`→amber、`gray`→graphite、`mint` は独自の値（#0B7558 / #4EDCA8）。
04 の定義は §10 に合わせて `accent: teal`（運動記録の orange と分けた）。`cyan` は青（#0A63D6）と見分けられるよう #0E7490 / #22D3EE（白地 5.4:1・黒地 11.6:1。DESIGN-SYSTEM §2.1.3 も直した）。
地の色を固定した層（写真なおしの暗いエディタ・その上のシート）は `.theme-dark` を付ければ、文字・アクセントの色も役割の色から引き直す（`color` を明示しているので、親の黒い文字を継がない）。

ランチャーの並び（`apps/index.json`）は 4 列で、同じ色・近い色（緑と青緑、水と青など）や同じ記号が上下左右で隣り合わない順にしてある。開く時に `checkNeighbors` が調べ、隣り合えば解説パネルに出す。新しい印（`new`）は作り終えた直後の 1 個だけ。

## 土台が決める作法（全アプリ共通）

- **下端の主ボタン**: `bottom-bar` の裏は不透明（上 24pt だけぼかし）で、中身の文字と重ならない。無効のボタンも不透明の地。中身の下の余白は、下端の操作の高さ（測る）＋タブバー＋`space.7` から決まる。副のボタンは灰色の地＋アクセントの文字で全幅にしない。
- **シートの主ボタン**: `role: primary` のボタンと `ui.form` の保存は、シートの下端の枠（`openSheet` の `footer`）に入り、段に関係なく常に見える。中身だけがスクロールする。保存するシートは閉じる手段が左上の「キャンセル」1 つ。地図の下シート（T02）も同じで、主ボタンはシートの見えている下端に固定。
- **閉じる**: T11（結果・まとめ）は下端にボタンがあれば × を出さない（無ければ右上に「完了」）。
- **トースト**: 上のボタンを避けて置く（片側だけにボタンがあれば空いている側へ寄せる。間が狭ければボタンの段の下）。文は 2 行まで。画面・タブが変わったら消す。早送りで模擬の時計が 4 秒以上進んだ時も消す。
- **大見出し**: ナビの段（状態バーの直下 54pt から 44pt）の下に `space.2`。見出しの左端は、下がカードの一覧の時だけ 1 段内側。
- **記号の線**: 3 段に固定（24pt のタブ・道具 1.75／文字の横 1.5／色の付いた丸の中 2.0）。個別の `stroke-width` より土台が優先。
- **設定（T09）**: 「このアプリ」の行は記号なし、名前は日本語、0〜1 の値（感度）は数字で出さない。通知・ヘルスケアの切り替えは権限が許可されるまでオフで出し、オンにする時に権限を求める。権限の一覧は「未設定／許可／オフ」で、押すと説明か端末の設定。
- **空の状態**: 既定の文は §13.5 の「〇〇がここに並びます」。確信度は `kit.confidenceWord`（3 段階の言葉）、試験の結果は `kit.hitsText`（件数）で出す。
- **文言の検査**: `node tools/lint.mjs`（`src/core/lint.js`）。作り手の言葉の言い換え表、和文と英数字の間の空白、表記（フィルター・聞く）、アプリ名 6 字以内、タブ名と終わる言葉、1 画面の閉じるボタンの数、既定でオンの通知・書き込み。解説パネルにも「文言の検査」として出る。

## 初回の状態（権限・オフライン）

権限は使う瞬間に求める（§5.1。`src/app/permissions.js`）。

1. **説明の 1 枚**（T08）: 記号＋「〇〇を使います」＋理由（定義の `reason`）＋［続ける］［今はしない］。カメラの画面・現在地を追う地図に入った時、`ask: onboarding` の権限はアプリを開いた時、権限の要る部品（マイク・位置・動き…）を `run:`/`start:` で動かす直前に出る。許可された後で、止めた操作をやり直す。
2. **OS の確認**（模擬）:「『アプリ名』が〇〇へのアクセスを求めています」［許可しない］［許可］。位置は［1度だけ許可］［アプリの使用中は許可］［許可しない］。
3. **今はしない**: 機能の場所に「〇〇を使うには」＋［続ける］。同じ説明はその起動でもう出さない。
4. **拒否**: 機能の場所に「〇〇へのアクセスがオフです」＋［設定を開く］（端末の設定の模擬。切り替えるとすぐ戻る）＋「〇〇なしでできること」（タブ・行ける画面）。
5. **書き出し**（ヘルスケア・通知）は流れの途中で聞かない。許可が無ければ黙って書かず、設定の切り替えで聞く。

`rt.perm[kind]` は true（許可）・false（オフ）・undefined（未設定）。台本と `?app=` の既定は「許可済み」（場面で使う入力だけ許可、通知・ヘルスケアなどは未設定）、ランチャーから手で開く既定は「初めて」。一度決めた権限はアプリごとに覚える。試験の実行器（Node）は今までどおり全部許可。
台本: `scenarios/first_run.json`（カメラの説明→OS の確認→拒否→設定でオン→使える、マイクの今はしない、設定の未設定）、`scenarios/offline.json`（オフラインの帯）。解説パネルの「初めの状態」でも切り替えられる。

## 作る（本物の生成）

ランチャーの「作る」は、PC の `POST /api/make`（serve.mjs）で Gemini に dodai/1 の定義を作らせる。鍵は Windows のユーザー環境変数 `GEMINI_API_KEY` から PC の中だけで読み、ブラウザには渡さない。結果は GEN-EVAL.md。

- 流れ: 理解（頼みごとを読み、足りなければ選択肢つきの質問を 2 つまで）→ 組み立て（YAML）→ 検査（スキーマ・模擬の読み込み・check.py の大きさ。落ちたら指摘を返して直させる、3 回まで）→ 配置（`apps/generated/<id>.yaml` と `apps/generated/index.json`）。進み具合は NDJSON で端末へ流し、作成中のアイコンの段が本物の進みで動く。失敗はふつうの言葉で理由を出し「言い直す」。
- AI に渡す材料: `gen/prompt/rules.md`（決まり）、DESIGN-SYSTEM §7.1〜7.4、`../spec/catalog.md`（`spec/tools/catalog.py` が blocks.yaml と共有の実装と `catalog-notes.yaml` から作る部品目録）、記号の一覧、見本 3 本（`gen/examples/`）。
- 模型: 既定は `gemini-3.8-flash`（考える量 low）。`DODAI_GEN_MODEL` で替えられる。毎回の記録（頼みごと・模型・トークン・秒・直した回数・定義）は `out/gen/<日時>-<名>.json`、渡した指示は `out/gen/prompts/<hash>.md`。
- 再生（撮影・動画）: `?gen=replay`（既定は `fixtures/gen/showcase.json`、`&gen_fixture=card` で選ぶ）か、台本の `"make": {"fixture": "<名>"}`。記録の質問・答え・時間・定義をそのまま再生し、質問では答えを押すまで待つ。台本 `showcase_make`（質問 2 つ → 猫ごはん → 1 件記録）・`make_camera`（名刺帳 → 撮影 → AI で読み取り → 保存）。作成中のアイコンは `css:.l-app.building`、`until: "make == asking"`・`"make == done"` で待つ。
- 道具: `node gen/cli.mjs "頼みごと"`（1 回作る）・`node gen/validate.mjs <yaml>`（検査だけ）・`node gen/try-app.mjs /<yaml>`（Playwright で開いて主な操作を押して撮る）・`node gen/eval.mjs --run <名> [--model …] [--fixtures]`（持ち帰り試験 12 件）・`python gen/sheet.py <run> <case>`（撮った絵を横に並べる）。
- 共有の部品（作った小アプリが使う）: `ui.form`（数・段階・つまみ・切り替え・選択・日時・長文の欄）・`recipe.crud_list` の fields・`proc.aggregate`・`input.timer`・`output.notify`・`data.write` の values と run（1 タップで 1 行）・規則の時刻の条件。

## 土台の通知・リマインダー・まとめて頼む

土台（ランチャーの持ち主）が、全部の小アプリの通知を集めて出し、リマインダーを持ち、複数の小アプリへの頼みごとを受ける。実装は `src/host/`（host.js が持ち主、inbox・remind・settings・command・screen・link・seed）、見た目は `src/styles/host.css`。画面の言葉は §13.2 に従い「お知らせ」でなく「通知」。

- 入口: ランチャー右上のベル（未読の数のバッジ）。iOS では上から引く手つきは OS の通知センターが持つので、土台の中では奪わず、ボタンにした。長押しのメニューの「通知」からその小アプリの通知の設定へ。
- 通知の一覧: 新しい順。同じ小アプリは束ねて重ね（押すと開き「表示を減らす」・× でまとめて消す）、「その他」から時刻順に切り替え。押すとその小アプリのその画面・その記録へ飛ぶ。左へ払うと「あとで」「消去」、深く払うと消えて「取り消す」。あとでは 1 時間後・今夜・明日の朝。すべて既読。PC の AI の頼み・作成中の質問・リマインダーには小さな種類名。プライバシーの「通知の内容」が隠すなら、本文は「通知があります。内容は開くと見られます」。
- 飛び先の書き方（深いリンク）: `dodai://<app>/<画面>[/<画面>…][?row=<表>:<id>|<表>:latest[:<列>]]`、土台の画面は `dodai://host/<inbox|reminders|settings|building>[/<id>]`。`output.notify` に `link` が無ければ、出した時の画面。アーカイブ済みの小アプリなら開かずにそう知らせ、検索欄に名前を書くと「戻す」の行が出る（link.js・host.js）。
- 通知の設定（土台が持つ。小アプリの中に作らない）: 小アプリごとに 許可・受け取る時間帯（朝 5–11・昼 11–15・夜 17–24、外れた物は次の時間帯の始めに届く）・届け方（すぐ／8:00 と 18:00 にまとめて）。
- リマインダー: 小アプリにつなぐ物と、土台だけの物。時刻・繰り返し（毎日・平日・毎週…）・場所（着いたとき）。届くと一覧とバナーに入り、押すとつないだ画面へ。言葉から作れる（「毎晩9時に日記を書けって言って」→ 毎日 21:00・ひび帳の「書く」）。読み取りは端末の中の規則（remind.js の parseReminder）。
- まとめて頼む: 検索欄が窓口を兼ねる（マイク、または書いて出る「『〇〇』を頼む」の行）。「作る」は新しい小アプリ、検索欄は今ある小アプリへの頼みごと、と分けた。PC の `POST /api/command`（`server/command.mjs`。鍵は PC の中だけ）が Gemini で操作の列（archive・restore・notify・arrange・remind・appearance・accent）に直し、人の言葉の一覧で ✓／✕ を確かめてから行う。行った後 30 秒は「元に戻す」。フォルダは作らず隣に並べる（§6.1）。ダーク・色の変更は修正モードの案と同じく前後の見本を出す。
- 再生と記録: `?cmd=replay|live|auto`（台本は `"command": "replay"`）。live で読んだ物は `fixtures/command/<key>.json` と `index.json` に録り、replay はそれを返す。`node server/command.mjs "言葉" …` で PC だけで読ませて録れる。
- 台本: `host_inbox`・`host_remind`・`host_command`。手順 `{"host": {"clock": "20:40"}}`・`advance`（ミリ秒進める）・`open`（inbox・reminders・settings・command）・`notify`（{app, kind, text, link}）・`arrive`（場所）・`search`（検索欄に書く）・`order`（app・time）、待ちは `until: "host.plan"`・`"host.listening"`・`"host.unread == 0"`。10 人分の見本の通知は seed.js。

## 未実装・割り切り

- 処理系（共有の実装が無い物）: `recipe.voice_note`・`recipe.search`・`input.mic`・`input.location`・`input.photo_pick`・`input.weather`・`proc.geocode`・`data.query`・`ctrl.job_queue`・`output.export` ほか（`proc.aggregate`・`input.timer`・`output.notify` は共有の実装がある。「作る」の節）。各アプリが `{ app }` 付きで自分の実装を持つ（REQUESTS.md）。`proc.ask_ai` は共有の模擬がある。
- 画面部品（共有の実装が無い物）: `ui.audio`・`ui.image_view`・`ui.ar_view`・`ui.image_editor`・`ui.free_screen`・`ui.canvas` と later の物。`ui.list` の左へ払う操作（swipe）。
- アプリのロック（meta.privacy.lock）・通知の帯・FTS5 は土台に無い（p06・p08 が自前で持つ。REQUESTS.md の見送り）。
- 模擬の時計: 既定はアプリを開いた時 2026-12-13 7:40。`?clock=19:30`（か `2026-12-13T19:30`）、または台本の `"clock": "19:30"` で場面に合った時刻にできる。
- 通知は端末の中の知らせ（ベルの付いた帯）だけ。iPad の 2 列、Android の見た目、横向き。規則の時刻の条件（`{at: "08:00"}`・`{every}`）は模擬の時計で動く。
- 修正モードの「案」は模擬（触れた部品と言葉から、消す・名前を変える・並びを変える・色を変える・主ボタンにする の 5 型だけ）。本物は AI が作る。案の文は人の言葉（「『始める』の画面から『自由モード』のボタンを消す」）で、定義の場所は解説パネルの記録にだけ出す。適用後 30 秒は「元に戻す」、帯は「修正中・N件変更済み」になり、「前と比べる」を押している間は前の画面が出る。修正中・録画中は帯の分だけ小アプリを縮めて下げる（上の操作・下の操作を隠さない）。案の「話し直す」は言葉だけ言い直す（全部やめるのは右上の ×）。
- 録画モードは模擬の映像の入力（再生中の録画）を書き出す。本物のカメラ・マイクは使わない。
- 声は字幕だけで、読み上げの音は出さない。長押しの「共有」は未接続（「作る」は PC の本物の生成につながっている）。
- ランチャーは 10 本の小アプリと作成中の 1 本（食事記録）。作成中のアイコンは名前の下に小さく「作成中」。長押しは背景を暗くして押したアイコンだけを持ち上げ、記録の件数は開いて数えた後だけ出す。
- 文字の大きさの設定（Dynamic Type）、VoiceOver の通しの確認はしていない（aria の名前・役割は付けてある）。

### p07 なにこれ（ペルソナ 07、id visual_lens）

- 定義: `../spec/apps/07-visual_lens.yaml`（生 4KB 弱）。T03 の 1 画面で「調べる・文字・翻訳」を切り替え、流れは `recipe.capture_ask`（live → 止める → 結果 → 範囲の選び直し → 保存）。教える流れは `recipe.teach` が作る camera 画面 `teach`。
- 部品（`src/blocks/ext/p07/`・`src/blocks/ui/ext/p07/`）: `input.image_classify`（model: own で教えた物）・`input.text`・`input.barcode`・`proc.translate`（枠に収まらない数 overflow を出す）・`proc.ask_ai`（VLM の模擬。答えを流す）・`proc.redact`（素通し）・`recipe.capture_ask`・`recipe.teach`、画面は `ui.camera_view`・`ui.choice`・`ui.list`・`ui.image_view`・`ui.card`。共有の型名なので `p07/claim.js` で「visual_lens の時だけ」に包む。
- 映像: `src/render/ext/p07.js`（机の上のポトス・マグカップ・眼鏡・ノートは写真 `fixtures/img/visual_lens/desk.webp`（Gemini で作った物。読み込むまでは手続きの絵）／英語の教科書のページ／れんが壁の駅の案内／台所のグラノーラの箱と本物の EAN-13／固定カメラのマグカップ。向きで取っ手と柄が回る）。物と行の位置の正解は `src/blocks/ext/p07/world.js` にあり、絵と認識の両方が同じ表を見る。
- 録画（`tools/fixtures/p07.mjs`）: `desk_tour`（舞台用）・`desk_live`・`sign_translate`・`mug_teach`。試験は画面が無いので、録画の `touch`（act: mode/shutter/pick/again）と `speech` を部品が自分で読む。試験 T-DET-01・T-TRN-01・T-TEACH-01。
- 足した物（2026-12-14）: 結果の「合ってた／違ってた」（違ってたは名前を入れるか候補で直し、次から直した名前で出す）、QR の URL はドメインを大きく出して押すまで開かない、文字・声で自由に質問、履歴の種類の絞り込みと詳細からの削除（取り消せる）。台本 `visual_lens_daily`。
- 割り切り・未実装: 認識・訳・答えは場面ごとの決まった値。質問は例のボタンのほか、文字・声で自由に聞ける（断る質問を見分け、例の質問に近ければその答え、無ければ「答えられません」）。「ウェブで検索」「開く」は効果 open を出すだけ。写真をクラウドに送る同意は、アプリを開いている間だけ覚える。「写真から」は模擬の 4 枚。ライトは見た目だけ。ピンチの拡大、訳す言語の切り替え、手書き文字、Wi-Fi・連絡先の QR（中身の分け方だけあり、場面は URL の 1 つ）、写りの判定、オフラインの分岐、教えた物の一覧・削除、学習の本物（PC 側）、名刺・宿題・書類のモードは無い。人物の特定と可食の判定は断る文言だけで、顔の検出は無い。

### p02 道帳（ペルソナ 02、id maps）

- 定義: `../spec/apps/02-maps.yaml`（生 8.9KB・gzip 2.9KB）。画面は 探す（T02: 検索・結果・詳細（分類ごとの写真 `fixtures/img/p02/`、Gemini で作った架空の店）・経路の候補）・案内中（T02: 案内板・外れの帯・到着）・保存した場所（T01）・その地図（T02）。部品は `src/blocks/ext/p02/`（`input.location`・`proc.place_search`・`proc.route`・`proc.route_tracker`。maps の時だけ自分の実装、`own.js`）。
- 街: `src/render/ext/p02.js` が `map.js` の手続き生成の街に店 23 軒・住所・営業時間・道のグラフ（曲がりの手間を足した最短路。別の候補は時間・曲がる数・重なりで絞り、違いが言える物だけ「最短」「曲がる所が少ない」などの注記で並べる）・早緑線（中央駅↔弥生町駅、7 分ごと）を足す。地名も店も架空。
- 試験（`node tools/run-test.mjs --app maps --test <id>`）: T-ARRIVE-01（到着の通知が本当の到着から ±10 秒）・T-OFFROUTE-01（外れてから 8 秒以内に気づく）・T-NOISE-01（止まって揺れるだけでは外れも到着も出さない）。録画は `tools/fixtures/p02.mjs`（walk_home・wrong_turn・noisy_wait）。
- 台本: `scenarios/maps.json`（探す→詳細→経路→案内→到着）、`scenarios/maps_more.json`（声で検索・保存・見つからない時・電車の候補・外れの帯・保存した場所・修正モード）。
- 台本に足した物（2026-12-14）: `scenarios/maps_daily.json`（最近の履歴を消す・保存先とメモ・場所の共有・車で大通りを避ける・到着予定を送る・保存した場所のメモ）。
- 未実装: 地図の長押しでピン・「この辺で探す」（土台の要望待ち）・看板やカメラで探す・オフライン（地図・保存した場所だけで探す・経路の持ち出し）・駐車位置・2D/3D の切り替えと航空写真・お店ごとの写真（分類ごとの共通の写真を 2 枚）・電車は 1 路線だけで乗り換えなし・車の渋滞と通行止め（「大通りを避ける」だけ）・リストを新しく作る／リストごとのピンの色・「電話」「写真を追加」は押しても何も起きない・共有は送る文の見本と効果 share まで（コピー・メッセージは模擬）・標準の地図アプリへの引き渡しは効果の名前だけ。

### p05 写真なおし（ペルソナ 05）

- 作った物: `proc.image_pipeline`（手順・取り消し 50 段・1 つずつ外す・言葉の計画・書き出し）、`ui.image_editor`（WebGL で画素に効かせる。
  自動・調整 8 種・フィルタ 9 種・切り抜き/水平/90°/反転・人の切り抜き（背景のぼかし/白黒/透明）・通行人の消去・部分補正（空/人/背景/円/塗る）・言葉）、
  型 T05、模擬の写真 4 枚（`src/render/ext/p05.js`。範囲と「人のいない背景」も同時に描く）。
- 言葉の編集の計画は `proc.ask_ai` が未実装のため、`src/blocks/ext/p05/recipe.js` の語の規則で模擬（空を青く・夕焼け・背景ぼかし・人を消す・顔を明るく・水平・暖かく・明るく・鮮やか・白黒・フィルム）。
- 足した物（2026-12-14）: 文字（書体 4・色 5・縁取り/影/帯・大きさ・指で動かす。縮小と書き出しの絵にも入る）・トーンカーブ（3 点、写真の上のグラフ）・ヒストグラム（調整の間、白飛び/黒つぶれの割合）・履歴の手順を押して値を直す（後の手順は保つ）・編集の記録（始まりの画面の右上。日ごと・言葉の指示）。台本 `photo_editor_daily`、試験 T-REEDIT-01・T-TEXT-01。
- 写真を選ぶのは模擬のシート（`input.photo_pick` 未実装）。カメラで撮る・ピンチの拡大・文字の 2 本指の回転・シャープ/質感/ノイズ低減・HDR/P3 の表示は無い。
- 部分補正の消しゴムと範囲の足し引き、自由な切り抜きの枠、書き出しの画質と置き換えは無い。録画 reedit_step・text_curve は fixtures/rec/index.json の目録に未登録（make-fixtures を回すと載る）。
- 部分補正は描画で同時に 4 つまで（古い物から外れる）。塗りの範囲は 1 枚を共有。消去は決まった通行人だけ（任意の場所をなぞる修復は無い）。
- 書き出しは手順の記録（表 exports）と効果だけで、ファイルは作らない。マイクの許可の問い合わせは出さない。
- 録画の再生（流れ `edit`）は Node の試験と `?rec=` を付けた時だけ行う（舞台が自動で読む録画では動かさない）。

### p06 ひび帳（ペルソナ 06、id journal）

- 定義: `../spec/apps/06-journal.yaml`（生 7KB 台・gzip 2.7KB）。タブは 記録（T12: 週の帯⇔月のカレンダー・1年前の今日・今週のまとめ・日ごとの記録）・写真・地図（T02。p02 の本実装、印は `proc.aggregate op: group`）・探す・設定。ほかに 書く・読む・1年前の今日・今週のまとめ の画面。開くと模擬のロック（Face ID／パスコード）。
- 処理（`src/blocks/ext/p06/`）: `recipe.voice_note`（声→句点を付けて本文へ・止めると音声と文字の区切りを添付）、`recipe.search`（題名・本文・タグ・場所・声の文字。かな/カナ・全角/半角・大小をそろえる。録画の語で recall@10 と p95 を測る）、`input.location`・`proc.geocode`（模擬の街の店名か町名）・`input.weather`（日時から決まる天気。日付を変えると取り直す）、`input.photo_pick`（模擬のカメラロール 12 枚）、`data.query`・`proc.aggregate`（連続日数／場所ごと）、`proc.ask_ai`（問いかけ・2 文の要約・週のまとめ。端末内の模擬で、本文の文だけを使う）。部品名は全員で共有なので `p06/claim.js` で「journal の時だけ」に包む。
- 画面（`src/blocks/ui/ext/p06/`）: `ui.calendar`・`ui.list`・`ui.card`・`ui.text_editor`・`ui.photo_grid`・`ui.audio` を journal の時だけ差し替え、探す画面は内部の型 `ui._p06_search`。写真は `src/render/ext/p06.js` の手続きの 12 場面。
- 全文検索: sql.js（SQLite 3.54）には FTS5 が無い（`no such module: fts5`。FTS4 はあるが trigram が無い）ので、起動時に FTS5 を試し、無ければ正規化した一時表への LIKE。15 語で recall@10 = 1.0・p95 数 ms。
- 見本: `tools/fixtures/p06.mjs` → `shared/journal/samples_ja_v1.json`（2026/11/13〜12/12 の 27 件＋1 年前・2 年前の同じ日。写真 18 枚・声 4 件）。画面に「見本」と出し、記録の帯の「見本を消す」でまとめて消せる。試験 T-SEARCH-01・T-VOICE-01（`fixtures/rec/journal/`）。
- 足した物（2026-12-14、台本 `scenarios/journal_daily.json`）: 見出し案とタグの候補（今までのタグからだけ・勝手に付けない）、つながり（`entries.links`。1 年前の今日や過去の記録から「続けて今日書く」）、記録の数字（`screens.stats`、T01 で出すため `defineLayoutRule`）、声の文字に当たった検索からその発言の 2 秒前を再生、書き出し（`output.export`、`src/blocks/ui/ext/p06/export.js`）。ゴミ箱は設定の「最近削除した項目」から開ける（recipe.crud_list の画面）。
- 未実装: 本物の端末認証と 60 秒での再ロック・画面を隠す（shield。土台に裏へ回る出来事が無い）、通知（毎日の時刻・1 年前の今日）、iCloud 同期と競合・PC への控え、書き出しのファイルの中身（期間・形式・写真と声を選び、件数・大きさ・最初のページの見本までは `output.export` の画面で動く。設定の「記録を書き出す」から開く）、写真の全画面での拡大・地図の印の束ね（同じ場所は 1 つの印にまとめるだけ）、テンプレートの編集、場所の名前の検索、録音中の一時停止、絞り込みの年・天気・地図の範囲、気分の推移の表示（点数化しない方針）。設定の権限名 `location_when_in_use`・`device_auth` は土台の表に無く英語のまま。

### p03 運動記録（ペルソナ 03、id activity）

- 定義: `../spec/apps/03-activity.yaml`（生 2KB 台）。画面は `recipe.session_recorder`（`src/blocks/ext/p03/`）が作る: `run_start`（T02。p02 の本実装に `ui.map follow: user`、シートの中に GPS の帯 → 種目 → 直径 80pt の「開始」。シートの地は中身で終わり、タブバーは地図の上に浮く）、`run_live`（T04。中身は `ui._p03_live`。一時停止は塗りの主ボタン、終了は輪郭の「終了／長押し」、自動一時停止は帯 1 本、ロックの案内は鍵の下で長押しでも解除）、`run_summary`（T11。「保存」＋文字の「破棄」→ 確認 → `call:run.discard`）、`run_detail`（T01。一覧から開くので「<」で戻る）、`run_list`（T01。要約の 1 文・週の棒（p03 で描く。整数の目盛り・今日だけアクセント）・月の濃さの暦と凡例・一覧）。
- `ui.button` は activity だけ `role: tertiary`（文字のボタン）と `confirm: {title, message, ok}`（押す前の確認）を読む（`src/blocks/ui/ext/p03/button.js`）。
- 共有の型名（`input.location`・`input.pedometer`・`input.activity`・`input.ble`・`proc.gps_clean`・`proc.distance_speed`・`output.live_activity`・`output.keep_awake`・`recipe.session_recorder`）は、p01・p02 と同じく「activity の時だけ p03 の実装」に包む（`p03/_util.js` の provide）。既定の出口は先に登録した担当の物なので、定義では `gps.fix`・`clean.point` と名前で書く。
- 出口: `gps.fix`{t,x,y,lat,lon,accuracy,speed,alt}・`gps.quality`・`gps.ready`、`clean.point`・`clean.dropped`、`dist.distance_m`・`speed`・`pace_s`・`max_jump_mps`・`history`、`run.state`（idle|recording|auto_paused|paused|finished）・`moving`・`waiting`・`distance_m`・`moving_s`・`elapsed_s`・`splits`・`lap_text`・`route`・`pos`・`locked`・`last_row`。出来事 `run.start/auto_pause/auto_resume/pause/resume/lap/finish`。
- 録画の話題: `location`（1Hz）・`pedometer`（2 秒ごと）・`activity`（5Hz の energy＝1 秒窓の加速度の分散）・`motion_activity`・`heart_rate`。街の座標は種 7、緯度経度の原点は 35.6, 139.6。
- フィクスチャ: `tools/fixtures/p03.mjs` → `fixtures/rec/activity/sample_run_5k.json`（早緑川の南岸の遊歩道を東へ → 街の道（`city.route`）を南・西・北へ戻る周回 5.0km、曲がり角の信号で 3 回＋最後に止まる、GPS が 1 回 110m 飛ぶ、高架の下で精度 40m の点）と履歴の見本パック `shared/run/demo_history_v1.json`（同じ周回から切る）。まとめの地図は開始＝白丸・終了＝塗りの丸（`_map.js` の `endMarks`）。
- 試験（`node tools/run-test.mjs --app activity --test <id>`）: T02-DIST（距離 ±3%）・T03-JUMP（飛びを捨てる）・T05-STOP（止まるまで中央値 2 秒以下・最大 3.5 秒以下）・T06-GO（再開まで中央値 1.5 秒以下・最大 2.5 秒以下）・T09-MOVING（移動時間 ±3 秒）。ラベルは `label.stop`・`label.go`・`label.value.course_m` など（recTruth に追加）。
- 足した物（2026-12-14）: 出口に `laps`（手動ラップを押した数）・`lap_list`、出来事に `run.manual_lap`（画面の「ラップ」か録画の touch `{act: 'lap'}`）。記録の行に `laps`（手動ラップがある時だけ）と `series`（50m ごとの [距離, 移動秒, 標高, 心拍]）。まとめ・詳細に「体感のきつさ」（1〜10）・メモ・ラップの表・距離のグラフ（ペース・標高・心拍。なぞると地図に印）。履歴に「自己ベスト（ラン）」と種目のチップ。試験 T12-LAP（手動ラップ 2 回。録画の touch: 1.5km・3.6km の手前）、台本 `activity_laps.json`。
- 未実装: トンネルの補間（dead_reckoning）、区間（セグメント）の照合、経路のペースでの色分け、止め忘れの通知、心拍計のつなぎ込みの画面、ヘルスケアへの書き込み、開始前の 3・2・1（動き出し待ちで代える）、ロック画面の表示は出口だけ、記録中の点の表（track_points）は持たず道は route に間引き・グラフは series に 50m ごと。自己ベストは 1km・5km・10km だけ。履歴の空の状態は見本パックがあるため台本では撮っていない。自転車の速さの表示は数字だけで、自転車用の画面は作っていない。

### p04 姿勢トレ（ペルソナ 04、id pose_fitness）

- 定義: `../spec/examples/04-pose-fitness.yaml`（名前は 6 字の「姿勢トレ」、タブは 始める・種目・履歴・設定、ヘルスケアは既定オフ）。拡張は `src/blocks/ext/p04.js`（処理系）と `src/blocks/ui/ext/p04/`（画面）、見た目は `src/styles/ext/p04.css`。
- 処理系（pose_fitness の時だけ土台を包む）: `proc.cue_scheduler`（状態の指摘を直し方の言葉に。出口 `detail` に元の文）、`recipe.set_progress`（出口 `sets_left` = メニューの残りのセット数）、`recipe.history`（画面 `history`＝その日のメニュー 1 行、`history_session`＝セットの内訳）。
- カメラの画面は `defineTemplate('T03', …, { app: 'pose_fitness' })`（`p04/session.js`）。2m 先から使う前提: 準備は上に大きな案内（自動で始まる・「スタート」と言っても始まる）と下の小さな「すぐ始める」、0 回の数字は隠す。秒読みは中央のガラスの丸。実施中は聞いている印つきの帯「『ストップ』で止まります」、深さの目盛り（札・目標の線・届くと緑）、指摘は 2 行、終了は輪郭の「終了／長押し」（運動記録と同じ形）。マイクが未設定なら「声で操作する」で権限を求める。
- 画面部品の差し替え: `ui.list`（cards → 行の一覧。「前回」は sessions から）、`ui._detail`（「始める」・前回）、`ui.card`（結果: 回数＋編集、深さ・指摘を言葉で）、`ui.chart`（膝の角度に「この線より下なら十分」）、`ui.timer`（休憩に声の操作の案内）、`ui.button`（「ここで終了」に「残りNセットは行いません」）。
- 台本: `pose_fitness.json`（準備 → 秒読み → 実施 → 指摘 → 結果）、`pose_fitness_more.json`（編集・詳細・種目・設定・空の履歴・声で止める（15v）・回数を直す・休憩・ここで終了 → 履歴 → 内訳）。録画の残りが足りない 2 セット目以降は、声の「終わり」で締める。
- 足した物（2026-12-14）: `input.camera`（腕立て伏せ・プランクの時は p04/sim.js の骨格を映す）、`proc.form_rules`（angle_min を足す）、`proc.hold_timer`（出口 holding、一時停止で 0 に戻さない）。recipe.history は画面 history_done（メニューを終えた時のまとめ）も作る。recipe.set_progress は置き直しの 8 秒（placing_left）と休憩・プランクの声も持つ。台本 `pose_fitness_daily.json`（腕立て伏せ → ここで終了 → まとめ、朝の10分: スクワット → 自動で休憩 → 置き直し → プランク（崩れると止まる）→ まとめ）。
- 未実装: スクワットの 2 セット目以降の映像（録画は 1 セット分）、画面のどこを押しても一時停止（§5.12 の設定）、見本の履歴、履歴のカレンダーと種目ごとの推移、腹筋の種目、初回の安全の注意。

### p08 音の認識（ペルソナ 08、id sound_id）

- 定義: `../spec/apps/08-sound_id.yaml`（生 8.6KB・gzip 3.3KB）。タブは 聞く（T10）・履歴・周りの音・設定。曲の結果は T10 のパネルと全画面の詳細（T11 変種）。曲名・歌手・ジャケットはすべて架空（`src/blocks/ext/p08/catalog.js` の 7 曲、絵は `ui/ext/p08/art.js` が描く抽象の図柄）。
- 処理（`src/blocks/ext/p08/`）: `input.song_recognize`（聞く→探す→結果／見つからない／騒がしい時は 1 回だけ 8 秒延長／同じ曲を 30 分以内なら回数だけ増やす／自動で聞き続ける）、`input.sound_classify`（0.75 秒の窓で上位 3 つと 3 分のタイムライン）、`proc.threshold`（設定の「知らせる感度」（控えめ・標準・敏感）から境目を決め、1.5 秒続けて超えたら確定、届かなかった物は候補として残す）、`proc.filter`（同じ音は 60 秒出さない）、`output.notify`（時間指定・夜は音なし・確認した／違う）、`ctrl.background`（見守り・止まった理由を必ず知らせる・まとめ・`peek` で見守らずに 10 秒だけ聞く）、`proc.geocode`（自宅は「自宅」だけにぼかす）。共有の部品名は `p08/claim.js` で「sound_id の時だけ」に包む。
- 画面（`src/blocks/ui/ext/p08/`）: 履歴（曲／周りの音、日ごとの区切り、検索、地図で見る、長押しで場所だけ消す、左へ払って削除）、周りの音（「見守りの手助けです。聞き逃すことがあります。」を常に出す・確認なしで始める・いま聞こえる音は棒と知らせる位置の線だけで数字は出さない・タイムライン・知らせる音（火災報知器に本体の警報に従う断り）・記録・まとめの「かもしれない音」から違う／覚えさせる）、新しい音を教える（名前→普段の音 30 秒→鳴らして 8 回自動切り出し→似た別の音→簡易版ですぐ使う→PC で仕上げる（残り時間と進み具合）→使い始める）、通知の帯（効果 `notify` を不透明の地で画面の上に出し、後ろを薄く暗くする）。
- 録画: `tools/fixtures/p08.mjs` → `fixtures/rec/sound_id/`（demo_day 330 秒・night_monitor 30 分・daytime_noise 10 分。話題 mic・sound（0.75 秒ごとの各音の点数）・song・loc）。
- 試験: T-DEMO（曲 1 回・5 秒以内、泣き声 1 回、ドアチャイム 0.65 は候補止まり）・T-AMB-MISS（見逃し: 泣き声 3・火災 1、テレビの 2 窓の泣き声と 1 窓の火災は出さない）・T-AMB-FP（誤検知: しきい値付近の音 10 分で通知 0）。
- 台本: `sound_id`（聴く・探す・結果・最近・見つからない・自動・履歴と地図・詳細・見守り・通知・候補の長押し・音を教える 6 段・まとめ）、`sound_id_more`（周りの音の空の履歴・払って削除・見つからない→周りの音を見る（10 秒だけ聞く）・設定・教える最初・修正モード）、`sound_id_first`（初めて開いた時のマイクの説明→OS の確認→聞き始め）。
- 足した物（2026-12-14）: `input.song_recognize` はオフライン（録画の net か舞台のオフラインの帯）の時は 12 秒聞いて「照合待ちの曲」を残し、つながったら照合して通知する。設定「見つからなかった記録も残す」で見つからなかった行も残す。`ctrl.background` は通話・ほかのアプリの録音（録画の session）で一時停止して知らせ、戻れば再開する。電池（録画の device）が充電なしで 20% 未満なら曲の自動認識を止め、10% 未満で止めて理由をまとめに出す。履歴の右上「選択」で選んでまとめて削除（取り消せる）。録画 subway 90 秒（電波なし→60 秒で戻る）、demo_day・night_monitor に device・session の話題。試験 T-CARE・T-OFFLINE。台本 `sound_id_daily`（照合待ち→照合の通知・見つからなかった記録・選んで削除・通話で一時停止→再開・電池の節約→止める）。
- 未実装: 本物の照合とクラウド（目録は架空 7 曲の決まった答え）、ハミング検索、オフラインの照合、ライブアクティビティ（出力を写すだけ）、PC で仕上げる学習と自作の音の埋め込み（模擬）、夜の音なしでも火災報知器だけは鳴らす例外、マイクを拒否した状態を舞台から作る切り替え（画面は作ってある）、設定の権限名の日本語（土台）、高温で聞く間隔を広げる・アプリ終了後の「前回の見守りは止まりました」・履歴の期間の絞り込み・PC への控え・うるさい時の「あとで試す」・おおよその位置の円・マイクの経路。`auto_listen` はペルソナに合わせて既定オン（DESIGN-SYSTEM はオフ）。

### p09 食事記録（ペルソナ 09、id meal_log）

- 定義: `../spec/apps/09-meal_log.yaml`（生 8KB・gzip 3KB）。画面は 今日（T06 の大きなタイル＋食事の区切り）・撮る（T03）・判定の結果（シート）・バーコード（T03）→商品（シート）・手入力（シート）・食事の中身（シート）・振り返り・体重・体重の入力・学習。作成中の見本の行は `meal_log_wip` に改名して残した。
- 処理（`src/blocks/ext/p09/`）: `recipe.capture_ask`（撮る→切り出し→端末内で判定→確信度 0.7 未満だけクラウドで確認→量→直す→記録）、`input.image_classify`（今使っているモデルの版）、`input.depth`、`proc.ask_ai`（クラウドの模擬）、`input.barcode`（3 フレーム一致で確定）、`proc.aggregate`（今日・週・体重）、`data.sample_collect`（学習用の写真）、`output.pc`（PC に送る→学習 12 回→Core ML に変換して配置→写真の少ない料理の追加撮影を依頼）。部品名は全員で共有なので `p09/claim.js` の claim で「meal_log の時だけ p09 の実装」に包む（他のアプリは元の実装のまま）。
- 栄養の値は架空の見本の表 `shared/meal/foods_sample_v1.json`（食品 36・商品 3）。画面に「見本」の札と注記を出す。過去 6 日の食事と 3 週の体重も見本として初回に入れる（`sample=1`）。
- 映像: `src/render/ext/p09.js`（真上から撮った朝の和定食・唐揚げ定食・包装のバーコード）。判定の枠は描画と同じ座標（`food.js` の SCENES）。
- 試験: T-SHOT-01（唐揚げ定食 1 回: 5 品・判定まで p95 5 秒以下）・T-TOP1-01（30 回の 1 位正解率 0.8 以上）。録画は `tools/fixtures/p09.mjs` → `fixtures/rec/meal_log/`（話題 camera の scene と touch の操作）。
- 台本: `meal_log`（撮る→判定→候補から直す→記録→振り返り→学習と配置）、`meal_log_more`（バーコード・手入力・食事の中身・体重・依頼から撮る）。
- 足した物（2026-12-14）: 大見出しの下に日付の行（前後の日・暦のシート）、バーコードが無ければ成分表示を撮る→読んだ数字（シート）、手入力の先頭に「前回と同じ」、食事の中身で区分の移し替え・量・品の削除・食事の削除（取り消せる）、振り返りに月の暦。台本 `meal_log_daily`（前回と同じ・食事の中身で直す／消す／取り消す・前の日と暦・月の記録・成分表示の読み取り）。
- 未実装: ヘルスケアへの書き込みと体重の読み込み（`output.health_write` は空の部品・許可の問い合わせも出さない）、通知、声での追加、外部の食品データベース、オフラインの仮の記録と補完、写真の保存、オンボーディングと目標の計算、量のスライダー以外の量の直し方（皿の大きさの指定など）。成分表示の読み取りは見本の 1 包装（`LABEL_SAMPLES`）の決まった値で、任意の写真は読まない。月の暦に体重の変化は出さない。判定は場面ごとの決まった答えに乱数の揺れを足した模擬で、任意の写真は判定しない。T06 のアダプター（`ui.metric`・`ui.gauge`）は全アプリ共通のため、meal_log 以外では T06 の既定と同じ作り方に戻している。


### p10 家電操作（ペルソナ 10、id home_control）

- 定義: `../spec/apps/10-home_control.yaml`（生 2.9KB・gzip 1.3KB）。画面は 家（T06）・自動・履歴・設定のタブと、リモコンを撮る（T03）。機器 13・場面 4・自動実行 4・昨夜からの履歴は共有パック `shared/home/house_v1.json`（`tools/fixtures/p10.mjs` が作る）。
- 処理（`src/blocks/ext/p10/`）: `output.device_control`（経路ごとの遅れで送る・送信中の連打は送らない・ハブの無応答で失敗して戻る・応答なしの機器には送らない・場面は 0.3 秒ずつずらして送り取り消せる・自動実行（時刻・帰宅・室温が N 分続いたら）・切る予定・リモコンの写真の読み取りの模擬）、`input.device_event`（温湿度計を部屋の模型で動かす。録画の `climate` があればそれに従う）。自動・履歴・リモコンを撮る画面はこの部品が作る（中身は `src/blocks/ui/ext/p10/screens.js`）。
- 画面（`src/blocks/ui/ext/p10/`）: T06 のアダプター（home_control の時だけ）と機器ごとの詳細シート（照明: 縦の太いスライダーと色、エアコン: ±とモード、カーテン: 位置、テレビ・オーディオ: リモコンのボタン、ヒーター・鍵・PC のシャットダウン: 長押し、温湿度計: 24 時間のグラフ、応答なし: 原因の候補と再試行）。家電の記号は `icons-data.js`（Lucide の一部）を土台の表に足している。
- 映像: `src/render/ext/p10.js`（机の上のオーディオのリモコン。送る前にリモコンの外をぼかす）。
- 試験: T-AUTO-01（寝室が 18℃ を下回って 10 分続いたら 1 回だけ暖房。途中で一度戻る記録）・T-TAP-01（6 回押す: 連打 1・失敗 1・応答なし 1 → 送ったのは 4）・T-UNDO-01（おやすみを押して 2 秒後に取り消す → 照明が元に戻る）。
- 台本: `home_control`（押す・送信中・失敗して戻る・照明の詳細・場面と取り消し・応答なしと再試行・部屋の切り替え）、`home_control_more`（自動の一覧と作る・履歴のなぜ・失敗だけ・エアコン・鍵・PC・リモコンを撮る→下書き→保存・空の状態・自動実行が動く・修正モード）。
- 足した物（2026-12-14）: 場面のタブ（`ui.p10_scenes`）・声のシート（`voice.js`）。試験 T-VOICE-01（5 つの文: 送る 2・曖昧 1・聞く 1・解錠は送らない 1）。台本 `home_control_daily`（声で操作・どれか聞き返す・状態を答える、場面を作る、自動実行を湿度で作る・直す・削除、PC のスリープの 5 秒の取り消し、温湿度の鮮度と 7 日）。
- 未実装: 本物の機器との通信（SwitchBot・HomeKit・PC の常駐ソフト）と機器の登録（T08 の権限→T07 の名前・部屋）、外出先からの操作の確認ダイアログ（設定だけある）、タイルの並べ替え（編集）、場面のドラッグでの並べ替え（上へだけ）、自動実行の条件の組み合わせと知らせ方、帰宅の位置情報（`call:home.arrive` を呼べば動く）、Siri・ショートカットからの操作、通知の表示（効果 `notify` を出すだけ）、写真から作ったリモコンの「対応なし」のボタンを覚えさせる流れ。声は決まった言い方の模擬（部屋・機器・数字・つける/消す）で、任意の文は読まない。読み取りは決まった 1 枚の模擬で、任意の写真は読まない。

### p01 ノラリさんぽ（ペルソナ 01、id location_game）

- 定義: `../spec/apps/01-location_game.yaml`（生 6.8KB・gzip 2.9KB）。種類 24 と持ち物は `shared/norari/species_v1.json`。ノラリの絵は `src/render/ext/p01/creatures.js`（SVG で手描き、番号から描く）、カメラ映像の模擬は `src/render/ext/p01/scene.js`（すみか 4 種）。
- 画面: 冒険（型 T02 の変種 heading＝自分中心・50° 傾けた地図。色は map.js の style `game`（淡い緑の地・白い道・上 20% だけ霧）。自分の矢印はピンより前の層、ノラリは自分の印と下 120pt を避けて立つ。左上は警告と最初の安全案内だけ。下に浮く「ノラリ帳・持ち物・近く」は全部文字付き）→ 出会い（T03、ui.ar_view。背景は Gemini で作った路上の写真 `fixtures/img/p01/ar_*.jpg`（すみか 4 種、読めない時は手続きの絵）。初回だけ「上へはじいて投げます」の案内。床を探す → 投げる → 揺れる）→ 捕まえた（T11。回せる絵・つよさ（上限と 1 行の説明）・場所・日時、紙吹雪 20 片はノラリの後ろに 1 回）→ ノラリ帳（上の切り替え「種類／捕まえた子」。種類は 3 列、捕まえた=色・見かけた=影＋名前・まだ=番号と？、すみかのチップで絞る）→ 種類（進化はまだ出さない）。近くのシート（距離が主文、遠い子は押すと行の中に案内）・持ち物（今日歩いた距離も）。
- 出現は scripts.spawn（55m のマス × 15 分の枠、近くの公園・川・駅前で「すみか」を決める）。捕まえる確率は scripts.catch_roll（輪の小ささ・投げの良さ・レア度・おやつ）。
- 録画: `walk_morning`（駅の中で GPS が弱い → 歩く → 44 秒でポストンのそばに止まる。ランチャーの既定）、`walk_gps_jump`（120m の飛び）、`bus_ride`（バス 2 分）。`tools/fixtures/p01.mjs`。
- 試験: T-JUMP-01（飛びを捨てる・距離が増えすぎない）、T-BUS-01（乗り物の間は数えない）、T-SPAWN-01（歩くとノラリが 3 匹以上出る）。
- 台本: `location_game`（本筋）、`location_game_more`（空のノラリ帳・近くのシート・持ち物・ノラリ帳の「捕まえた子」（空）・AR を切った舞台・逃げる）、`location_game_bus`（`--url rec=bus_ride` で乗り物の帯）。
- 足した物（2026-12-14）: みちしるべ（地図の標識→シートの円盤を横にはじく／「回す」→道具 3〜4 個→5 分待ち。袋は 200 個まで）・まゆ（歩いた距離で進み、満ちると地図から「まゆがかえった」へ）・1 匹のページ（つよさと上限・つよくする（かけら1・ほしつぶ200）・進化（かけら25/50、5 秒取り消せる））。開いた時に閉じていた間の距離（歩数計）を帯で知らせる。遊びの決まりは `src/blocks/ext/p01/game.js`。録画 `walk_evening`（使い始めて 2 週間の夕方 18:50。閉じていた間 1.24km、中央駅→珈琲 ともしび のみちしるべ。録画の `before.tables` が始めた時の表）、試験 T-STOP-01（近くのみちしるべが 3 つ以上）・T-COCOON-01（閉じていた間の距離でまゆが満ちる）、台本 `location_game_evening`（`--url rec=/fixtures/rec/location_game/walk_evening.json`。おかえりの帯→まゆがかえる→持ち物→みちしるべ→待ち時間→進化・つよくする）。
- 未実装: おとも（3km ごとのかけら）・振り返り画面・さんぽの記録の画面・ノラリの名前の付け直し・お気に入り・逃がす・一覧の並べ替えと検索・今週と合計の距離・本物の床の検出と端末の傾き（射影は固定）・投げる時の回転（カーブ）・音の素材（効果の記録だけ）・VoiceOver の実機確認（球のボタンは Enter/ダブルタップでまっすぐ投げる）。
