
## p03（運動記録 activity）

1. **カメラの無い T04（記録中ダッシュボード）の型が要る**
   - なぜ: templates.js は T04 を cameraTemplate（黒い地・recipe.set_progress 前提）に割り当てている。ランの記録中は地図と数字の画面で、カメラも set_progress も無い。
   - 代わりにどうしたか: recipe.session_recorder が作る画面 `run_live` を `template: T04` にし、中身は p03 の画面部品 `ui._p03_live` が全面を描く。src/styles/ext/p03.css で `.screen[data-screen$="_live"]` の黒い地と `.cam-top` の置き場所を戻している。T04 を「状態の帯・主数字・副数字・下の 2 操作」の汎用の型にしてもらえれば、この上書きは消せる。
2. **（p02 宛て）T02 をタブの中で使うと、シートの低い段がタブバーの下に潜る**
   - なぜ: 運動記録は「記録・履歴・設定」のタブで、記録前（T02）が最初のタブ。シートの low の高さにタブバー（約 83pt）が入っていない。
   - 代わりにどうしたか: p03.css で `.tabs-root .p03-start` の下に 84px の余白を足し、中身を持ち上げている。T02 がタブの中を考えてくれれば消せる。
   - 記録前の地図・現在地（follow: user）・浮いた主ボタン「開始」は p02 の T02 本実装をそのまま使っている。
3. **ui.choice が定義の `items` を読まない**（ui.choice.js は `item.options` を読むが、スキーマの鍵は `items`）
   - 代わりにどうしたか: 種目の segment は `ui._p03_start` の中で kit.segment を直接使っている。
4. **試験のラベルの種類が足りない**（recTruth は rep_end・bad_form・out だけ）
   - したこと: src/sim/recording.js の recTruth に後方互換の追加だけをした。ほかの種類は `label.<種類>`＝時刻の列、`label.value.<種類>`＝最後の値。p03 の試験は `label.stop`・`label.go`・`label.value.course_m`・`label.value.moving_s` を使う。既存の鍵は上書きしない（pose_fitness の試験は通ることを確かめた）。
5. **共有の型名のぶつかり**（input.location・proc.gps_clean・proc.distance_speed など）
   - p01・p02 の ownFor と同じく、p03 も「activity の時だけ p03 の実装」に包む（src/blocks/ext/p03/_util.js の provide）。コアに「小アプリ単位の部品の差し替え」が入れば移す。

## p05（写真なおし photo_editor）

1. **inferTemplate に「ui.image_editor を含む画面 → T05」が要る**
   - なぜ: スキーマが画面に template を書かせないのに、inferTemplate は `ui.image_editor` を見ていない（T01 になる）。逆に「先頭が ui.chart → T05」の規則があり、グラフの詳細画面がエディタの型に入る（08・09 にあり）。
   - 代わりにどうしたか: proc.image_pipeline の create() で、`ui.image_editor` を含む画面定義に `sd.template = 'T05'` を付けている。T05.js はエディタの部品が無い時は大見出し＋中身で描くので、グラフ先頭の画面も崩れない。コアで規則を直してもらえれば create() の 3 行は消せる。
2. **T05 の時の状態バーの色（onMedia）**
   - なぜ: main.js は T03 の時だけ状態バーを白くする。編集中の T05 は暗い地に固定なので、ライトの時に時刻が見えない。
   - 代わりにどうしたか: src/styles/ext/p05.css で `.phone:has(.screen.t05.editing) .statusbar` を白にしている。`setOnMedia` を T05 の `.editing` でも立ててもらえれば消せる。
3. **view.js のトーストの取り消しの言葉**
   - なぜ: #effect の toast（undo: true）の操作が「元に戻す」。DESIGN-SYSTEM §13 ではトーストは「取り消す」、「元に戻す」はエディタの ↶。
   - 代わりにどうしたか: p05 は overlays.showToast を直接使い「取り消す」にしている。
4. **proc.ask_ai が未実装**
   - 代わりにどうしたか: 言葉の編集は proc.image_pipeline が語の規則で手順の案を作る（定義に proc.ask_ai の部品を書くと空の部品の警告が出るので、今は書いていない）。ask_ai が入れば `plan: {type: proc.ask_ai, from: voice.text, output: steps}` に移す。

## p09（食事記録 meal_log）

1. **今日のまとめを T06 にする推す規則が要る**
   - なぜ: 画面定義に template を書けず、inferTemplate は ui.device_card が無いと T06 にしない。
   - 代わりにどうしたか: `recipe.capture_ask`（p09）の create() で `def.screens.today.template = 'T06'` を付けている。規則（例: 先頭が `ui.metric` の hero で `ui.gauge` が続く → T06）が入れば消せる。
