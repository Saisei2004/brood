# 部品目録（spec/tools/catalog.py が blocks.yaml から作る。手で直さない）

書き方: `型: 説明 | 設定 | 出口 | 動作`。設定の `!` は必須。既定値と同じ値は書かない。

## 画面部品（screens の body に並べる）

- `ui.list`: 同じ種類の物の一覧（4 件以上になりうる物） | 設定 source!:str style:(plain|cards|grid|compact) group_by:str row:obj tap:obj swipe:list<(star|trash|restore|delete|archive|edit)> empty:str
  - source は簡易クエリ: `表 where 列 >= ${today} and 列 = 'x' order by 列 desc limit 5`。列名と表名だけ。関数・join・集計は書けない
  - row: {title, subtitle, trailing}。値は ${列} の式（例 title: "${name}"、subtitle: "${amount}円・${hm(paid_at)}"）。trailing が真偽なら右端のスイッチ（切り替えると tap を scope {row, value} で実行）
  - empty: 空の時の文（「〇〇がここに並びます」の形）。必ず書く
  - tap: 行を押した時の動作（scope に row）。swipe: [delete] で払って消す（取り消せる）
  - row.action: 行の右の小さなボタン（毎日くり返す 1 タップ）。{label: 覚えた, set: {learned: true}, done: "learned"}。set はその行の列を書き換える（式の row は今の行。例 count: "${row.count - 1}"）。done が真なら「済み」
- `ui.card`: 種類の違う情報を 1 枚にまとめる（題名と本文） | 設定 text:str tap:obj
  - {type: ui.card, title: "…", text: "${…}"}。同じ種類の物を並べるのに使わない（それは ui.list）
- `ui.button`: ボタン。1 画面に role: primary は 1 つまで（下端に置かれる） | 設定 label!:str icon:str tap!:obj role:(primary|secondary|destructive) prominence:(normal|large|half_screen)
  - label は動詞 1 つで 8 字以内（記録・追加・始める）。icon は記号の名前（下の一覧）
- `ui.button_row`: ボタンの横並び | 設定 items!:list<obj>
  - items: [{label, icon, tap, role}]。2〜3 個の操作を並べる
- `ui.form`: 入力欄の束。保存で bind の表に新しい行を書く（画面が row を持てばその行を直す）。シートの画面（type: sheet）に置く | 設定 fields!:list<obj> bind:str submit:obj
  - fields: [{bind: 列, label: 名前（単位）, kind, options, min, max, step, default, optional}]。label の（）の中は単位として値の横に出る（例 身長（cm））
  - kind: text・multiline・number（数字の鍵盤。小数なら step: 0.1）・stepper（増減ボタン。小さい整数）・slider・toggle・choice・date・time・datetime
  - choice は options: [{value: 列の値, label: 見せる名前}]（列は enum）。日付・時刻の列は ts（kind: datetime か date）か、文字の時刻なら text（kind: time）
  - default: 新しい行の初めの値（式でもよい。今の時刻の ts は既定で入る）。必ず要る文字の欄は 1 つだけにし、ほかは optional: true
  - kind: computed は計算の欄（読むだけ）。default に同じフォームの他の欄を素の列名で使う式（"${round((wake_at - bed_at) / 3600000, 1)}"）。手で入れさせない値はこれ
  - placeholder: 例文（「例: 夜と霧」）。欄名と同じ語は書かない
  - submit: "write:表"（省略してよい）。保存するとシートが閉じ、「保存しました」が出る
- `ui.search`: 検索欄（声で検索も） | 設定 target!:ref voice:bool placeholder:str
  - 打った文字は ${ui.<id>.value}。一覧の source で `表 where name like ${'%' + ui.q.value + '%'}` のように使う（id: q を付ける）
- `ui.choice`: 2〜5 個から 1 つ選ぶ切り替え（表示の切り替え・設定の値） | 設定 items!:list<str> mode:(segmented|chips|menu) multi:bool bind:str
  - items は見せる文字の列。bind: settings.x なら選んだ文字が設定に入る（その設定は enum(文字|文字) で同じ文字にする）。値は ${ui.<id>.value}
- `ui.map`: 地図。track に通った道（${<距離の id>.path} か行の json の列）、source の行の lat・lon にピン | 設定 source:str track:str
  - 散歩・走った道を見せる: {type: ui.map, track: "${dist.path}"}。記録の詳細では track: "${row.path}"（表の列 path: json?）
- `ui.camera_view`: カメラ映像（type: camera の画面に置くと全面） | 設定 source!:ref
  - source: input.camera の部品の id。撮るボタンは同じ画面の ui.button（role: primary、tap: run:<ask_ai の id>）
