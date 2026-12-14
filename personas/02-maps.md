# ペルソナアプリ 02「地図」— 仮称「道帳（みちちょう）」

参考にした有名アプリ: 大手の地図アプリ（Google マップ系）。名前・ロゴ・配色・画面の作りは真似しない。再現するのは「場所を探す・道を調べる・その道を案内してもらう・行った場所を覚えておく」という中心の機能だけ。

- 書いた日: 2026-12-13
- 前提: `D:\claude-chat\app-factory\CONCEPT.md`（土台アプリ・部品の層・録画モード・修正モード・ポリシー）
- 対象端末: まず iPhone（iOS 26 世代を想定、最低 iOS 18）。Android は 8 章で差分を書く。
- 方針の要点:
  - 地図の描画・場所検索・経路の計算は、iPhone では **MapKit（Apple の地図サービス）** に任せる。自前で地図データを持たない。
  - ただし MapKit は、他社アプリが地図を事前ダウンロードする手段を出していない。オフラインは「必要な情報を自分で表に残す」＋「逃げ道で OSM のベクトル地図を描く」の二段で劣化させる（1.6、6.3）。
  - 公共交通は MapKit で経路の線が取れないことが多い（所要時間 ETA のみ、または `directionsNotFound` になるという報告が開発者フォーラムに複数ある）。所要時間の表示＋標準マップへの引き渡し＋（後回しで）PC 側の時刻表 GTFS 経路計算、の三段で扱う。
  - 位置履歴は端末と自分の PC だけに置く。クラウド AI には、本人が明示して聞いたときだけ、必要な範囲を要約して渡す。

---

## 1. 機能の洗い出し

記号: **◎必須**（無いと「地図アプリ」と呼べない）/ **○あると良い** / **△後回し**。「劣化」欄は参考アプリと比べて落ちる点。

### 1.1 地図を見る

| # | 機能 | 区分 | 中身 | 劣化する点 |
|---|---|---|---|---|
| M1 | 地図の表示（拡大縮小・回転・傾け） | ◎ | 地図部品。指で動かす、2本指で回す・傾ける | 地図の絵柄・情報量は MapKit 準拠。自前の店舗情報（混雑度・口コミ）は出ない |
| M2 | 現在地の点と向き | ◎ | 青い点＋向きの扇、精度の円 | 屋内階数は出ない（一部施設を除く） |
| M3 | 現在地へ戻るボタン／追従モード切替 | ◎ | 押すたびに「追従なし→追従→向きも追従」 | — |
| M4 | 地図の種類（標準・航空写真・混合） | ○ | MapKit の `MapStyle` 切替（standard / imagery / hybrid） | 地形・自転車道などのレイヤーは限定的 |
| M5 | 交通状況の重ね描き | ○ | `MapStyle.standard(showsTraffic: true)` | 日本では精度・範囲が参考アプリより狭い可能性 |
| M6 | 縮尺・方位磁針の表示 | ○ | `MapScaleView` / `MapCompass` | — |
| M7 | 地図上の場所（施設）をタップして詳細 | ◎ | `MapFeature` 選択 → 場所カード | 写真・口コミ・営業時間の詳しさは MapKit の持つ範囲だけ |
| M8 | 街並みのぞき（路上の写真） | △ | `LookAroundPreview`（対応都市のみ） | 対応地域が限られる |
| M9 | 屋内地図（駅・空港） | △ | MapKit の対応施設のみ | ほぼ無い前提 |
| M10 | 距離を測る（2点・折れ線） | ○ | 地図を長押し→点を足す→合計距離 | — |
| M11 | 長押しでピン（任意地点） | ◎ | 住所逆引き（逆ジオコーディング）付き | — |
| M12 | 暗い時間帯の配色 | ○ | システムの外観に追従 | — |

### 1.2 場所を探す

| # | 機能 | 区分 | 中身 | 劣化する点 |
|---|---|---|---|---|
| S1 | 文字で検索（店名・住所・駅名） | ◎ | 検索欄 → 候補 → 結果一覧＋地図上のピン | 網羅性は Apple の地図データ次第。個人商店・新店が出ないことがある |
| S2 | 入力途中の候補（オートコンプリート） | ◎ | `MKLocalSearchCompleter` | 候補の質は参考アプリより落ちる場合あり |
| S3 | 検索履歴 | ◎ | 端末内の表に残す、消せる | — |
| S4 | 声で検索 | ○ | 音声認識部品（端末内） | — |
| S5 | カテゴリで周辺検索（カフェ・コンビニ・駐車場・トイレ・ATM・EV 充電） | ◎ | `MKLocalPointsOfInterestRequest`＋カテゴリ絞り込み | 「今開いている」「評価 4 以上」の絞り込みは無い。評価値は基本的に無い |
| S6 | 「この辺で探す」（地図を動かした範囲で再検索） | ◎ | 地図の表示範囲を検索範囲に | — |
| S7 | 自然文の検索（「静かで電源のあるカフェ」） | ○ | 候補を MapKit で取り、Claude/Gemini に並べ替え・理由付けだけ頼む | 店の中身はクラウド AI の推測。外れる。必ず「推測」と表示 |
| S8 | 看板・駅名標をカメラで読んで検索 | ○ | 文字認識部品 → 検索欄に流し込む | 手書き・縦書き・遠い看板は失敗しやすい |
| S9 | QR／共有リンクを読んで場所を開く | ○ | バーコード部品、URL の解釈 | 他社地図の短縮 URL は展開できない場合あり |
| S10 | 住所・座標の直接入力 | ○ | 「35.68, 139.76」形式、住所は前方ジオコーディング | プラスコード等の独自形式は△ |
| S11 | 場所の詳細（住所・電話・サイト・カテゴリ・営業時間） | ◎ | `MKMapItem` の項目を表示 | 口コミ・写真・混雑予測・メニューは無い。営業時間は取れない場合がある |
| S12 | 電話をかける・サイトを開く | ◎ | `tel:` / Safari ビュー | — |
| S13 | 口コミ・写真の投稿 | △ | 対象外（自分用メモと写真は保存できる＝L5） | 公開投稿はしない |

### 1.3 経路とナビ

| # | 機能 | 区分 | 中身 | 劣化する点 |
|---|---|---|---|---|
| R1 | 徒歩の経路（複数候補） | ◎ | `MKDirections`（`.walking`, `requestsAlternateRoutes`） | 階段・坂の回避条件は指定できない |
| R2 | 車の経路（複数候補・有料道路回避・高速回避） | ◎ | `.automobile`、`tollPreference` / `highwayPreference` | 渋滞予測の細かさは劣る。CarPlay は無し |
| R3 | 公共交通の経路 | ◎（劣化前提） | 所要時間は `calculateETA`（`.transit`）。経路線が取れない時は標準マップに引き渡す | **乗換案内（何番線・何時発）は自前では基本的に出せない**。後回しで PC の GTFS 計算（R14） |
| R4 | 自転車の経路 | ○ | `.cycling`（2025 年の MapKit 更新で追加。取れない・車の経路が返るという報告があるので、取れなければ「徒歩経路で代用」と明示） | 対応地域が狭い |
| R5 | 出発・到着時刻を指定 | ○ | `departureDate` / `arrivalDate` | 交通機関以外では効果が小さい |
| R6 | 経由地 | ○ | 区間ごとに経路を計算してつなぐ（MapKit は経由地を直接受けないため） | 経由地の順番の最適化は△ |
| R7 | 案内（ターンバイターン） | ◎ | 次の曲がり角の文・距離、読み上げ、振動 | 車線案内・交差点拡大図は無い |
| R8 | 経路から外れたら再計算 | ◎ | 経路追従部品が「外れ」を判定し、再計算 | — |
| R9 | 到着の判定と通知 | ◎ | 目的地から一定距離＋速度低下 | — |
| R10 | 到着予想時刻の更新 | ◎ | 残り距離÷実速度と MapKit の予想の合成 | — |
| R11 | ロック画面・Dynamic Island での案内 | ○ | Live Activity（ActivityKit） | 地図そのものはロック画面に出ない（文字と矢印のみ） |
| R12 | 顔を上げて方向確認（AR 矢印） | ○ | 交差点でカメラを前に向けると、進む方向に矢印を重ねる | GPS＋方位の精度に依存。ビル街で 10〜30° ずれる。対応都市ではジオトラッキングで改善 |
| R13 | 標準の地図アプリに引き渡す | ◎（逃げ道） | `MKMapItem.openMaps`（交通機関モード） | 引き渡した後の案内の記録は取れない |
| R14 | 自前の乗換経路（GTFS） | △ | PC で時刻表データから計算し、結果を表で受け取る | データの範囲・鮮度に依存。リアルタイム遅延は無し |
| R15 | 駐車位置を覚える | ○ | 移動の種類が「車→歩き」になった地点を自動記録＋柱番号を撮る | — |
| R16 | 速度超過・取締り情報 | △ | 対象外 | — |
| R17 | 車線・制限速度表示 | △ | MapKit から取れない | — |
| R18 | 経路の比較表示（時間・距離） | ○ | 候補カードを並べる | 料金（運賃・高速料金）・高低差は出ない |

### 1.4 保存とリスト

| # | 機能 | 区分 | 中身 | 劣化する点 |
|---|---|---|---|---|
| L1 | 場所を保存（☆） | ◎ | 1 タップで「保存済み」 | — |
| L2 | リスト（行きたい・お気に入り・旅行 2027 春など） | ◎ | リストを作る・名前・色・アイコン（SF Symbols） | — |
| L3 | 自宅・職場 | ◎ | 特別な保存先。「家に帰る」の近道 | — |
| L4 | ラベル（自分だけの呼び名） | ○ | 「実家」「いつもの床屋」 | — |
| L5 | メモ・写真を付ける | ○ | テキスト、写真ライブラリ／撮影 | — |
| L6 | 訪れた回数・最後に行った日 | ○ | 位置履歴の訪問（V2）と自動で結びつける | 履歴オフなら手動の「行った」印だけ |
| L7 | リストを共有 | ○ | 土台独自のリンク＋ GeoJSON／GPX ファイル | 受け手が同じ土台を持っていないと「ファイルで渡す」劣化 |
| L8 | リストを地図に重ねて表示 | ◎ | リストごとに色を変えたピン | — |
| L9 | 取り込み（他の地図アプリの保存場所） | △ | 書き出しファイル（GeoJSON／KML／CSV）をスクリプト部品で変換 | 形式が変わると壊れる |
| L10 | 並べ替え・絞り込み（近い順・追加順・未訪問のみ） | ○ | リスト部品の並べ替え設定 | — |

### 1.5 共有

| # | 機能 | 区分 | 中身 | 劣化する点 |
|---|---|---|---|---|
| X1 | 場所を共有（名前・住所・座標・地図リンク） | ◎ | 共有シート（`ShareLink`）。Apple の地図 URL と座標文字列を同梱 | 参考アプリの短縮 URL ではない |
| X2 | 経路を共有 | ○ | 出発・到着・手段を地図 URL に詰める | 受け手の地図で同じ経路になるとは限らない |
| X3 | 到着予定を共有（「あと 12 分」） | ○ | 共有シートで文を作るだけ（自動送信はしない） | リアルタイムで更新される共有ページは無い |
| X4 | 現在地のリアルタイム共有 | △ | 外部に公開するサーバーが要るため保留（9 章） | — |
| X5 | 共有されたリンク・ファイルを開く | ○ | ユニバーサルリンク／ファイル取り込み | — |

### 1.6 オフライン・電波が弱い時

| # | 機能 | 区分 | 中身 | 劣化する点 |
|---|---|---|---|---|
| O1 | 圏外でも現在地の点は出る | ◎ | GPS は電波不要。地図の絵は MapKit の端末内キャッシュがある範囲だけ | **キャッシュが無い所は灰色**。他社アプリから MapKit の地図を事前ダウンロードする API は無い |
| O2 | 保存した場所・リストは圏外でも見られる | ◎ | 全部端末内 SQLite | — |
| O3 | 出発前に経路を「持ち出す」 | ◎ | 経路の線・曲がり角の文を表に保存。圏外でも案内が続く | 圏外で外れたら再計算できない（「元の道に戻って」と案内するだけ） |
| O4 | オフライン地域の準備（自前ベクトル地図） | ○ | PC で OSM から範囲を切り出し PMTiles にして送る → 自由画面部品（WebView＋MapLibre GL JS）で描く | 見た目は簡素。容量（20 km 四方で数十 MB） |
| O5 | 圏外中の検索 | ○ | 端末内の保存場所＋ O4 に同梱した POI 表で全文検索 | 網羅性は大きく落ちる |
| O6 | 電波が戻ったら自動で再取得 | ◎ | `NWPathMonitor` で回復を検知して経路・候補を取り直す | — |
| O7 | 電池節約モード | ○ | 案内中の地図を止めて矢印と文字だけ・GPS 精度を下げる | 外れ判定が遅れる |

### 1.7 位置履歴（タイムライン）

| # | 機能 | 区分 | 中身 | 劣化する点 |
|---|---|---|---|---|
| V1 | 位置の記録（オン/オフ、一時停止） | ○（本人が選ぶ） | 既定はオフ。オンにすると背景で低頻度記録 | 参考アプリより粗い（電池優先）。屋内の移動はほぼ取れない |
| V2 | 訪問（滞在）の検出 | ○ | OS の訪問監視＋自前の滞在判定 | 短い立ち寄り（5 分未満）は抜ける |
| V3 | 移動の区間と手段（歩き・車・電車） | ○ | 移動の種類（Core Motion）＋速度 | 電車とバス・車の区別が曖昧。地下鉄は区間が飛ぶ |
| V4 | 一日の振り返り（地図＋時系列） | ○ | カレンダー表示部品で日を選び、線と訪問を描く | — |
| V5 | 訂正（「ここはジムじゃなくてカフェ」） | ○ | 訪問の場所を候補から選び直す | — |
| V6 | 統計（月の歩いた距離、行った店の数、よく行く場所） | ○ | 集計部品＋グラフ部品 | — |
| V7 | 消去（一日・期間・全部・「記録しない場所」） | ◎（V1 を出すなら必須） | 記録しない円（自宅の周りなど） | — |
| V8 | PC へ控え・書き出し | ○ | PC に送る。GPX/GeoJSON 書き出し | — |
| V9 | 「この前行ったあの店どこ？」を聞く | △ | 端末内 LLM で日付・場所の条件に分解して SQLite を引く。決まらない時だけクラウド AI（名前と日付だけ送る） | 外れることがある |

### 1.8 その他

| # | 機能 | 区分 | 中身 | 劣化する点 |
|---|---|---|---|---|
| Z1 | ウィジェット（家まであと何分） | △ | 土台アプリのウィジェット経由 | 土台側の仕組み次第 |
| Z2 | Siri／ショートカットから「家に帰る」 | △ | 土台の App Intents 経由 | 同上 |
| Z3 | 場所に着いたら知らせる（場所リマインダー） | ○ | 「場所に入った」部品（`CLMonitor`） | 同時監視数に上限（土台全体で共有。9 章） |
| Z4 | 高度・気圧の表示（山歩き） | △ | 気圧部品 | — |
| Z5 | 天気の重ね描き | △ | 天気の部品が無い。追加提案のみ（9 章） | — |
| Z6 | 運賃・高速料金 | △ | 取れない | — |
| Z7 | 混雑・人の多さ | △ | 取れない | — |
| Z8 | 事業者向けの店舗登録 | 対象外 | — | — |

### 1.9 劣化のまとめ（参考アプリとの差）

1. **公共交通の乗換案内（何時何分発・何番線）が自前では出ない。** 所要時間と、標準マップへの引き渡しで補う。PC の GTFS 計算は後回し。
2. **地図の事前ダウンロードができない。** 経路の持ち出し＋自前 OSM ベクトル地図（簡素）で補う。
3. **口コミ・写真・混雑・評価が無い。** 自分のメモ・写真・訪問回数で「自分専用の口コミ」に置き換える。
4. **車線案内・CarPlay・速度制限が無い。**
5. **位置履歴は粗い。** 電池を優先し、訪問と区間が分かれば十分とする。
6. **リアルタイム位置共有は無い。** 到着予定の文を送るだけ。
7. **Android では地図・検索・経路の提供元が変わる**（8.3）。

---

## 2. ユーザーストーリー（時系列）と 3. 各ステップの視点

