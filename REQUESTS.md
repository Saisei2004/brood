
## p03（運動記録 activity）

1. **カメラの無い T04（記録中ダッシュボード）の型が要る**
   - なぜ: templates.js は T04 を cameraTemplate（黒い地・recipe.set_progress 前提）に割り当てている。ランの記録中は地図と数字の画面で、カメラも set_progress も無い。
   - 代わりにどうしたか: recipe.session_recorder が作る画面 `run_live` を `template: T04` にし、中身は p03 の画面部品 `ui._p03_live` が全面を描く。src/styles/ext/p03.css で `.screen[data-screen$="_live"]` の黒い地と `.cam-top` の置き場所を戻している。T04 を「状態の帯・主数字・副数字・下の 2 操作」の汎用の型にしてもらえれば、この上書きは消せる。
   - **対応済み**: T04 を「カメラの無い記録中ダッシュボード」の型にした（templates.js の dashTemplate。上＝帯・中＝主数字ほか・下＝操作、c.t04 で置き場所を渡す。本文に ui.camera_view がある時だけカメラの形）。部品の登録に `slot: 'media'` を書くと画面いっぱいに置く。`ui._p03_live` を slot: media にし、p03.css の黒い地と .cam-top の上書きを消した。
2. **（p02 宛て）T02 をタブの中で使うと、シートの低い段がタブバーの下に潜る**
   - なぜ: 運動記録は「記録・履歴・設定」のタブで、記録前（T02）が最初のタブ。シートの low の高さにタブバー（約 83pt）が入っていない。
   - 代わりにどうしたか: p03.css で `.tabs-root .p03-start` の下に 84px の余白を足し、中身を持ち上げている。T02 がタブの中を考えてくれれば消せる。
   - 記録前の地図・現在地（follow: user）・浮いた主ボタン「開始」は p02 の T02 本実装をそのまま使っている。
   - **対応済み**: T02 がタブの中（o.inTabs）の時、シートの低い段の高さと下の浮き（.t02--tabs）にタブバー 83pt を足す。p03.css の `.tabs-root .p03-start` の余白を消した。
3. **ui.choice が定義の `items` を読まない**（ui.choice.js は `item.options` を読むが、スキーマの鍵は `items`）
   - 代わりにどうしたか: 種目の segment は `ui._p03_start` の中で kit.segment を直接使っている。
   - **対応済み**: ui.choice が `items`（式でもよい。古い `options` も）と `bind`（今の値。settings.x なら変更を書き戻す）、`mode: chips` を読む。p03 の始める画面の segment は種目の作り込み（自前の部品の中）なので、そのまま。
4. **試験のラベルの種類が足りない**（recTruth は rep_end・bad_form・out だけ）
   - したこと: src/sim/recording.js の recTruth に後方互換の追加だけをした。ほかの種類は `label.<種類>`＝時刻の列、`label.value.<種類>`＝最後の値。p03 の試験は `label.stop`・`label.go`・`label.value.course_m`・`label.value.moving_s` を使う。既存の鍵は上書きしない（pose_fitness の試験は通ることを確かめた）。
   - **対応済み（p03 の追加のまま）**: 後方互換で全試験が通ることを確かめた。
5. **共有の型名のぶつかり**（input.location・proc.gps_clean・proc.distance_speed など）
   - p01・p02 の ownFor と同じく、p03 も「activity の時だけ p03 の実装」に包む（src/blocks/ext/p03/_util.js の provide）。コアに「小アプリ単位の部品の差し替え」が入れば移す。
   - **対応済み**: 土台の registerBlock(type, 実装, { app }) でアプリごとに登録できるようにした（getBlock(type, app)。アプリの実装の render は 3 つ目の引数で共有の描き方を受け取る）。p03 の provide を registerBlock の app 付きに置き換えた。output.live_activity・output.keep_awake・ctrl.background は共有の部品にした（maps も使うため）。

## p05（写真なおし photo_editor）

1. **inferTemplate に「ui.image_editor を含む画面 → T05」が要る**
   - なぜ: スキーマが画面に template を書かせないのに、inferTemplate は `ui.image_editor` を見ていない（T01 になる）。逆に「先頭が ui.chart → T05」の規則があり、グラフの詳細画面がエディタの型に入る（08・09 にあり）。
   - 代わりにどうしたか: proc.image_pipeline の create() で、`ui.image_editor` を含む画面定義に `sd.template = 'T05'` を付けている。T05.js はエディタの部品が無い時は大見出し＋中身で描くので、グラフ先頭の画面も崩れない。コアで規則を直してもらえれば create() の 3 行は消せる。
   - **対応済み**: 画面の型の推定を src/app/infer.js にまとめ、ui.image_editor・ui.free_screen → T05 を足し、「先頭が ui.chart → T05」は外した（T01 になる）。image_pipeline の create() の印を消した。