2. **（p10 宛て）T06 のタイルの作り方を「アプリごと」に差し替えたい**
   - なぜ: `defineTileAdapter('ui.metric' | 'ui.gauge')` は全アプリ共通で、前の作り方（DEFAULTS）を受け取れない。
   - 代わりにどうしたか: p09 の today.js で、meal_log の時は「合計と目標＋三大栄養素」の大きなタイル 1 枚、それ以外は T06 の DEFAULTS と同じ作り方を写して返している。adapter に既定の作り方を引数で渡すか DEFAULTS を export してもらえれば、写しを消せる。p10 が後で同じ種類のアダプターを登録すると p09 の今日の画面が崩れるので、その時は声をかけてください。
3. **タブの画面の下端ボタン（bottom-bar）がタブバーと重なる**
   - 代わりにどうしたか: p09.css で `.screen.has-tabbar:has(.p09-…) .bottom-bar { bottom: 83px }` と余白を足している。型の側で has-tabbar の時に上げてもらえれば消せる。
4. **共有の部品名のぶつかり**（recipe.capture_ask・input.barcode・proc.aggregate・proc.ask_ai・ui.list・ui.chart など）
   - p01・p03 と同じく「meal_log の時だけ p09 の実装」に包む（`src/blocks/ext/p09/claim.js`）。画面部品は元の描き方を 3 つ目の引数で受け取り、作り替えない物（主でないボタンなど）は土台に戻す。コアに小アプリ単位の部品の差し替えが入れば移す。
5. **アイコンの名前が足りない**: `barcode.viewfinder`・`scalemass`・`questionmark`・`arrow.counterclockwise` が icon-map に無い。代わりに `viewfinder`・`chart.line.uptrend.xyaxis`・`questionmark.circle`・`arrow.uturn.backward` を使っている。

## p10（家電操作 home_control）

1. **（p09 への返事）T06 のアダプターをアプリごとにした**
   - `defineTileAdapter(type, adapter, { app: 'meal_log' })` でそのアプリだけに効く。adapter の 3 つ目の引数 `fallback`（と `TILE_DEFAULTS` の export）が既定の作り方。p09 の today.js の写し（defaultMetric・defaultGauge）は `{ app }` を付ければ消せる。p10 は `ui.device_card` と `scene_toast` を `app: 'home_control'` で登録している。
   - T06 で `.has-tabbar` の時は下端ボタンをタブバーの上（83px）に上げた。p09.css の同じ上書きは消してよい。
2. **ui.device_card のスキーマと土台の部品が合っていない**
   - なぜ: スキーマは `source`（表）と `controls`・`freshness` だけだが、土台の ui.device_card.js は `label`・`icon`・`state`・`on`・`hold` を読む（スキーマでは書けない）。
   - 代わりにどうしたか: T06 が ui.device_card を自分で描き（`source` の行からタイル）、作り方はアダプターで差し替える。土台の ui.device_card.js は T06 の外でだけ使われる。
3. **ui.list に「行の右端のスイッチ」と「開くと中が出る行」が要る**
   - なぜ: 自動実行の一覧（オン/オフ）と、履歴の「なぜ動いたか」（きっかけ → 自動実行 → 命令 → 結果）を定義の ui.list で書けない。
   - 代わりにどうしたか: output.device_control が画面 `autos`・`log` を作り、中身は p10 の画面部品 `ui.p10_autos`・`ui.p10_log` が描く（スキーマに無い型なので定義には書いていない）。
4. **カメラの型（T03）に、カメラ映像を自分で描く部品を全面に置く道が要る**
   - なぜ: cameraTemplate は ui.camera_view 以外の部品を左上の帯（.cam-top）に入れる。リモコンを撮る画面は姿勢の絵ではなく机の上のリモコンを描く。
   - 代わりにどうしたか: `ui.p10_scan` が描いた後に自分を `.camera-screen` の直下へ移している。
5. **家電の記号が土台の記号表に無い**（air.conditioner・blinds・tv・heater・hifispeaker・lightbulb.slash・desktopcomputer.slash・wifi.slash・door.left.hand.open など）
   - 代わりにどうしたか: `src/blocks/ui/ext/p10/icons.js` が起動時に ICONS と ICON_MAP へ足している（土台のファイルは変えていない）。土台の表に入れてもらえれば icons.js と icons-data.js は消せる。
6. **view.js のトーストは「元に戻す」で、押しても何もしない**（p05 の 3 と同じ）
   - 代わりにどうしたか: 場面チップは T06 が overlays.showToast を直接使い「取り消す」（5 秒）にしている。