登場人物: 本人（20 代、大学とロボット会社を行き来する。iPhone、徒歩と電車が中心、たまに社用車）。

各ステップは次の 7 つの視点で書く。

- **人間**: 本人が何をして、何を見て、何を思うか
- **画面**: フロントエンド（画面と画面部品）
- **センサー**: 入力センサー
- **出力**: 画面以外も含む出力（音・振動・通知・ロック画面・PC へ送る）
- **処理**: バックエンド（土台内の処理部品・状態・スケジュール／PC／クラウドの AI）
- **DB**: どの表のどの行が読まれ・書かれるか（表は 5 章）
- **技術**: 具体的な API・フレームワーク

部品名は 4 章の YAML の `id` と合わせてある。

---

### 場面 A: 初めて頼んで作る（2026-12-14 日曜 夜、自宅）

#### A1. 土台アプリを開いてランチャーを出す

| 視点 | 内容 |
|---|---|
| 人間 | ホーム画面の土台アプリのアイコンを押す。ランチャー（もう一つのホーム画面）に、既に作った小アプリのアイコンが並んでいる。右下の「＋ 作って」を押す |
| 画面 | ランチャー画面（格子状のアイコン）、下に「作って」ボタン（マイクと文字入力の両方） |
| センサー | タッチ |
| 出力 | 軽い振動（ボタン押下の触覚） |
| 処理 | 土台のランチャー状態 `launcher.idle → launcher.request`。PC 常駐が届くか確認（Tailscale の到達確認、500 ms で打ち切り） |
| DB | 土台の `app_registry`（小アプリ一覧）を読む。地図アプリの表はまだ無い |
| 技術 | SwiftUI `LazyVGrid`、`UIImpactFeedbackGenerator(.light)`、`NWPathMonitor`、Tailscale は OS の VPN として既に接続済み |

#### A2. 声で頼む

| 視点 | 内容 |
|---|---|
| 人間 | 「地図アプリ作って。場所を検索して、歩き・車・電車の行き方を出して、歩きは案内もして。保存した場所をリストにまとめたい。行った場所の履歴も残したいけど、最初はオフで」と話す |
| 画面 | 依頼画面: 発話の文字起こしがリアルタイムで流れる。止めると「この内容で作る」「言い直す」 |
| センサー | マイク |
| 出力 | 文字起こしの表示 |
| 処理 | 端末内音声認識で文字化（端末内のみ、ネットに出さない）。依頼文を PC の MCP サーバーへ送る。PC が無いときはクラウドの Claude に直接（土台設定で許可済みの場合のみ） |
| DB | 土台の `requests` 表に 1 行（依頼文・時刻・状態 `sent`） |
| 技術 | `SpeechAnalyzer`／`SpeechTranscriber`（iOS 26。iOS 18 では `SFSpeechRecognizer` の `requiresOnDeviceRecognition = true`）、`AVAudioSession(.record)` |

#### A3. PC の Claude が部品を選ぶ

| 視点 | 内容 |
|---|---|
| 人間 | 待つ（20〜60 秒）。画面に「部品を選んでいます」 |
| 画面 | 進捗カード: 「検索」「経路」「案内」「保存リスト」「位置履歴（オフ）」と、選ばれた部品が 1 つずつ点灯 |
| センサー | なし |
| 出力 | 完了時に軽い通知音 |
| 処理 | PC の Claude が MCP 道具「アプリ定義を作る」「部品を足す」「つなぐ」「値を変える」を順に呼ぶ。ポリシー「頼まれた機能だけ」に従い、周辺検索・共有・オフラインは **頼まれていないので入れない**。ただし「歩き・車・電車」から交通機関が MapKit で劣化することを検出し、「電車は所要時間と標準マップへの引き渡しになります」と注記を付ける。スキーマ検査に通す。定義の大きさを測る（予算: 数 KB。この時点で約 6 KB） |
| DB | PC 側: `app_definitions`（版 1）。端末側: まだ無し |
| 技術 | MCP（PC 常駐、stdio/HTTP）、JSON Schema による検査、Claude（クラウド） |

#### A4. 確認の要約を読む

| 視点 | 内容 |
|---|---|
| 人間 | 要約を読む。「権限: 位置（使用中のみ）・マイク（声で検索するなら）」「電車は劣化」「位置履歴は作るがオフ。オンにする時に『常に許可』を聞きます」。納得して「これで」 |
| 画面 | 要約カード（機能・権限・劣化・電池の目安）、「これで」「直す」ボタン |
| センサー | タッチ |
| 出力 | — |
| 処理 | 要約は定義から機械的に作る（AI の文ではなく、部品ごとの説明文を並べる）。権限は部品の宣言から集計 |
| DB | 土台 `requests.state = 'confirmed'` |
| 技術 | SwiftUI `Form`、権限の一覧は定義の `permissions:` から |

#### A5. 配置される

| 視点 | 内容 |
|---|---|
| 人間 | ランチャーに新しいアイコン（地図らしい折り目のある紙の SF Symbol `map`、色は青緑）が増える |
| 画面 | ランチャーにアイコンが追加されるアニメーション |
| センサー | — |
| 出力 | 成功の触覚 |
| 処理 | MCP 道具「スマホに配置」。定義を端末に送り、土台が再度スキーマ検査。`tables:` から SQLite の表を作成（マイグレーション版 1） |
| DB | 土台 `app_registry` に 1 行（`app_id='michi'`、版 1、アイコン）。地図アプリ用 DB ファイル `apps/michi/michi.sqlite` を新規作成し、5 章の表を作る（`places`, `lists`, `list_items`, `search_history`, `routes`, `route_steps`, `trips`, `trip_events`, `settings`。位置履歴の表 `loc_points`, `visits`, `segments`, `privacy_zones` も作るが空） |
| 技術 | `UINotificationFeedbackGenerator(.success)`、SQLite（GRDB 等の土台共通層）、ファイル保護 `NSFileProtectionCompleteUntilFirstUserAuthentication` |

---

### 場面 B: 初回起動（同じ夜）

#### B1. アイコンをタップして起動

| 視点 | 内容 |
|---|---|
| 人間 | 新しいアイコンを押す |
| 画面 | 0.5 秒以内に地図画面。初期の表示範囲は日本全体（位置が無いので）。上に検索欄、下に引き出しシート（3 段: 低・中・高） |
| センサー | タッチ |
| 出力 | — |
| 処理 | 土台が定義を解釈して画面を組む。起動計測: 定義の読み込み 20 ms、画面組立 120 ms、地図の初回描画は非同期 |
| DB | `settings` を読む（無いので既定値を書く: `follow_mode='none'`, `map_style='standard'`, `history_enabled=0`） |
| 技術 | SwiftUI `Map(position:)`（MapKit for SwiftUI）、`.sheet` ＋ `presentationDetents([.height(120), .medium, .large])` |

#### B2. 位置の許可を求められる

| 視点 | 内容 |
|---|---|
| 人間 | 最初に「現在地を使います。経路の出発地と、地図の中心に使います」という土台の説明カードを見て「続ける」。次に OS の許可ダイアログで「アプリの使用中は許可」を押す。「正確な位置情報」はオンのまま |
| 画面 | 土台の事前説明カード → OS のダイアログ |
| センサー | — |
| 出力 | — |
| 処理 | 権限は「必要になった時に」求めるのが原則。ただし地図アプリは起動直後から現在地が要るため、初回起動時に求める（定義の `request_at: first_launch`）。**「常に許可」はこの時点では求めない**（位置履歴がオフのため） |
| DB | 土台の `permissions_log` に 1 行（`location.whenInUse`, `granted`, `precise=1`） |
| 技術 | `CLServiceSession(authorization: .whenInUse)`（iOS 18）または `CLLocationManager.requestWhenInUseAuthorization()`、Info.plist `NSLocationWhenInUseUsageDescription`（土台アプリ全体で 1 つ。小アプリごとの文言は事前説明カードで補う） |

#### B3. 現在地に地図が飛ぶ

| 視点 | 内容 |
|---|---|
| 人間 | 地図が自宅周辺に寄る。青い点と精度の円が見える |
| 画面 | 地図部品: 現在地の点（`UserAnnotation`）、右上に「現在地」ボタン、方位磁針、縮尺 |
| センサー | GPS（Wi-Fi・基地局の測位も OS が混ぜる）、方位（磁気センサー＋ジャイロ） |
| 出力 | — |
| 処理 | 入力部品 `gps` が最初の位置を出す。精度が 100 m より悪い間は「位置をさがしています」と小さく出す。最初の良い位置（≤ 50 m）で地図を寄せる（1 回だけ）。以後は追従しない（本人が動かした地図を勝手に戻さない） |
| DB | 何も書かない（位置履歴オフ。案内中以外は位置を保存しない） |
| 技術 | `CLLocationUpdate.liveUpdates(.default)`（iOS 17、async sequence）、`MapCameraPosition.userLocation(fallback:)`、`MapUserLocationButton`、`MapCompass`、`MapScaleView` |

#### B4. 地図の使い方カード（1 回だけ）

| 視点 | 内容 |
|---|---|
| 人間 | 「長押しでピン」「下のシートを上げると保存した場所」の 2 枚を見て閉じる |
| 画面 | カード部品 2 枚（閉じたら二度と出ない） |
| センサー | タッチ |
| 出力 | — |
| 処理 | — |
| DB | `settings.onboarding_done = 1` |
| 技術 | SwiftUI `TipKit`（`Tip` と `TipView`）を土台のカード部品に包む |

#### B5. 自宅と職場を登録

| 視点 | 内容 |
|---|---|
| 人間 | シートの「自宅」をタップ → 検索欄に住所の一部を入れて候補から選ぶ。職場も同様に研究室の建物名で |
| 画面 | 検索欄部品＋候補リスト → 場所カード → 「自宅にする」ボタン |
| センサー | タッチ・キーボード |
| 出力 | — |
| 処理 | 検索候補部品 `search_suggest` に文字を流し、候補を選ぶと `place_search` で `MKMapItem` を確定。現在地を検索の中心に使う |
| DB | `places` に 2 行（`kind='home'`/`'work'`、緯度経度、住所、`mk_id`）。`search_history` に 2 行 |
| 技術 | `MKLocalSearchCompleter`（`resultTypes = [.address, .pointOfInterest]`、`region` に現在地周辺）、`MKLocalSearch(request: MKLocalSearch.Request(completion:))`、`MKMapItem.identifier`（iOS 18、場所の安定 ID。後で `MKMapItemRequest` で引き直せる） |

#### B6. 初回起動の終わり

| 視点 | 内容 |
|---|---|
| 人間 | ホームに戻る（上にスワイプ）。何も動いていないことを確認したい |
| 画面 | — |
| センサー | 位置更新は止まる |
| 出力 | 状態バーの位置アイコンが消える |
| 処理 | 小アプリが背景に回ったら、使用中権限の位置更新を止める（案内中でなければ）。地図部品のメモリを解放 |
| DB | `settings.last_camera`（最後の地図の中心と縮尺）を書く |
| 技術 | `scenePhase == .background` で `liveUpdates` の Task をキャンセル |

---

### 場面 C: 普段の利用

#### C1. 看板をカメラで読んで店を探し、保存する（平日 12:10、大学の近く）

| # | 視点 | 内容 |
|---|---|---|
| C1-1 | 人間 | 通りの向かいのパン屋の看板が読めない筆記体。アイコンから起動し、検索欄の右のカメラ印を押す。**カメラを看板に向ける**（5 m 先、横書きの看板） |
| | 画面 | カメラ映像部品（全画面）。認識した文字の枠を重ね描き。下に「この文字で検索」候補が 3 つ |
| | センサー | 後カメラ、GPS（検索の中心用） |
| | 出力 | 文字が取れたら軽い触覚 |
| | 処理 | 入力部品 `cam_text`（後カメラ＋文字認識、日本語・英語）。0.3 秒ごとに認識、同じ文字列が 3 回続いたら候補に上げる。カメラ権限はここで初めて求める（定義に `camera` が無い場合はこのボタン自体が無い。今回は修正モードで後から足した想定 → 場面 F） |
| | DB | なし（カメラ映像は保存しない） |
| | 技術 | `AVCaptureSession`＋`VNRecognizeTextRequest`（`recognitionLanguages = ["ja-JP","en-US"]`、`.accurate`）または iOS 26 の `RecognizeDocumentsRequest`。`DataScannerViewController`（VisionKit）でも可 |
| C1-2 | 人間 | 候補「Boulangerie ○○」を押す |
| | 画面 | 地図に戻り、検索結果の一覧（1 件目が 40 m 先）と地図上のピン |
| | センサー | GPS |
| | 出力 | — |
| | 処理 | `place_search`（検索語＋現在地中心 2 km の範囲）。結果を現在地からの直線距離で再計算し並べる |
| | DB | `search_history` に 1 行（`query`, `source='camera'`, 中心座標を 100 m に丸めて保存） |
| | 技術 | `MKLocalSearch.Request(naturalLanguageQuery:)`、`region`、`resultTypes = .pointOfInterest` |
| C1-3 | 人間 | 1 件目を押す。営業時間と電話番号を見る。「☆保存」→ リスト選択で「行きたい」を作って入れる。メモに「クロワッサン」 |
| | 画面 | 場所カード（名前・カテゴリ・距離・住所・電話・サイト・ボタン「経路」「保存」「共有」）。保存を押すとリスト選択の小さなシート |
| | センサー | タッチ・キーボード |
| | 出力 | 保存の触覚 |
| | 処理 | 状態 `place_detail`。保存は `save_place` 出力部品 |
| | DB | `lists` に 1 行（`name='行きたい'`, `color`, `icon='heart'`）。`places` に 1 行（`kind='poi'`, `mk_id`, 名前, カテゴリ, 座標, 住所, 電話, URL, `fetched_at`）。`list_items` に 1 行（`list_id`, `place_id`, `note='クロワッサン'`） |
| | 技術 | `MKMapItem` の `name`, `pointOfInterestCategory`, `phoneNumber`, `url`, `address`（iOS 26 `MKAddress`。以前は `placemark`）。営業時間は MapKit の公開 API では取れない場合がある → 取れない時は欄を出さない |

#### C1 の補足: 地図の上の施設を直接タップ

| 視点 | 内容 |
|---|---|
| 人間 | 地図に描かれている駅のマークを直接タップ |
| 画面 | 同じ場所カードが開く |
| 処理 | 地図部品の「選択」出力を場所カードにつなぐ |
| 技術 | `Map(selection:)` に `MapSelection<MKMapItem>`／`MapFeature`（iOS 17）、`mapFeatureSelectionAccessory`、`MKMapItemRequest(feature:)` で詳細化 |
| DB | 保存するまで何も書かない |
| センサー・出力 | タッチのみ |

#### C2. 徒歩で案内してもらう（土曜 13:00、初めての街・金沢市内）