2. **T05 の時の状態バーの色（onMedia）**
   - なぜ: main.js は T03 の時だけ状態バーを白くする。編集中の T05 は暗い地に固定なので、ライトの時に時刻が見えない。
   - 代わりにどうしたか: src/styles/ext/p05.css で `.phone:has(.screen.t05.editing) .statusbar` を白にしている。`setOnMedia` を T05 の `.editing` でも立ててもらえれば消せる。
   - **対応済み**: 型が `el._onMedia`（真偽か関数）で状態バーの色を決める（main.js）。T05 は「編集中なら白」を返す。p05.css の上書きを消した。
3. **view.js のトーストの取り消しの言葉**
   - なぜ: #effect の toast（undo: true）の操作が「元に戻す」。DESIGN-SYSTEM §13 ではトーストは「取り消す」、「元に戻す」はエディタの ↶。
   - 代わりにどうしたか: p05 は overlays.showToast を直接使い「取り消す」にしている。
   - **対応済み**: トーストの操作を「取り消す」にし、効果 toast の `undo`（関数、または定義の `{toast: {text, icon, undo: 動作}}`）を実際に行う。`delete:` の動作も取り消しで戻る。p05 の showToast 直呼びを効果 toast に移した。
4. **proc.ask_ai が未実装**
   - 代わりにどうしたか: 言葉の編集は proc.image_pipeline が語の規則で手順の案を作る（定義に proc.ask_ai の部品を書くと空の部品の警告が出るので、今は書いていない）。ask_ai が入れば `plan: {type: proc.ask_ai, from: voice.text, output: steps}` に移す。
   - **一部対応**: 共有の proc.ask_ai の模擬（src/blocks/proc.ask_ai.js。state・遅れ・output の形の答え・アプリ別の答えの hook defineAiAnswer）を入れた。見送り: p05 の言葉の編集を ask_ai へ移すのは、アプリ定義（spec/apps）に部品を書き足す変更になり、この作業の範囲（mock）を超えるため。

## p09（食事記録 meal_log）

1. **今日のまとめを T06 にする推す規則が要る**
   - なぜ: 画面定義に template を書けず、inferTemplate は ui.device_card が無いと T06 にしない。
   - 代わりにどうしたか: `recipe.capture_ask`（p09）の create() で `def.screens.today.template = 'T06'` を付けている。規則（例: 先頭が `ui.metric` の hero で `ui.gauge` が続く → T06）が入れば消せる。
   - **対応済み**: 内容からの規則に「ui.metric の hero と ui.gauge → T06」を入れた（infer.js）。meal.js の印を消した。
2. **（p10 宛て）T06 のタイルの作り方を「アプリごと」に差し替えたい**
   - なぜ: `defineTileAdapter('ui.metric' | 'ui.gauge')` は全アプリ共通で、前の作り方（DEFAULTS）を受け取れない。
   - 代わりにどうしたか: p09 の today.js で、meal_log の時は「合計と目標＋三大栄養素」の大きなタイル 1 枚、それ以外は T06 の DEFAULTS と同じ作り方を写して返している。adapter に既定の作り方を引数で渡すか DEFAULTS を export してもらえれば、写しを消せる。p10 が後で同じ種類のアダプターを登録すると p09 の今日の画面が崩れるので、その時は声をかけてください。
   - **対応済み**: today.js の写し（defaultMetric・defaultGauge）を消し、`defineTileAdapter(..., { app: 'meal_log' })` で登録した。
3. **タブの画面の下端ボタン（bottom-bar）がタブバーと重なる**
   - 代わりにどうしたか: p09.css で `.screen.has-tabbar:has(.p09-…) .bottom-bar { bottom: 83px }` と余白を足している。型の側で has-tabbar の時に上げてもらえれば消せる。
   - **対応済み**: 型の共通の CSS で `.screen.has-tabbar .bottom-bar` をタブバーの上に上げた（T06 だけの規則も共通へ）。p09.css の bottom の上書きを消した（ボタンの詰め方だけ残す）。
4. **共有の部品名のぶつかり**（recipe.capture_ask・input.barcode・proc.aggregate・proc.ask_ai・ui.list・ui.chart など）
   - p01・p03 と同じく「meal_log の時だけ p09 の実装」に包む（`src/blocks/ext/p09/claim.js`）。画面部品は元の描き方を 3 つ目の引数で受け取り、作り替えない物（主でないボタンなど）は土台に戻す。コアに小アプリ単位の部品の差し替えが入れば移す。
   - **対応済み**: registerBlock の { app } に移した（claim.js は app: meal_log で登録するだけになった。reclaimAll は消した）。
5. **アイコンの名前が足りない**: `barcode.viewfinder`・`scalemass`・`questionmark`・`arrow.counterclockwise` が icon-map に無い。代わりに `viewfinder`・`chart.line.uptrend.xyaxis`・`questionmark.circle`・`arrow.uturn.backward` を使っている。
   - **対応済み**: icon-map に barcode.viewfinder・scalemass・questionmark・arrow.counterclockwise ほかを足し、gen-icons.mjs で作り直した。