## p08（音の認識 sound_id）

1. **inferTemplate に T10 の規則が要る**
   - なぜ: 画面定義に template を書けず、`ui.button`（`prominence: half_screen`）の画面が T01 になる。曲の結果の全画面（T11 変種）も同じ。
   - 代わりにどうしたか: p08 の `input.song_recognize` が 'ready' で `def.screens.<id>` に列挙されない `template`・`variant` を付けている（定義の JSON は変わらない）。規則（例: 本文に half_screen の主ボタン → T10、`ui.card kind: header` に `source` → T11 result）が入れば消せる。
2. **`recipe.teach` の画面の文言が姿勢（p04）向け**
   - 代わりにどうしたか: sound_id の時だけ私の型 `p08.teach` に差し替えている（音を教える 6 段）。
3. **`ui.list` に thumb・group_by・左へ払う動作が欲しい** — 今は履歴を私の型 `p08.history` で描いている。
4. **run-test で「出来事の種類ごとの数」を書きたい**
   - なぜ: `a.b` は b が out に無い時だけ出来事の列になる。
   - 代わりにどうしたか: 数えたい出来事は `signal` で出し、`alert.counts.<label>` のような数の出力を別に持っている。
5. **試験で app.open の規則が出来事の記録より先に動く** — 最初の `song.start` が列に入らないので、`song.latency` を出力にして測っている。記録を entry point の前に付けてもらえれば p50 で書ける。
6. **共有の部品名のぶつかり**（input.mic・input.location・proc.geocode・proc.threshold・proc.filter・output.notify・output.pc・ctrl.background・output.live_activity）— p09 と同じく `src/blocks/ext/p08/claim.js` で sound_id の時だけ包む。
7. **舞台の `.panel`・`.screen` の class が小アプリの中の同名の class に効く** — T10 の結果パネルは `t10-r-panel`・`t10-r-screen` に改名して避けた。舞台側の class に接頭辞を付けてもらえると安全。
8. **効果 `notify` の通知の帯が土台に無い** — p08 の `common.js` が view.overlay に帯を出している（時間指定・動作のボタン）。土台に入れば移す。
9. **設定の「使っている権限」が `location_when_in_use` などの英語の名前のまま** — 土台の表に日本語名を足してほしい。


## p06（ひび帳 journal）

1. **土台にアプリのロック（meta.privacy.lock）が無い**
   - なぜ: 日記は開く時に本人確認が要る（personas/06 の S1、DESIGN-SYSTEM P06）。
   - 代わりにどうしたか: p06 の画面部品が最初に描かれる時に `view.host` へロックの覆いを足している（`src/blocks/ui/ext/p06/common.js` の ensureLock）。60 秒での再ロックと、アプリ切り替えの時に画面を隠す（shield）は無い。土台に入れば消せる。
2. **設定の権限名 `location_when_in_use`・`device_auth` が英語のまま**（p08 の 9 と同じ） — templates.js の PERM_LABELS に「位置情報（使用中のみ）」「本人確認」を足してほしい。
3. **ui.text_editor の画面（書く画面）に下の道具の帯と「保存済み」を置く場所が無い**
   - 代わりにどうしたか: 部品が自分の帯を `.screen` の直下へ足し、`has-bottom` を付けている。大見出しは空の題名で出るので、p06.css で `.screen:has(.p06-ed) .large-title` を隠している。T07 に「長文」の変種が入れば消せる。
4. **地図の印に件数を出す道が無い** — T02 の `pins` に `badge`（数）があると、同じ場所の記録の数を印に出せる。今は下シートの行に「N件」と出している。
5. **共有の部品名のぶつかり** — p08・p09 と同じく `src/blocks/ext/p06/claim.js` で「journal の時だけ」に包んでいる（`recipe.voice_note`・`recipe.search`・`input.location`・`proc.geocode`・`input.weather`・`input.photo_pick`・`data.query`・`proc.aggregate`・`proc.ask_ai` と画面部品 6 つ）。登録の時に「どのアプリの実装か」を書ける形が土台にあると安全。
6. **sql.js に FTS5 が無い** — 設計書は FTS5 の trigram。今は起動時に試して、無ければ正規化した一時表への LIKE。FTS5 入りの sql.js を土台で使えれば自動でそちらになる。


## p07（なにこれカメラ visual_lens）

1. **部品の登録をアプリごとに分けたい**（ui.camera_view・ui.list・ui.choice・ui.card・recipe.teach など共有の型名）
   - なぜ: 同じ型名を複数の担当が実装すると上書きになる。
   - 代わりにどうしたか: `src/blocks/ext/p07/claim.js` で「visual_lens の時だけ p07、ほかは前の実装へ」の包み（microtask で包み直し）。コアに小アプリ単位の差し替えが入れば移す。