| # | 視点 | 内容 |
|---|---|---|
| C2-1 | 人間 | 「行きたい」リストを開き、さっき保存したカフェを押して「経路」。手段のタブで「歩き」を選ぶ |
| | 画面 | 経路画面: 上に出発（現在地）と到着、手段タブ（歩き・車・電車・自転車）、下に経路候補カード（所要時間・距離・到着予定時刻）、地図に候補の線（選んだ線は濃く、他は薄く） |
| | センサー | GPS |
| | 出力 | — |
| | 処理 | `route` 部品（`transport: walking`, `alternates: true`）。結果を `routes` 表に「候補」として仮保存（案内を始めたら確定） |
| | DB | `list_items`／`places` を読む。`routes` に 2 行（`status='candidate'`、線は encoded polyline、距離、所要時間、手段）。`route_steps` に各曲がり角（文、距離、座標） |
| | 技術 | `MKDirections.Request`（`source = .forCurrentLocation()`, `destination`, `transportType = .walking`, `requestsAlternateRoutes = true`）、`MKDirections.calculate()`、`MKRoute.polyline`, `.steps`（`MKRoute.Step.instructions`, `.distance`, `.polyline`）、`.expectedTravelTime`、描画は `MapPolyline(route.polyline)` |
| C2-2 | 人間 | 1 本目（18 分）を選び「出発」 |
| | 画面 | 案内画面に切替: 上に大きな次の指示（矢印・「80 m 先を右」）、下に残り時間・残り距離・到着予定。地図は「向きも追従」で現在地を下寄りに |
| | センサー | GPS（高精度）、方位、加速度（歩行検出）、移動の種類 |
| | 出力 | 読み上げ「案内を始めます。80 メートル先を右です」。ロック画面と Dynamic Island に Live Activity（次の指示と残り時間） |
| | 処理 | 状態機械 `nav`: `idle → navigating`。`route_tracker` 部品が位置を受けて「経路上の最寄り点・残り距離・次の曲がり角までの距離・外れ判定」を 1 Hz で出す。読み上げのタイミング: 徒歩は曲がり角の 50 m 手前と 10 m 手前。背景でも位置を取り続けるため **背景位置セッション** を開始（使用中許可のまま、案内中だけ） |
| | DB | `routes.status='active'`。`trips` に 1 行（`started_at`, `route_id`, `transport='walking'`, `dest_place_id`）。`trip_events` に `start` |
| | 技術 | `CLLocationUpdate.liveUpdates(.otherNavigation)`（歩行者向け）、`CLBackgroundActivitySession()`（使用中許可で背景継続、状態バーに青い表示）、`UIBackgroundModes: location`（土台アプリ全体で宣言）、`AVSpeechSynthesizer`＋`AVAudioSession(.playback, mode: .voicePrompt, options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])`、ActivityKit `Activity.request(attributes:content:)` |
| C2-3 | 人間 | 歩く。イヤホンで音楽を聴いている。曲がり角の手前で音楽が少し小さくなり案内が入る。画面は見ずにポケット |
| | 画面 | （ポケットの中で消灯） |
| | センサー | GPS 1 Hz、歩数・移動の種類 |
| | 出力 | 読み上げ＋振動（右折は短 2 回、左折は長 1 回。定義で変更可）。Live Activity の更新（10 秒ごと、または指示が変わった時） |
| | 処理 | `smooth` 部品で位置を滑らかに（速度と方向で外れ値を落とす: 徒歩で 1 秒に 15 m 以上跳んだ点は捨てる）。`route_tracker` が次の指示へ進める |
| | DB | `trip_events` に `maneuver_announced`（指示番号、時刻、残り距離）。位置点は案内中だけ `trip_points` に 5 秒ごと（試験と振り返り用。位置履歴がオフでもこの旅の記録として残すかは設定 `keep_trip_track`、既定は残す・30 日） |
| | 技術 | `CMMotionActivityManager`（`walking`/`stationary`）、`CMPedometer`、`UINotificationFeedbackGenerator` ではなく背景でも効く振動は Live Activity では出せないため、`AVSpeechSynthesizer` と同時に `AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)` を背景オーディオセッション中に鳴らす（制約は 9 章） |
| C2-4 | 人間 | 大きな交差点で、どっちへ曲がるか迷う。端末を取り出し、**縦に立てて前の街並みにカメラを向ける** |
| | 画面 | 案内画面の右下の「顔を上げる」ボタン（または端末を立てると自動）→ AR 表示部品: 実際の景色に、進む道の方向へ青い矢印と「右へ 30 m」。目的地の方向に小さな旗（遠いので重ならない位置に固定） |
| | センサー | 後カメラ、GPS、方位、ジャイロ・加速度（ARKit の自己位置） |
| | 出力 | 矢印の方向が合ったら軽い触覚 |
| | 処理 | `ar_route_arrow` 部品: 対応都市（ARKit のジオトラッキング対応地域）では位置合わせを使い、非対応では「GPS＋真北方位」で矢印を置く。方位の精度（`headingAccuracy`）が 20° より悪い時は「端末を 8 の字に動かして」と出す。端末を下ろすと地図に戻る（ピッチ角で判定） |
| | DB | `trip_events` に `ar_opened`（方位精度、ジオトラッキング状態） |
| | 技術 | ARKit `ARGeoTrackingConfiguration.checkAvailability(at:)`、`ARGeoAnchor(coordinate:altitude:)`（対応都市のみ）、非対応時は `ARWorldTrackingConfiguration(worldAlignment: .gravityAndHeading)`、RealityKit `ModelEntity`（矢印は共有ライブラリの圧縮 3D）、`CLHeading.trueHeading` / `headingAccuracy`、`CMDeviceMotion.attitude`（ピッチ） |
| C2-5 | 人間 | 矢印の方へ歩き出す。端末をポケットへ |
| | 画面 | 地図に自動で戻る |
| | 処理 | AR セッションを止める（電池） |
| | 出力・センサー・DB・技術 | `ARSession.pause()`、カメラ停止 |
| C2-6 | 人間 | 店の前で「目的地に着きました」と聞く。到着 |
| | 画面 | 到着カード「到着 13:19（予定 13:18）」「保存済み: 行きたい」「訪れたに印を付ける」 |
| | センサー | GPS、移動の種類（停止） |
| | 出力 | 読み上げ「目的地に着きました」、成功の触覚、Live Activity を「到着」表示にして 2 分後に終了 |
| | 処理 | 到着判定: 目的地まで 25 m 以内（精度の円込み）かつ 10 秒以上 1 m/s 未満、または経路の残り 15 m 以下。状態 `navigating → arrived → idle`。背景位置セッションを止める |
| | DB | `trips`（`ended_at`, `result='arrived'`, 実距離、実時間）。`trip_events` に `arrived`。`list_items.visited_at` を更新（「訪れた」を押したら） |
| | 技術 | `CLBackgroundActivitySession.invalidate()`、`Activity.end(_:dismissalPolicy: .after(...))` |

#### C3. 電車で行く（平日 8:20、自宅→大学）

| # | 視点 | 内容 |
|---|---|---|
| C3-1 | 人間 | 起動 → シートの「職場」→「経路」→「電車」タブ |
| | 画面 | 「所要 52 分（目安）」のカード。その下に「乗換の詳細は標準の地図で開く」ボタン、さらに（PC の GTFS があれば）「自前の時刻表で調べる」ボタン |
| | センサー | GPS |
| | 出力 | — |
| | 処理 | `route`（`transport: transit`）はまず `calculate()` を試し、`directionsNotFound` なら `calculateETA()` に切り替えて所要時間だけ出す。経路線が取れた場合は線と区間の文を出す（取れる地域・時期がある） |
| | DB | `routes` に 1 行（`transport='transit'`, `polyline=NULL`, `eta_only=1`） |
| | 技術 | `MKDirections.Request(transportType: .transit)`、`MKDirections.calculateETA()` → `MKDirections.ETAResponse.expectedTravelTime`、`expectedDepartureDate`, `expectedArrivalDate` |
| C3-2 | 人間 | 「標準の地図で開く」を押す。標準のマップアプリで乗換を見る |
| | 画面 | — （別アプリへ） |
| | 出力 | — |
| | 処理 | 引き渡し部品 `open_external_maps`。戻ってきた時のために「電車で職場へ」を `trips` に「外部」として記録（到着は自前で判定できる: 職場の「場所に入った」） |
| | DB | `trips` に 1 行（`transport='transit'`, `mode='external'`）。`trip_events` に `handoff` |
| | 技術 | `MKMapItem.openMaps(with: [src, dst], launchOptions: [MKLaunchOptionsDirectionsModeKey: MKLaunchOptionsDirectionsModeTransit])` |
| C3-3 | 人間 | 大学の最寄り駅を出て、職場の建物に着く |
| | 画面 | （開いていない） |
| | センサー | 「場所に入った」（職場の半径 150 m） |
| | 出力 | 通知は出さない（定義の既定。到着時刻だけ記録） |
| | 処理 | 外部案内の旅を閉じる。所要時間を記録し、次回の「目安」補正に使う |
| | DB | `trips.ended_at`, `result='arrived_geofence'` |
| | 技術 | `CLMonitor`（iOS 17）`CLMonitor.CircularGeographicCondition(center:radius:)`、外部旅が開いている間だけ監視を登録し、閉じたら外す（同時監視の上限を食わないため）。※「使用中」許可でも CLMonitor の入退出は届くが、アプリが停止中の起動には「常に許可」が要る → 9 章 |

#### C4. 車で行き、駐車位置を覚える（社用車、平日 9:00）

| # | 視点 | 内容 |
|---|---|---|
| C4-1 | 人間 | 現場の住所を検索 →「車」→「有料道路を使わない」をオン → 出発 |
| | 画面 | 経路画面の「条件」小シート（有料道路・高速を避ける）。案内画面は車用に文字が大きい配色 |
| | センサー | GPS、移動の種類（`automotive`） |
| | 出力 | 読み上げ（車は 1 km・300 m・直前の 3 回）、Live Activity |
| | 処理 | `route`（`automobile`, `tollPreference: avoid`）。`route_tracker` の外れ判定は車用の値（40 m・5 秒） |
| | DB | `routes`, `route_steps`, `trips`（`transport='automobile'`） |
| | 技術 | `MKDirections.Request.tollPreference = .avoid`、`.highwayPreference`（iOS 16）、`CLLocationUpdate.liveUpdates(.automotiveNavigation)` |
| C4-2 | 人間 | 到着して駐車場に停め、車を降りる |
| | 画面 | 通知「駐車した位置を記録しました」（タップで地図） |
| | センサー | 移動の種類 `automotive → walking`、GPS |
| | 出力 | 通知 |
| | 処理 | `parking_detector`（状態機械: 車で 3 分以上 → 停止 → 歩き 30 秒続いたら、停止した地点を駐車位置に） |
| | DB | `places` に 1 行（`kind='parking'`、座標、精度、時刻）。古い駐車位置は `kind='parking_old'` に |
| | 技術 | `CMMotionActivityManager.startActivityUpdates`、`UNUserNotificationCenter` |
| C4-3 | 人間 | 立体駐車場なので、**柱の番号「B2-15」にカメラを向けて撮る** |
| | 画面 | 通知から開いた駐車カードの「写真を付ける」→ カメラ |
| | センサー | 後カメラ、気圧（階の目安） |
| | 出力 | — |
| | 処理 | 撮った写真から文字認識で「B2-15」を抜き出し、メモに自動で入れる。気圧の相対変化から「地上から約 −6 m」を添える |
| | DB | `places.note = 'B2-15'`、`media` に 1 行（ファイルパス `apps/michi/media/parking_20261214_0912.heic`） |
| | 技術 | `UIImagePickerController` ではなく土台のカメラ部品（`AVCapturePhotoOutput`）、`VNRecognizeTextRequest`、`CMAltimeter.startRelativeAltitudeUpdates` |
| C4-4 | 人間 | 帰り、「駐車位置」を押す → 徒歩で案内 |
| | 処理・DB・技術 | 駐車位置を目的地に C2 と同じ流れ |

#### C5. 周辺を探す（休日 15:30）

| 視点 | 内容 |
|---|---|
| 人間 | シートの「近くの」から「カフェ」を押す。地図をずらして「この辺で探す」。結果を「開いている店」に絞りたいが、出ない項目は出ないと分かっている |
| 画面 | カテゴリのチップ列（カフェ・コンビニ・トイレ・駐車場・ATM・充電）、結果リスト（距離順）、地図のピン群 |
| センサー | GPS |
| 出力 | — |
| 処理 | `poi_search`（カテゴリ＋表示範囲）。結果が 0 件の時は範囲を 2 倍にして 1 回だけ再試行 |
| DB | `search_history` に 1 行（`source='category'`） |
| 技術 | `MKLocalPointsOfInterestRequest(coordinateRegion:)` ＋ `pointOfInterestFilter = MKPointOfInterestFilter(including: [.cafe])`、地図側は `.mapStyle(.standard(pointsOfInterest: .including([.cafe])))` |

自然文の周辺検索（○、定義には頼まれたら入れる）:

| 視点 | 内容 |
|---|---|
| 人間 | 声で「静かで電源ありそうなカフェ」 |
| 処理 | MapKit で「カフェ」を 25 件取る → 名前・カテゴリ・距離だけを Claude（クラウド）に渡して並べ替え。**現在地の座標は送らない**（距離は端末で計算済みの数字だけ） |
| 画面 | 結果の各行に「AI の推測」バッジと一言の理由 |
| DB | `ai_calls` に 1 行（送った文字数・モデル・費用目安） |
| 技術 | 処理部品「Claude に聞く」、JSON の出力形式を固定 |

#### C6. 共有する

| 視点 | 内容 |
|---|---|
| 人間 | 場所カードの「共有」→ 友人とのチャットアプリを選ぶ。送るのは本人が送信ボタンを押す |
| 画面 | 共有シート（OS 標準） |
| センサー | タッチ |
| 出力 | 共有テキスト「Boulangerie ○○ / 石川県金沢市… / https://maps.apple.com/?q=...&ll=36.56,136.65」＋位置カード（`.vcf` 風ではなく地図 URL のみ。写真は付けない） |
| 処理 | `share` 出力部品。到着予定の共有（案内中）は「あと 12 分で着きます（13:18 着予定）」という文を作るだけ |
| DB | `shares` に 1 行（何を・いつ・どの形式。宛先は OS が持つので記録しない） |
| 技術 | SwiftUI `ShareLink(item:subject:message:)`、`Transferable`、Apple Maps URL スキーム（`maps.apple.com/?ll=&q=&daddr=&dirflg=`） |

#### C7. 旅行前にオフライン準備（3 日前の夜、自宅 Wi-Fi）

（この機能は場面 F で「オフラインも欲しい」と頼んで追加した後の話）

| # | 視点 | 内容 |
|---|---|---|
| C7-1 | 人間 | 「オフライン」タブ →「範囲を選ぶ」で地図に四角を描く（立山・室堂周辺、20 km 四方）→「準備する」 |
| | 画面 | 地図上の選択枠、推定容量「約 45 MB」、「PC で作ります（5〜10 分）」 |
| | センサー | タッチ |
| | 出力 | — |
| | 処理 | PC に依頼「この範囲の OSM ベクトル地図と POI を作って」。PC は手元の日本の OSM 抽出（Geofabrik の地域ファイル、週 1 更新）から範囲を切り出し、PMTiles と POI の SQLite を作る |
| | DB | `offline_regions` に 1 行（範囲・状態 `building`） |
| | 技術 | PC: `tilemaker` または `planetiler` で MVT 作成 → `pmtiles convert`。POI は `osmium tags-filter` → SQLite FTS5 |
| C7-2 | 人間 | 待つ。通知「オフライン地図の準備ができました」 |
| | 画面 | 状態が「準備済み 43 MB / 作成 12/14」 |
| | センサー | — |
| | 出力 | 通知 |
| | 処理 | PC から端末へ転送（Wi-Fi 時のみ）。転送後に SHA-256 照合 |
| | DB | `offline_regions.state='ready'`, `file_path`, `bytes`, `built_at`。POI は別ファイル `offline/<id>/poi.sqlite`（本体 DB に混ぜない） |
| | 技術 | `URLSession` background transfer、`CryptoKit.SHA256` |
| C7-3 | 人間 | 室堂で圏外。地図を開くと「オフライン地図に切り替えました」 |
| | 画面 | 自由画面部品（WebView）に簡素なベクトル地図＋現在地の点＋保存した経路の線 |
| | センサー | GPS、方位 |
| | 出力 | — |
| | 処理 | 回線なしを検知 → 現在地がオフライン範囲内なら自由画面に切り替え。現在地は土台から WebView に 1 Hz で渡す |
| | DB | `offline_regions` を読む |
| | 技術 | `NWPathMonitor`（`status == .unsatisfied`）、`WKWebView` に同梱の MapLibre GL JS ＋ `pmtiles` プロトコル（端末内ファイルを `WKURLSchemeHandler` で配る）。OSM の帰属表示「© OpenStreetMap contributors」を常時表示（ODbL） |

#### C8. 終了と再開

| 視点 | 内容 |
|---|---|
| 人間 | 案内中にホームへ戻り、別アプリで調べ物。5 分後に戻る |
| 画面 | 戻ると案内画面がそのまま。案内していない時は、最後の地図の位置と開いていたカード |
| センサー | 案内中は背景でも GPS 継続 |
| 出力 | 背景中も読み上げ・Live Activity は継続 |
| 処理 | 案内の状態は 10 秒ごとに `trips` に書き、アプリが OS に終了させられても再開できるようにする（D7） |
| DB | `trips.state_json`（現在の指示番号、残り距離、最後の位置）、`settings.last_camera`、`settings.last_sheet` |
| 技術 | `scenePhase`、`@SceneStorage` ではなく土台の状態保存（定義の `persist:`） |