## p10（家電操作 home_control）

1. **（p09 への返事）T06 のアダプターをアプリごとにした**
   - `defineTileAdapter(type, adapter, { app: 'meal_log' })` でそのアプリだけに効く。adapter の 3 つ目の引数 `fallback`（と `TILE_DEFAULTS` の export）が既定の作り方。p09 の today.js の写し（defaultMetric・defaultGauge）は `{ app }` を付ければ消せる。p10 は `ui.device_card` と `scene_toast` を `app: 'home_control'` で登録している。
   - T06 で `.has-tabbar` の時は下端ボタンをタブバーの上（83px）に上げた。p09.css の同じ上書きは消してよい。
   - **対応済み（p10 の変更のまま）**: p09 の写しは消した。
2. **ui.device_card のスキーマと土台の部品が合っていない**
   - なぜ: スキーマは `source`（表）と `controls`・`freshness` だけだが、土台の ui.device_card.js は `label`・`icon`・`state`・`on`・`hold` を読む（スキーマでは書けない）。
   - 代わりにどうしたか: T06 が ui.device_card を自分で描き（`source` の行からタイル）、作り方はアダプターで差し替える。土台の ui.device_card.js は T06 の外でだけ使われる。
   - **対応済み**: 土台の ui.device_card をスキーマどおり `source` の行ごとのタイル（controls: none なら見るだけ、title で見出し）に書き直した。T06 の中は従来どおり T06 が描く。
3. **ui.list に「行の右端のスイッチ」と「開くと中が出る行」が要る**
   - なぜ: 自動実行の一覧（オン/オフ）と、履歴の「なぜ動いたか」（きっかけ → 自動実行 → 命令 → 結果）を定義の ui.list で書けない。
   - 代わりにどうしたか: output.device_control が画面 `autos`・`log` を作り、中身は p10 の画面部品 `ui.p10_autos`・`ui.p10_log` が描く（スキーマに無い型なので定義には書いていない）。
   - **一部対応**: ui.list の row に、trailing が真偽になる時の右端のスイッチ（切り替えで tap を {row, value} で実行）、tap の無い一覧の snippet の「開くと中が出る行」、thumb、group_by を入れた。見送り: p10 の autos・log の画面を ui.list へ移すのは、履歴の「きっかけ → 自動実行 → 命令 → 結果」が記号つきの 4 段で snippet の文字では足りず、画面も output.device_control が作る仮想の画面のため。
4. **カメラの型（T03）に、カメラ映像を自分で描く部品を全面に置く道が要る**
   - なぜ: cameraTemplate は ui.camera_view 以外の部品を左上の帯（.cam-top）に入れる。リモコンを撮る画面は姿勢の絵ではなく机の上のリモコンを描く。
   - 代わりにどうしたか: `ui.p10_scan` が描いた後に自分を `.camera-screen` の直下へ移している。
   - **対応済み**: T03 は ui.camera_view・ui.ar_view と、登録に `slot: 'media'` を書いた部品を画面いっぱいに置く。`ui.p10_scan` を slot: media にし、DOM の移動を消した。
5. **家電の記号が土台の記号表に無い**（air.conditioner・blinds・tv・heater・hifispeaker・lightbulb.slash・desktopcomputer.slash・wifi.slash・door.left.hand.open など）
   - 代わりにどうしたか: `src/blocks/ui/ext/p10/icons.js` が起動時に ICONS と ICON_MAP へ足している（土台のファイルは変えていない）。土台の表に入れてもらえれば icons.js と icons-data.js は消せる。
   - **対応済み**: 家電の記号を土台の icon-map（ICON_MAP と、Lucide の名前で直接使う EXTRA_ICONS）に入れ、p10 の icons.js・icons-data.js を消した（fixtures/p10.mjs も記号を書き出さない）。
6. **view.js のトーストは「元に戻す」で、押しても何もしない**（p05 の 3 と同じ）
   - 代わりにどうしたか: 場面チップは T06 が overlays.showToast を直接使い「取り消す」（5 秒）にしている。
   - **対応済み**: p05 の 3 と同じ。場面チップのトーストも効果 toast の undo に移した。

## p08（音の認識 sound_id）

1. **inferTemplate に T10 の規則が要る**
   - なぜ: 画面定義に template を書けず、`ui.button`（`prominence: half_screen`）の画面が T01 になる。曲の結果の全画面（T11 変種）も同じ。
   - 代わりにどうしたか: p08 の `input.song_recognize` が 'ready' で `def.screens.<id>` に列挙されない `template`・`variant` を付けている（定義の JSON は変わらない）。規則（例: 本文に half_screen の主ボタン → T10、`ui.card kind: header` に `source` → T11 result）が入れば消せる。
   - **対応済み**: 型の決め方を「画面定義の手がかり（template・variant）→ アプリの規則 defineLayoutRule(fn, { app }) → 内容からの規則」にした。half_screen の主ボタン → T10 は土台の規則。曲の結果（T11 の変種 result）・履歴・周りの音は sound_id の規則（song.js）で選び、定義に印を書く処理を消した。