- `ui.chart`: 推移のグラフ（7 点以上の推移・日ごとの量） | 設定 kind:(line|bar|area|point|stacked_bar) source!:str x!:str y!:list<str>
  - source の行の x 列（日付なら date 列が良い）と y 列（列名の配列）。title を付ける。円グラフは無い
- `ui.photo_grid`: 写真の格子。source の行の写真の列（file）を並べる | 設定 source!:str tap:obj
  - 写真の列（file）の行を並べる。押すと大きく見せる（tap に go:<詳細> を書けば詳細へ）。
  - 写真を残す: 表に photo: file? の列を置き、撮った絵を data.write の values か form の default で入れる（photo: "${cam.still}"）。一覧は {type: ui.photo_grid, source: "walks where photo != null order by created_at desc"}
- `ui.calendar`: 月のカレンダー。記録のある日に点 | 設定 source!:str
  - {type: ui.calendar, source: 表}。点は表の created_at の日
- `ui.text`: 文の表示（Markdown 可・一時的な字幕） | 設定 text!:str
  - 短い文。数字を大きく見せるなら ui.metric
- `ui.share`: 共有（OS の共有シート。送る物の下見・AirDrop やメッセージなどの送り先・コピー）。独自のボタンで「コピー」「送る」を並べない | 設定 text!:str title:str send:obj copy:obj
  - {type: ui.share, text: 送る文の式}。共有のシートの中身はこれ 1 つ
- `ui.banner`: 帯（注意・案内・追加データの依頼） | 設定 text!:str tone:(info|positive|warning|critical) tap:obj
  - 続く状態の帯（例: 今日まだ飲んでいない）。when で出す条件を書く
- `ui.metric`: 大きな数字 1 つ（今日の合計など） | 設定 value:str label:str prominence:(normal|hero)
  - {type: ui.metric, label: 今日の合計（円）, value: "${total.value}"}。label の（）は単位
- `ui.gauge`: 目標に対する進み具合（輪・棒） | 設定 kind:(ring|bar|depth|level) value!:str min:num max:num label:str
  - {type: ui.gauge, label: 今日（分）, value: "${x.value}", max: "${settings.goal}"}。kind: bar で横の棒（既定は輪）
- `ui.timer`: 残り時間（大きな輪と数字）。値は秒の式 | 設定 seconds!:str mode:(countdown|stopwatch)
  - {type: ui.timer, seconds: "${t.left_s}", title: 残り}。時計は input.timer（once_after）と組む
- `ui.image_view`: 絵・写真を 1 枚見せる。src は "asset:名前"（作るときの絵）・"${row.photo}"（保存した写真）・"${gen.image}"（使うときに作った絵） | 設定 src:str height:int fit:(cover|contain) caption:str
  - {type: ui.image_view, src: "asset:hero", height: 180}。height は高さ（px。省くと 4:3）。fit: contain は全体を収める（領収書など）。caption は下の小さな説明

## レシピ（nodes に置くと画面を作る上位部品）

- `recipe.crud_list`: 一覧＋詳細＋編集＋ゴミ箱を 1 つで作る。画面 <id>.list・<id>.detail・<id>.edit（追加・編集のシート）・<id>.trash ができる | 設定 table!:table title:str subtitle:str row_action:obj group_by:str order:str fields:list<obj> empty:str | 出口 selected, saved
  - fields（ui.form と同じ形）で編集の欄と詳細の並び・名前を決める。必ず書く
  - title・subtitle は行の式（"${name}"）。order は `列 desc`。group_by は列か式（見出しで分ける）。empty は空の時の文
  - タブや go: からは <id>.list を指す。追加は一覧の右上の＋が自動で付く（追加のボタンを別に作らない）
  - row_action: 行の右の 1 タップ（ui.list の row.action と同じ形）。水やり {label: 水やりした, set: {last_watered: "${today}"}, done: "last_watered >= today"}、在庫 {label: 1つ使った, set: {count: "${row.count - 1}"}}
- `recipe.history`: 振り返りの画面（週・月・年の切り替え、日ごとの棒グラフ、日付ごとの一覧）。画面 <id> ができる | 設定 table!:table date!:str value!:str chart:(bar|line) period:(week|month) tap:obj
  - {table, date: 日付の列（ts）, value: 合計する数の列。件数なら count}。タブから screen: <id> で開く

## 処理（nodes）