---

### 場面 D: 例外

#### D1. 位置の許可を断った／「おおよその位置」だけ許可した

| 視点 | 内容 |
|---|---|
| 人間 | 初回の許可で「許可しない」を押してしまった |
| 画面 | 地図は日本全体のまま。上に帯「現在地は使えません。検索・保存・経路（出発地を入力）は使えます」＋「設定を開く」ボタン。経路画面の出発地は「現在地」ではなく入力欄になる |
| センサー | なし |
| 出力 | — |
| 処理 | 権限の状態で画面部品の出し分け（定義の `when: permission.location != granted`）。**何度も聞き直さない**（OS は 2 回目のダイアログを出さない。帯は 1 日 1 回まで） |
| DB | 土台 `permissions_log` に `denied` |
| 技術 | `CLLocationManager.authorizationStatus == .denied`、`UIApplication.openSettingsURLString` |

「おおよその位置」の場合:

| 視点 | 内容 |
|---|---|
| 画面 | 現在地は大きな円（数 km）。案内の「出発」を押した時だけ「案内中だけ正確な位置を使います」と一時的な正確位置を求める |
| 処理 | 案内は正確位置が無いと開始しない（精度 > 100 m では外れ判定が成り立たない） |
| 技術 | `CLAccuracyAuthorization.reducedAccuracy`、`requestTemporaryFullAccuracyAuthorization(withPurposeKey: "Navigation")`（Info.plist `NSLocationTemporaryUsageDescriptionDictionary`） |

#### D2. 圏外・電波が弱い

| 視点 | 内容 |
|---|---|
| 人間 | 地下街で検索したら「通信できません」。案内中にトンネル |
| 画面 | 検索: 「オフラインです。保存した場所から探しています」と保存済みの一致を出す。案内中: 指示は続き、上に小さく「オフライン」。地図の絵がキャッシュに無い所は灰色（オフライン地図があれば自由画面へ） |
| センサー | GPS（地下では取れない → D4） |
| 出力 | 外れても再計算できない時の読み上げ「経路を外れました。オンラインに戻ったら再計算します。元の道に戻るには北へ」 |
| 処理 | `place_search` は失敗時に `local_search`（端末内の `places` と `search_history` を FTS5 で検索）に切り替え。`route_tracker` は経路を表に持っているので継続。再計算の依頼は待ち行列に入れ、回線回復で 1 回だけ実行 |
| DB | `pending_jobs` に 1 行（`kind='reroute'`）。`trip_events` に `offline_start`/`offline_end` |
| 技術 | `NWPathMonitor`、`MKError.Code.serverFailure` / `URLError.notConnectedToInternet`、SQLite FTS5（`places_fts`） |

#### D3. 電池が減る・切れる

| 視点 | 内容 |
|---|---|
| 人間 | 案内中に電池 20% の警告。さらに歩いて 10% |
| 画面 | 20%: 帯「電池節約に切り替えますか」→「切り替える」。節約中は地図を止め、矢印と文字だけの黒い画面 |
| センサー | 電池残量、低電力モード |
| 出力 | 読み上げの回数を減らす（直前 1 回だけ） |
| 処理 | 節約モード: 地図描画停止、位置の要求精度を `kCLLocationAccuracyNearestTenMeters` → 徒歩なら外れ判定を 60 m・15 秒に緩める。10% 以下で AR ボタンを無効化。**電池切れで落ちた場合**: 次に起動した時に `trips` に終わっていない旅があれば「前回の案内は電池切れで中断しました。再開しますか（目的地: ○○）」 |
| DB | `trip_events` に `power_save_on`（電池 %）。落ちた旅は次回起動時に `result='interrupted'` |
| 技術 | `UIDevice.current.batteryLevel` / `batteryStateDidChangeNotification`、`ProcessInfo.isLowPowerModeEnabled`、`NSProcessInfoPowerStateDidChange` |

#### D4. GPS が飛ぶ（高層ビル街・地下・高架下）

| 視点 | 内容 |
|---|---|
| 人間 | 新宿の高層ビルの間で、点が道の反対側やビルの中に飛ぶ。案内が「経路を外れました」と誤って言いそうになる |
| 画面 | 精度の円が大きくなり、点が半透明に。上に小さく「位置が不安定」 |
| センサー | GPS（`horizontalAccuracy` 悪化）、歩数・加速度（歩いている事実）、方位 |
| 出力 | 不安定な間は外れの読み上げを抑える |
| 処理 | `gps_quality` 部品: (1) 精度 > 50 m の点は外れ判定に使わない、(2) 速度上限（徒歩 3 m/s、車 50 m/s）を超える跳びは捨てる、(3) 位置が使えない間は歩数×歩幅＋方位で経路線上を推定前進（経路への張り付け）、(4) 外れ判定は「良い点が 3 つ連続で 30 m 以上離れた」時だけ。地下（GPS 無し 60 秒以上）では「地下では位置が取れません。出口に出たら案内を再開します」と 1 回だけ読む |
| DB | `trip_events` に `gps_degraded`（最大精度、継続秒）。捨てた点は `trip_points.flag='rejected'` で残す（試験用） |
| 技術 | `CLLocation.horizontalAccuracy`、`CLLocationUpdate.accuracyLimited` / `.insufficientlyInUse` 等の診断（iOS 18 `CLLocationUpdate` の各プロパティ）、`CMPedometer`（歩数・歩幅は端末推定）、経路への張り付けは自前（線分への射影） |

#### D5. 認識に失敗する（看板・柱番号・AR の位置合わせ）

| 視点 | 内容 |
|---|---|
| 人間 | 夜の看板が読めない／縦書きの看板で候補がおかしい／AR の矢印が明らかにずれている |
| 画面 | 文字: 5 秒たっても候補が出ない時「近づくか、ライトを点けて」と出し、ライトのボタン。候補が変な時は撮った文字列を検索欄に入れて手で直せるように。AR: 「方位がずれています。8 の字に回して」→ それでも 30° 以上ずれていそうなら（GPS の進行方向と方位の差で判定）AR を閉じて地図の「向き追従」に戻す |
| センサー | カメラ、ライト、方位、GPS の進行方向（`course`） |
| 出力 | ライト点灯 |
| 処理 | `cam_text` の信頼度しきい値 0.5、縦書きは `automaticallyDetectsLanguage` と画像の 90° 回転を両方試す。AR はジオトラッキングの状態が `localized` にならなければ GPS＋方位方式へ |
| DB | 失敗は録画モード中なら MCAP に残る。普段は `trip_events` に `ar_misaligned` だけ |
| 技術 | `AVCaptureDevice.torchMode`、`VNRecognizedText.confidence`、`ARGeoTrackingStatus.state`、`CLLocation.course`／`courseAccuracy` |

#### D6. 経路を外れた（本当に）

| 視点 | 内容 |
|---|---|
| 人間 | 1 本手前の道で曲がってしまった |
| 画面 | 上の指示が「経路を検索し直しています」→ 新しい線 |
| センサー | GPS |
| 出力 | 読み上げ「経路を外れました。検索し直します」→ 新しい最初の指示 |
| 処理 | `route_tracker` の外れ（徒歩: 良い点 3 連続で経路から 30 m 以上・10 秒以上）→ `route` を現在地から再計算。**連続再計算の歯止め**: 60 秒に 1 回まで |
| DB | `routes` に新しい 1 行（`parent_route_id` で元の経路とつなぐ）。`trips.route_id` 更新、`trip_events` に `off_route`, `rerouted` |
| 技術 | `MKDirections.calculate()`、前の `MKDirections` は `cancel()` |

#### D7. アプリが OS に終了させられた／端末を再起動した（案内中）

| 視点 | 内容 |
|---|---|
| 人間 | 写真アプリで大量の写真を編集した後、案内の声が止まっていた |
| 画面 | 土台アプリを開くと、地図アプリが「案内を再開しますか（残り 600 m）」 |
| 処理 | 背景位置セッションがあると OS は通常アプリを起こし直すが、強制終了（上スワイプで消す）では再開できない。次回起動時に `trips` の未完了を見て再開を提案。30 分以上経っていたら提案しない |
| DB | `trips` の `ended_at IS NULL` を読む |
| 技術 | `CLLocationUpdate.liveUpdates` は背景で中断されても再起動時に再取得できる（iOS 17+ の再起動の仕組み）。`CLBackgroundActivitySession` は再起動直後に作り直す必要がある |
| センサー・出力 | GPS／読み上げ |

#### D8. 経路が取れない（交通機関、海の向こう、私道）

| 視点 | 内容 |
|---|---|
| 画面 | 「この手段の経路は見つかりませんでした」＋「標準の地図で開く」「直線距離 3.2 km・徒歩の目安 40 分」 |
| 処理 | `route` が `directionsNotFound` → 交通機関なら ETA、それも駄目なら直線距離から目安 |
| DB | `routes` に `status='failed'`, `error_code` |
| 技術 | `MKError.Code.directionsNotFound` |
| 人間・センサー・出力 | 本人は引き渡しを選ぶ |

---

### 場面 E: 録画モードで教えて試験する（日曜 14:00、大学周辺）

目的: 「ビル街での GPS 飛びで誤って『経路を外れました』と言わない」「到着の判定が早すぎない・遅すぎない」「AR 矢印の向き」を、実際に歩いた録画で確かめる。

| # | 視点 | 内容 |
|---|---|---|
| E1 | 人間 | ランチャーで地図アイコンを長押し →「録画モード」。「試験用の散歩コース」を指定（大学正門 → 駅、既知の曲がり角 6 か所、高架下 1 か所） |
| | 画面 | 録画バー（赤い丸、経過時間、容量）。普段の画面の上に重なる |
| | センサー | カメラ（後、720p 10 fps に落とす）、マイク、GPS、方位、加速度・ジャイロ・地磁気、気圧、歩数、移動の種類、タッチ、画面の状態 |
| | 出力 | — |
| | 処理 | 土台の録画機能。全入力に単調時計の時刻を付け MCAP に書く。地図アプリの内部状態（`nav` 状態機械、`route_tracker` の出力、読み上げた文）も「画面の状態」チャンネルとして記録 |
| | DB | 土台 `recordings` に 1 行（`app_id='michi'`, ファイル、開始時刻）。MCAP は `recordings/2026-12-20_1400_michi.mcap` |
| | 技術 | MCAP（`mcap` Swift 実装を土台に同梱）、`ProcessInfo.systemUptime` / `mach_continuous_time` で時刻をそろえる、`AVAssetWriter` で映像を H.265 にして MCAP の添付に |
| E2 | 人間 | 実際に案内を受けて歩きながら、**喋って正解を付ける**: 曲がり角で「今、右に曲がった」、高架下で「ここ高架下」、着いたら「今着いた」、誤った読み上げがあったら「今の外れ案内は間違い」 |
| | 画面 | 発話が文字で一瞬表示される（ラベルとして取り込んだ印） |
| | センサー | マイク |
| | 出力 | — |
| | 処理 | 発話を文字化し、決まった言い回し（「曲がった」「着いた」「間違い」「ここ○○」）はラベルの種類に、それ以外は自由メモに |
| | DB | MCAP の `/labels` チャンネル |
| | 技術 | `SpeechTranscriber`（端末内） |
| E3 | 人間 | 帰宅して Wi-Fi に繋ぐ。自動で PC に送られ、端末から消える |
| | 処理 | 土台の PC 送信。受信確認後に端末側を削除 |
| | DB | `recordings.state='sent'` |
| | 技術 | `URLSession` background、PC 常駐の受信、Tailscale |
| E4 | 人間 | PC の Claude に「さっきの録画で地図アプリを試験して」 |
| | 処理 | MCP「録画一覧」「録画を見る」→「録画で試験」: 入力部品 `gps`, `heading`, `motion` を録画再生に差し替え、定義をそのまま PC 上の土台シミュレーター（または接続した iPhone の試験モード）で動かす。経路は録画時に保存した `MKRoute` の線を使う（再計算はモック）。7 章の項目を自動判定 |
| | DB | PC 側 `test_runs` に結果 |
| | 技術 | 土台の「再生入力」差し替え、Foxglove で目視確認も可 |
| E5 | 人間 | 結果を読む: 「誤った外れ案内 1 回（高架下、精度 85 m の点が 2 つ続いた）。到着判定は正解より 6 秒早い」 |
| | 処理 | Claude が `gps_quality.reject_accuracy_m` を 50→40、`route_tracker.off_route_good_points` を 3→4 に変える案を出し、同じ録画で再試験 → 合格 |
| | DB | PC `app_definitions` に版 2（差分付き） |
| E6 | 人間 | 「配置して」 |
| | 処理 | MCP「スマホに配置」。端末の定義が版 2 に |
| | DB | 土台 `app_registry.version=2` |

教示（固定カメラ）について: 地図アプリは固定カメラで教える対象が少ない。唯一の候補は「自宅の駐輪場の柱番号を読む」程度で、本アプリでは使わない（9 章）。

---

### 場面 F: 触りながら喋って直す（月曜 21:00、自宅）

| # | 視点 | 内容 |
|---|---|---|
| F1 | 人間 | ランチャーで地図アイコンを長押し →「修正」。地図アプリが修正モードで開く（画面の縁が点線） |
| | 画面 | 普段の画面＋縁の点線＋右上に「話しながら触ってください」 |
| | センサー | マイク、タッチ |
| | 処理 | 修正モード: タッチした部品 ID と発話を時刻で結びつける |
| | 技術 | 土台の修正モード（部品に `accessibilityIdentifier` ＝ 部品 ID） |
| F2 | 人間 | 手段タブの「自転車」を触りながら「これ使わないから消して」 |
| | 処理 | 「この部品を消す」命令に変換 → `route_mode_tabs.options` から `cycling` を除く |
| F3 | 人間 | 案内画面の上の指示の文字を触りながら「これもっと大きく。歩きながらだと読めない」 |
| | 処理 | `nav_banner.font_scale: 1.0 → 1.4` |
| F4 | 人間 | 検索欄を触りながら「ここにカメラのボタンを足して。看板を読んで検索したい」 |
| | 処理 | `search_bar.accessories` に `camera_text` を追加、入力部品 `cam_text` を新設、権限 `camera` を追加（**新しい権限が増えるので確認カードを出す**） |
| F5 | 人間 | 地図の何も無い所を触りながら「旅行で山に行くから、圏外でも地図を見たい」 |
| | 処理 | PC の Claude に回す（大きな機能追加）。「オフライン地図は PC で作って送る方式。見た目は簡素、1 地域 50 MB 前後」と説明し、確認後に `offline_pack` 部品と自由画面部品を足す |
| F6 | 人間 | 「終わり」 |
| | 画面 | 変更の一覧（4 件）と「適用」「やめる」。適用前に、変更した部品に関わる録画試験（場面 E の録画）を自動で回した結果「合格」 |
| | DB | 土台 `edit_sessions` に 1 行（発話・タッチ・変換結果）。`app_registry.version=3` |
| | 技術 | 土台の差分適用、スキーマ検査、録画試験 |

使われない機能の確認（ポリシー）: 4 週間後、「自転車は消しました。『距離を測る』も 4 週間使っていません。消しますか」と 1 回だけ聞く（`usage_stats` から）。

---

### 場面 G: データの振り返り（位置履歴をオンにしてから 1 か月後）

#### G0. 位置履歴をオンにする（前提）

| 視点 | 内容 |
|---|---|
| 人間 | 設定で「位置の記録」をオン |
| 画面 | 説明カード「背景で位置を記録します。記録は端末と自分の PC だけ。電池は 1 日あたり数 % 増える目安。家の周りなど記録しない場所を決められます」→ OS の「常に許可」への変更を求める |
| 処理 | 「常に許可」を求めるのはここが初めて。拒否されたら「アプリを開いている間だけ記録」に劣化 |
| DB | `settings.history_enabled=1`、`privacy_zones` に自宅の半径 200 m を自動で提案（本人が選ぶ） |
| 技術 | `CLServiceSession(authorization: .always)`、`startMonitoringVisits()`、`startMonitoringSignificantLocationChanges()`、`CLLocationUpdate.liveUpdates(.default)` を移動中だけ低頻度で |
| センサー・出力 | GPS（背景）、状態バーの位置アイコン |