2. **`recipe.teach` の画面の文言が姿勢（p04）向け**
   - 代わりにどうしたか: sound_id の時だけ私の型 `p08.teach` に差し替えている（音を教える 6 段）。
   - **対応済み**: 型の変種をアプリごとに登録できるようにし（defineTemplate(id, fn, { variant, app })）、recipe.teach の画面に variant: teach を付けた。p08.teach は「T08 の変種 teach（sound_id）」として登録した。
3. **`ui.list` に thumb・group_by・左へ払う動作が欲しい** — 今は履歴を私の型 `p08.history` で描いている。
   - **一部対応**: ui.list に thumb・group_by を入れた（p10 の 3）。見送り: 左へ払う動作（swipe）は舞台の指の操作と試験の再生の両方の設計が要るので今回は入れない。p08 の履歴は「T01 の変種 history（sound_id）」として登録し直した。
4. **run-test で「出来事の種類ごとの数」を書きたい**
   - なぜ: `a.b` は b が out に無い時だけ出来事の列になる。
   - 代わりにどうしたか: 数えたい出来事は `signal` で出し、`alert.counts.<label>` のような数の出力を別に持っている。
   - **対応済み**: run-test の count(a.b) で出来事の数を数えられる（表の名前なら従来どおり行の数）。
5. **試験で app.open の規則が出来事の記録より先に動く** — 最初の `song.start` が列に入らないので、`song.latency` を出力にして測っている。記録を entry point の前に付けてもらえれば p50 で書ける。
   - **対応済み**: run-test で出来事の記録を rt.start() の前に付けた（app.open の規則・入口の動作の最初の出来事も列に入る）。
6. **共有の部品名のぶつかり**（input.mic・input.location・proc.geocode・proc.threshold・proc.filter・output.notify・output.pc・ctrl.background・output.live_activity）— p09 と同じく `src/blocks/ext/p08/claim.js` で sound_id の時だけ包む。
   - **対応済み**: p03 の 5 と同じ（claim.js は app: sound_id で登録）。
7. **舞台の `.panel`・`.screen` の class が小アプリの中の同名の class に効く** — T10 の結果パネルは `t10-r-panel`・`t10-r-screen` に改名して避けた。舞台側の class に接頭辞を付けてもらえると安全。
   - **見送り**: 舞台の class（.panel・.screen）を変えると舞台と全アプリの CSS・撮影の台本（セレクタ）に広く響くため。型の根の class は `t04`・`t07--long` のように型の番号を頭に付ける決まりを README に書いた。
8. **効果 `notify` の通知の帯が土台に無い** — p08 の `common.js` が view.overlay に帯を出している（時間指定・動作のボタン）。土台に入れば移す。
   - **見送り**: 通知の帯は時間指定・動作のボタンなど OS の通知の設計が要り、今は p08 だけが使うため。p08 の実装のまま。
9. **設定の「使っている権限」が `location_when_in_use` などの英語の名前のまま** — 土台の表に日本語名を足してほしい。
   - **対応済み**: 権限の日本語名をスキーマの kind すべてに足した（位置情報（使用中のみ）・本人確認（Face ID）ほか）。


## p06（ひび帳 journal）

1. **土台にアプリのロック（meta.privacy.lock）が無い**
   - なぜ: 日記は開く時に本人確認が要る（personas/06 の S1、DESIGN-SYSTEM P06）。
   - 代わりにどうしたか: p06 の画面部品が最初に描かれる時に `view.host` へロックの覆いを足している（`src/blocks/ui/ext/p06/common.js` の ensureLock）。60 秒での再ロックと、アプリ切り替えの時に画面を隠す（shield）は無い。土台に入れば消せる。
   - **見送り**: アプリのロックは土台の起動・裏に回った時の覆い（shield）・再ロックの時計まで要る大きな機能で、今は p06 だけが使うため。p06 の ensureLock のまま。
2. **設定の権限名 `location_when_in_use`・`device_auth` が英語のまま**（p08 の 9 と同じ） — templates.js の PERM_LABELS に「位置情報（使用中のみ）」「本人確認」を足してほしい。
   - **対応済み**: p08 の 9 と同じ。