- `proc.distance_speed`: 距離・時間・速さ（from: <位置の id>.fix） | 設定 count_when:expr | 出口 distance_m（主）・distance_km（小数2桁）・moving_s（動いた秒）・avg_kmh（平均の速さ km/h）・path（通った点の列。地図の track と json の列に使う） | 動作 reset（0 に戻す）
- `proc.aggregate`: 集計。表の変更で自動で計算し直す | 設定 source:str op:(count|sum|avg|min|max|consecutive_days|top|split_by_distance|group) field:str group:str period:(day|week|month|year|set|session) limit:int | 出口 value（数）・rows（group/top の [{key, value, count}]）・count（行の数）・latest（最新の行）
  - source: 簡易クエリ（"cups where created_at >= ${today}"）。op: count・sum・avg・min・max・consecutive_days（今日まで続いた日数）・group・top。field: 数の列
  - period: day・week・month・year で「今日・今週・今月・今年」の行だけ（日付の列は ts の最初の列か created_at）
  - 画面では ${<id>.value}。id に today・now・settings などの予約語を使わない
- `proc.settle`: 精算（割り勘）。立替の表から一人あたり・差し引き・「誰が誰にいくら払えば終わるか」を出す | 設定 source:str payer:str amount:str members:str members_count:str round:int | 出口 per_person・total・count（人数）・balances（[{name, paid, share, diff}]）・transfers（[{from, to, amount, text}]）・remainder（端数の説明 or null）
  - source: 立替の表。payer: 払った人の列。amount: 金額の列。members: 参加者（"${settings.members}" の「あなた・Aさん・Bさん」）
  - 精算の画面: ui.metric に ${settle.per_person}、ui.list の source: settle.transfers（title: ${row.text}）、ui.text に ${settle.remainder}
- `proc.ask_ai`: AI に聞く（文字・画像を入れて、決めた形の答えを受け取る）。名刺・ラベルの読み取り、文の要約・分類 | 設定 engine:(on_device|cloud|on_device_then_cloud) prompt!:str input:obj output!:obj consent:(per_request|once|none) timeout:dur | 出口 result（output の形の答え）・state（idle|thinking|done|error）、出来事 result | 動作 run・retry・cancel
  - prompt（何をしてほしいか）と output（答えの形。例 {name: str, company: str, phone: str}）は必須。input: {image: "${cam.still}"}
  - 答えを表に書くなら data.write（from: <id>.result）。待つ間は ui.text で「読み取っています」（when: "<id>.state == 'thinking'"）
  - 写真を雲に送るなら meta.permissions は camera だけでよい。consent は既定のまま
- `proc.image_generate`: 使うときに絵を作る（端末の画像生成。無理なら PC 経由で Gemini）。動作 run で prompt の絵を作る | 設定 prompt:str style:(illustration|photo|icon|sketch|animation) aspect:(1:1|4:3|3:4|16:9) | 出口 image（主。作った絵）・state（idle|thinking|done|failed）
  - prompt は式でよい（"${ui.q.value} の絵本風の挿絵"）。style: illustration・photo・icon・sketch。作った絵は ui.image_view の src: "${<id>.image}" で見せ、残すなら file の列に書く
  - 決まった絵（見出しの挿絵・空の時の絵）は proc.image_generate ではなく定義の assets で作る（作るときに 1 回だけ作られ、使うたびに作らない）

## 入力（nodes）

- `input.camera`: カメラ（type: camera の画面で映る） | 設定 facing:(back|front) | 出口 frame・still（撮った絵）
- `input.location`: 位置（GPS）。動作 start で測り始め、stop で止める（測っている間だけ fix を出す） | 設定 mode:(continuous|once|significant) activity:(other|fitness|navigation|automotive) | 出口 fix（主。{lat, lon, speed}）・lat・lon・speed（m/s）・tracking（真偽）
  - 距離・時間・速さは proc.distance_speed（from: <id>.fix）で出す。activity: fitness（走る・自転車）／automotive（車）。歩きは書かない
  - 「出発」で start:<id> と call:<距離の id>.reset、「到着」で stop:<id> と write の 1 行（distance_km・moving_s・avg_kmh・path）。permissions に location
- `input.speech`: 声を文字に（話すと <id>.heard、文字は ${<id>.text}） | 設定 mode:(dictation|commands) source:(mic|file) words:obj min_confidence:num locale:str on_device_only:bool vocabulary:str timestamps:bool max:dur mute_while_speaking:bool | 出口 text, partial, final, segments, command
- `input.photo_pick`: 写真を選ぶ（アルバムから。権限は要らない）。動作 run で選ぶ画面を開く | 設定 multiple:bool max:int | 出口 image（主。選んだ写真）・images（multiple の時の並び）・taken_at（撮った時刻）
  - 選んだら保存: 規則 {when: pick.image, do: "sheet:<入力の画面>"}、フォームの欄の default に "${pick.image}"（列は file）。または data.write の values: {photo: "${pick.image}"}