#### G1. 一日の振り返り

| 視点 | 内容 |
|---|---|
| 人間 | 「履歴」タブ → カレンダーで 1/15 を選ぶ。地図に一日の線、下に時系列「8:12 自宅 → 電車 52 分 → 9:10 大学 7 号館（6 時間）→ 徒歩 → 15:30 カフェ（40 分）→ …」 |
| 画面 | カレンダー表示部品、地図（線の色＝手段）、リスト（訪問と移動を交互）、各訪問のカードに「保存済み」の印 |
| センサー | なし |
| 出力 | — |
| 処理 | 読むだけ。訪問の場所名は記録時に端末内で付けたもの（近くの保存済み場所→MapKit の逆ジオコーディング→「名前のない場所」の順） |
| DB | `visits`（日付範囲）、`segments`（同日）、`loc_points`（間引いた点、地図表示用）、`places`（名前） |
| 技術 | SwiftUI `MultiDatePicker`／土台のカレンダー表示部品、`MapPolyline(coordinates:)`、`MKReverseGeocodingRequest`（iOS 26。以前は `CLGeocoder.reverseGeocodeLocation`） |

#### G2. 訂正と削除

| 視点 | 内容 |
|---|---|
| 人間 | 「15:30 カフェ」が実は隣の本屋だった → 訪問を押して「場所を変える」→ 近くの候補 5 件から本屋。さらに 1/14 の夜の訪問（友人宅）を「この日の記録を消す」 |
| 処理 | 候補は訪問の中心から 100 m の `poi_search`。削除は該当日の `loc_points`/`visits`/`segments` を物理削除し、PC 側にも削除指示を送る |
| DB | `visits.place_id` 更新、`visits.corrected=1`。削除: `DELETE FROM loc_points WHERE day=...` ほか、`deletions` に 1 行（PC 同期用の墓標） |
| 技術 | SQLite トランザクション、PC 同期は墓標方式 |
| 画面・センサー・出力 | リストとカード／タッチ／確認ダイアログ（「元に戻せません。PC の控えからも消します」） |

#### G3. 月のまとめ

| 視点 | 内容 |
|---|---|
| 人間 | 「12 月のまとめ」: 歩いた距離 142 km、電車 31 回、よく行った場所 1 位 大学 7 号館、新しく行った場所 9 か所、行きたいリストのうち行った 3 か所 |
| 画面 | カード＋グラフ部品（日ごとの歩行距離の棒グラフ）、地図に新しく行った場所のピン |
| 処理 | 集計部品（月初に前月分を計算してキャッシュ）。スケジュール: 毎月 1 日 6:00 に背景で（BGTask） |
| DB | `monthly_stats` に 1 行（JSON）。読むのは `segments`, `visits`, `list_items` |
| 技術 | `BGAppRefreshTaskRequest`（土台の共通スケジューラー）、Swift Charts `BarMark` |
| センサー・出力 | なし／月初の通知（既定オフ） |

#### G4. 「この前のあの店」を聞く

| 視点 | 内容 |
|---|---|
| 人間 | 声で「先月、金沢で行ったパン屋どこだっけ」 |
| 処理 | まず端末内 LLM で質問を「期間＝11 月」「地域＝金沢」「種類＝パン屋」に分解 → SQLite で絞る。決まらない時だけ候補 5 件の名前と日付をクラウド AI に送る（座標は送らない） |
| 画面 | 候補カード「11/22 Boulangerie ○○（滞在 25 分）」 |
| DB | `visits` JOIN `places`、`ai_calls` |
| 技術 | Foundation Models フレームワーク（`LanguageModelSession`、`@Generable` で構造化出力）、SQLite |
| センサー・出力 | マイク／カード |

#### G5. PC 側の振り返り

| 視点 | 内容 |
|---|---|
| 人間 | PC の Claude に「12 月の移動を GPX にして」「通勤時間の推移を出して」 |
| 処理 | PC の控え（同期済み SQLite）を MCP 経由で読み、書き出し・グラフ化 |
| DB | PC 側 `michi_mirror.sqlite` |
| 技術 | GPX 1.1、GeoJSON |
| 画面・センサー・出力 | PC の画面 |

---

## 4. アプリ定義の全文（版 3: 場面 F の修正後）

CONCEPT.md の部品の層（入力・処理・出力・画面部品・データ）に沿う。`*` 付きの部品は 6 章で新しく提案するもの。表の型（`tables:`）は 5 章の CREATE TABLE と 1 対 1 で、ここでは列名と型だけを書く（土台が DDL を生成する）。索引は `index:` に書く。

大きさの見積もり: この全文は約 14 KB。予算「数 KB」を超えるので、配置時は (1) コメント・空白を削り、(2) 共通の値を `defaults:` にまとめ、(3) 表の宣言を土台の「地図系の標準表セット」（`use_table_set: geo_v1`）に置き換えると約 5 KB になる見込み（9 章）。

```yaml
schema: app-def/0.3
app:
  id: michi
  name: 道帳
  version: 3
  icon: { symbol: map, tint: teal }
  description: 場所を探して、行き方を調べ、歩きと車は案内する。保存した場所はリストに。位置の記録は本人がオンにした時だけ。
  platforms: [ios, android]
  start_screen: map_home
  launch_budget_ms: 500

permissions:
  - id: location_when_in_use
    reason: 地図の中心と経路の出発地に現在地を使います
    request_at: first_launch
  - id: location_precise_temporary
    reason: 案内中だけ正確な位置を使います
    request_at: on_use        # 案内開始時、おおよその位置しか無い場合
    purpose_key: Navigation
  - id: location_always
    reason: 位置の記録をオンにした時だけ、背景で記録します
    request_at: on_use        # settings.history_enabled を 1 にした時
  - id: motion
    reason: 歩き・車の判定と、駐車位置の記録に使います
    request_at: on_use
  - id: microphone
    reason: 声で検索するときに使います
    request_at: on_use
  - id: speech_recognition
    request_at: on_use
  - id: camera
    reason: 看板の文字を読んで検索・駐車場の柱番号を撮る・顔を上げて方向確認に使います
    request_at: on_use
  - id: notifications
    reason: 駐車位置の記録・オフライン地図の準備完了・到着を知らせます
    request_at: on_use

defaults:
  units: metric
  language: ja-JP
  coord_round_for_logs_m: 100       # 検索履歴に残す中心座標の丸め

data:
  db: michi.sqlite
  use_table_set: null               # 将来 geo_v1 に置き換える
  tables:
    places:        { cols: [id INTEGER PK, kind TEXT, mk_id TEXT, name TEXT, label TEXT, category TEXT, lat REAL, lon REAL, acc_m REAL, address TEXT, phone TEXT, url TEXT, note TEXT, source TEXT, created_at INT, updated_at INT, fetched_at INT, deleted_at INT], index: [[kind], [mk_id], [lat, lon]] }
    lists:         { cols: [id INTEGER PK, name TEXT, color TEXT, icon TEXT, sort_mode TEXT, created_at INT, deleted_at INT] }
    list_items:    { cols: [id INTEGER PK, list_id INT, place_id INT, note TEXT, position INT, added_at INT, visited_at INT], index: [[list_id, position], [place_id]], unique: [[list_id, place_id]] }
    media:         { cols: [id INTEGER PK, owner_table TEXT, owner_id INT, path TEXT, mime TEXT, bytes INT, taken_at INT, ocr_text TEXT, synced INT, on_device INT], index: [[owner_table, owner_id]] }
    search_history:{ cols: [id INTEGER PK, query TEXT, source TEXT, center_lat REAL, center_lon REAL, result_place_id INT, at INT], index: [[at]] }
    routes:        { cols: [id INTEGER PK, parent_route_id INT, origin_place_id INT, origin_lat REAL, origin_lon REAL, dest_place_id INT, dest_lat REAL, dest_lon REAL, transport TEXT, options_json TEXT, polyline TEXT, distance_m REAL, expected_s REAL, eta_only INT, status TEXT, error_code TEXT, provider TEXT, created_at INT], index: [[status], [dest_place_id]] }
    route_steps:   { cols: [id INTEGER PK, route_id INT, seq INT, instruction TEXT, maneuver TEXT, distance_m REAL, lat REAL, lon REAL, polyline TEXT], index: [[route_id, seq]] }
    trips:         { cols: [id INTEGER PK, route_id INT, transport TEXT, mode TEXT, dest_place_id INT, started_at INT, ended_at INT, result TEXT, actual_distance_m REAL, actual_s REAL, state_json TEXT, state_saved_at INT], index: [[started_at], [ended_at]] }
    trip_events:   { cols: [id INTEGER PK, trip_id INT, at INT, kind TEXT, data_json TEXT], index: [[trip_id, at]] }
    trip_points:   { cols: [id INTEGER PK, trip_id INT, at INT, lat REAL, lon REAL, acc_m REAL, speed REAL, course REAL, flag TEXT], index: [[trip_id, at]] }
    loc_points:    { cols: [id INTEGER PK, at INT, day TEXT, lat REAL, lon REAL, acc_m REAL, speed REAL, alt REAL, activity TEXT, source TEXT], index: [[day, at], [at]] }
    visits:        { cols: [id INTEGER PK, day TEXT, arrived_at INT, departed_at INT, lat REAL, lon REAL, radius_m REAL, place_id INT, name_guess TEXT, confidence REAL, corrected INT], index: [[day], [place_id], [arrived_at]] }
    segments:      { cols: [id INTEGER PK, day TEXT, start_at INT, end_at INT, from_visit_id INT, to_visit_id INT, activity TEXT, distance_m REAL, polyline TEXT, corrected INT], index: [[day], [start_at]] }
    privacy_zones: { cols: [id INTEGER PK, name TEXT, lat REAL, lon REAL, radius_m REAL, created_at INT] }
    offline_regions:{ cols: [id INTEGER PK, name TEXT, min_lat REAL, min_lon REAL, max_lat REAL, max_lon REAL, state TEXT, tiles_path TEXT, poi_path TEXT, bytes INT, sha256 TEXT, source_date TEXT, built_at INT, last_used_at INT] }
    shares:        { cols: [id INTEGER PK, what TEXT, ref_id INT, format TEXT, at INT] }
    pending_jobs:  { cols: [id INTEGER PK, kind TEXT, payload_json TEXT, created_at INT, tries INT, next_at INT], index: [[next_at]] }
    deletions:     { cols: [id INTEGER PK, table_name TEXT, row_id INT, range_json TEXT, at INT, synced INT] }
    monthly_stats: { cols: [month TEXT PK, json TEXT, computed_at INT] }
    ai_calls:      { cols: [id INTEGER PK, at INT, purpose TEXT, provider TEXT, chars_out INT, chars_in INT, cost_jpy REAL] }
    settings:      { cols: [key TEXT PK, value TEXT] }
    usage_stats:   { cols: [part_id TEXT PK, uses INT, last_used_at INT] }
  fts:
    places_fts: { source: places, cols: [name, label, address, note, category] }
  files:
    media_dir: media/
    offline_dir: offline/
  sync_to_pc:
    tables: [places, lists, list_items, media, routes, route_steps, trips, trip_events, trip_points, loc_points, visits, segments, privacy_zones, deletions, monthly_stats]
    exclude_from_cloud: all          # PC のみ。クラウドには送らない
    when: wifi_or_tailscale
    delete_on_device_after_ack: [trip_points, loc_points]   # 保持期間の後（5 章）
  retention:
    trip_points_days: 30
    loc_points_days_on_device: 90
    search_history_days: 180
    media_quota_mb: 300

inputs:
  gps:            { type: gps, profile: { idle: default, nav_walk: otherNavigation, nav_car: automotiveNavigation }, min_accuracy_m: 100 }
  heading:        { type: heading, filter_deg: 2 }
  motion_kind:    { type: activity }
  steps:          { type: pedometer }
  baro:           { type: barometer, relative: true }
  geofence_dest:  { type: region_enter_exit, radius_m: 150, max_regions: 4 }
  visits_os:      { type: visit_monitor*, enabled_if: settings.history_enabled }
  net:            { type: network_status* }
  battery:        { type: battery_status* }
  voice:          { type: speech, on_device: true, locale: ja-JP }
  cam_text:       { type: camera_text, camera: back, languages: [ja-JP, en-US], interval_ms: 300, stable_count: 3, min_confidence: 0.5, try_rotation: true, torch_button: true }
  cam_photo:      { type: camera_photo, camera: back }
  qr:             { type: barcode, symbologies: [qr] }
  touch_map:      { type: map_gesture*, from: map_main }

processing:
  search_suggest*: { in: [search_bar.text, gps], provider: platform, result_types: [address, poi], debounce_ms: 200 }
  place_search*:   { in: [search_bar.submit, map_main.region], provider: platform, max_results: 25, fallback: local_search }
  local_search*:   { in: [search_bar.submit], fts: places_fts, extra_fts_from: offline_regions.poi_path }
  poi_search*:     { in: [category_chips.selected, map_main.region], categories: [cafe, restaurant, convenience_store, parking, restroom, atm, ev_charger, train_station], widen_once: true }
  geocode*:        { in: [map_main.long_press, search_bar.submit], reverse: true, forward: true }
  ai_rank:         { type: ask_claude, in: [place_search.results, search_bar.text], send_fields: [name, category, distance_m], never_send: [lat, lon, history], output_schema: { order: [int], reason: [string] }, label: AI の推測, enabled_if: search_bar.is_natural_language }
  route*:          { in: [route_request], provider: platform, transports: [walking, automobile, transit], alternates: true, transit_fallback: eta_then_handoff, cycling_fallback: walking, toll: user, highway: user, reroute_min_interval_s: 60 }
  gps_quality*:    { in: [gps, steps, heading], reject_accuracy_m: 40, max_speed_mps: { walking: 3.0, automobile: 50 }, dead_reckoning: { max_s: 60, snap_to_route: true } }
  smooth_pos:      { type: smooth, in: [gps_quality.out], method: kalman_2d, process_noise: 1.5 }
  route_tracker*:  { in: [smooth_pos.out, routes.active], rate_hz: 1, off_route: { walking: { dist_m: 30, good_points: 4, min_s: 10 }, automobile: { dist_m: 40, good_points: 3, min_s: 5 } }, announce_at_m: { walking: [50, 10], automobile: [1000, 300, 30] }, arrive: { radius_m: 25, slow_mps: 1.0, slow_s: 10, remaining_m: 15 } }
  eta_blend*:      { in: [route_tracker.remaining_m, smooth_pos.speed, routes.expected_s], weight_live: 0.6 }
  nav:             { type: state_machine, states: [idle, preview, navigating, offline_nav, power_save, arrived, interrupted], persist: { table: trips, column: state_json, every_s: 10 },
                     transitions: [
                       { from: idle, on: route_selected, to: preview },
                       { from: preview, on: start_pressed, to: navigating, do: [bg_location.start, live_activity.start, speak.start] },
                       { from: navigating, on: net.offline, to: offline_nav },
                       { from: offline_nav, on: net.online, to: navigating, do: [pending_jobs.run] },
                       { from: [navigating, offline_nav], on: battery.below_20, to: power_save, ask: true },
                       { from: [navigating, offline_nav, power_save], on: route_tracker.off_route, do: [route.reroute] },
                       { from: [navigating, offline_nav, power_save], on: route_tracker.arrived, to: arrived, do: [speak.arrived, live_activity.end_after_120s, bg_location.stop] },
                       { from: [navigating, offline_nav, power_save], on: stop_pressed, to: idle, do: [bg_location.stop, live_activity.end] },
                       { from: arrived, after_s: 30, to: idle },
                       { from: '*', on: app.relaunch_with_open_trip, to: interrupted, if: 'now - trips.state_saved_at < 1800' } ] }
  parking_detector*: { in: [motion_kind, gps], car_min_s: 180, walk_confirm_s: 30, enabled_if: settings.parking_auto }
  visit_builder*:  { in: [visits_os, gps, motion_kind], enabled_if: settings.history_enabled, min_stay_s: 300, merge_radius_m: 100, name_from: [places, reverse_geocode], privacy_zones: privacy_zones }
  segment_builder*: { in: [visit_builder.out, loc_points, motion_kind], simplify_m: 10 }
  month_stats:     { type: aggregate, schedule: 'monthly 1 06:00', from: [segments, visits, list_items], to: monthly_stats }
  history_query:   { type: ask_on_device_llm, in: [voice.text], output_schema: { from: date, to: date, area: string, kind: string }, then: sql_template.visits_lookup, cloud_fallback: { provider: claude, send_fields: [name, day], confirm: true } }
  ocr_parking:     { type: filter, in: [cam_photo.text], regex: '[A-Z]?\\d{1,2}[-‐ー]\\d{1,3}' }
  ar_alignment*:   { in: [heading, gps, motion], min_heading_accuracy_deg: 20, geo_tracking: auto, misaligned_deg: 30 }

outputs:
  speak:          { type: speech_out, voice: ja-JP, duck_others: true, mode: voice_prompt }
  haptic:         { type: vibration, patterns: { right: short2, left: long1, arrive: success } }
  notify:         { type: notification }
  save_place:     { type: save, table: places, also: list_items }
  pin:            { type: map_pin, layer: list_pins, color_from: lists.color }
  share:          { type: share_sheet*, formats: [text, apple_maps_url, geo_uri, geojson, gpx] }
  open_external:  { type: open_external_maps*, transport_from: route_request.transport }
  live_activity:  { type: live_activity*, fields: [maneuver_icon, instruction, distance_m, eta, remaining_min], update_min_s: 10 }
  bg_location:    { type: background_location_session* }
  ar_arrow:       { type: ar_place, model: shared://arrow_v1.usdz, anchor: ar_alignment.out }
  torch:          { type: light }
  to_pc:          { type: send_to_pc, tables: data.sync_to_pc.tables }
  offline_pack*:  { type: pc_job, job: build_offline_region, in: [offline_regions.new], out: [offline_regions.ready], wifi_only: true, verify: sha256 }

screens:
  map_home:
    layout: map_with_sheet
    parts:
      - { id: map_main, type: map, style_from: settings.map_style, show: [user_location, compass, scale, pois], layers: [list_pins, search_pins, route_lines, history_line], select: place_card, long_press: dropped_pin_card, follow_button: true }
      - { id: search_bar, type: search, placeholder: 場所・住所を検索, accessories: [voice, camera_text], suggestions_from: search_suggest, recent_from: search_history }
      - { id: offline_banner, type: banner, when: net.offline, text: オフライン（保存した場所と持ち出した経路は使えます） }
      - { id: location_denied_banner, type: banner, when: 'permission.location != granted', text: 現在地は使えません, action: open_settings, max_per_day: 1 }
      - { id: main_sheet, type: bottom_sheet, detents: [120, medium, large], tabs: [saved, nearby, history, offline] }
  saved:
    parts:
      - { id: home_work_row, type: card_row, items: [places.kind=home, places.kind=work, places.kind=parking] }
      - { id: lists_list, type: list, from: lists, row: { title: name, icon: icon, tint: color, count: list_items }, on_tap: list_detail, add_button: true }
  list_detail:
    parts:
      - { id: list_items_view, type: list, from: list_items, join: places, sort_options: [position, distance, added_at, unvisited_first], swipe: [remove, mark_visited], on_tap: place_card }
      - { id: list_share, type: button, label: 共有, action: share }
  nearby:
    parts:
      - { id: category_chips, type: chips, from: processing.poi_search.categories }
      - { id: nearby_results, type: list, from: poi_search.results, row: { title: name, subtitle: category, trailing: distance_m }, on_tap: place_card }
      - { id: search_here, type: button, label: この辺で探す, when: map_main.region_changed }
  place_card:
    parts:
      - { id: place_header, type: card, fields: [name, category, distance_m, address] }
      - { id: place_actions, type: button_row, buttons: [{ label: 経路, action: route_preview }, { label: 保存, action: save_place }, { label: 共有, action: share }, { label: 電話, action: call, when: phone }, { label: サイト, action: open_url, when: url }] }
      - { id: place_note, type: form, fields: [note, label], when: saved }
      - { id: place_photos, type: photo_grid, from: media, add_from: [cam_photo, photo_library] }
      - { id: place_visits, type: list, from: visits, when: settings.history_enabled, limit: 5 }
  route_preview:
    parts:
      - { id: od_fields, type: form, fields: [origin, destination], origin_default: current_location }
      - { id: route_mode_tabs, type: tabs, options: [walking, automobile, transit] }
      - { id: route_options, type: form, when: 'route_mode_tabs == automobile', fields: [avoid_tolls, avoid_highways] }
      - { id: route_cards, type: card_list, from: route.results, fields: [expected_s, distance_m, eta] }
      - { id: transit_note, type: card, when: 'route.eta_only', text: 所要時間は目安です。乗換の詳細は標準の地図で開けます, button: { label: 標準の地図で開く, action: open_external } }
      - { id: start_button, type: button, label: 出発, action: nav.start_pressed, when: 'route_mode_tabs != transit && route.has_polyline' }
      - { id: carry_offline, type: button, label: 経路を持ち出す, action: save_route_offline }
  navigation:
    keep_screen_on: false
    parts:
      - { id: nav_banner, type: card, style: large, font_scale: 1.4, fields: [maneuver_icon, instruction, next_distance_m] }
      - { id: nav_map, type: map, follow: heading, layers: [route_lines] }
      - { id: nav_footer, type: card, fields: [remaining_min, remaining_m, eta], buttons: [{ label: 終了, action: nav.stop_pressed }, { label: 到着予定を共有, action: share_eta }] }
      - { id: lookup_button, type: button, icon: camera.viewfinder, label: 顔を上げる, action: open_ar, auto_on_pitch_up: true, disabled_when: 'battery < 10' }
      - { id: power_save_view, type: card, when: 'nav == power_save', style: black, fields: [maneuver_icon, instruction, next_distance_m] }
  ar_view:
    parts:
      - { id: ar_main, type: ar, session: ar_alignment, place: [ar_arrow], hint_when_misaligned: 端末を 8 の字に動かしてください, close_on_pitch_down: true }
  camera_text:
    parts:
      - { id: cam_view, type: camera_view, source: cam_text, overlay: text_boxes }
      - { id: cam_candidates, type: list, from: cam_text.candidates, on_tap: search_bar.submit }
  history:
    when: settings.history_enabled
    parts:
      - { id: day_picker, type: calendar, marks_from: visits.day }
      - { id: day_map, type: map, layers: [history_line, visit_pins] }
      - { id: timeline, type: list, from: [visits, segments], interleave_by: time, swipe: [correct_place, delete] }
      - { id: month_card, type: card, from: monthly_stats }
      - { id: month_chart, type: chart, kind: bar, x: day, y: walk_km, from: segments }
      - { id: history_controls, type: form, fields: [history_enabled, pause_until, privacy_zones_edit, delete_range] }
  offline:
    parts:
      - { id: region_list, type: list, from: offline_regions, row: { title: name, subtitle: state, trailing: bytes }, swipe: [delete, refresh] }
      - { id: region_draw, type: map, mode: draw_rect, estimate_bytes: true, action: offline_pack }
      - { id: offline_map, type: free_view*, engine: webview, bundle: shared://maplibre_pmtiles_v1, inputs: [smooth_pos, routes.active, places], when: 'net.offline && region_covers(current_location)', attribution: © OpenStreetMap contributors }

scripts:
  - id: import_saved_places
    engine: javascriptcore
    in: { file: [geojson, kml, csv] }
    out: { rows: places }
    reason: 他アプリの書き出し形式はばらばらで、部品にするほど頻度が無い
  - id: export_gpx
    engine: javascriptcore
    in: { rows: [segments, loc_points, trip_points] }
    out: { file: gpx }
    reason: 書き出し形式。使う回数が増えたら正式な「書き出し」部品へ昇格

schedules:
  - { id: purge_old, cron: 'daily 03:30', do: [retention.apply] }
  - { id: sync_pc, on: [wifi_connected, charging], do: [to_pc] }
  - { id: monthly, cron: 'monthly 1 06:00', do: [month_stats] }
  - { id: refetch_places, cron: 'weekly sun 04:00', do: [refresh_saved_places_metadata], network: wifi }
  - { id: retry_jobs, on: [net.online], do: [pending_jobs.run] }

recording:
  channels: [camera_back_720p10, mic, gps, heading, imu_100hz, baro, steps, motion_kind, touch, screen_state, nav.state, route_tracker.out, speak.text]
  label_phrases: { 曲がった: turn_done, 着いた: arrived_truth, 間違い: false_alarm, 高架下: gps_hard, 地下: gps_none }

tests:
  - { id: T1_no_false_offroute, replay: tag:urban_walk, assert: 'count(trip_events.kind=off_route where label!=real_off) == 0' }
  - { id: T2_arrival_timing, replay: tag:walk_arrive, assert: 'abs(arrived.at - label.arrived_truth.at) <= 8s' }
  - { id: T3_announce_before_turn, replay: tag:urban_walk, assert: 'all(turn_done.at - announce.at between 5s and 40s)' }
  - { id: T4_real_offroute_detect, replay: tag:wrong_turn, assert: 'off_route.at - label.wrong_turn.at <= 20s' }
  - { id: T5_parking, replay: tag:car_then_walk, assert: 'distance(parking, label.parked) <= 30m' }
  - { id: T6_ar_heading, replay: tag:ar_check, assert: 'p90(abs(arrow_bearing - label.true_bearing)) <= 20deg' }
  - { id: T7_ocr_sign, replay: tag:signs, assert: 'top3_contains(label.sign_text) >= 0.8' }
  - { id: T8_visits, replay: tag:history_day, assert: 'visit_recall >= 0.9 && visit_precision >= 0.9' }
```