3. **ui.text_editor の画面（書く画面）に下の道具の帯と「保存済み」を置く場所が無い**
   - 代わりにどうしたか: 部品が自分の帯を `.screen` の直下へ足し、`has-bottom` を付けている。大見出しは空の題名で出るので、p06.css で `.screen:has(.p06-ed) .large-title` を隠している。T07 に「長文」の変種が入れば消せる。
   - **対応済み**: T07 に変種「長文」（ui.text_editor の画面で選ばれる）を入れた。題名は小さく、大見出しは出さず、部品は `c.t07.tools` に道具の帯を入れる（入れると has-bottom）。p06 の editor.js の `.screen` への差し込みと、p06.css の大見出しを隠す上書き・地の色・余白の上書きを消した。
4. **地図の印に件数を出す道が無い** — T02 の `pins` に `badge`（数）があると、同じ場所の記録の数を印に出せる。今は下シートの行に「N件」と出している。
   - **見送り**: T02 の印に件数を出すのは p02 の T02 の地図の描き方の変更で、件数の出し方（重なり・まとめ）の決まりが要るため。下シートの「N件」のまま。
5. **共有の部品名のぶつかり** — p08・p09 と同じく `src/blocks/ext/p06/claim.js` で「journal の時だけ」に包んでいる（`recipe.voice_note`・`recipe.search`・`input.location`・`proc.geocode`・`input.weather`・`input.photo_pick`・`data.query`・`proc.aggregate`・`proc.ask_ai` と画面部品 6 つ）。登録の時に「どのアプリの実装か」を書ける形が土台にあると安全。
   - **対応済み**: p03 の 5 と同じ（claim.js は app: journal で登録）。
6. **sql.js に FTS5 が無い** — 設計書は FTS5 の trigram。今は起動時に試して、無ければ正規化した一時表への LIKE。FTS5 入りの sql.js を土台で使えれば自動でそちらになる。
   - **見送り**: FTS5 入りの sql.js は自前で組み立てる必要があり、今の LIKE の代わりで試験が通るため。


## p07（なにこれカメラ visual_lens）

1. **部品の登録をアプリごとに分けたい**（ui.camera_view・ui.list・ui.choice・ui.card・recipe.teach など共有の型名）
   - なぜ: 同じ型名を複数の担当が実装すると上書きになる。
   - 代わりにどうしたか: `src/blocks/ext/p07/claim.js` で「visual_lens の時だけ p07、ほかは前の実装へ」の包み（microtask で包み直し）。コアに小アプリ単位の差し替えが入れば移す。
   - **対応済み**: p03 の 5 と同じ（claim.js は app: visual_lens で登録。microtask の包み直しは消した）。
2. **T03 にモード切り替え（segment）とシャッター段の置き場所が要る**
   - なぜ: T03 は ui.choice を左上（.cam-top）に置き、閉じる・シャッター・履歴の縮小の段を持たない（set_progress の無いカメラ画面は戻る手段も無い）。
   - 代わりにどうしたか: p07 の ui.camera_view が上の段・下の段・シャッターを自分で描き、ui.choice の要素を下の段へ移している。
   - **対応済み**: T03 に下の段（モードの段＝ui.choice を置く、シャッターの段＝c.t03.left / center / right）と上の段（c.t03.top）を入れた。p07 の lens-view.js は自分の下の段を作らず、シャッター・履歴・写真からを型の段に入れる。p07.css の下の段の CSS は土台へ移した。
3. **ui.choice が `items` を読まない**（p03 の 3 と同じ。p07 は自前の ui.choice で `items` を読む）
   - **対応済み**: p03 の 3 と同じ。p07 の ui.choice はモードの名前を lens の状態へつなぐアプリ固有の物なので残した（型がモードの段に置く）。
4. **記号の対応表に `viewfinder.circle`・`doc.on.doc`・`character.bubble` 相当が無い**
   - 代わりにどうしたか: 定義のアイコンは対応のある `viewfinder`。画面の記号（copy・languages ほか）は `src/blocks/ui/ext/p07/icons-data.js` から描き、kit.button の記号も差し替えている。
   - **対応済み**: viewfinder.circle・doc.on.doc・character.bubble ほかを icon-map に入れ、p07 の icons-data.js と kit.button の記号の差し替えを消した。
5. **試験の実行器に声（speech）と指（touch）の録画を流す仕組みが要る**
   - 代わりにどうしたか: recipe.capture_ask・recipe.teach が `api.replay('touch'|'speech')` を自分で読む。
   - **対応済み**: 実行系が録画の touch・speech を、カメラの時計（カメラの画面に入ってからの時間）で `replay.touch`・`replay.speech` の出来事として流す。p07 の capture_ask・teach はそれを聞くだけにした。


## p02（道帳 maps・型 T02）

1. **部品の実装をアプリごとに登録したい**（p06・p08 の 5・6 と同じ） — `input.location` などは他の担当も使う。代わりに `src/blocks/ext/p02/own.js` で「maps の時だけ自分の実装」に包んでいる。
   - **対応済み**: p03 の 5 と同じ（own.js は app: maps で登録）。