- `input.timer`: 時計。once_after で計る（勉強・休憩・蒸らし）、every で間隔ごと、at（"07:30"）で毎日その時刻 | 設定 every:dur at:str days:list<(mon|tue|wed|thu|fri|sat|sun)> once_after:dur | 出口 tick・done（出来事）、state（idle|running|paused|done）・left_s・elapsed_s・total_s・running | 動作 start・stop・toggle・reset
  - once_after: "25min" か秒の式（"${settings.minutes * 60}"）。done で data.write すると elapsed_s の列に記録できる
- `input.weather`: 今日の天気（開いた時と日付が変わった時に読む） | 出口 weather（主）・condition（clear|cloudy|rain|snow）・label（晴れ・くもり・雨・雪）・temp_c（気温）・rain_pct（今日の降水確率 %）
  - 雨の日だけ知らせる: 規則 {when: {at: "07:00"}, if: "settings.rain_remind && weather.rain_pct >= 50", do: {notify: "…"}}（部品 id を weather にした時）

## 出力（nodes）

- `output.speak`: 読み上げ（他の音を下げる・通話中は保留・録音済みの数字を先に使う） | 設定 voice:str rate:num duck:(never|speaking|always) numbers:str enabled:expr | 出口 done
- `output.sound`: 効果音（共有ライブラリの音だけ） | 設定 respect_silent:bool
- `output.haptic`: 振動（型は名前で選ぶ） | 設定 pattern:(light|medium|heavy|success|warning|error|selection|tick) enabled:expr
- `output.notify`: 通知を出す（from の出来事、または動作 run）。文は text | 設定 text:str
- `output.export`: 書き出し（CSV・JSON）。動作 run で、source の行を書き出して共有・保存・PC に送る | 設定 source:str formats!:list<(markdown|json|json_zip|pdf|csv|gpx|heic|jpeg|png)> then:(share|save|pc|none) | 出口 file
  - {type: output.export, source: "expenses where paid_on >= ${year_start} order by paid_on", formats: [csv], then: pc}。then: share（共有シート）| save | pc（PC に送る）。ボタンの tap を run:<id> にする

## データ（nodes）

- `data.write`: 出来事の中身を表に書く（from の出来事。中身の鍵のうち表にある列だけ入る）。values（式も可）を重ねられる | 設定 table!:table op:(insert|update|upsert|delete|soft_delete) values:obj | 出口 done（書いた行） | 動作 run（出来事なしに values だけの 1 行を書く）
  - 1 タップで記録するボタン: 部品 `took_am: {type: data.write, table: doses, values: {timing: morning, taken_at: "${now}"}}`、ボタン `tap: "run:took_am"`。タップの動作に {write: …, values: …} の形は無い

## 部品ごとの決まり（共通）

- 部品は上の物だけを使う。載っていない部品・鍵を作らない（スキーマで落ちる）
- 部品の出口は ${<部品id>.<出口>} で読む。部品 id は小文字の英字と _（today・now・settings・ui・app・perm・row・ev は予約語なので使わない）
- 画面の切り替えは動作で書く: go:<画面>・sheet:<画面>（下から出る。入力に使う）・close・back。部品の動作は start:<id>・stop:<id>・run:<id>・call:<id>.<動作>
- そのほかの動作: write:<表>（scope の values を書く）・delete:<表>・toast:<文>・notify:<文>・haptic:success・speak:<文>・set:settings.x = 式・toggle:settings.x・emit:<名>
- 記録した数・日付の列の時刻は ts（ms）。今日の 0 時は ${today}、今月の初めは ${month_start}、今年の初めは ${year_start}、今週（月曜）の初めは ${week_start}、今は ${now}。式の関数: round(x, 桁)・floor・ceil・min・max・abs・len・str・num・hm(ts)→「7:05」・date(ts)→「2026-12-13」・mmss(秒)・contains・coalesce・is_month_end(ts)（月の最後の日なら真）・days_in_month(ts)・days_until(ts, now)（今日から何日後か。期限の何日前）・weekday(ts)（0=日）
- 絵（assets）: 定義の一番上に assets: {hero: {prompt: "英語か日本語で、描く物と雰囲気", style: illustration, aspect: "16:9", alt: 短い説明}} を書くと、作るときに PC が絵を作る（8 枚まで）。画面では src・thumb に "asset:hero"。見出しの挿絵・空の時の絵・選択肢の絵（植物の種類など）に使う。人の顔・実在の店やブランド・文字は描かせない
- 保存した写真（file の列）は ui.image_view の src、ui.list の row.thumb、ui.photo_grid にそのまま渡せる（"${row.photo}"）
- settings（設定の画面は自動で作られる）: 名前: {type: int|num|bool|str|time|enum(a|b), default, label, min, max}。画面では ${settings.名前}