---

## 5. データベース設計

### 5.1 方針

- 1 小アプリ = 1 SQLite ファイル（`apps/michi/michi.sqlite`）。WAL モード。外部キー有効。
- 時刻はすべて UNIX ミリ秒の整数（`INTEGER`）。日付で引く表は `day TEXT`（端末のタイムゾーンで `YYYY-MM-DD`）を冗長に持つ（旅行で時差がある時は記録時のタイムゾーンを `data_json` に残す）。
- 座標は WGS84 の度（`REAL`）。経路の線は Google Encoded Polyline 形式（精度 1e-5、約 1 m）の文字列。
- 論理削除は `deleted_at`（保存場所・リスト）。位置履歴は **物理削除**（消したら本当に消える）＋ PC 同期用の墓標 `deletions`。
- 位置履歴の表（`loc_points`, `visits`, `segments`）は `history_enabled=0` の間は書かない。

### 5.2 CREATE TABLE

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 保存した場所・ピン・自宅・職場・駐車位置・訪問先の名前の元
CREATE TABLE places (
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('poi','pin','home','work','parking','parking_old','visit_place')),
  mk_id       TEXT,                 -- MKMapItem.Identifier の rawValue（Android は place id）。無い場合 NULL
  name        TEXT,
  label       TEXT,                 -- 本人がつけた呼び名
  category    TEXT,                 -- MKPointOfInterestCategory の rawValue
  lat         REAL NOT NULL,
  lon         REAL NOT NULL,
  acc_m       REAL,                 -- 駐車位置など、測位由来の時の精度
  address     TEXT,
  phone       TEXT,
  url         TEXT,
  note        TEXT,
  source      TEXT,                 -- 'search' 'map_tap' 'long_press' 'camera' 'import' 'auto'
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  fetched_at  INTEGER,              -- 地図サービスから詳細を取った時刻（週 1 で取り直す）
  deleted_at  INTEGER
);
CREATE INDEX idx_places_kind   ON places(kind) WHERE deleted_at IS NULL;
CREATE INDEX idx_places_mk     ON places(mk_id);
CREATE INDEX idx_places_latlon ON places(lat, lon);
CREATE UNIQUE INDEX uq_places_home_work ON places(kind) WHERE kind IN ('home','work','parking') AND deleted_at IS NULL;

CREATE VIRTUAL TABLE places_fts USING fts5(name, label, address, note, category, content='places', content_rowid='id', tokenize='trigram');
-- trigram で日本語の部分一致。places への INSERT/UPDATE/DELETE で同期するトリガーを 3 本置く（省略）