2. **icon-map に地図の記号が足りない**（`location.north.line`・`tram.fill`・`figure.walk`・`car.fill`・`arrow.turn.up.right` ほか 58 個） — 代わりに `src/app/tpl/T02.icons.js` に Lucide の形を持ち、T02 の中だけ描き直している。土台の表に入れば消せる。
   - **対応済み**: T02.icons.js の 58 個を土台の icon-map に入れ、T02.icons.js・gen-t02-icons.cjs・patchIcons を消した（leaf は既存の葉の記号のまま）。
3. **`ui.choice` が `item.options` だけを読み、`items` を読まない** — スキーマの例は `items`。T02 の中では両方を読んでいる。
   - **対応済み**: p03 の 3 と同じ。
4. **式の中の `[0]` が効かない**（パスとして読まれて 0 になる） — 試験の式は `mean()` と列の引き算で書いた。
   - **対応済み（試験の式）**: run-test で `a.ev[0]` のように出来事の列の n 番目を引ける。実行系の式の `x[0]`（列の添字）はもとから効く。
5. **`ui.list` に `group_by` が欲しい** — 保存した場所は 3 つの一覧に分けて書いている。
   - **対応済み**: ui.list に group_by を入れた（行の列名か式。値ごとに見出し）。保存した場所の 3 つの一覧はそのまま（見出しの文言が固定のため）。
6. **型の根の class と部品の class がぶつかる** — 型の根に `t02-sheet` を付けたらシートの CSS が根に効いた。T02 は `t02--sheet` に変えた。土台の型の根の class の決まり（`tNN--変種`）があると安全。
   - **対応済み（決まりとして）**: 型の根の class は `tNN`・`tNN--変種`、部品の class は担当の接頭辞（p02- など）と README に書いた。

## p01（ノラリさんぽ location_game）

1. **T02 に「game の変種」（自分中心・傾き・生き物のピン・下に浮く 3 つ）を描かせる道が無い**
   - なぜ: p02 の T02 は地図を型の中で自分で描くので、ui.map の描き方を差し替えても冒険の画面に出ない。画面定義にも `template` を書く欄が無い。
   - 代わりにどうしたか: `src/blocks/ui/ext/p01/game_map.js` で別の型 `T02G` を `defineTemplate` で足し、`src/blocks/ext/p01/location.js` が起動の時に「map 画面で ui.map が follow: heading」の画面へ `sd.template = 'T02G'` の印を付けている（location_game の時だけ）。T02 が follow: heading（または variant: game）の時に ui.map の描き方へ任せるか、型を選ぶ欄があれば消せる。
   - **対応済み**: 内容からの規則で「map 画面で ui.map が follow: heading → T02 の変種 heading」を選び、p01 は `defineTemplate('T02', fn, { variant: 'heading', app: 'location_game' })` で自分の描き方を登録した。T02G と location.js の印を消した。
2. **共有の部品名のぶつかり** — p06・p08・p09 と同じく、`src/blocks/ext/p01/own.js` の `ownFor` で「location_game の時だけ」に包んでいる（input.location・input.heading・proc.gps_clean・proc.distance_speed・proc.place_search・ctrl.state_machine・ui.map・ui.ar_view・ui.photo_grid・ui.card・ui.list）。登録の時に「どのアプリの実装か」を書ける形が土台にあると安全。
   - **対応済み**: p03 の 5 と同じ（ownFor は app: location_game で登録）。
3. **カメラの型（T03）が知らない部品を上の帯（.cam-top）に入れる** — ui.ar_view は全面の部品なので、描いた直後に `.camera-screen` の直下へ移している。T03 が ui.ar_view を ui.camera_view と同じく全面に置けば消せる。
   - **対応済み**: p10 の 4 と同じ。ar_stage.js の DOM の移動を消した。
4. **トーストの記号が「完了」の印に固定** — 「あと 23m 近づいてください」に完了の印は合わないので、p01 は `showToast` を直接呼んで位置の記号で出している。効果 toast に `icon` を書ければ消せる。
   - **対応済み**: 効果 toast に icon を書ける。farToast は効果 toast（位置の記号）に移した。
5. **状態機械の状態に入った時の値を表に書く決まりが無い** — p01 の ctrl.state_machine は、状態に入るたびに `<id>.<状態>` の出来事を、きっかけの出来事の value を中身にして出す（`data.write from: encounter.caught` がそれを書く）。土台の ctrl.state_machine に同じ決まりがあれば、包む必要が無くなる。
   - **見送り**: 状態に入った時の出来事の中身の決まりはスキーマ（ctrl.state_machine）の意味の変更になり、他のアプリの状態機械にも響くため。p01 の実装のまま。