2. **T03 にモード切り替え（segment）とシャッター段の置き場所が要る**
   - なぜ: T03 は ui.choice を左上（.cam-top）に置き、閉じる・シャッター・履歴の縮小の段を持たない（set_progress の無いカメラ画面は戻る手段も無い）。
   - 代わりにどうしたか: p07 の ui.camera_view が上の段・下の段・シャッターを自分で描き、ui.choice の要素を下の段へ移している。
3. **ui.choice が `items` を読まない**（p03 の 3 と同じ。p07 は自前の ui.choice で `items` を読む）
4. **記号の対応表に `viewfinder.circle`・`doc.on.doc`・`character.bubble` 相当が無い**
   - 代わりにどうしたか: 定義のアイコンは対応のある `viewfinder`。画面の記号（copy・languages ほか）は `src/blocks/ui/ext/p07/icons-data.js` から描き、kit.button の記号も差し替えている。
5. **試験の実行器に声（speech）と指（touch）の録画を流す仕組みが要る**
   - 代わりにどうしたか: recipe.capture_ask・recipe.teach が `api.replay('touch'|'speech')` を自分で読む。


## p02（道帳 maps・型 T02）

1. **部品の実装をアプリごとに登録したい**（p06・p08 の 5・6 と同じ） — `input.location` などは他の担当も使う。代わりに `src/blocks/ext/p02/own.js` で「maps の時だけ自分の実装」に包んでいる。
2. **icon-map に地図の記号が足りない**（`location.north.line`・`tram.fill`・`figure.walk`・`car.fill`・`arrow.turn.up.right` ほか 58 個） — 代わりに `src/app/tpl/T02.icons.js` に Lucide の形を持ち、T02 の中だけ描き直している。土台の表に入れば消せる。
3. **`ui.choice` が `item.options` だけを読み、`items` を読まない** — スキーマの例は `items`。T02 の中では両方を読んでいる。
4. **式の中の `[0]` が効かない**（パスとして読まれて 0 になる） — 試験の式は `mean()` と列の引き算で書いた。
5. **`ui.list` に `group_by` が欲しい** — 保存した場所は 3 つの一覧に分けて書いている。
6. **型の根の class と部品の class がぶつかる** — 型の根に `t02-sheet` を付けたらシートの CSS が根に効いた。T02 は `t02--sheet` に変えた。土台の型の根の class の決まり（`tNN--変種`）があると安全。

## p01（ノラリさんぽ location_game）

1. **T02 に「game の変種」（自分中心・傾き・生き物のピン・下に浮く 3 つ）を描かせる道が無い**
   - なぜ: p02 の T02 は地図を型の中で自分で描くので、ui.map の描き方を差し替えても冒険の画面に出ない。画面定義にも `template` を書く欄が無い。
   - 代わりにどうしたか: `src/blocks/ui/ext/p01/game_map.js` で別の型 `T02G` を `defineTemplate` で足し、`src/blocks/ext/p01/location.js` が起動の時に「map 画面で ui.map が follow: heading」の画面へ `sd.template = 'T02G'` の印を付けている（location_game の時だけ）。T02 が follow: heading（または variant: game）の時に ui.map の描き方へ任せるか、型を選ぶ欄があれば消せる。
2. **共有の部品名のぶつかり** — p06・p08・p09 と同じく、`src/blocks/ext/p01/own.js` の `ownFor` で「location_game の時だけ」に包んでいる（input.location・input.heading・proc.gps_clean・proc.distance_speed・proc.place_search・ctrl.state_machine・ui.map・ui.ar_view・ui.photo_grid・ui.card・ui.list）。登録の時に「どのアプリの実装か」を書ける形が土台にあると安全。
3. **カメラの型（T03）が知らない部品を上の帯（.cam-top）に入れる** — ui.ar_view は全面の部品なので、描いた直後に `.camera-screen` の直下へ移している。T03 が ui.ar_view を ui.camera_view と同じく全面に置けば消せる。
4. **トーストの記号が「完了」の印に固定** — 「あと 23m 近づいてください」に完了の印は合わないので、p01 は `showToast` を直接呼んで位置の記号で出している。効果 toast に `icon` を書ければ消せる。
5. **状態機械の状態に入った時の値を表に書く決まりが無い** — p01 の ctrl.state_machine は、状態に入るたびに `<id>.<状態>` の出来事を、きっかけの出来事の value を中身にして出す（`data.write from: encounter.caught` がそれを書く）。土台の ctrl.state_machine に同じ決まりがあれば、包む必要が無くなる。