CREATE TABLE lists (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  color      TEXT NOT NULL DEFAULT 'teal',
  icon       TEXT NOT NULL DEFAULT 'star',     -- SF Symbols 名（Android は対応表で Material Symbols に）
  sort_mode  TEXT NOT NULL DEFAULT 'position',
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE list_items (
  id         INTEGER PRIMARY KEY,
  list_id    INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  place_id   INTEGER NOT NULL REFERENCES places(id),
  note       TEXT,
  position   INTEGER NOT NULL,
  added_at   INTEGER NOT NULL,
  visited_at INTEGER,
  UNIQUE (list_id, place_id)
);
CREATE INDEX idx_list_items_list  ON list_items(list_id, position);
CREATE INDEX idx_list_items_place ON list_items(place_id);

CREATE TABLE media (
  id          INTEGER PRIMARY KEY,
  owner_table TEXT NOT NULL,          -- 'places' など
  owner_id    INTEGER NOT NULL,
  path        TEXT NOT NULL,          -- apps/michi/media/... の相対パス
  mime        TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  taken_at    INTEGER,
  ocr_text    TEXT,
  synced      INTEGER NOT NULL DEFAULT 0,   -- 1 = PC に控えあり（端末から消してよい）
  on_device   INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_media_owner ON media(owner_table, owner_id);

CREATE TABLE search_history (
  id              INTEGER PRIMARY KEY,
  query           TEXT NOT NULL,
  source          TEXT NOT NULL,      -- 'typed' 'voice' 'camera' 'category' 'qr'
  center_lat      REAL,               -- 100 m に丸める
  center_lon      REAL,
  result_place_id INTEGER REFERENCES places(id),
  at              INTEGER NOT NULL
);
CREATE INDEX idx_search_at ON search_history(at);

CREATE TABLE routes (
  id              INTEGER PRIMARY KEY,
  parent_route_id INTEGER REFERENCES routes(id),   -- 再計算の元
  origin_place_id INTEGER REFERENCES places(id),
  origin_lat      REAL, origin_lon REAL,
  dest_place_id   INTEGER REFERENCES places(id),
  dest_lat        REAL NOT NULL, dest_lon REAL NOT NULL,
  transport       TEXT NOT NULL CHECK (transport IN ('walking','automobile','transit','cycling')),
  options_json    TEXT,              -- {"avoid_tolls":true,"departure":...}
  polyline        TEXT,              -- NULL = 線なし（交通機関の ETA のみ等）
  distance_m      REAL,
  expected_s      REAL,
  eta_only        INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL CHECK (status IN ('candidate','active','done','carried','failed','discarded')),
  error_code      TEXT,
  provider        TEXT NOT NULL,     -- 'mapkit' 'gtfs_pc' 'google_routes' 'osrm_pc'
  created_at      INTEGER NOT NULL
);
CREATE INDEX idx_routes_status ON routes(status);
CREATE INDEX idx_routes_dest   ON routes(dest_place_id);

CREATE TABLE route_steps (
  id          INTEGER PRIMARY KEY,
  route_id    INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  instruction TEXT NOT NULL,
  maneuver    TEXT,                  -- 'right' 'left' 'straight' 'arrive' ...（文から推定）
  distance_m  REAL NOT NULL,
  lat         REAL NOT NULL,         -- 曲がり角の座標
  lon         REAL NOT NULL,
  polyline    TEXT,
  UNIQUE (route_id, seq)
);

CREATE TABLE trips (
  id                INTEGER PRIMARY KEY,
  route_id          INTEGER REFERENCES routes(id),
  transport         TEXT NOT NULL,
  mode              TEXT NOT NULL DEFAULT 'internal',  -- 'internal' 'external'
  dest_place_id     INTEGER REFERENCES places(id),
  started_at        INTEGER NOT NULL,
  ended_at          INTEGER,
  result            TEXT,            -- 'arrived' 'arrived_geofence' 'stopped' 'interrupted'
  actual_distance_m REAL,
  actual_s          REAL,
  state_json        TEXT,            -- 再開用（指示番号・残り距離・最後の位置）
  state_saved_at    INTEGER
);
CREATE INDEX idx_trips_started ON trips(started_at);
CREATE INDEX idx_trips_open    ON trips(ended_at) WHERE ended_at IS NULL;

CREATE TABLE trip_events (
  id        INTEGER PRIMARY KEY,
  trip_id   INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  at        INTEGER NOT NULL,
  kind      TEXT NOT NULL,           -- start maneuver_announced off_route rerouted gps_degraded offline_start offline_end power_save_on ar_opened ar_misaligned handoff arrived
  data_json TEXT
);
CREATE INDEX idx_trip_events ON trip_events(trip_id, at);

CREATE TABLE trip_points (
  id      INTEGER PRIMARY KEY,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  at      INTEGER NOT NULL,
  lat REAL NOT NULL, lon REAL NOT NULL,
  acc_m REAL, speed REAL, course REAL,
  flag    TEXT                      -- NULL=採用 'rejected' 'dead_reckoned'
);
CREATE INDEX idx_trip_points ON trip_points(trip_id, at);

-- ここから位置履歴（history_enabled=1 の時だけ書く）
CREATE TABLE loc_points (
  id       INTEGER PRIMARY KEY,
  at       INTEGER NOT NULL,
  day      TEXT NOT NULL,
  lat REAL NOT NULL, lon REAL NOT NULL,
  acc_m REAL, speed REAL, alt REAL,
  activity TEXT,                    -- walking running cycling automotive stationary unknown
  source   TEXT NOT NULL            -- 'live' 'significant' 'visit' 'trip'
);
CREATE INDEX idx_loc_day ON loc_points(day, at);
CREATE INDEX idx_loc_at  ON loc_points(at);

CREATE TABLE visits (
  id          INTEGER PRIMARY KEY,
  day         TEXT NOT NULL,
  arrived_at  INTEGER NOT NULL,
  departed_at INTEGER,              -- 滞在中は NULL
  lat REAL NOT NULL, lon REAL NOT NULL,
  radius_m    REAL,
  place_id    INTEGER REFERENCES places(id),
  name_guess  TEXT,
  confidence  REAL,
  corrected   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_visits_day     ON visits(day);
CREATE INDEX idx_visits_place   ON visits(place_id);
CREATE INDEX idx_visits_arrived ON visits(arrived_at);

CREATE TABLE segments (
  id            INTEGER PRIMARY KEY,
  day           TEXT NOT NULL,
  start_at      INTEGER NOT NULL,
  end_at        INTEGER NOT NULL,
  from_visit_id INTEGER REFERENCES visits(id) ON DELETE SET NULL,
  to_visit_id   INTEGER REFERENCES visits(id) ON DELETE SET NULL,
  activity      TEXT,               -- walking automotive train unknown
  distance_m    REAL,
  polyline      TEXT,               -- 10 m で間引いた線
  corrected     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_segments_day   ON segments(day);
CREATE INDEX idx_segments_start ON segments(start_at);

CREATE TABLE privacy_zones (
  id INTEGER PRIMARY KEY, name TEXT, lat REAL NOT NULL, lon REAL NOT NULL,
  radius_m REAL NOT NULL CHECK (radius_m BETWEEN 100 AND 2000), created_at INTEGER NOT NULL
);

CREATE TABLE offline_regions (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  min_lat REAL NOT NULL, min_lon REAL NOT NULL, max_lat REAL NOT NULL, max_lon REAL NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('requested','building','transferring','ready','stale','failed')),
  tiles_path TEXT, poi_path TEXT, bytes INTEGER, sha256 TEXT,
  source_date TEXT,                 -- OSM 抽出の日付
  built_at INTEGER, last_used_at INTEGER
);

CREATE TABLE shares (id INTEGER PRIMARY KEY, what TEXT NOT NULL, ref_id INTEGER, format TEXT NOT NULL, at INTEGER NOT NULL);

CREATE TABLE pending_jobs (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, payload_json TEXT,
  created_at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL
);
CREATE INDEX idx_jobs_next ON pending_jobs(next_at);

CREATE TABLE deletions (
  id INTEGER PRIMARY KEY, table_name TEXT NOT NULL, row_id INTEGER, range_json TEXT,
  at INTEGER NOT NULL, synced INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE monthly_stats (month TEXT PRIMARY KEY, json TEXT NOT NULL, computed_at INTEGER NOT NULL);

CREATE TABLE ai_calls (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, purpose TEXT NOT NULL, provider TEXT NOT NULL,
  chars_out INTEGER, chars_in INTEGER, cost_jpy REAL
);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE usage_stats (part_id TEXT PRIMARY KEY, uses INTEGER NOT NULL DEFAULT 0, last_used_at INTEGER);
```

`settings` の主なキー: `follow_mode`, `map_style`, `history_enabled`, `history_paused_until`, `keep_trip_track`, `parking_auto`, `voice_guidance`, `haptic_guidance`, `onboarding_done`, `last_camera`, `last_sheet`, `units`。

### 5.3 ファイル領域に置くもの

| 場所 | 中身 | 大きさの目安 | 表からの参照 |
|---|---|---|---|
| `apps/michi/michi.sqlite` | 上の全表 | 位置履歴 1 年で 30〜60 MB（10 秒間隔×移動中のみ、間引き後） | — |
| `apps/michi/media/*.heic` | 駐車場の柱・場所の写真 | 1 枚 1〜2 MB。上限 300 MB | `media.path` |
| `apps/michi/offline/<region_id>/tiles.pmtiles` | OSM ベクトル地図 | 20 km 四方で 20〜60 MB | `offline_regions.tiles_path` |
| `apps/michi/offline/<region_id>/poi.sqlite` | 範囲内の POI（名前・カテゴリ・座標、FTS5） | 1〜5 MB | `offline_regions.poi_path` |
| `recordings/*.mcap`（土台共通） | 録画 | 30 分で約 400 MB（720p10 の H.265＋センサー） | 土台 `recordings` |
| 共有ライブラリ（土台共通） | 矢印の 3D（`arrow_v1.usdz`）、MapLibre と pmtiles の JS 一式（`maplibre_pmtiles_v1`、約 1 MB） | — | 定義の `shared://` |

MapKit の地図画像は OS が管理するキャッシュで、アプリから保存・持ち出しはしない（利用規約上も地図画像の保存はしない）。

### 5.4 PC への同期方針

- 経路: Wi-Fi または Tailscale で PC 常駐に届く時。充電中を優先。
- 単位: 表ごとに `rowid` と `updated_at` の差分。削除は `deletions` の墓標で伝える。PC は `michi_mirror.sqlite` に同じ形で持つ。
- 衝突: 端末が正。PC 側で編集はしない（PC の Claude が直したい時は MCP 経由で端末に命令を送る）。
- 写真: PC が受け取ったら `media.synced=1`。端末の容量上限（300 MB）を超えたら古い順に端末から消し `on_device=0`、開いた時に PC から取り戻す（Wi-Fi 時のみ、なければ「PC にあります」と表示）。
- 位置履歴: 90 日を過ぎた `loc_points` は PC に控えがあることを確かめてから端末から消す。`visits` と `segments` は端末に残す（軽いので）。
- **クラウドには一切送らない**（同期の対象は自分の PC だけ）。

### 5.5 保持期間

| 表・ファイル | 端末 | PC | 理由 |
|---|---|---|---|
| `places`, `lists`, `list_items` | 無期限（削除まで） | 無期限 | 本人の資産 |
| `search_history` | 180 日 | 送らない | 価値が低く、行動が分かる |
| `routes`（candidate/failed） | 7 日 | 送らない | 使い捨て |
| `routes`（done/carried）, `route_steps` | 90 日 | 無期限 | 試験の再現 |
| `trips`, `trip_events` | 1 年 | 無期限 | 振り返り・所要時間の補正 |
| `trip_points` | 30 日 | 無期限（録画試験に使う） | 細かい位置 |
| `loc_points` | 90 日 | 無期限（本人が消したら消す） | 細かい位置 |
| `visits`, `segments` | 無期限 | 無期限 | 振り返りの本体 |
| `media` | 300 MB まで | 無期限 | — |
| `offline_regions` ファイル | 最後に使って 60 日で「消しますか」と聞く | PC は元の OSM 抽出から作り直せるので持たない | 容量 |
| `ai_calls` | 1 年 | 無期限 | 費用の把握 |
| 録画 | PC 送信後に消す | 本人が消すまで | CONCEPT のとおり |

---

## 6. 必要な部品の一覧

### 6.1 既存の案にある部品（CONCEPT.md 2 章）でまかなえるもの

| 層 | 部品 | この地図アプリでの使い方 |
|---|---|---|
| 入力 | GPS | 現在地・案内・履歴。プロファイル（通常・徒歩案内・車案内）の設定が要る |
| 入力 | 方位 | 地図の向き追従、AR 矢印 |
| 入力 | 加速度・ジャイロ・地磁気 | AR の姿勢、端末を立てた検出 |
| 入力 | 気圧 | 駐車場の階の目安 |
| 入力 | 歩数 | GPS が無い時の推定前進 |
| 入力 | 移動の種類 | 駐車検出、履歴の手段 |
| 入力 | カメラ（後）・文字認識・バーコード | 看板検索、柱番号、QR |
| 入力 | マイク・音声認識 | 声で検索、録画の正解ラベル |
| 入力 | 場所に入った/出た | 外部案内の到着、場所リマインダー |
| 入力 | 写真ライブラリ | 場所に写真を付ける |
| 入力 | タイマー | 月次集計・掃除 |
| 処理 | なめらかにする | 位置の平滑化（カルマン） |
| 処理 | 距離・速度の計算 | 残り距離・実速度 |
| 処理 | 状態の切り替え（状態機械） | `nav` |
| 処理 | 集計 | 月のまとめ |
| 処理 | フィルタ・しきい値 | 柱番号の正規表現、精度で捨てる |
| 処理 | Claude/Gemini に聞く | 自然文検索の並べ替え（任意） |
| 出力 | 画面表示・読み上げ・振動・通知・保存・PC に送る・ライト | 案内・到着・駐車・同期 |
| 出力 | 地図にピン | リストのピン |
| 出力 | AR で物を置く | 進む方向の矢印 |
| 画面 | 地図・検索欄・リスト・カード・ボタン・タブ・入力フォーム・写真グリッド・カレンダー表示・グラフ・カメラ映像・AR 表示 | 全画面 |

### 6.2 新しく必要な部品

| 部品 | 層 | 入力 | 出力 | 設定値 | 実装（iOS / Android） |
|---|---|---|---|---|---|
| `search_suggest` 検索候補 | 処理 | 入力中の文字、現在地または地図範囲 | 候補（題名・副題・種類）の列 | `result_types`, `debounce_ms`, `region` | `MKLocalSearchCompleter` / Places Autocomplete（New）または Photon(PC) |
| `place_search` 場所検索 | 処理 | 検索語または候補、範囲 | 場所の列（名前・カテゴリ・座標・住所・電話・URL・場所 ID） | `max_results`, `result_types`, `fallback` | `MKLocalSearch` / Places Text Search（New）または Nominatim(PC) |
| `poi_search` 周辺カテゴリ検索 | 処理 | カテゴリ、範囲 | 場所の列 | `categories`, `widen_once` | `MKLocalPointsOfInterestRequest` / Places Nearby Search（New） |
| `local_search` 端末内検索 | 処理 | 検索語 | 場所の列 | `fts`, 追加の POI ファイル | SQLite FTS5（trigram） |
| `geocode` 住所⇔座標 | 処理 | 座標または住所文字列 | 住所・場所 | `reverse`, `forward` | `MKReverseGeocodingRequest` / `MKGeocodingRequest`（iOS 26。それ以前は `CLGeocoder`） / Android `Geocoder`（端末によって無い）または Geocoding API |
| `route` 経路計算 | 処理 | 出発・到着・手段・条件・時刻 | 経路の列（線・曲がり角・距離・時間）または ETA のみ・失敗 | `transports`, `alternates`, `transit_fallback`, `cycling_fallback`, `toll`, `highway`, `reroute_min_interval_s`, `provider` | `MKDirections` / Routes API `computeRoutes` または OSRM・Valhalla(PC) |
| `route_tracker` 経路追従 | 処理 | 平滑化した位置、有効な経路 | 経路上の位置・残り距離・次の指示・指示を読むべき合図・外れ・到着 | `off_route.*`, `announce_at_m.*`, `arrive.*`, `rate_hz` | 自前（線分への射影。両 OS 共通ロジック。スクリプトでなく正式部品で書くべき中核） |
| `gps_quality` 位置の品質判定 | 処理 | GPS、歩数、方位、経路 | 採用した位置・捨てた位置・推定前進の位置・品質の状態 | `reject_accuracy_m`, `max_speed_mps`, `dead_reckoning` | 自前 |
| `eta_blend` 到着予想の合成 | 処理 | 残り距離、実速度、計画値 | 到着予想時刻 | `weight_live` | 自前 |
| `parking_detector` 駐車検出 | 処理 | 移動の種類、GPS | 駐車位置の事象 | `car_min_s`, `walk_confirm_s` | 自前＋`CMMotionActivityManager` / Activity Recognition Transition API |
| `visit_builder` 訪問の組立 | 処理 | OS の訪問、GPS、移動の種類、記録しない円 | `visits` 行 | `min_stay_s`, `merge_radius_m`, `name_from` | `CLLocationManager.startMonitoringVisits` / 自前の滞在判定（Android に訪問 API は無い） |
| `segment_builder` 移動区間の組立 | 処理 | 訪問、位置点、移動の種類 | `segments` 行 | `simplify_m` | Douglas-Peucker |
| `ar_alignment` AR の位置合わせ | 処理 | 方位、GPS、姿勢 | AR 空間の真北と原点、品質 | `min_heading_accuracy_deg`, `geo_tracking`, `misaligned_deg` | `ARGeoTrackingConfiguration` / `ARWorldTrackingConfiguration(.gravityAndHeading)` / ARCore Geospatial API（VPS） |
| `visit_monitor` OS の訪問監視 | 入力 | — | 到着・出発 | — | 上記 |
| `network_status` 回線状態 | 入力 | — | online/offline/高価な回線 | — | `NWPathMonitor` / `ConnectivityManager.NetworkCallback` |
| `battery_status` 電池 | 入力 | — | 残量・充電中・低電力 | 通知のしきい値 | `UIDevice.batteryLevel`, `isLowPowerModeEnabled` / `BatteryManager`, `PowerManager.isPowerSaveMode` |
| `map_gesture` 地図の操作 | 入力 | 地図部品 | 長押し座標・範囲変更・選択 | — | MapKit for SwiftUI の `onMapCameraChange`, `MapReader` / Maps Compose |
| `share_sheet` 共有 | 出力 | 場所・経路・リスト・文 | OS の共有シート | `formats` | `ShareLink` / `Intent.ACTION_SEND` |
| `open_external_maps` 外部地図への引き渡し | 出力 | 出発・到着・手段 | 別アプリが開く | — | `MKMapItem.openMaps(with:launchOptions:)` / `geo:` か `google.navigation:` の Intent |
| `live_activity` ロック画面の継続表示 | 出力 | 案内の状態 | ロック画面・Dynamic Island | `fields`, `update_min_s` | ActivityKit（Widget Extension は土台に 1 つ、小アプリは中身だけ差す） / Android 16 の Live Updates（進捗型通知 `Notification.ProgressStyle`）または前景サービス通知 |
| `background_location_session` 背景位置 | 出力（状態） | 開始・停止 | 背景で位置が続く | — | `CLBackgroundActivitySession` / 前景サービス（`foregroundServiceType="location"`） |
| `pc_job`（`offline_pack` ほか） | 出力 | 依頼内容 | PC で作ったファイル | `job`, `wifi_only`, `verify` | 土台の PC 依頼の仕組み（MCP「追加データを頼む」の逆向き版） |
| `free_view`（オフライン地図） | 画面 | 位置・経路・場所 | WebView の地図 | `bundle`, `inputs`, `attribution` | 自由画面部品（逃げ道）として使う。6.3 |
| `bottom_sheet` 引き出しシート | 画面 | — | 3 段のシート | `detents`, `tabs` | `presentationDetents` / `BottomSheetScaffold` |
| `chips` チップ列 | 画面 | 選択肢 | 選択 | — | SwiftUI / Compose の `FilterChip` |
| `banner` 帯 | 画面 | 条件 | 帯表示 | `max_per_day` | — |

### 6.3 逃げ道が必要な所とその理由

| 所 | 逃げ道 | 理由 | 昇格の見込み |
|---|---|---|---|
| オフライン地図の描画 | 自由画面部品（WebView＋MapLibre GL JS＋pmtiles） | MapKit に他社用の事前ダウンロードが無い。ネイティブの MapLibre Native を土台に入れると重い（数 MB〜十数 MB）ので、まず WebView で試す | 他のペルソナ（登山・ランニング等）でも要るなら「オフライン地図」部品に昇格し、ネイティブ MapLibre に |
| 保存場所の取り込み | スクリプト部品 `import_saved_places` | 他アプリの書き出し形式がばらばら。1 回きりの作業 | 低い |
| GPX/GeoJSON 書き出し | スクリプト部品 `export_gpx` | 形式の組み立てだけ | 中（ランニング系でも要る → 「書き出し」部品に） |
| 他社地図の共有 URL の解釈 | スクリプト部品（`@lat,lon` や `q=` を抜く正規表現） | 形式が頻繁に変わる。短縮 URL の展開は HTTP リダイレクトを追う必要があり、スクリプトの箱では通信不可なので「展開は土台、解釈はスクリプト」に分ける | 低い |
| 乗換経路（GTFS） | PC 側の処理（OpenTripPlanner 等）を `pc_job` で呼ぶ | 端末に時刻表と経路探索を載せるのは重すぎる | 中 |

`route_tracker` と `gps_quality` は逃げ道（スクリプト）で書きたくなるが、1 Hz で背景でも動き、電池と遅延に効く中核なので **最初から正式部品** にする。

---

## 7. 試験: 録画で確かめる項目と合格基準

録画は場面 E のやり方で集める。録画の種類（タグ）ごとに最低本数を決める。

| ID | 確かめること | 必要な録画（タグ・本数） | 合格基準 |
|---|---|---|---|
| T1 | ビル街・高架下で誤った「経路を外れました」を言わない | `urban_walk`（新宿・金沢駅前など高層の街、各 20 分）× 5 本 | 誤った外れ案内 0 回（全 5 本） |
| T2 | 到着の判定が適切 | `walk_arrive` × 20 回（店の入口で「着いた」） | 正解との差が ±8 秒以内が 18/20 以上。早すぎ（入口の 25 m 手前で到着扱い）0 回 |
| T3 | 曲がり角の読み上げが早すぎ・遅すぎない（徒歩） | `urban_walk` の曲がり角すべて（最低 40 か所） | 「曲がった」の 5〜40 秒前に読み上げ: 95% 以上。曲がった後に初めて読む: 0 回 |
| T4 | 本当に外れた時に気づく | `wrong_turn` × 10 回（わざと 1 本手前で曲がる） | 曲がってから 20 秒以内に外れ判定: 10/10。再計算の結果が出るまで 5 秒以内（オンライン時） |
| T5 | 駐車位置 | `car_then_walk` × 10 回 | 正解の駐車位置から 30 m 以内: 9/10。誤検出（電車・バスを降りた時に駐車扱い）: 電車 10 本・バス 5 本の録画で 0 回 |
| T6 | AR 矢印の向き | `ar_check` × 30 か所（正解方位は地図上の道の向きから PC で計算） | 誤差の 90 パーセンタイル 20° 以内。ジオトラッキング対応都市では 10° 以内 |
| T7 | 看板の文字認識 | `signs` × 50 枚（昼 30・夜 10・縦書き 10） | 上位 3 候補に正解を含む: 80% 以上（夜・縦書きは各 60% 以上） |
| T8 | 訪問の検出（履歴） | `history_day` × 7 日分（本人が夜に正解の訪問一覧を喋る） | 5 分以上の滞在の再現率・適合率とも 90% 以上 |
| T9 | GPS 不在時の推定前進 | `gps_hard`（地下街・長い高架下）× 5 本 | 出口での位置誤差 50 m 以内、地下で外れ案内 0 回 |
| T10 | 圏外での案内継続 | `offline_walk`（機内モードで歩く）× 3 本 | 指示が最後まで続く。回線回復後 10 秒以内に待ち行列の再計算を 1 回だけ実行 |
| T11 | 電池・節約モード | `long_nav` 60 分 × 2 本（徒歩） | 後述 8.1 の予算内。節約モードへの切替で消費が 30% 以上減る |
| T12 | 状態の再開 | 試験用に案内中にアプリを OS に終了させる（Xcode の「プロセス停止」） × 5 回 | 再起動後に正しい指示番号から再開: 5/5 |
| T13 | 起動時間 | 定義版ごとに 20 回 | 小アプリのアイコンタップから地図部品が表示されるまで中央値 0.5 秒以内（地図タイルの描き終わりは含まない） |
| T14 | 修正の回帰 | 修正モードで変更した部品に関わる上記試験 | 変更前に合格していたものが全部合格のまま |

試験の進め方: PC で録画を再生入力に差し替え → 定義を実行 → 事象を `trip_events` 相当で出力 → MCAP のラベルと突き合わせ。経路は録画時の `routes` の線を固定で使う（地図サービスの結果が日によって変わるのを避ける）。T4 の再計算だけは実際に MapKit を呼ぶ試験と、モックの試験の両方。

---

## 8. 性能と電池の予算、プライバシーと権限、Android での違い

### 8.1 性能と電池の予算（iPhone 15 相当を目安。実測で更新する）

| 場面 | 予算 | やること |
|---|---|---|
| 起動 | 0.5 秒以内（地図部品の表示まで） | 定義の解析は事前にバイナリ化してキャッシュ。地図タイルの描画は待たない |
| 検索候補 | 入力から 300 ms 以内に表示（ネットの往復含む） | 200 ms の間引き。前の問い合わせは取り消す |
| 経路の計算 | 2 秒以内（徒歩・車） | 交通機関の ETA は 3 秒で打ち切り |
| 徒歩案内（画面消灯・ポケット） | 1 時間で電池 5〜8% | GPS 1 Hz、読み上げ、Live Activity 10 秒間隔。地図の描画は止める |
| 徒歩案内（画面点灯・地図表示） | 1 時間で 12〜18% | 地図は 30 fps 上限。画面の明るさは自動 |
| AR 表示 | 1 分あたり 0.5〜1% | 端末を下ろしたら即停止。連続 3 分で「地図に戻ります」 |
| 車の案内（充電しながら） | 発熱に注意。端末温度が `serious` で地図の 3D と傾きを切る | `ProcessInfo.thermalState` |
| 位置履歴（背景） | 1 日あたり 2〜4% 増 | 停止中は訪問監視と大きな移動の監視だけ。移動中だけ 10 秒間隔・精度 `nearestTenMeters` |
| 何もしていない時 | 0% | 背景で何も動かさない（履歴オフの時） |
| メモリ | 地図表示中 200 MB 以内、AR 中 350 MB 以内 | 地図部品は 1 つだけ生かす（画面ごとに作らない） |
| 端末の容量 | DB＋写真で 400 MB、オフライン地図は別枠で 500 MB まで | 超えたら古い順に PC へ寄せる |

### 8.2 プライバシーと権限

- **権限は必要な時に**: 初回起動で求めるのは「使用中の位置」だけ。カメラ・マイク・動き・通知・常に許可は、その機能を最初に使う時。
- **常に許可は位置の記録をオンにした時だけ**。案内中の背景継続は `CLBackgroundActivitySession`（使用中許可で足りる。状態バーに表示が出るので本人に見える）。
- **記録しない場所**: 自宅・実家などの円の中では `loc_points` を書かず、訪問も「記録しない場所」とだけ残す（時刻も残さない設定を選べる）。
- **クラウドに出るもの**:
  - 地図サービス（Apple）: 検索語・地図の範囲・経路の出発到着。これは地図アプリとして避けられないことを初回の説明に書く。
  - Claude/Gemini: 自然文検索の並べ替え（名前・カテゴリ・距離のみ、座標なし）と、履歴の質問で決まらない時（名前・日付のみ、本人に確認してから）。`ai_calls` に全部残し、設定で「AI を使わない」にできる。
  - 位置履歴そのもの・`trip_points`・写真は **クラウドに出さない**。PC だけ。
- **PC への経路**: Tailscale（端から端まで暗号化）。家の Wi-Fi でも TLS。
- **共有**: 自動送信はしない。共有シートで本人が相手を選び送る。共有する文に現在地の座標を入れるのは「到着予定」の時だけで、その時も既定は「目的地」の名前と到着時刻のみ。
- **消す**: 一日・期間・全部。PC の控えからも消える（墓標で同期）。「全部消す」は 2 段階の確認。
- **画面の見られ方**: 位置履歴のタブは Face ID で開く設定を選べる（`LocalAuthentication`）。
- **DB の保護**: `NSFileProtectionCompleteUntilFirstUserAuthentication`（背景で書くため `Complete` は使えない）。
- **土台アプリの Info.plist**: 位置（使用中・常に）、カメラ、マイク、音声認識、モーションの文言は土台アプリ全体で 1 つずつ。小アプリごとの理由は事前説明カードで補う（App Store 審査では「土台アプリがなぜ常に許可を要るか」を説明する必要 → 9 章）。

### 8.3 Android での違い

| 項目 | iPhone | Android | 影響 |
|---|---|---|---|
| 地図の描画 | MapKit（無料、キー不要） | Google Maps SDK（Maps Compose）はキーが必要（モバイル SDK の地図表示は無料枠が大きい）。または MapLibre Native＋自前／公開のベクトルタイル | 定義の `map` 部品は同じ。土台が提供元を差し替える |
| 場所検索・候補 | `MKLocalSearch` / `Completer`（無料） | Places API（New）は有料（1 件ごとに課金、無料枠あり）。代わりに PC の Nominatim・Photon（OSM）。日本の店舗網羅は大きく落ちる | 「Android は検索が弱い」劣化を明記。費用は `ai_calls` と同様に記録 |
| 経路 | `MKDirections`（無料） | Routes API（有料）または PC の OSRM／Valhalla／GraphHopper（OSM）。徒歩・車は OSM で十分実用。交通機関は Routes API の transit なら線も出る（日本の対応状況は要確認）。または PC の OpenTripPlanner＋GTFS | 交通機関は Android のほうが良くなる可能性がある（有料） |
| 外部地図への引き渡し | `MKMapItem.openMaps` | `google.navigation:` / `geo:` の Intent。標準地図アプリが入っていない端末もある | — |
| 位置 | Core Location（`liveUpdates`） | Fused Location Provider（`FusedLocationProviderClient.requestLocationUpdates`、`Priority.PRIORITY_HIGH_ACCURACY`） | — |
| 背景の位置 | `CLBackgroundActivitySession`＋背景モード | 前景サービス（`foregroundServiceType="location"`、常駐通知が必須）。履歴の背景記録は `ACCESS_BACKGROUND_LOCATION`（設定画面で本人が「常に許可」を選ぶ必要。アプリ内ダイアログでは出ない）。Google Play の審査で背景位置の正当性申請が要る | 審査・説明の手間が大きい |
| 訪問検出 | OS の訪問監視あり | 無い。自前の滞在判定（低頻度位置＋Activity Recognition の静止） | 電池がやや悪化 |
| ジオフェンス | `CLMonitor`（アプリあたり 20 件程度） | Geofencing API（アプリあたり 100 件） | — |
| 移動の種類 | Core Motion | Activity Recognition Transition API（`ACTIVITY_RECOGNITION` 権限） | — |
| 気圧 | `CMAltimeter` | `Sensor.TYPE_PRESSURE`（無い機種あり） | 階の目安は無い機種では出さない |
| 読み上げ | `AVSpeechSynthesizer` | `TextToSpeech`＋`AudioFocusRequest`（`AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK`） | — |
| ロック画面の案内 | Live Activity | 前景サービスの通知を進捗型に（Android 16 の Live Updates / `ProgressStyle`）。それ以前は通常の常駐通知 | 見た目は劣化 |
| AR | ARKit（ジオトラッキングは対応都市のみ） | ARCore Geospatial API（VPS。Google のストリートビューがある所で広く使える。API キーと Google Cloud の設定が要る） | Android のほうが位置合わせが良い地域が多い |
| 文字認識 | Vision | ML Kit Text Recognition v2（日本語モデルあり） | — |
| 端末内 LLM | Foundation Models | Gemini Nano（ML Kit GenAI API、対応機種のみ） | 非対応機は履歴の質問をクラウドに（確認付き）か機能なし |
| オフライン地図 | 自由画面（WebView＋MapLibre GL JS） | 同じ方式で可。ネイティブ MapLibre Android にすれば軽い | — |
| 共有 | `ShareLink` | `Intent.ACTION_SEND`、`Intent.createChooser` | — |
| アイコン | SF Symbols | Material Symbols への対応表（共有ライブラリ） | — |

---

## 9. 未解決の問題

1. **公共交通の経路の線が取れない問題。** MapKit の `.transit` は ETA のみ／`directionsNotFound` という報告があり、自前の乗換案内ができない。標準マップへの引き渡しで足りるか、PC の GTFS（日本の公開 GTFS は事業者が限られる。JR・大手私鉄の多くは公開していない）で補うか、Android だけ有料 API で良くするか、決める必要がある。**本当に iOS 26 で取れないかは実機で確かめる**（金沢・東京の 2 区間で）。
2. **自転車（`.cycling`）が車の経路を返すという報告。** 実機で確認するまで定義の既定から外した（場面 F で削除済み）。
3. **定義の大きさが予算（数 KB）を超える。** 表の宣言だけで約 5 KB。地図系の標準表セット（`geo_v1`）を土台に持たせて参照で済ませる案を、他の位置系ペルソナ（ランニング・旅行記録など）と合わせて決めたい。
4. **土台アプリ 1 つに全小アプリの権限が集まる問題。** 「常に許可」を土台全体が持つと、他の小アプリも背景位置を使えてしまう。土台側で小アプリごとの位置利用を記録し、使用を許可した小アプリだけに配る仕組み（権限の二重管理）が必要。App Store 審査で「何のために常に許可か」を説明できるかも未確認。
5. **`CLMonitor` の同時監視の上限を土台全体で取り合う。** 地図アプリが場所リマインダーをたくさん持つと他の小アプリが使えなくなる。土台で配分（小アプリごとの上限）を決める必要。
6. **背景での振動。** 画面消灯・ポケット中に曲がり角で振動させる方法が限られる（背景の触覚 API は制限が多い）。読み上げに頼るか、Apple Watch 連携（土台の範囲外）にするか。
7. **オフライン地図の見た目と容量。** WebView＋MapLibre GL JS の電池と描画速度が、案内中の使用に耐えるか未測定。OSM データの日本の POI（店名）の網羅は弱い。ODbL の帰属表示と、PMTiles を作る PC 側の手順（Geofabrik の日本抽出 約 2 GB の更新頻度）も決める。
8. **MapKit の利用条件。** 検索結果・場所詳細を自前の表に長く保存してよいか（キャッシュ扱いの範囲）を利用規約で確認する。本設計では `mk_id`（場所 ID）を軸に保存し、詳細は週 1 で取り直す前提にした。
9. **営業時間などの詳細が MapKit の公開 API から取れるか。** 取れなければ場所カードの「営業時間」欄は出さない（S11 の劣化が大きくなる）。
10. **リアルタイム位置共有（X4）。** 自分の PC を外部公開するのは避けたい。土台の共通の小さなクラウド中継を作るか、やらないか。
11. **教示（固定カメラ）の使い道が地図アプリには薄い。** 合格試験として「教示」を必須にするなら、駐輪場・駐車場の柱番号の教示程度しか思いつかない。地図アプリは教示の対象外とするか判断が要る。
12. **天気（Z5）。** WeatherKit の部品が CONCEPT の案に無い。道中の雨を出すなら新しい入力部品「天気」を提案する。
13. **位置履歴の訪問名付けの精度。** 逆ジオコーディングと近くの POI だけでは、ビルの中の店を当てられない。訂正の手間を減らすために「よく行く場所」の学習（自作の小モデル）を PC で作るかは保留。
14. **Android の検索費用。** Places API を使うと 1 回ごとに費用がかかる。OSM（Nominatim・Photon を PC に立てる）で足りるか、日本の店舗で実測が要る。Nominatim の公開サーバーは利用規約上アプリからの大量利用が不可なので、使うなら PC に立てる。
15. **車の案内の安全。** 走行中に画面を触らせない（修正モード・検索を止める）規則を土台側で持つべきか。移動の種類が `automotive` で速度 > 10 km/h の時は、地図アプリの入力系の操作を止める案。