p10: 編集モードの変更の案のシートで「適用」が墨色の塗り。主ボタンは --accent の塗り、「やり直す」は副ボタンにしてほしい（CRITIQUE-visual H8。編集モードの部品は土台なので担当では触れない）。
p10: 解錠の確認が §10 P10 では holdToConfirm（長押し）、§5.7 では確認のダイアログ。どちらに揃えるかを DESIGN-SYSTEM で決めてほしい（CRITIQUE-ux 10-10。今は §10 どおり長押し）。
p09: 大きなシートを上げた時、後ろの画面を scale(0.94)＋暗幕にする iOS の見せ方を土台のシートに入れてほしい（CRITIQUE-visual M-6）。
p06: 設定の型（T09）に、アプリが「見本の記録を削除」の行（破壊的な文字の行）を置ける口がほしい（CRITIQUE-ux 06-10 の後半。今は記録の並びの帯のリンクだけ）。
p06: 設定の行の条件付き表示（例 `when: settings.daily_reminder`）を定義で書けるようにしてほしい（CRITIQUE-ux 06-12。今は p06.css の :has で隠している）。


## 抜けの点検（2026-12-14、10 担当の要望）

共通して多いのは「台本に文字を打つ動作」（p02・p05・p07）、「部品からオフラインを読む口」（p02・p08）、「make-fixtures.mjs を 1 アプリだけ回す・録画の目録 fixtures/rec/index.json の更新」（p01・p05・p08）、「トーストの置き場所」（p02・p08・p10）。

### p01 ノラリさんぽ（location_game）
- 台本の頭に `"rec": "<録画名>"` を書けるようにしてほしい。新しい録画 walk_evening を使う台本は `--url rec=/fixtures/rec/location_game/walk_evening.json` で撮っている（Git Bash では MSYS_NO_PATHCONV=1 が要る）。
- `fixtures/rec/index.json`（make-fixtures.mjs が書く共有の目録）に location_game の walk_evening を足してほしい。他のアプリの録画を書き直さないよう make-fixtures.mjs は回さず、p01 の録画だけ作った。目録に無いので `rec=walk_evening` の短い名前では開けず、上のとおり「/」から始まる道で開いている。

### p02 道帳（maps）
- 1. T02 の地図の中心・拡大と、地図の長押し（押した地点の街の座標）を部品から使えるようにしてほしい（例: `rt.ui[map.id] = {center, zoom}` と `pins.hold: <動作>`／`ui.<map>.hold` の出来事に `{x, y}`）。なぜ: ◎の「この辺で探す」（S6）と「長押しでピン」（M11）が作れない。代わり: 「広い範囲で探す」だけで済ませた。
- 2. オフラインの状態（`&offline=` と台本の `offline`）を実行系から読めるようにしてほしい（例: `rt.offline` か式の `net.offline`）。なぜ: 圏外の時に保存した場所だけで探す・持ち出した経路で案内を続ける（O2・O3）を見せられない。代わり: 未対応のまま。
- 3. トーストが T02 の案内板（hero）を避けない（案内中に出すと案内板に重なる）。代わり: トーストの文を 1 行に短くした。
- 4. 台本に文字を打つ動作（例 `{"type": "css:…", "text": "…"}`）が欲しい。なぜ: 文字の検索・保存のメモを台本で見せられない。

### p03 運動記録（activity）
- tools/shoot.mjs の 1 本 240 秒の上限: 他の担当と同時に撮ると activity.json（長い早送りあり）に場面を足すだけで時間切れになった（写真 0 枚）。代わりに台本を分けた（activity_laps.json）。上限を台本で延ばせると良い。

### p04 姿勢トレ（pose_fitness）
- 録画をセットごと（種目ごと）に選べるようにしてほしい: 録画はアプリを開いた時に 1 本だけ決まるので、メニューの途中で種目が変わっても同じ映像が流れる。代わりに p04 の input.camera を包み、腕立て伏せ・プランクの時だけ骨格を生成した（`src/blocks/ext/p04/sim.js`）。
- 土台の proc.hold_timer は一時停止（enabled が偽）で時間を 0 に戻し、proc.form_rules に「角度が小さすぎる」の規則（angle_min）が無い。p04 では `{ app }` で包んで直した。共有側でも直すと他の種目アプリで使える。

### p05 写真なおし（photo_editor）
- `tools/make-fixtures.mjs` を「1 つのアプリだけ」作れるようにしたい（`--app`）。今は全アプリの録画と `fixtures/rec/index.json` を書き直すので、p05 の録画だけを一時の台本（scratchpad の mkfix.mjs）で書いた。`fixtures/rec/index.json` に新しい録画 `reedit_step`・`text_curve` が載っていない（Node の試験は直接読むので動く。舞台の `?rec=` で選ぶには目録に要る）。調整役が make-fixtures を回すときに載る。
- 台本に「文字を打つ」動作（例 `{"type": "css:…", "text": "…"}`）が欲しい。今は文字の欄に打てないため、写真の場所・日付の候補チップで文字を入れる場面にした。

### p06 ひび帳（journal）
- 設定（T09）の「記録を書き出す」が `export:all` の効果（トースト）だけで、アプリの書き出し画面へ行けない。→ ひび帳の output.export が自分の実行系の `rt.effect` を包み、`export` の効果をこの画面への移動に変えて回避。T09 から output.export の画面（または定義の画面名）を開ける形が欲しい。
- 小アプリが裏に回った・戻った出来事（app.background／app.resume）が無く、60秒の再ロックと画面を隠すが作れない。
- 記号の表に `square.and.arrow.down`（保存）・`calendar.badge.checkmark` 相当が無い（`calendar-days` で代用、保存のボタンは記号なし）。

### p07 なにこれ（visual_lens）
- `ui.button` の `role: destructive` が一覧の型で行（_asRow）になる時、赤くならず › が付く（`src/blocks/ui/ui.button.js`）。行に `destructive: true, action: true, chevron: false` を渡してほしい。代わりに p07 の `parts.js` で visual_lens の時だけ包み直した。
- 台本に文字を入力する動作（例 `{"type": "css:…", "text": "…"}`）が無い。自由入力の欄を台本で見せられないので、声（say）で代わりに見せた。
- 一度だけ `shoot.mjs` が白い画面のまま時間切れになった（404 が 2 件。同時に 9 人が撮っている時の一時的な物らしく、撮り直しで通った）。

### p08 音の認識（sound_id）
- トーストがオフラインの帯（`kit.offlineStrip`）と同じ位置に重なり、下の帯の文字が透けて読めない。オフライン中の知らせはトーストを使わず、待受の下の「照合待ちの曲」の行で伝えた。
- オフラインの帯が大見出し（履歴など）に重なる（`view.setOffline` の帯の位置）。p08 では直していない。
- 部品からオフラインかどうかを読む口が無い（`rt` に状態が無い）。`common.js` で `view.setOffline` を包んで `rt.ui.p08_offline` に写して回避した。`rt.offline` のような共通の値があると良い。
- 電池・通話の中断を台本から起こす動作が無い（`{device: {battery: 0.19}}` のような段）。録画の試験の長さより後に device・session の点を置いて、台本は早送りで届かせた。
- 録画の目録 `fixtures/rec/index.json` は共有なので subway を足していない（舞台で `?rec=subway` を開く時だけ要る）。make-fixtures を回す時に入る。

### p09 食事記録（meal_log）
- T06 が大見出しの下の副題（`o.sub`。タブの先頭の画面には `dateLine` が渡っている）を描かない。日付の行を出すため、定義の先頭に `ui.text id: day_nav` を置き、p09 の claim で日付の行に差し替えて回避した。T06 に「見出しの下の 1 行」の置き場所があると良い
- 台本の `tap` は `scrollIntoView({block: 'nearest'})` で寄せるため、画面の下のほうの部品はタブバーの裏に入る。月の暦を撮るために、暦の下の行を押して寄せた（`css:.p09-cal + div .row:nth-child(2)`）。タブバーの高さ分の `scroll-margin` があると良い
- `button:今日` が自分の「今日」のボタンでなくタブバーの「今日」を押す（後ろの要素を選ぶため）。台本は `css:.p09-dn-today` で回避

### p10 家電操作（home_control）
- 記号表に `checklist`・`flowchart`・`mic.slash` などの意味名が無く、丸で描かれる（履歴の鎖の記号が丸になっていた）。代わりに Lucide の名前（`workflow`・`mic-off`）と既存の `play.circle` を直接使った。意味名を足してほしい。
- 定義のタブの icon は `^[a-z0-9.]+$` なので Lucide の名前（`list-checks`）が書けない。場面のタブは `play.circle` にした。
- T06 の場面チップに長押し（編集へ）や最後の「＋」の口が無い。代わりに場面のタブを足した。チップの長押しを型に足せると、家の画面から直接直せる。
- 右上のボタンが 2 つになるとトーストが狭く、2 行に収まりにくい。トーストの幅の決め方（ボタンの段の下に置くなど）を見直してほしい。こちらは文を短くして回避した。

### 作る（本物の生成）から（2026-12-14）
- 共有の実装を足した: `proc.aggregate`・`input.timer`・`output.notify`、`ui.form` の欄の種類、`data.write` の `values` と動作 `run`（出口 `done` も出すようになった）、規則の時刻の条件。アプリごとの包み（`claim.js` の `{ app }` 付きの登録）がある所はそちらが先に効くので、ペルソナの動きは変わらない（既存の試験 40 件は合格のまま）。
- 共有の T11 は、タブの中なら下のボタンをタブバーの上に置き、選択・文・数字で始まる時は上の帯の下から並べるようにした（主役の hero・大きな時計で始まる画面は変えていない）。
- 残り: 計算で出せる値（睡眠時間＝起床−就寝など）を AI が入力欄にすることがある。検査で「列が他の列から出せる」を見つける決まりを考えたい（GEN-EVAL.md）。
