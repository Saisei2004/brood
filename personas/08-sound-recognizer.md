# ペルソナアプリ 08「音の認識」— 小アプリ「おとしるべ」

- 参考: Shazam（機能だけを参考にする。名前・ロゴ・青い丸ボタン・配色・アニメーションは真似しない）
- 小アプリの仮名: **おとしるべ**（アプリ ID: `oto-shirube`）
- 前提: `D:\claude-chat\app-factory\CONCEPT.md`（土台アプリ・アプリ定義・部品の層・録画モード・修正モード・教示・ポリシー）
- 対象端末: iPhone（iOS 17 以上を前提。`SHManagedSession`・`SHLibrary` が iOS 17 から）。Android は 8 章で差分を書く。
- 作成日: 2026-12-13

---

## 0. この小アプリで確かめたいこと（合格試験としての狙い）

| 観点 | 確かめること |
|---|---|
| 部品だけで作れるか | 「曲を当てる」「周りの音を分類する」「特定の音で通知」を、既存の入力部品（マイク・音の分類・曲の認識）と処理部品（しきい値・なめらかにする・状態機械・集計）だけでどこまで組めるか |
| 新しい部品が要る所 | 1 本のマイクを複数の認識器で分け合う、直前の音を取っておく（リングバッファ）、自作の音の学習、鼻歌の音高、歌詞の取得、バックグラウンドで聞き続ける |
| 録画モードとの相性 | 音は「喋った内容が正解ラベル」と衝突する（教えるために喋る声が、学習したい音に混ざる）。これをどう分けるか |
| 長時間の常駐 | 「自動で聞き続ける」「赤ちゃん見守り」は数時間〜一晩動く。電池・発熱・中断（電話・他アプリ）からの復帰 |
| プライバシー | 常時マイク。音そのものは原則保存しない・クラウドに送らない設計にできるか |

---

## 1. 機能の洗い出し

区分: **必須**＝ペルソナ合格に要る／**あると良い**＝初版に入れてよいが落としても合格／**後回し**＝初版では作らない。
「頼まれた機能だけを作る」ポリシーに従い、ランチャーで頼まれた範囲に応じて必須以外は定義に入れない。下の表は「考えられるもの全部」を並べた候補表で、実際の初版定義（4 章）は、場面 A で頼まれた範囲＋場面 F・G で足した機能を含む「全部入りの完成形」を示す。

### 1.1 曲の認識

| ID | 機能 | 区分 | 内容 | 劣化する点（本家との差） |
|---|---|---|---|---|
| M01 | ボタンで曲を当てる | 必須 | 大ボタンを押すと最大 15 秒聞き、曲名・歌手・ジャケットを出す | 本家と同じ Shazam カタログを ShazamKit 経由で使うので精度はほぼ同等。本家の独自 UI 演出はない |
| M02 | 起動したら即聞く | 必須 | 小アプリを開いた瞬間に聞き始める設定（初期値オン） | 土台アプリ起動＋ランチャーからの起動なので、本家のウィジェット／コントロールセンターより 1〜2 タップ多い |
| M03 | 結果カード | 必須 | 曲名・歌手・アルバム・ジャケット・ジャンル・発売日・ISRC・露骨表現の印 | `SHMediaItem` に無い項目（作詞作曲者・レーベル）は出せない |
| M04 | 外部で開く | 必須 | Apple Music で開く（`appleMusicURL`）、他サービスは検索 URL で開く | Spotify 等への直接リンクは無い（検索結果に飛ばすだけ） |
| M05 | 歌詞の表示 | あると良い | 外部の歌詞 API（例: LRCLIB）から取得。同期歌詞があれば一致位置に合わせてスクロール | ShazamKit は歌詞を返さない。歌詞の権利処理が無いので個人利用に限り、取得できない曲が多い。同期は `predictedCurrentMatchOffset` 頼みで数百 ms ずれる |
| M06 | 曲の情報（AI の解説） | あると良い | 「この曲について」を Claude/Gemini に聞いて 3 行で出す | AI の知識なので誤りがある。出典なしの表示であることを明記 |
| M07 | 試聴 | あると良い | `SHMediaItem.songs` → MusicKit のプレビュー（30 秒）を再生 | Apple Music の権限（MusicKit）が別途要る |
| M08 | 共有 | あると良い | 共有シートで曲名＋Apple Music リンクを送る | 本家の画像カード（ジャケット入り縦長画像）は作らない |
| M09 | 本家ライブラリへの追加 | 後回し | `SHLibrary.default.addItems` でシステムの Shazam 履歴に入れる | 二重管理になるので初版は入れない |
| M10 | 自動で聞き続ける（曲） | 必須 | オンにすると 1 曲ごとに自動で認識し続け、同じ曲は 1 件にまとめる | バックグラウンド継続は iOS の音声中断（電話・他アプリの録音）で止まる。復帰は自動再試行 |
| M11 | 曲の途中からの位置 | あると良い | 曲のどこを聞いたか（オフセット秒）を記録 | — |
| M12 | 鼻歌・口ずさみで探す | あると良い（劣化大） | 鼻歌の音高列を取り、(a) 自分の履歴の曲・(b) 自作の旋律目録 と照合。外れたらクラウド AI に音を送って候補を聞く | **大きく劣化**。ShazamKit は鼻歌に対応しない。公開 API で鼻歌検索できる大規模カタログが無い。候補は履歴にある曲か、AI の推測（誤りが多い）に限られる |
| M13 | 動画・SNS の音から当てる | 後回し | 他アプリの再生音を直接取る | iOS では他アプリの音声出力を取れない。スピーカーから出してマイクで拾う運用で代用 |
| M14 | 自作の音源目録の照合 | あると良い | `SHCustomCatalog` に自分で登録した音源（自分のバンドの曲、授業の録音、番組のジングル）を照合 | 目録は自分で作る必要がある |
| M15 | 曲のチャート・おすすめ | 後回し | ランキング・地域の人気曲 | 本家のサーバー集計が無いので作れない。作らない |
| M16 | 同じ曲を何回聞いたか | あると良い | 履歴の集計（曲ごとの回数・最後に聞いた場所） | — |
| M17 | プレイリストに送る | 後回し | Apple Music のプレイリストに追加（MusicKit） | 権限と手間が増える |
| M18 | コンサート情報 | 後回し | 公演情報 | 作らない |

### 1.2 周りの音の分類・通知

| ID | 機能 | 区分 | 内容 | 劣化する点 |
|---|---|---|---|---|
| A01 | 周りの音の分類（いま何の音） | 必須 | 内蔵分類器（`SNClassifySoundRequest` の `version1`、300 種以上）で上位 3 つを信頼度つきで出す | 本家にこの機能は無い（ペルソナ要件で追加）。分類名は英語の識別子なので日本語名の対応表が要る |
| A02 | 音のタイムライン | 必須 | 聞き続けている間、検出した音を時系列の帯グラフで出す | — |
| A03 | 特定の音で通知 | 必須 | ドアチャイム・赤ちゃんの泣き声・火災報知器・犬・ノック・やかん・電子レンジなど、選んだ音を検出したら通知＋振動＋（任意で）家電を光らせる | iOS 標準の「サウンド認識」（アクセシビリティ）と同じ目的だが、標準機能は他アプリから使えないので独自実装。誤検知・見逃しは標準より多い可能性 |
| A04 | 通知の抑制（クールダウン） | 必須 | 同じ音の通知は N 秒（初期 60 秒）出さない。時間帯ごとの音あり／なし | — |
| A05 | 確からしさのしきい値・連続回数 | 必須 | 信頼度 ≥ しきい値 が K 窓連続したら確定（なめらかにする＋しきい値） | — |
| A06 | 直前の音を保存 | あると良い | 確定した瞬間の前 5 秒＋後 5 秒を音声ファイルで保存し、通知から再生できる | 端末容量を使う。保存は既定オフ（プライバシー） |
| A07 | 誤検知の報告 | 必須 | 通知・タイムラインから「違う」を押すと誤検知として記録し、しきい値の見直しと自作学習の負例に使う | — |
| A08 | 別の端末にも知らせる | あると良い | PC 常駐へ送り、PC のデスクトップ通知を出す。他人の端末へは後回し | 他人の端末への中継は PC 常駐の機能拡張が要る |
| A09 | 部屋の明かりで知らせる | あると良い | SwitchBot のライトを点滅（PC 経由もあり） | 家電の設定が別に要る |
| A10 | 騒音レベル計 | あると良い | dB の目安と推移グラフ | 校正していないので目安。正確な騒音計ではない |
| A11 | Apple Watch に振動 | 後回し | 腕で振動 | 土台アプリの Watch 対応が無い。iPhone の通知が Watch に転送される標準挙動に任せる |
| A12 | 音の検出の日次まとめ | あると良い | 「昨夜は赤ちゃん 3 回・犬 12 回」などの集計カード | — |
| A13 | 人の声の文字起こし | 後回し | 音声認識 | 別ペルソナ（文字起こし系）に任せる |

### 1.3 自作の音の学習

| ID | 機能 | 区分 | 内容 | 劣化する点 |
|---|---|---|---|---|
| T01 | 新しい音を教える | 必須 | 「うちのドアチャイム」「洗濯機の終了音」などを 5〜10 回録って登録 | — |
| T02 | 端末内ですぐ使える簡易照合 | 必須 | 音の埋め込み（小さな埋め込みモデル）＋近傍照合で、登録直後から検出できる | 精度は PC で学習したモデルより低い。似た音（電子レンジと洗濯機のブザー）を取り違えやすい |
| T03 | PC で本学習 | 必須 | 集めた例（正例・負例・背景音）を PC に送り、音分類モデルを学習→Core ML に変換→端末に配置 | Create ML（`MLSoundClassifier`）は macOS 専用。PC が Windows の場合は PyTorch＋coremltools 経路か、Mac に回す（9 章） |
| T04 | 背景音（負例）の自動収集 | 必須 | 「何も鳴っていない普段の音」を 30 秒×数回取って負例にする | — |
| T05 | 試験してから配置 | 必須 | 録画（録音）を再生して新モデルを試験し、基準を満たしたら配置 | — |
| T06 | 追加データの依頼 | あると良い | PC の AI から「ドアを閉める音とも区別したいので、閉める音も 5 回録って」と頼まれる | — |
| T07 | 内蔵分類の名前の付け替え | あると良い | 内蔵分類の識別子に自分の表示名を付ける | — |
| T08 | 学習した音を他の人と共有 | 後回し | モデルの書き出し | 作らない |

### 1.4 記録・履歴・場所

| ID | 機能 | 区分 | 内容 | 劣化する点 |
|---|---|---|---|---|
| H01 | 履歴一覧 | 必須 | 曲・音・鼻歌の結果を新しい順に。曲／音／鼻歌の切り替え | — |
| H02 | 場所つきの記録 | 必須 | 認識した時点の位置（緯度経度・精度・場所の名前）を一緒に保存 | 位置は「使用中のみ」許可が基本。バックグラウンドの自動聞き取りでは位置が粗くなる・取れないことがある |
| H03 | 地図で振り返る | 必須 | 履歴を地図にピンで出す。ピンを押すと曲カード | — |
| H04 | 検索・絞り込み | 必須 | 曲名・歌手・期間・場所・種類で絞る | — |
| H05 | 削除・取り消し | 必須 | 1 件削除、まとめて削除、場所だけ消す | — |
| H06 | PC に控え | 必須 | 履歴と（保存した場合の）音声クリップを PC に送る | — |
| H07 | 書き出し | あると良い | CSV／JSON で書き出し | — |
| H08 | 「この場所でよく聞く曲」 | あると良い | 場所ごとの集計 | — |
| H09 | 場所を丸める | 必須 | 自宅などの登録地では位置を「自宅」に置き換え、緯度経度を保存しない | — |
| H10 | メモ・タグ | あると良い | 1 件ごとに一言メモ（音声でも） | — |

### 1.5 共通・運用

| ID | 機能 | 区分 | 内容 |
|---|---|---|---|
| X01 | 聞いている表示 | 必須 | 聞いている間は画面に「聞いています」と波形・残り秒。バックグラウンドではライブアクティビティ（ロック画面・Dynamic Island）にも出す |
| X02 | 入力レベルの目安 | 必須 | 入力が小さすぎる・大きすぎる（割れ）・話し声が多いを知らせる |
| X03 | 権限の案内 | 必須 | 拒否されたときに、何ができなくなるかと設定への道を出す |
| X04 | オフラインの保留 | 必須 | 曲の認識は署名（シグネチャ）だけを保存し、つながったら照合し直す |
| X05 | 電池・高温の保護 | 必須 | 電池 20% 以下・低電力モード・高温で自動聞き取りの範囲を絞る／止める |
| X06 | 録画（録音）モード | 必須 | 音・画面・タッチ・位置を MCAP に記録して試験に使う（土台の共通機能） |
| X07 | 修正モード | 必須 | 触りながら喋って直す（土台の共通機能） |
| X08 | ウィジェット・アクションボタン | 後回し | ホーム画面・ロック画面・アクションボタンから直接聞く。土台アプリ側の仕組み（小アプリの App Intent 化）が要る |
| X09 | 止まったことを知らせる | 必須 | 見守り・自動聞き取りが中断・終了したら必ず通知（黙って止まらない） |

### 1.6 劣化のまとめ（合格判定で「劣化してよい」と明記する点）

1. **鼻歌**: 本家の水準（世界中の曲から鼻歌で探す）は出せない。履歴＋自作目録＋AI 推測に限定。
2. **歌詞**: 権利処理済みの歌詞配信が無い。外部の無料 API に頼るので、出ない曲が多い。
3. **他アプリの再生音**: 直接取れない。スピーカー経由のみ。
4. **起動の速さ**: 土台アプリ → ランチャー → 小アプリ、の 2 段。本家のコントロールセンター起動より遅い（目標: 小アプリのアイコンを押してから聞き始めまで 0.8 秒以内）。
5. **見た目・演出**: 本家の丸ボタンの脈動や画面遷移の演出は作らない。土台の共有 UI のまま。
6. **チャート・おすすめ・公演**: 作らない。
7. **周りの音の通知**: iOS 標準のサウンド認識と同じ目的だが、OS 統合（ロック中・アプリ終了後も動く安定度）は劣る。アプリをスワイプで終了すると止まる。

---
## 2. ユーザーストーリー（時系列）

登場人物: **ユーザー**（土台アプリの持ち主。iPhone を普段使い、自宅に Windows PC が常駐。乳児がいて、自宅のドアチャイムは 2 階で聞こえにくい）。
場面は A〜I の順に時間が進む。各ステップには ID（例: A3）を付け、3 章の表で同じ ID ごとに全視点を書く。

### 場面 A: 初めて頼んで作る（12/1 夜、ソファで）

- **A1** ユーザーは iPhone のホーム画面から土台アプリを開く。土台のランチャー（もう一つのホーム画面）が出る。アイコンは既存の小アプリが数個。
- **A2** 画面下の「作って」欄（マイクボタンつき）を押し、喋る:「流れてる曲を当てるアプリが欲しい。履歴と場所も残して。あと、赤ちゃんの泣き声とドアチャイムが鳴ったら通知して。」
- **A3** ランチャーが発話を文字にして確認の吹き出しを出す。下に「この内容で作る／言い直す」。ユーザーは「この内容で作る」を押す。
- **A4** 土台が PC の Claude（MCP 経由）に依頼を送る。画面には「作っています」と進み具合（部品を選んでいます → つないでいます → 検査しています）。PC が届かない場合はクラウドの Claude に直接頼む（定義作成だけはクラウドでも可）。
- **A5** Claude は頼まれた機能だけを選ぶ: M01・M02・M03・M04・M10（自動で聞き続ける）・A01〜A05・A07・H01〜H05・H09・X01〜X05。歌詞・鼻歌・自作学習は**頼まれていないので入れない**。代わりに「歌詞・鼻歌・自作の音の学習も足せます」と提案を 1 行だけ返す。
- **A6** 定義がスキーマ検査を通る（定義のサイズ・起動予算・要求する権限の一覧を自動計算）。ランチャーに「できました」のカードが出る: 名前「おとしるべ」、アイコン（SF Symbols の `waveform.and.magnifyingglass` に土台の配色）、要る権限「マイク・位置（使用中のみ）・通知」、使う外部サービス「曲の照合（Apple の ShazamKit。送るのは音そのものではなく音の特徴の要約）」。
- **A7** ユーザーはカードの「置く」を押す。ランチャーにアイコンが増える。
- **A8** ユーザーは長押しして説明を見る。「できること」「使う権限」「保存するもの（音そのものは保存しない）」が並ぶ。閉じる。

### 場面 B: 初回起動（A の直後）

- **B1** ユーザーはおとしるべのアイコンをタップする。0.5 秒以内に画面が出る。上に大きな丸い「聞く」ボタン（土台の共有 UI の主ボタン）、下に「履歴」「周りの音」「設定」のタブ。
- **B2** 最初だけ、権限の前置き画面が出る:「曲と周りの音を聞くためにマイクを使います。音は端末の中で分析し、録音は残しません。」→「続ける」。
- **B3** iOS のマイク許可ダイアログ。ユーザーは「許可」。
- **B4** 続けて前置き:「どこで聞いた曲かを記録するために位置を使います（使っている間だけ）。」→ iOS の位置許可。ユーザーは「アプリの使用中は許可」を選び、「正確な位置情報」はオンのまま。
- **B5** 通知の前置き:「赤ちゃん・ドアチャイムを知らせるために通知を使います。」→ iOS の通知許可。「許可」。時間指定通知（Time Sensitive）の説明も 1 行出る。
- **B6** 自宅の登録を勧めるカード:「自宅で聞いた曲は、正確な位置の代わりに『自宅』と記録できます。いまの場所を自宅にしますか？」→ ユーザーは「自宅にする」。
- **B7** 起動したら即聞く設定がオンなので、ボタンが「聞いています」に変わり、波形が動く。部屋は静か。15 秒後「曲は見つかりませんでした」と出て止まる。下に「周りの音: 静か（空調）」と小さく出る。
- **B8** ユーザーは「周りの音」タブを開き、通知する音のリストに「赤ちゃんの泣き声」「ドアチャイム」がオンで入っていることを見る。

### 場面 C: 普段の利用（12/3 昼、カフェで曲を当てる）

- **C1** カフェで気になる曲が流れる。ユーザーは iPhone を出し、土台アプリ → ランチャー → おとしるべをタップ。
- **C2** 開くと同時に聞き始める。ユーザーは iPhone を**店のスピーカーの方へ向け、下端（マイクの穴）をスピーカー側に**、30 cm〜1 m 程度に近づける。画面中央の入力レベルの帯が緑の範囲に入る。
- **C3** 画面には「聞いています 3 / 15 秒」と波形。周りの話し声が大きいので、帯の下に「話し声が多い。スピーカーに近づけて」の補足が出る。ユーザーは少し近づく。
- **C4** 4 秒で一致。短い振動（成功の触覚）と効果音（共有ライブラリの短い音。マナーモード中は鳴らさない）。結果カードが下からせり上がる: ジャケット、曲名、歌手、アルバム、ジャンル、「この曲の 1:12 あたり」。
- **C5** カードに「Apple Music で開く」「共有」「メモ」「この場所」の小ボタン。場所の欄には「渋谷区・カフェ付近（±15 m）」。
- **C6** ユーザーは「Apple Music で開く」を押し、ライブラリに追加してから戻る。
- **C7** 戻ると結果カードはそのまま。カードを下に払うと「聞く」ボタンの画面に戻る。履歴タブの数字が 1 増えている。
- **C8** 同じ曲をもう一度聞いてしまった場合（30 分以内に同じ曲）、新しい行は作らず「2 回目」として回数を増やす。

### 場面 D: 自動で聞き続ける・周りの音と通知（12/5 夜、寝かしつけの後）

- **D1** ユーザーは赤ちゃんを寝かせて 1 階へ。おとしるべを開き、「周りの音」タブで「見守りを始める」を押す（自動で聞き続けるモードの音版）。
- **D2** 確認シート:「画面を消しても聞き続けます。電池は 1 時間で約 4〜6% 使います。充電器につなぐと安心です。」→「始める」。iPhone を赤ちゃんの部屋の棚に、**マイク側をベビーベッドに向けて**立てかけ、充電ケーブルをつなぐ。
- **D3** ロック画面とダイナミックアイランドに「見守り中・静か」のライブアクティビティが出る。iPhone の上部に録音中のオレンジの点。
- **D4** ユーザーは 1 階に降り、PC で作業する。iPhone は 2 階に置いたままなので、iPhone の通知だけでは気づけない。そこで初版は「見守り中の確定した検出を PC 常駐に送り、PC がデスクトップ通知を出す」（A08 の PC 向けだけ）で代用する。
  - 本来の形は「古い iPhone を見守り専用に置き、手元の iPhone に通知を届ける」だが、端末間の中継が要るので 9 章の未解決に回す。
- **D5** 22:41、赤ちゃんが泣き始める。内蔵分類器の「赤ちゃんの泣き声」が信頼度 0.82 → 0.91 → 0.93 と 3 窓連続でしきい値 0.7 を越え、確定。
- **D6** iPhone は強い振動と時間指定通知「赤ちゃんの泣き声（22:41）」を出す。ライブアクティビティが「赤ちゃん: 泣いています」に変わる。同時に PC 常駐へ送られ、PC のデスクトップ通知が出る。ユーザーは PC の通知で気づき、2 階へ。
- **D7** あやして泣き止む。その後 60 秒のクールダウン中は再通知しない。泣き声が 2 分止まると、状態は「静か」に戻る。
- **D8** 23:10、ドアチャイムが鳴る（宅配）。内蔵分類器の「ドアベル」が 0.65 で、しきい値 0.7 に届かず**見逃し**。ユーザーは翌朝それに気づく（タイムラインに薄く「ドアベル? 0.65」と出ている）。→ 場面 F の動機。
- **D9** 翌 6:30、ユーザーは見守りを止める（ライブアクティビティの「止める」か、アプリの「見守りを止める」）。夜のまとめカード:「赤ちゃん 2 回（22:41・3:05）、犬 4 回、ドアベル?（未確定）1 回、通知 2 回」。

### 場面 E: 例外

- **E1 マイク拒否**: 初回にユーザーが誤って「許可しない」を押した。聞くボタンは灰色になり、「マイクが使えないため、曲も周りの音も聞けません」と「設定を開く」ボタン。設定を開いてマイクをオンにして戻ると、自動でボタンが有効に戻る。履歴の閲覧はマイクなしでも使える。
- **E2 位置拒否・おおよそのみ**: 位置を拒否した場合、曲は当たるが場所の欄は「場所なし」。地図タブには「位置がオフのため、場所つきの記録はありません」。おおよその位置のみ許可の場合は場所を「〜付近（約 3 km）」と出し、地図ではピンでなく円で描く。
- **E3 うるさい**: ライブハウスで大音量・話し声。入力レベルの帯が赤（割れ）。「音が大きすぎます。少し離すか、手で覆わずに持って」と補足。15 秒で見つからなければ自動で 1 回だけ延長（最大 30 秒）。それでも駄目なら「該当なし」として、**署名（音の特徴の要約）を保存**して「あとで試す」に入れる。
- **E4 オフライン**: 地下鉄で電波なし。押すと「オフラインです。音の特徴だけ保存し、つながったら照合します」と 12 秒聞いて署名を保存。履歴に「照合待ち」の行。電波が戻ると土台の通信監視が知らせ、照合待ちを順に照合。一致したら通知「さっきの曲がわかりました: ○○」。
- **E5 該当なし**: クラシックの生演奏・自作曲・カラオケの歌声など、カタログに無い音。「見つかりませんでした」と、次の手を 3 つ出す:「もう一度」「鼻歌で探す（機能を足す）」「周りの音として見る（何の音か）」。結果は履歴に「該当なし」として残すかを設定で選べる（既定は残さない）。
- **E6 バックグラウンド・中断**: 自動で聞き続ける中に電話がかかる → iOS が音声セッションを中断。ライブアクティビティが「一時停止（通話中）」に。通話が終わると中断終了の通知を受けて自動再開。再開できない場合（他のアプリが録音を握っている）は「見守りが止まっています」の時間指定通知を出す。**止まったことを黙らない**のが必須。
- **E7 電池・高温**: 見守り中に電池 20% 未満かつ充電なし → 「電池が少ないので、通知する音の検出だけに絞ります（曲の認識を止めます）」。10% 未満で見守り停止を通知。本体高温（`thermalState` が serious）では分析の間隔を広げる。
- **E8 通知拒否**: 通知を拒否していると、見守りを始めるときに「通知が出せないので、見守りは画面を開いている間だけ音と振動で知らせます」と警告。
- **E9 アプリを閉じられた**: アプリスイッチャーで土台アプリを上に払って終了されると、バックグラウンドの聞き取りは止まる（iOS の仕様）。次に開いたとき「前回の見守りは 23:58 に止まりました（アプリが終了されたため）」と出す。
- **E10 ヘッドホンの付け外し**: AirPods 接続中はマイクが AirPods 側に切り替わることがある。曲を当てるときは**本体のマイクを優先**する設定（既定オン）。経路が変わったら画面に「マイク: iPhone 本体」と表示。

### 場面 F: 録音モードで新しい音を教えて試験する（12/6 朝）

- **F1** ユーザーは D8 の見逃しを見て、おとしるべの「周りの音」タブの「ドアベル? 0.65」の行を長押し →「この音を覚えさせる」。（自作学習の機能はまだ定義に無いので）土台が「自作の音を教える機能を足します。よいですか？」と聞く。ユーザーは「足す」。定義に T01〜T05 が追加され、PC の Claude が部品をつなぐ（10 秒程度）。
- **F2** 「新しい音を教える」画面。名前欄に音声入力で「うちのチャイム」。種類は「通知する音」。
- **F3** 土台が録画（録音）モードに入る。画面上部に赤い「録音モード」帯。手順が出る:「1. 何もしない普段の音を 30 秒録ります（話さないで）」。ユーザーは黙って待つ。→ 背景音（負例）として保存。
- **F4** 「2. チャイムを鳴らしてください。鳴ったら画面の『いま鳴った』を押す必要はありません。自動で切り出します」。ユーザーは玄関に行き、iPhone を手に持ったまま**家族に**チャイムを押してもらう（自分で外に出て押してもよい）。iPhone は**ふだん置く場所（2 階の棚）で録るのが一番良い**と画面に出ているので、2 回目以降は 2 階の棚に置いて録る。
- **F5** 音が鳴るたびに、エネルギーの急な立ち上がりで区間を自動検出し、波形上に枠が出る。ユーザーは枠を見て、違う区間（家族の話し声）を指で×にする。**喋ってラベルを付ける場合は、音が終わってから**「今のがチャイム」と言う（声とチャイムが重ならないように、画面に「鳴り終わってから話して」と出る）。
- **F6** 8 回録れたら「端末ですぐ使えるようにしました（簡易版）」と出る。埋め込みの近傍照合で、登録直後から検出できる。
- **F7** 同時に例（正例 8・背景 30 秒×2・内蔵分類で誤検知したもの）が PC に送られる。PC の Claude がモデル学習を始める。PC から追加の依頼が届く:「玄関のドアを閉める音とも区別したいので、閉める音を 5 回録ってください」。ユーザーは録る（負例）。
- **F8** 約 10 分後、PC で学習済みモデルの試験が終わる。試験は「この 1 週間の見守り録音（保存を許可していた区間）と、F3〜F7 の録音を再生」して行う。結果カード:「見逃し 0/8、誤検知 1 時間あたり 0.1 回。配置しますか？」→「配置」。
- **F9** その場で試す: ユーザーはもう一度チャイムを鳴らしてもらい、「周りの音」タブに「うちのチャイム 0.94」と出て通知が来ることを確かめる。

### 場面 G: 鼻歌で探す（12/8、頭から離れない曲）

- **G1** 前提: F1 と同じ要領で「鼻歌で探す」機能を足してある（劣化の説明つきで同意済み:「探せるのは自分の履歴にある曲と、AI の推測です」）。
- **G2** 「聞く」ボタンの横の「鼻歌」ボタンを押す。画面:「10 秒ほど、ふんふんで歌ってください。口を iPhone の下から 10〜20 cm」。
- **G3** ユーザーは iPhone を口元に近づけて鼻歌を歌う。画面に音高の線（上下する点の列）がリアルタイムで描かれる。
- **G4** 終わると、端末内で音高列 → 音程の上下の並びに直し、**履歴の曲**（照合済みの曲に旋律目録がある場合）と照合。候補 1 位の一致度が低い（0.41）。
- **G5** 「クラウドの AI に鼻歌を聞かせますか？（音声を Gemini に送ります）」の確認。ユーザーは「送る」。Gemini に 10 秒の音声と「日本の歌、2010 年代っぽい」というユーザーの一言を送る。
- **G6** 候補が 3 つ出る（AI の推測である旨の表示つき）。ユーザーは 2 番目を「Apple Music で試聴」で聞き、正解だったので「これだった」を押す。履歴に「鼻歌 → ○○（AI 候補から選択）」で残り、正解の曲名と今回の鼻歌の音高列が結びつけて保存され、次回からはその曲を端末内の照合で探せる（旋律目録は「自分が歌った鼻歌」から育つ）。

### 場面 H: 触りながら喋って直す（12/9）

- **H1** ユーザーは結果カードを見て「ジャンルいらない。代わりに場所を大きく」と思う。ランチャーでおとしるべを長押し →「修正」。修正モードに入る（画面の端が点線、上部に「修正中」）。
- **H2** 結果カード（履歴から 1 件開いた状態）の**ジャンルの行を指で触りながら**「これいらない」と言う。土台は触った部品（結果カードのジャンル欄）と発話を時刻で結びつけ、「部品 result_card のフィールド genre を消す」という命令に変える。画面に変更案「ジャンルを消す」が出る。
- **H3** 場所の行を触りながら「ここもっと大きく、地図の小窓にして」。変更案「場所欄を小さな地図に変える（高さ 120）」。
- **H4** 聞くボタンを長押ししながら「通知の音、夜は鳴らさないで振動だけにして」。触った部品は聞くボタンだが、発話は通知の話なので、土台は「通知部品の夜間設定ですか？」と確認を出す。ユーザーは「はい」。変更案「22:00〜7:00 は通知の音なし（振動のみ）」。
- **H5** 「適用」を押すと、定義の差分が検査され（予算内か）、版が 1 上がる。直前の版に戻す「元に戻す」が 24 時間出る。

### 場面 I: 履歴の振り返り（12/12、週末）

- **I1** おとしるべを開き「履歴」タブ。上部に「曲」「周りの音」「鼻歌」の切り替え、検索欄、期間の絞り込み。
- **I2** 「曲」の一覧: ジャケットの小画像・曲名・歌手・日時・場所の名前・回数。上から 3 件目を押すと結果カードが開き、聞いた場所が小さな地図で出る（H3 の修正が効いている）。
- **I3** 右上の地図ボタンで地図表示に切り替え。この 2 週間のピンが並ぶ。自宅で聞いたものは「自宅」1 点にまとまって（緯度経度は保存していない）数字のバッジ。
- **I4** 検索欄に「カフェ」と入れると、場所の名前に「カフェ」を含む記録だけになる。
- **I5** 「周りの音」に切り替えると、日ごとの帯グラフ（赤ちゃん・犬・チャイム）と、通知した記録の一覧。誤検知だったもの（犬の通知 1 件）に「違う」を押す（A07）。
- **I6** 1 件を左に払って削除。「場所だけ消す」も選べる。
- **I7** 古い記録（90 日超）の音声クリップは端末から消えて PC にだけあることを示す雲の印。押すと PC から取り戻して再生する（PC に届かないときは「PC に接続できません」）。
- **I8** 設定 →「書き出し」で CSV を共有シートから PC に送る（あると良い機能を足していれば）。

---
## 3. 各ステップの視点（人間・フロント・センサー・出力・バックエンド・DB・要素技術）

表の見方:
- **フロント**: 画面と画面部品（部品 ID は 4 章の定義と同じ）。
- **入力センサー**: その時点で動いているセンサー・入力部品。
- **出力**: 画面以外も含む（振動・音・通知・ライブアクティビティ・PC・家電）。
- **バックエンド**: 土台内の処理部品・状態・スケジュール／PC 常駐／クラウド AI。
- **DB**: 小アプリの SQLite（5 章の表名）と、土台の共通表（`base.*` と書く）。R=読む、W=書く、U=更新、D=削除。
- **要素技術**: 具体的な API・フレームワーク。

土台内の主な処理部品（実装は土台のネイティブ側。小アプリ定義からは部品として呼ぶ）:

| 名前 | 役割 |
|---|---|
| AudioHub | `AVAudioEngine` を 1 本だけ持ち、入力ノードのタップ（48 kHz→必要に応じて 16 kHz に変換）を、曲の認識・音の分類・自作の音・音高・レベル計・リングバッファに配る。音声セッションの管理・中断からの復帰も担う |
| SongRecognizer | `SHSession` にバッファを流し、一致／不一致を出す。オフライン時は `SHSignatureGenerator` で署名を作って保存 |
| SoundClassifier | `SNAudioStreamAnalyzer`＋`SNClassifySoundRequest(classifierIdentifier: .version1)`。窓長・重なりは定義の値 |
| CustomSoundMatcher | 埋め込みモデル（Core ML）＋近傍照合（簡易版）、または PC で学習した分類モデル（本版）を `SNClassifySoundRequest(mlModel:)` で回す |
| AlertEngine | 状態機械（静か → 候補 → 確定 → クールダウン）。しきい値・連続窓数・クールダウン・時間帯を持つ |
| LocationTagger | 認識が確定した瞬間に 1 回だけ位置を取り、登録地なら丸める。逆ジオコーディングで場所の名前 |
| BackgroundKeeper | バックグラウンド音声の継続、ライブアクティビティの更新、電池・高温の監視、止まったときの通知 |
| SyncAgent | PC への控え送信（Wi-Fi／Tailscale）、送信済みファイルの端末からの削除、取り戻し |
| Recorder | 録画（録音）モード。MCAP に音・画面・タッチ・位置・部品の出力を時刻つきで書く |

### 場面 A: 初めて頼んで作る

| ID | 人間 | フロント | 入力センサー | 出力 | バックエンド | DB | 要素技術 |
|---|---|---|---|---|---|---|---|
| A1 | ホーム画面から土台アプリを開く | 土台のランチャー（アイコン格子・下に「作って」欄） | なし | 画面 | 土台起動。小アプリ定義の一覧を読み込み | R `base.apps` | SwiftUI、`LazyVGrid` |
| A2 | 「作って」欄のマイクを押して喋る | 「作って」欄が録音表示（波形・文字が流れる） | マイク（土台の音声認識） | 画面に逐次の文字 | 端末内の音声認識で文字化 | W `base.requests`（発話文・時刻） | `SFSpeechRecognizer`（`requiresOnDeviceRecognition = true`）、`AVAudioEngine` |
| A3 | 確認の吹き出しを読み「この内容で作る」 | 吹き出しカード・2 ボタン | タッチ | 画面 | なし | U `base.requests.status=confirmed` | SwiftUI |
| A4 | 進み具合を見て待つ | 進捗カード（3 段階の表示） | なし | 画面 | PC 常駐の MCP に依頼送信 → PC の Claude が「アプリ定義を作る・部品を足す・つなぐ・値を変える」の道具を使う。PC 不通時はクラウドの Claude API へ直接 | W `base.jobs` | Tailscale／ローカル Wi-Fi、MCP、Claude（定義生成） |
| A5 | （待つ） | 進捗が「部品を選んでいます」→「つないでいます」 | なし | 画面 | Claude が部品目録（土台の部品スキーマ）から選ぶ。頼まれていない機能は入れず、提案だけ返す | — | 部品スキーマ（JSON Schema） |
| A6 | 「できました」カードを読む | 結果カード: 名前・アイコン・権限・外部サービス・サイズ | なし | 画面、短い完了音 | 土台がスキーマ検査、定義サイズ（目標 8 KB 以内）・起動予算・権限一覧を算出 | W `base.apps`（下書き）、W `base.app_versions`（v1） | JSON Schema 検査、SF Symbols |
| A7 | 「置く」を押す | ランチャーにアイコン追加（軽い出現の動き） | タッチ | 画面、軽い振動 | 小アプリの SQLite を作成（定義の `data.tables` から CREATE を生成）。ファイル領域のフォルダを作成 | W `base.apps.status=installed`、小アプリ DB を新規作成（5 章の全表） | SQLite（`sqlite3` C API／GRDB） |
| A8 | 長押しで説明を見る | 説明シート（できること・権限・保存するもの・削除） | タッチ（長押し） | 画面 | 定義の `meta.description` と権限一覧を表示 | R `base.apps` | `contextMenu`／シート |

### 場面 B: 初回起動

| ID | 人間 | フロント | 入力センサー | 出力 | バックエンド | DB | 要素技術 |
|---|---|---|---|---|---|---|---|
| B1 | アイコンをタップ | 主画面: 聞くボタン `listen_button`、タブ `main_tabs`（履歴／周りの音／設定） | タッチ | 画面 | 定義を解釈して画面を組む（起動 0.5 秒以内）。AudioHub は準備だけ（エンジンはまだ止めたまま） | R `app_settings`、R `base.permissions` | SwiftUI、定義のキャッシュ |
| B2 | 前置きを読み「続ける」 | 権限の前置きシート（マイク） | タッチ | 画面 | 権限フロー（定義の `permissions` の順番） | — | — |
| B3 | iOS の許可ダイアログで「許可」 | OS のダイアログ | タッチ | OS 画面 | 結果を受け取る | W `base.permissions`（mic=granted、時刻） | `AVAudioApplication.requestRecordPermission`、Info.plist `NSMicrophoneUsageDescription` |
| B4 | 位置の前置き →「使用中は許可」 | 前置きシート → OS ダイアログ | タッチ | OS 画面 | 精度（正確／おおよそ）も記録 | W `base.permissions`（location=whenInUse, accuracy=full） | `CLLocationManager.requestWhenInUseAuthorization`、`accuracyAuthorization` |
| B5 | 通知の前置き →「許可」 | 前置きシート → OS ダイアログ | タッチ | OS 画面 | 時間指定通知のカテゴリ登録 | W `base.permissions`（notify=granted, timeSensitive=true） | `UNUserNotificationCenter.requestAuthorization`、エンタイトルメント `com.apple.developer.usernotifications.time-sensitive` |
| B6 | 「自宅にする」を押す | 登録地カード（小さな地図・半径 150 m） | GPS（1 回） | 画面 | LocationTagger が現在地を 1 回取得し登録地を作る | W `places`（name=自宅, lat, lon, radius_m=150, mask=1） | `CLLocationManager.requestLocation()`、MapKit |
| B7 | 待つ（何も鳴っていない） | 聞くボタンが「聞いています」、波形 `level_wave`、残り秒 | マイク、曲の認識、音の分類 | 画面、15 秒後に「見つかりませんでした」 | AudioHub 起動 → SongRecognizer（最大 15 秒）と SoundClassifier を同時に動かす。不一致で終了 | W `listen_sessions`（mode=tap, result=no_match）。曲が無いので `song_matches` は書かない | `AVAudioSession`（`.playAndRecord`／`.measurement` を使い分け）、`SHSession.matchStreamingBuffer`、`SNAudioStreamAnalyzer` |
| B8 | 「周りの音」タブを見る | 通知する音のリスト `alert_rules_list`（スイッチつき） | タッチ | 画面 | なし | R `alert_rules`（赤ちゃん・ドアベルが有効） | SwiftUI `List`、`Toggle` |

### 場面 C: 普段の利用（曲を当てる）

| ID | 人間 | フロント | 入力センサー | 出力 | バックエンド | DB | 要素技術 |
|---|---|---|---|---|---|---|---|
| C1 | 土台 → ランチャー → おとしるべ | 主画面 | タッチ | 画面 | 「起動したら即聞く」がオンなので開いた瞬間に AudioHub を起動 | R `app_settings.auto_listen_on_open=1` | `AVAudioEngine.prepare()` を事前に呼んで立ち上がりを短縮 |
| C2 | iPhone の下端（マイク）をスピーカーに向け、30 cm〜1 m に近づける | 入力レベル帯 `level_meter`（緑／黄／赤）、波形 | マイク、レベル計 | 画面 | レベル計（RMS・ピーク・割れの割合）を 10 Hz で更新 | — | `AVAudioPCMBuffer`、Accelerate `vDSP_rmsqv` |
| C3 | 話し声の補足を読み、少し近づく | レベル帯の下に補足文 `hint_text` | マイク、音の分類 | 画面 | SoundClassifier の「話し声」上位を見て補足を出す（しきい値 0.6） | — | `SNClassificationResult` |
| C4 | 結果カードを見る | 結果カード `result_card`（ジャケット・曲名・歌手・アルバム・ジャンル・オフセット） | マイク停止 | 画面、成功の触覚、短い効果音（消音スイッチ時は鳴らさない） | SongRecognizer が一致 → AudioHub 停止 → LocationTagger が位置を 1 回取得・逆ジオコーディング → 保存 | W `song_tracks`（無ければ作成、あれば R）、W `song_matches`、W `listen_sessions`、W `sync_outbox` | `SHSessionDelegate.session(_:didFind:)`、`SHMatchedMediaItem.predictedCurrentMatchOffset`、`UIImpactFeedbackGenerator`、`CLGeocoder.reverseGeocodeLocation` |
| C5 | 場所の欄を見る | カード内の場所行 `place_row` | なし | 画面 | 登録地の内側なら「自宅」表記、外なら町名＋±精度 | R `places` | `CLLocation.distance(from:)` |
| C6 | 「Apple Music で開く」 | カード内のボタン | タッチ | 別アプリへ遷移 | `appleMusicURL` を開く | U `song_matches.opened_external=1` | `UIApplication.open(_:)` |
| C7 | 戻ってカードを下に払う | 主画面に戻る、履歴タブにバッジ | タッチ（払い） | 画面 | 履歴の件数を再計算 | R `song_matches`（件数） | SwiftUI `sheet` の `presentationDetents` |
| C8 | 同じ曲をもう一度当てる | カードに「2 回目」 | マイク | 画面 | 集計部品: 同じ `shazam_id` が 30 分以内にあれば新しい行を作らず回数を増やす | U `song_matches.repeat_count`、U `song_tracks.total_count` | SQL（UPSERT） |

### 場面 D: 自動で聞き続ける・周りの音と通知

| ID | 人間 | フロント | 入力センサー | 出力 | バックエンド | DB | 要素技術 |
|---|---|---|---|---|---|---|---|
| D1 | 「見守りを始める」を押す | 周りの音タブ `ambient_screen` の主ボタン | タッチ | 画面 | 確認シートを出す | R `alert_rules` | — |
| D2 | 確認して「始める」。iPhone のマイク側をベビーベッドに向けて棚に置き、充電器をつなぐ | 確認シート（電池の目安・通知の確認） | タッチ、電池状態 | 画面 | BackgroundKeeper 起動。曲の自動認識は見守りでは既定オフ（設定で併用可）。音の分類の窓 1.5 秒・重なり 50% | W `listen_sessions`（mode=monitor, started_at） | `UIBackgroundModes: audio`、`AVAudioSession.setActive`、`UIDevice.batteryState` |
| D3 | ロック画面の表示を見て離れる | ライブアクティビティ（状態: 静か／検出中／一時停止、経過時間、止めるボタン） | マイク、音の分類（内蔵＋自作） | ロック画面・Dynamic Island、録音中のオレンジ点（OS） | ライブアクティビティの更新は状態が変わったときだけ（毎秒は更新しない） | — | ActivityKit（`Activity.request`、`update`）、App Intents（止めるボタン） |
| D4 | 1 階で PC 作業 | なし（画面は消灯） | マイク、音の分類 | なし | 毎 1.5 秒窓で分類。上位 5 を 1 分ごとに集計して保存（生の窓は保存しない） | W `sound_events`（1 分集計行、確定したものだけ） | `SNResultsObserving` |
| D5 | （赤ちゃんが泣く） | なし | マイク、音の分類 | なし | AlertEngine: `baby_crying`（識別子は `knownClassifications` で確認）が 0.7 以上を 3 窓連続 → 確定 | W `sound_events`（label, conf_max, started_at）、W `alert_firings` | AlertEngine（状態機械）、なめらかにする（移動平均 3 窓） |
| D6 | PC の通知で気づき 2 階へ | ライブアクティビティが「赤ちゃん: 泣いています」 | — | 時間指定通知＋強い振動、PC 常駐へ送信 → PC のデスクトップ通知。任意で SwitchBot ライト点滅 | 通知部品、PC に送る部品（即時送信、失敗なら 3 回再送）、家電操作部品 | W `alert_firings.delivered_phone/pc` | `UNNotificationRequest`（`interruptionLevel = .timeSensitive`）、PC 常駐の HTTP 受信（Tailscale）、Windows のトースト通知、SwitchBot API |
| D7 | あやす | なし | マイク、音の分類 | 再通知なし | クールダウン 60 秒。泣き声が 120 秒途切れたら状態を「静か」に戻し、イベントの終了時刻を書く | U `sound_events.ended_at` | 状態機械のタイマー |
| D8 | （寝ている間にチャイム。気づかない） | なし | マイク、音の分類 | なし（しきい値未満で通知しない） | `door_bell` 系が 0.65 で候補止まり。候補は「未確定」として記録 | W `sound_events`（status=candidate） | — |
| D9 | 朝「見守りを止める」 | ライブアクティビティの止めるボタン → アプリの夜のまとめカード `night_summary` | タッチ | 画面 | AudioHub 停止、ライブアクティビティ終了、集計 | U `listen_sessions.ended_at`、R `sound_events`（集計） | `Activity.end`、SQL 集計 |

### 場面 E: 例外

| ID | 人間 | フロント | 入力センサー | 出力 | バックエンド | DB | 要素技術 |
|---|---|---|---|---|---|---|---|
| E1 マイク拒否 | 「設定を開く」→ マイクをオン → 戻る | 聞くボタン灰色、案内カード `perm_card` | なし | 画面 | 前面復帰時に権限を再確認し、許可なら有効化 | U `base.permissions` | `AVAudioApplication.shared.recordPermission`、`UIApplication.openSettingsURLString`、`scenePhase` |
| E2 位置拒否／おおよそ | 曲は当たる。場所は「場所なし」か「〜付近（約 3 km）」 | 場所行、地図はピンでなく円 | GPS（おおよそ） | 画面 | LocationTagger が精度に応じて表示を変える | W `song_matches.place_precision='none'/'coarse'` | `CLAccuracyAuthorization.reducedAccuracy` |
| E3 うるさい | スピーカーから少し離す | レベル帯が赤、補足「音が大きすぎます」 | マイク | 画面 | 割れ率 > 2% で補足。15 秒で不一致なら 1 回だけ 30 秒まで延長。それでも不一致なら署名を保存 | W `pending_signatures`（理由=noisy）、W `listen_sessions(result=no_match)` | `SHSignatureGenerator.append(_:at:)`、`signature().dataRepresentation` |
| E4 オフライン | 押して待つ。後で通知を見る | 「オフラインです」表示、履歴に「照合待ち」行 | マイク | 画面、後で通知「さっきの曲がわかりました」 | 署名を保存。土台の通信監視が回復を知らせ、`pending_signatures` を順に照合 | W→R→D `pending_signatures`、W `song_matches`（matched_later=1） | `NWPathMonitor`、`SHSession.match(_:)`、`BGAppRefreshTask`（前面に無い場合） |
| E5 該当なし | 3 つの次の手から選ぶ | 該当なしカード（もう一度／鼻歌で探す／周りの音として見る） | なし | 画面 | 設定で残すなら履歴に記録 | W `listen_sessions(result=no_match)` | — |
| E6 中断（電話） | 通話後、何もしない | ライブアクティビティ「一時停止（通話中）」→ 再開 | なし→マイク | ロック画面、再開できなければ時間指定通知「見守りが止まっています」 | AudioHub が中断通知を受け、終了通知で `shouldResume` を見て再開。再開失敗は 5 秒おきに 3 回再試行 → 通知 | W `listen_sessions.gaps`（JSON で中断区間） | `AVAudioSession.interruptionNotification`、`.mediaServicesWereResetNotification` |
| E7 電池・高温 | 案内を読む | 通知・ライブアクティビティの文言 | 電池、温度状態 | 通知 | 20% 未満かつ非充電 → 曲の認識を止め、窓の重なりを 0% に。10% 未満 → 見守り停止と通知。`thermalState >= .serious` → 分析を 1 窓おきに | W `listen_sessions.degrade_log` | `UIDevice.batteryLevel`、`ProcessInfo.thermalState`、`isLowPowerModeEnabled` |
| E8 通知拒否 | 警告を読み、画面を開いたまま使う | 見守り開始時の警告シート | なし | 画面を開いている間は効果音と振動で知らせる | 通知部品の代わりに画面内の警報表示 | R `base.permissions` | `UNUserNotificationCenter.getNotificationSettings` |
| E9 アプリ終了 | 次に開いて案内を読む | 起動時のお知らせカード | なし | 画面 | 見守り中は 30 秒ごとに「生きている」時刻を書いておき、次回起動時に差を見て終了時刻を推定 | R/U `listen_sessions.last_heartbeat_at` | — |
| E10 ヘッドホン | 表示を見る | 「マイク: iPhone 本体」表示 | マイク経路 | 画面 | 経路変更を受けて本体マイクを優先指定 | — | `AVAudioSession.routeChangeNotification`、`setPreferredInput(_:)`（`.builtInMic`） |

### 場面 F: 録音モードで新しい音を教えて試験する

| ID | 人間 | フロント | 入力センサー | 出力 | バックエンド | DB | 要素技術 |
|---|---|---|---|---|---|---|---|
| F1 | 未確定の行を長押し →「この音を覚えさせる」→「足す」 | 行の長押しメニュー、機能追加の確認シート | タッチ | 画面 | PC の Claude が T01〜T05 の部品を定義に足してつなぐ（MCP「部品を足す・つなぐ」）。版を上げる | W `base.app_versions`（v2）、R `sound_events`（その行の時刻） | MCP、JSON Schema 検査 |
| F2 | 名前を音声入力、種類を選ぶ | 入力フォーム `teach_form`（名前・種類・通知するか） | マイク（音声認識）、タッチ | 画面 | 下書きを作る | W `custom_sounds`（status=collecting） | `SFSpeechRecognizer` |
| F3 | 30 秒黙って待つ | 録音モード帯（赤）、手順 1 の表示と残り秒 | マイク | 画面 | Recorder が MCAP に記録開始。背景音として 30 秒を切り出し | W `custom_sound_samples`（kind=background）、W `audio_clips`、W `base.recordings`（MCAP） | MCAP（`/audio/pcm`、`/ui/state`、`/touch`、`/speech`、`/parts/*` の各チャンネル）、AAC か FLAC で保存 |
| F4 | 家族にチャイムを押してもらう。2 回目以降は 2 階の棚に置いて録る | 手順 2 の表示、置き場所の助言 | マイク | 画面 | 立ち上がり検出（短時間エネルギーの急増）で区間を自動切り出し、前後 0.5 秒を付ける | W `custom_sound_samples`（kind=positive, 区間） | Accelerate（短時間エネルギー・スペクトルフラックス） |
| F5 | 違う区間を×。鳴り終わってから「今のがチャイム」と言う | 波形 `sample_wave` に区間の枠、×ボタン | マイク、タッチ、音声認識 | 画面 | 発話の区間は学習データから除外（発話の時刻とラベルを MCAP に記録）。×された区間は kind=rejected | U `custom_sound_samples.kind`、W `base.recordings` のラベル | `SFSpeechRecognizer`（ラベル）、MCAP の時刻合わせ |
| F6 | 「簡易版」の完了表示を見る | 完了カード | なし | 画面、軽い振動 | 埋め込みモデルで各正例を埋め込み → 平均と分散を保存。近傍照合をすぐ有効化（しきい値は正例と背景の距離から自動） | W `custom_sounds`（status=quick_ready, centroid BLOB）、W `alert_rules`（新規） | Core ML（音の埋め込みモデル、例: YAMNet 相当を量子化した小モデル）、余弦距離 |
| F7 | 追加依頼を読み、ドアを閉める音を 5 回録る | 依頼カード（PC から） | マイク | 画面 | SyncAgent が正例・負例・背景を PC へ。PC の Claude がモデル学習を開始、足りない負例を「追加データを頼む」で依頼 | W `sync_outbox`、W `custom_sound_samples`（kind=negative） | MCP「モデル学習」「追加データを頼む」、PC: Create ML `MLSoundClassifier`（Mac）または PyTorch＋coremltools（Windows） |
| F8 | 試験結果を見て「配置」 | 試験結果カード（見逃し・誤検知・混同表） | なし | 画面 | PC で「録画で試験」→ 基準を満たしたモデルを端末へ「配置」。端末は Core ML モデルをコンパイルして差し替え | W `ml_models`（version, metrics JSON, path）、U `custom_sounds.status=model_ready` | `MLModel.compileModel(at:)`、`SNClassifySoundRequest(mlModel:)` |
| F9 | もう一度チャイムを鳴らしてもらい確かめる | 周りの音タブに「うちのチャイム 0.94」 | マイク、自作の音 | 通知・振動 | CustomSoundMatcher（本版）と AlertEngine | W `sound_events`、W `alert_firings` | — |

### 場面 G: 鼻歌で探す

| ID | 人間 | フロント | 入力センサー | 出力 | バックエンド | DB | 要素技術 |
|---|---|---|---|---|---|---|---|
| G1 | 劣化の説明を読んで同意 | 機能追加の確認シート（「探せるのは履歴の曲と AI の推測」） | タッチ | 画面 | 定義に鼻歌の部品を追加（版を上げる） | W `base.app_versions` | — |
| G2 | 「鼻歌」ボタンを押す | 鼻歌画面 `hum_screen`、手順表示 | タッチ | 画面 | AudioHub を `.measurement` で起動（声の処理を切って生の音高を取る） | — | `AVAudioSession.Mode.measurement` |
| G3 | 口元 10〜20 cm で 10 秒歌う | 音高の線 `pitch_plot` | マイク、音高抽出 | 画面 | 音高抽出（10 ms ごと、有声区間のみ） | — | 音高抽出（YIN／自己相関を Accelerate で）。新部品 `pitch_track` |
| G4 | 結果を待つ | 「端末内で探しています」 | なし | 画面 | 音高列 → 半音の上下の並び（調に依らない）→ 旋律目録と DTW で照合 | R `hum_melodies`、W `hum_queries`（pitch_seq BLOB, best_score） | 新部品 `melody_match`（DTW） |
| G5 | 「送る」を押し、一言添える | 送信の確認シート（何を・どこへ送るか明記）、一言の入力欄 | タッチ、音声認識 | 画面 | クラウドの Gemini に 10 秒の音声＋一言を送り、候補 3 つを JSON で受ける | U `hum_queries.cloud_sent=1` | Gemini API（音声入力・構造化出力）、送信前に 16 kHz モノラル AAC に縮める |
| G6 | 候補を試聴し「これだった」 | 候補リスト（AI 推測の印つき）、試聴ボタン | タッチ | 画面、試聴の音 | 選んだ曲を記録し、鼻歌の音高列を正解の曲と結びつけて目録に追加 | U `hum_queries.chosen_track_id`、W `hum_melodies`、W `song_tracks` | MusicKit（`MusicCatalogSearchRequest`、プレビュー URL）、`AVPlayer` |

### 場面 H: 触りながら喋って直す

| ID | 人間 | フロント | 入力センサー | 出力 | バックエンド | DB | 要素技術 |
|---|---|---|---|---|---|---|---|
| H1 | 長押し →「修正」 | 修正モード（点線の枠・「修正中」帯） | タッチ | 画面 | 土台の修正モード開始。触った部品の ID と時刻、発話を記録 | W `base.edit_sessions` | 土台の修正モード |
| H2 | ジャンル行を触りながら「これいらない」 | 触った部品が強調、変更案「ジャンルを消す」 | タッチ、マイク（音声認識） | 画面 | 触った部品 `result_card.fields.genre` と発話を時刻で結び、命令に変える（端末内 LLM で十分。曖昧なら PC の Claude） | W `base.edit_commands` | Apple の端末内 LLM（Foundation Models）、`SFSpeechRecognizer` |
| H3 | 場所行を触りながら「地図の小窓にして」 | 変更案「場所欄を小さな地図に（高さ 120）」 | タッチ、マイク | 画面 | 部品の差し替え（`place_row` → `mini_map`） | W `base.edit_commands` | 同上 |
| H4 | 聞くボタンを触りながら「夜は振動だけ」→ 確認に「はい」 | 確認の吹き出し「通知部品の夜間設定ですか？」 | タッチ、マイク | 画面 | 触った部品と話の対象が食い違うので確認を挟む | W `base.edit_commands`（resolved_target=notify_alert.quiet_hours） | 同上 |
| H5 | 「適用」 | 差分の一覧、「元に戻す」（24 時間） | タッチ | 画面 | 定義の差分を検査（予算内か）→ 版を上げて再読み込み | W `base.app_versions`（v4）、U `app_settings` | JSON Schema、JSON Patch |

### 場面 I: 履歴の振り返り

| ID | 人間 | フロント | 入力センサー | 出力 | バックエンド | DB | 要素技術 |
|---|---|---|---|---|---|---|---|
| I1 | 履歴タブを開く | 種類の切り替え `history_kind`、検索欄 `history_search`、期間 | タッチ | 画面 | 一覧の問い合わせ（50 件ずつ） | R `song_matches` JOIN `song_tracks` LEFT JOIN `places` | SwiftUI `List`（遅延読み込み） |
| I2 | 3 件目を押す | 結果カード（場所は小さな地図） | タッチ | 画面 | ジャケット画像はキャッシュから | R `song_matches`、R `song_tracks.artwork_path` | `AsyncImage`／ファイルキャッシュ、MapKit `Map` |
| I3 | 地図表示に切り替え | 地図 `history_map`（ピン・まとまりの数字） | タッチ | 画面 | 地図の表示範囲で問い合わせ。登録地は 1 点にまとめる | R `song_matches`（lat/lon の範囲で索引） | MapKit（`Annotation`、クラスタリング） |
| I4 | 「カフェ」と検索 | 一覧が絞られる | キーボード | 画面 | 全文検索 | R `history_fts` | SQLite FTS5 |
| I5 | 周りの音に切り替え、誤検知に「違う」 | 日ごとの帯グラフ `sound_chart`、通知した記録の一覧 | タッチ | 画面 | 誤検知を記録。同じ音の誤検知が週 3 回を超えたら、しきい値を上げる提案を出す | R `sound_events`、W `feedback`（kind=false_positive） | Swift Charts |
| I6 | 1 件を払って削除／場所だけ消す | 払う操作のボタン | タッチ | 画面 | 削除は「ゴミ箱」扱い（30 日で完全削除）。場所だけ消すは lat/lon/place_name を NULL に | U `song_matches.deleted_at` または U 場所列を NULL、W `sync_outbox`（PC にも反映） | — |
| I7 | 雲の印の音声を再生 | 雲の印、読み込み中の表示 | タッチ | 音声再生 | SyncAgent が PC から取り戻す（Tailscale） | R `audio_clips`（local_state=pc_only）、U local_state=restored | `URLSession`、`AVAudioPlayer` |
| I8 | 設定 →「書き出し」 | 書き出しシート（CSV／JSON） | タッチ | 共有シート | 一時ファイルを作り共有 | R 全履歴 | `ShareLink`、`UIActivityViewController` |

---
## 4. アプリ定義の全文（YAML）

- 場面 A（初版）＋ F（自作の音）＋ G（鼻歌）＋ H（修正）を反映した **v4 の完成形**。初版 v1 は、このうち `# [F]` `# [G]` の印がついた部品・画面を持たない。
- 部品の型名は CONCEPT.md の層に沿う: `input.*`／`proc.*`／`output.*`／`ui.*`／`data.*`／`escape.*`。`# 新` は 6 章で提案する新しい部品。
- 配線は各部品の `in:` に「部品 ID.出力名」を書く方式。イベントは `on:` で受ける。
- 表の宣言は 5 章の CREATE TABLE と同じ内容を型だけで書いた短縮形（土台がここから CREATE を生成する）。索引は `index:` で宣言。
- サイズの実測（この YAML を Python で読み込んで計測）: YAML は約 22 KB（UTF-8、コメント込み。日本語は 1 文字 3 バイト）、空白なしの JSON にすると約 20 KB、gzip で約 7.6 KB。CONCEPT.md の目標「数 KB」を**超えている**（9 章 #9）。v1（場面 A だけ）は鼻歌・教える画面・自作の音の部品が無いので、この 6 割程度の見込み。

```yaml
schema: app-def/0.1
meta:
  id: oto-shirube
  name: おとしるべ
  version: 4
  icon: { symbol: waveform.and.magnifyingglass, tint: base.accent }
  description: 流れている曲を当て、周りの音を見分けて知らせる。履歴は場所つき。
  requested_by: "流れてる曲を当てるアプリが欲しい。履歴と場所も残して。赤ちゃんの泣き声とドアチャイムが鳴ったら通知して。"
  locale: ja-JP
  budget: { startup_ms: 500, listen_ready_ms: 800, def_kb_gz: 8 }
  min_os: { ios: "17.0", android: 29 }

permissions:
  - id: mic
    kind: microphone
    why: 曲と周りの音を聞くため。音は端末の中で分析し、録音は残しません。
    required: true
  - id: loc
    kind: location_when_in_use
    why: どこで聞いた曲かを記録するため（使っている間だけ）。
    required: false
  - id: notify
    kind: notifications
    options: { time_sensitive: true }
    why: 赤ちゃん・ドアチャイムなどを知らせるため。
    required: false
  - id: bg_audio
    kind: background_audio          # UIBackgroundModes: audio
    why: 画面を消しても見守りを続けるため。
    required: false
  - id: music                       # [G] 試聴のときだけ求める
    kind: apple_music
    ask: on_first_use
    required: false

services:
  - id: shazam
    kind: song_catalog.shazamkit
    sends: audio_signature           # 音そのものは送らない
  - id: lyrics                       # 頼まれたら足す（v4 では無効）
    kind: http_json
    enabled: false
    url_template: "https://lrclib.net/api/get?track_name={title}&artist_name={artist}&duration={duration}"
  - id: gemini                       # [G]
    kind: cloud_ai.gemini
    sends: audio_clip_on_confirm     # 毎回確認してから送る
  - id: pc
    kind: base.pc_agent

settings:                             # 設定画面に自動で並ぶ値（ユーザーが変えられる）
  auto_listen_on_open: { type: bool, default: true, label: 開いたらすぐ聞く }
  tap_listen_max_s: { type: int, default: 15, min: 8, max: 30 }
  noisy_extend_s: { type: int, default: 15 }
  song_dedupe_min: { type: int, default: 30 }
  keep_no_match: { type: bool, default: false, label: 見つからなかった記録も残す }
  monitor_song_too: { type: bool, default: false, label: 見守り中も曲を当てる }
  save_alert_clips: { type: bool, default: false, label: 通知した音を前後 5 秒保存 }
  prefer_builtin_mic: { type: bool, default: true }
  quiet_hours: { type: time_range, default: "22:00-07:00", label: 夜は音なし（振動だけ） }
  retention_days_events: { type: int, default: 365 }
  retention_days_clips_local: { type: int, default: 30 }

data:
  tables:
    places:            { cols: "id pk, name text, lat real, lon real, radius_m real, mask_coords bool, created_at ts" }
    listen_sessions:   { cols: "id pk, mode enum(tap,auto_song,monitor,hum,teach), started_at ts, ended_at ts?, result enum(match,no_match,offline,cancelled,error)?, gaps json?, degrade_log json?, last_heartbeat_at ts?, def_version int", index: [started_at, mode] }
    song_tracks:       { cols: "id pk, shazam_id text uniq, isrc text?, title text, artist text, album text?, genres json?, release_date text?, explicit bool?, artwork_url text?, artwork_path text?, apple_music_url text?, total_count int, first_heard_at ts, last_heard_at ts", index: [artist, last_heard_at] }
    song_matches:      { cols: "id pk, session_id fk(listen_sessions), track_id fk(song_tracks), matched_at ts, offset_s real?, frequency_skew real?, repeat_count int, matched_later bool, lat real?, lon real?, h_acc_m real?, place_id fk(places)?, place_name text?, place_precision enum(full,coarse,masked,none), note text?, opened_external bool, deleted_at ts?", index: [matched_at, track_id, "lat,lon", place_id] }
    pending_signatures: { cols: "id pk, session_id fk, created_at ts, reason enum(offline,noisy,no_match), sig_path text, duration_s real, lat real?, lon real?, place_id fk?, tries int, next_try_at ts?" }
    sound_events:      { cols: "id pk, session_id fk, source enum(builtin,custom,minute_summary), label text, custom_sound_id fk?, status enum(candidate,confirmed,rejected,summary), conf_max real, conf_mean real, started_at ts, ended_at ts?, clip_id fk(audio_clips)?, lat real?, lon real?, place_id fk?", index: [started_at, label, status] }
    alert_rules:       { cols: "id pk, label text, source enum(builtin,custom), custom_sound_id fk?, display_name text, enabled bool, threshold real, consecutive int, cooldown_s int, quiet_hours text?, to_pc bool, to_light bool, sound bool, created_at ts" }
    alert_firings:     { cols: "id pk, rule_id fk, event_id fk, fired_at ts, delivered_phone bool, delivered_pc bool, delivered_light bool, user_ack_at ts?, feedback enum(correct,false_positive)?", index: [fired_at] }
    custom_sounds:     { cols: "id pk, name text, kind enum(alert,log_only), status enum(collecting,quick_ready,training,model_ready,retired), centroid blob?, quick_threshold real?, model_id fk(ml_models)?, created_at ts" }
    custom_sound_samples: { cols: "id pk, custom_sound_id fk, kind enum(positive,negative,background,rejected), clip_id fk(audio_clips), start_s real, end_s real, spoken_label text?, recording_id text?, created_at ts", index: [custom_sound_id, kind] }
    ml_models:         { cols: "id pk, purpose enum(custom_sound,embedding), version int, path text, sha256 text, metrics json, trained_on text, deployed_at ts?, active bool" }
    hum_queries:       { cols: "id pk, session_id fk, created_at ts, pitch_seq blob, interval_seq blob, best_local_track_id fk?, best_local_score real?, cloud_sent bool, cloud_candidates json?, chosen_track_id fk?, user_hint text?, clip_id fk?" }
    hum_melodies:      { cols: "id pk, track_id fk(song_tracks), interval_seq blob, source enum(user_hum,catalog), created_at ts", index: [track_id] }
    audio_clips:       { cols: "id pk, path text, codec enum(aac,flac), sample_rate int, duration_s real, bytes int, purpose enum(alert,teach,hum,test), local_state enum(local,synced,pc_only,restored), created_at ts, expires_at ts?" }
    feedback:          { cols: "id pk, target_table text, target_id int, kind enum(false_positive,missed,wrong_song,good), created_at ts, note text?" }
    lyrics_cache:      { cols: "track_id pk fk, synced bool, body text, source text, fetched_at ts" }   # 無効中は作らない
    sync_outbox:       { cols: "id pk, table_name text, row_id int, op enum(upsert,delete,file), file_path text?, queued_at ts, sent_at ts?, tries int", index: [sent_at] }
    app_settings:      { cols: "key pk text, value json" }
  fts:
    history_fts: { over: [song_tracks.title, song_tracks.artist, song_matches.place_name, song_matches.note] }
  files:
    root: app://oto-shirube/
    dirs: { artwork: artwork/, clips: clips/, signatures: signatures/, models: models/ }
    quota_mb: 300
  sync:
    to: pc
    tables: all
    files: [clips]                      # artwork は再取得でき、署名は端末で照合するので送らない
    when: [wifi, tailscale]
    delete_local_after: { clips: 30d, signatures: on_match }

inputs:
  - id: hub
    type: input.audio_hub               # 新: マイク 1 本を分配
    config: { sample_rate: 48000, prefer_builtin_mic: $settings.prefer_builtin_mic, session_mode_by_consumer: { hum: measurement, default: default } }
  - id: ring
    type: input.audio_ring_buffer        # 新
    in: hub.pcm
    config: { seconds: 10, keep_in_memory_only: true }
  - id: level
    type: input.audio_level              # 新（マイクの派生）
    in: hub.pcm
    config: { rate_hz: 10, clip_ratio_warn: 0.02, low_db_warn: -50 }
  - id: song
    type: input.song_recognition
    in: hub.pcm
    config: { provider: shazamkit, max_s: $settings.tap_listen_max_s, extend_on_noisy_s: $settings.noisy_extend_s, offline: save_signature, custom_catalogs: [] }
  - id: ambient
    type: input.sound_classify
    in: hub.pcm
    config: { model: builtin.v1, window_s: 1.5, overlap: 0.5, top_k: 5, label_map: builtin.sound_labels_ja }
  - id: custom                           # [F]
    type: input.custom_sound             # 新
    in: hub.pcm
    config: { embedding_model: shared.audio_embed_q8, quick_from: custom_sounds, model_from: ml_models, window_s: 1.0, overlap: 0.5 }
  - id: pitch                            # [G]
    type: input.pitch_track              # 新
    in: hub.pcm
    config: { hop_ms: 10, fmin_hz: 70, fmax_hz: 1000, voiced_only: true, max_s: 15 }
  - id: gps
    type: input.gps
    config: { mode: one_shot_on_event, accuracy: best_for_navigation_if_foreground, timeout_s: 5 }
  - id: battery
    type: input.device_power             # 新（電池・低電力・温度）
  - id: net
    type: input.network_state            # 新（オフライン判定）
  - id: notif_resp
    type: input.notification_response

process:
  - id: noisy_hint
    type: proc.threshold
    in: [level.clip_ratio, ambient.top]
    config: { rules: [ { when: "level.clip_ratio > 0.02", emit: too_loud }, { when: "ambient.score('speech') > 0.6", emit: speech_heavy }, { when: "level.rms_db < -50", emit: too_quiet } ] }
  - id: song_dedupe
    type: proc.aggregate
    in: song.match
    config: { key: shazam_id, within_min: $settings.song_dedupe_min, on_repeat: increment(song_matches.repeat_count) }
  - id: place_tag
    type: proc.place_tag                 # 新（登録地の丸め＋逆ジオコーディング）
    in: [gps.fix]
    config: { places_table: places, reverse_geocode: true, coarse_label_km: 3 }
  - id: smooth
    type: proc.smooth
    in: [ambient.scores, custom.scores]
    config: { method: moving_average, windows: 3 }
  - id: alert_sm
    type: proc.state_machine
    in: smooth.scores
    config:
      rules_from: alert_rules            # 表の行ごとに 1 つずつ状態機械を持つ
      states: [quiet, candidate, confirmed, cooldown]
      transitions:
        - { from: quiet, to: candidate, when: "score >= rule.threshold" }
        - { from: candidate, to: confirmed, when: "consecutive >= rule.consecutive" }
        - { from: candidate, to: quiet, when: "score < rule.threshold * 0.8" , log: candidate }
        - { from: confirmed, to: cooldown, after: 0 }
        - { from: cooldown, to: quiet, after_s: "rule.cooldown_s", and_silent_s: 120 }
  - id: event_log
    type: proc.aggregate
    in: [smooth.scores, alert_sm.transition]
    config: { per_minute_top: 5, keep_raw_windows: false, write: sound_events }
  - id: power_guard
    type: proc.state_machine
    in: [battery.level, battery.charging, battery.thermal, battery.low_power]
    config:
      states: [normal, saver, stop]
      transitions:
        - { to: saver, when: "(level < 0.2 && !charging) || low_power || thermal >= serious" }
        - { to: stop, when: "level < 0.1 && !charging" }
        - { to: normal, when: "level >= 0.25 || charging" }
      effects: { saver: { song.enabled: false, ambient.overlap: 0.0 }, stop: { hub.stop: true } }
  - id: offline_retry
    type: proc.queue_retry               # 新（保留して後で照合）
    in: [song.signature_saved, net.online]
    config: { table: pending_signatures, backoff_s: [0, 60, 600, 3600], max_tries: 6, run_in_bg_refresh: true }
  - id: hum_match                        # [G]
    type: proc.melody_match              # 新
    in: pitch.seq
    config: { method: dtw_intervals, catalog: hum_melodies, min_score: 0.6, top_k: 3 }
  - id: hum_cloud                        # [G]
    type: proc.ask_ai
    in: [ring.last(hum), ui.hum_hint.text]
    config:
      provider: gemini
      confirm_before_send: true
      input: audio
      prompt: |
        これは鼻歌の録音です。添えられた一言を参考に、曲の候補を最大 3 つ挙げてください。
        確信が無ければ low とし、作り話をしないでください。
      output_schema: { candidates: [ { title: str, artist: str, confidence: enum(low,mid,high), reason: str } ] }
  - id: quick_learn                      # [F]
    type: proc.custom_sound_enroll       # 新
    in: [teach.samples]
    config: { min_positive: 5, background_s: 30, auto_threshold: "midpoint(pos_dist_p95, bg_dist_p05)" }
  - id: segmenter                        # [F]
    type: escape.script                  # 逃げ道（6 章 6.3）
    in: hub.pcm_16k
    script: scripts/onset_segment.js
    io: { in: { frames: "float32[]", sr: int }, out: { segments: "[{start_s, end_s, peak_db}]" } }
    limits: { cpu_ms_per_s: 30 }

outputs:
  - id: haptic_ok
    type: output.vibrate
    on: song.match
    config: { pattern: success }
  - id: sfx_ok
    type: output.sound_effect
    on: song.match
    config: { asset: shared.sfx.found_short, respect_silent_switch: true }
  - id: save_match
    type: output.save
    on: song_dedupe.new
    config: { tables: [song_tracks, song_matches], with: [place_tag.result] }
  - id: notify_alert
    type: output.notify
    on: alert_sm.confirmed
    config:
      title: "{rule.display_name}"
      body: "{time:HH:mm} に聞こえました"
      interruption: time_sensitive
      sound: { default: true, quiet_hours: $settings.quiet_hours, quiet: vibrate_only }
      actions: [ { id: ack, title: 確認した }, { id: wrong, title: 違う } ]
  - id: notify_late_match
    type: output.notify
    on: offline_retry.matched
    config: { title: さっきの曲がわかりました, body: "{track.title} / {track.artist}" }
  - id: notify_stopped
    type: output.notify
    on: [hub.interrupted_unrecovered, power_guard.stop, hub.terminated_detected]
    config: { title: 見守りが止まっています, body: "{reason}", interruption: time_sensitive }
  - id: to_pc_alert
    type: output.send_pc
    on: alert_sm.confirmed
    when: "rule.to_pc"
    config: { channel: desktop_notify, retries: 3 }
  - id: light_alert
    type: output.home_appliance
    on: alert_sm.confirmed
    when: "rule.to_light"
    config: { provider: switchbot, device: $user.light_device, action: blink, times: 3, via: pc_or_cloud }
  - id: clip_save
    type: output.save_audio_clip         # 新（リングバッファから切り出し）
    on: alert_sm.confirmed
    when: "$settings.save_alert_clips"
    config: { from: ring, pre_s: 5, post_s: 5, codec: aac, table: audio_clips }
  - id: live
    type: output.live_activity           # 新
    on: [listen_sessions.monitor_started, alert_sm.transition, hub.interrupted, power_guard.state]
    config: { template: status_with_stop, update_only_on_change: true, stop_intent: stop_monitor }
  - id: open_music
    type: output.open_url
    on: ui.result_card.open_music
    config: { url: "{track.apple_music_url}" }
  - id: share_song
    type: output.share
    on: ui.result_card.share
    config: { text: "{track.title} / {track.artist} {track.apple_music_url}" }
  - id: feedback_save
    type: output.save
    on: [notif_resp.wrong, ui.sound_list.wrong]
    config: { table: feedback, kind: false_positive, also: "alert_firings.feedback" }

screens:
  root: { type: ui.tabs, id: main_tabs, tabs: [listen, history, ambient, settings] }
  listen:
    title: 聞く
    children:
      - { type: ui.button, id: listen_button, style: primary_round_xl, states: { idle: 聞く, listening: 聞いています, disabled: マイクが使えません }, on_tap: song.start, auto_start: $settings.auto_listen_on_open }
      - { type: ui.waveform, id: level_wave, in: level.rms }                       # 新
      - { type: ui.level_meter, id: level_meter, in: level, zones: [quiet, ok, loud] } # 新
      - { type: ui.text, id: hint_text, in: noisy_hint, map: { too_loud: 音が大きすぎます。少し離して, speech_heavy: 話し声が多い。スピーカーに近づけて, too_quiet: 音が小さい。近づけて } }
      - { type: ui.text, id: ambient_mini, in: ambient.top1, format: "周りの音: {label_ja}" }
      - { type: ui.button, id: hum_button, label: 鼻歌, icon: music.mic, on_tap: nav(hum) }   # [G]
      - { type: ui.card, id: perm_card, visible_when: "!perm.mic", text: マイクが使えないため、曲も周りの音も聞けません, action: open_settings }
      - { type: ui.card, id: no_match_card, on: song.no_match, actions: [ { label: もう一度, do: song.start }, { label: 鼻歌で探す, do: nav(hum) }, { label: 周りの音として見る, do: nav(ambient) } ] }
    sheets:
      - id: result_card
        type: ui.card
        on: song.match
        fields: [artwork, title, artist, album, release_date, explicit, offset]   # H2 で genre を削除
        children:
          - { type: ui.map, id: mini_map, height: 120, in: place_tag.result, empty_text: 場所なし }   # H3 で place_row から差し替え
        actions: [ { id: open_music, label: Apple Music で開く }, { id: share, label: 共有 }, { id: note, label: メモ } ]
  history:
    title: 履歴
    children:
      - { type: ui.segmented, id: history_kind, options: [曲, 周りの音, 鼻歌] }
      - { type: ui.search, id: history_search, fts: history_fts }
      - { type: ui.date_range, id: history_range }
      - { type: ui.toggle_view, id: history_view, options: [list, map] }
      - type: ui.list
        id: history_list
        source: "SELECT ... FROM song_matches m JOIN song_tracks t ON t.id=m.track_id LEFT JOIN places p ON p.id=m.place_id WHERE m.deleted_at IS NULL ORDER BY m.matched_at DESC"
        row: { image: t.artwork_path, title: t.title, subtitle: "{t.artist}・{m.place_name}", trailing: "{m.matched_at:relative}", badge: "m.repeat_count>1" }
        swipe: [ { label: 削除, do: soft_delete }, { label: 場所だけ消す, do: clear_place } ]
        cloud_badge_when: "clip.local_state = 'pc_only'"
        on_tap: open(result_card)
      - { type: ui.map, id: history_map, visible_when: "history_view=map", source: song_matches, cluster: true, place_masked_as_single: true }
      - { type: ui.chart, id: sound_chart, visible_when: "history_kind=周りの音", kind: stacked_bar_by_day, source: sound_events }
  ambient:
    title: 周りの音
    children:
      - { type: ui.button, id: monitor_button, states: { idle: 見守りを始める, running: 見守りを止める }, confirm_sheet: monitor_confirm }
      - { type: ui.list, id: live_top, in: smooth.scores, top_k: 3, row: { title: "{label_ja}", trailing: "{score:%.2f}" } }
      - { type: ui.chart, id: timeline, kind: band_timeline, source: sound_events, window: 2h }
      - { type: ui.list, id: alert_rules_list, source: alert_rules, row: { title: display_name, toggle: enabled, detail: "しきい値 {threshold}" } }
      - { type: ui.list, id: sound_list, source: "sound_events ORDER BY started_at DESC", row_actions: [ { id: wrong, label: 違う }, { id: teach, label: この音を覚えさせる, do: nav(teach) } ] }   # [F]
      - { type: ui.card, id: night_summary, on: monitor.stopped, source: "sound_events WHERE session_id = :last" }
  teach:                                    # [F]
    title: 新しい音を教える
    recorder: on                            # 土台の録画（録音）モード
    children:
      - { type: ui.form, id: teach_form, fields: [ { id: name, type: text, voice: true }, { id: kind, type: choice, options: [通知する音, 記録だけ] } ] }
      - { type: ui.steps, id: teach_steps, steps: [ { text: "何もしない普段の音を 30 秒録ります（話さないで）", capture: background_30s }, { text: "その音を鳴らしてください。自動で切り出します。鳴り終わってから話して", capture: positives, min: 5, max: 10 }, { text: "似ている別の音があれば録ってください", capture: negatives, optional: true } ] }
      - { type: ui.waveform, id: sample_wave, segments_from: segmenter, editable: reject_only }
      - { type: ui.card, id: pc_request, on: pc.request_more_data }
      - { type: ui.card, id: test_result, on: pc.test_done, actions: [ { label: 配置, do: deploy_model }, { label: やめる } ] }
  hum:                                      # [G]
    title: 鼻歌で探す
    children:
      - { type: ui.text, text: "10 秒ほど、ふんふんで歌ってください。口を iPhone の下から 10〜20 cm" }
      - { type: ui.pitch_plot, id: pitch_plot, in: pitch.seq }          # 新
      - { type: ui.text_input, id: hum_hint, placeholder: "ヒント（任意）: 年代・ジャンル・歌詞の一部", voice: true }
      - { type: ui.list, id: hum_candidates, in: [hum_match.top, hum_cloud.candidates], badge_when_cloud: AI の推測, actions: [ { label: 試聴, do: preview }, { label: これだった, do: choose } ] }
  settings:
    title: 設定
    children:
      - { type: ui.settings_form, from: settings }
      - { type: ui.list, id: places_list, source: places, actions: [add_current, delete] }
      - { type: ui.button, label: 書き出し, do: export(csv|json) }

modes:
  tap:       { uses: [hub, level, song, ambient, gps], stop_on: [song.match, song.timeout] }
  auto_song: { uses: [hub, level, song, gps], loop: { gap_s: 5, after_match_wait_s: 60 }, background: true }
  monitor:   { uses: [hub, ring, ambient, custom, alert_sm, event_log, power_guard], optional: { song: $settings.monitor_song_too }, background: true, heartbeat_s: 30 }
  hum:       { uses: [hub, ring, pitch, hum_match], session_mode: measurement, foreground_only: true }
  teach:     { uses: [hub, ring, segmenter, custom], recorder: true, foreground_only: true }

schedules:
  - { id: retry_signatures, every: 15m, when: net.online, do: offline_retry.run }
  - { id: cleanup, daily_at: "04:00", do: [ "purge(sound_events, older_than: $settings.retention_days_events)", "purge_local_files(clips, older_than: $settings.retention_days_clips_local, only_if_synced: true)", "hard_delete(soft_deleted_older_than: 30d)" ] }
  - { id: threshold_review, weekly: sun 09:00, do: "suggest_threshold_changes(from: feedback)" }
  - { id: sync, on: [wifi_connected, tailscale_up], do: sync.push }

tests:                                     # 7 章の試験を参照（録画を再生して実行）
  suite: tests/oto-shirube.v4.yaml
  gates: [T-SONG-01, T-SONG-02, T-AMB-01, T-AMB-02, T-AMB-03, T-CUS-01, T-BG-01, T-PWR-01]

escapes:
  scripts:
    - { id: onset_segment, path: scripts/onset_segment.js, reason: 立ち上がり検出の区間切り出し。部品化候補 }
  free_screens: []
```

---
## 5. データベース設計

### 5.1 方針

- 小アプリ専用の SQLite（`app://oto-shirube/db.sqlite`）。WAL モード、外部キー有効。
- 時刻はすべて UTC の ISO 8601 文字列ではなく **UNIX ミリ秒の INTEGER**（並べ替え・範囲検索が速い）。表示時に端末のタイムゾーンへ。
- 削除は原則「論理削除（`deleted_at`）→ 30 日後に物理削除」。PC 側も同期で同じ扱い。
- **生の音は表に入れない**。音声ファイルはファイル領域に置き、`audio_clips` から参照する。分類の生の窓（1.5 秒ごと）も保存しない（1 分集計と確定イベントだけ）。
- 土台の共通表（`base.apps`・`base.app_versions`・`base.permissions`・`base.requests`・`base.jobs`・`base.recordings`・`base.edit_sessions`・`base.edit_commands`）は土台の DB にあり、ここでは定義しない。

### 5.2 CREATE TABLE

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL                         -- JSON
);

CREATE TABLE places (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,                  -- 例: 自宅
  lat         REAL NOT NULL,
  lon         REAL NOT NULL,
  radius_m    REAL NOT NULL DEFAULT 150,
  mask_coords INTEGER NOT NULL DEFAULT 1,     -- 1 なら内側の記録は座標を保存しない
  created_at  INTEGER NOT NULL
);

CREATE TABLE listen_sessions (
  id                INTEGER PRIMARY KEY,
  mode              TEXT NOT NULL CHECK (mode IN ('tap','auto_song','monitor','hum','teach')),
  started_at        INTEGER NOT NULL,
  ended_at          INTEGER,
  result            TEXT CHECK (result IN ('match','no_match','offline','cancelled','error')),
  gaps              TEXT,                     -- JSON: [{from,to,reason}]
  degrade_log       TEXT,                     -- JSON: [{at,state}]
  last_heartbeat_at INTEGER,
  def_version       INTEGER NOT NULL
);
CREATE INDEX ix_sessions_started ON listen_sessions(started_at);
CREATE INDEX ix_sessions_mode    ON listen_sessions(mode, started_at);

CREATE TABLE song_tracks (
  id              INTEGER PRIMARY KEY,
  shazam_id       TEXT UNIQUE,               -- SHMediaItem.shazamID（自作目録は 'custom:<id>'）
  isrc            TEXT,
  title           TEXT NOT NULL,
  artist          TEXT NOT NULL,
  album           TEXT,
  genres          TEXT,                       -- JSON 配列
  release_date    TEXT,
  explicit        INTEGER,
  artwork_url     TEXT,
  artwork_path    TEXT,                       -- files/artwork/<shazam_id>.jpg（再取得可能なキャッシュ）
  apple_music_url TEXT,
  total_count     INTEGER NOT NULL DEFAULT 0,
  first_heard_at  INTEGER NOT NULL,
  last_heard_at   INTEGER NOT NULL
);
CREATE INDEX ix_tracks_artist ON song_tracks(artist);
CREATE INDEX ix_tracks_last   ON song_tracks(last_heard_at DESC);
CREATE INDEX ix_tracks_isrc   ON song_tracks(isrc);

CREATE TABLE song_matches (
  id                INTEGER PRIMARY KEY,
  session_id        INTEGER NOT NULL REFERENCES listen_sessions(id),
  track_id          INTEGER NOT NULL REFERENCES song_tracks(id),
  matched_at        INTEGER NOT NULL,
  offset_s          REAL,                     -- predictedCurrentMatchOffset
  frequency_skew    REAL,
  repeat_count      INTEGER NOT NULL DEFAULT 1,
  matched_later     INTEGER NOT NULL DEFAULT 0,  -- オフライン保留から照合
  lat               REAL,
  lon               REAL,
  h_acc_m           REAL,
  place_id          INTEGER REFERENCES places(id),
  place_name        TEXT,                     -- 逆ジオコーディング結果 or 登録地名
  place_precision   TEXT NOT NULL DEFAULT 'none' CHECK (place_precision IN ('full','coarse','masked','none')),
  note              TEXT,
  opened_external   INTEGER NOT NULL DEFAULT 0,
  deleted_at        INTEGER
);
CREATE INDEX ix_matches_time   ON song_matches(matched_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX ix_matches_track  ON song_matches(track_id, matched_at DESC);
CREATE INDEX ix_matches_geo    ON song_matches(lat, lon) WHERE lat IS NOT NULL;
CREATE INDEX ix_matches_place  ON song_matches(place_id);

CREATE TABLE pending_signatures (
  id          INTEGER PRIMARY KEY,
  session_id  INTEGER NOT NULL REFERENCES listen_sessions(id),
  created_at  INTEGER NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('offline','noisy','no_match')),
  sig_path    TEXT NOT NULL,                  -- files/signatures/<id>.shazamsignature
  duration_s  REAL NOT NULL,
  lat REAL, lon REAL, h_acc_m REAL,
  place_id    INTEGER REFERENCES places(id),
  tries       INTEGER NOT NULL DEFAULT 0,
  next_try_at INTEGER
);
CREATE INDEX ix_pending_next ON pending_signatures(next_try_at);

CREATE TABLE audio_clips (
  id          INTEGER PRIMARY KEY,
  path        TEXT NOT NULL,                  -- files/clips/<yyyymm>/<uuid>.m4a
  codec       TEXT NOT NULL CHECK (codec IN ('aac','flac')),
  sample_rate INTEGER NOT NULL,
  duration_s  REAL NOT NULL,
  bytes       INTEGER NOT NULL,
  purpose     TEXT NOT NULL CHECK (purpose IN ('alert','teach','hum','test')),
  local_state TEXT NOT NULL DEFAULT 'local' CHECK (local_state IN ('local','synced','pc_only','restored')),
  sha256      TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER
);
CREATE INDEX ix_clips_state ON audio_clips(local_state, created_at);

CREATE TABLE custom_sounds (
  id              INTEGER PRIMARY KEY,
  name            TEXT NOT NULL,              -- 例: うちのチャイム
  kind            TEXT NOT NULL CHECK (kind IN ('alert','log_only')),
  status          TEXT NOT NULL CHECK (status IN ('collecting','quick_ready','training','model_ready','retired')),
  centroid        BLOB,                       -- 埋め込みの平均（float16 × 次元）
  spread          BLOB,                       -- 分散（同上）
  quick_threshold REAL,
  model_id        INTEGER REFERENCES ml_models(id),
  created_at      INTEGER NOT NULL
);

CREATE TABLE custom_sound_samples (
  id              INTEGER PRIMARY KEY,
  custom_sound_id INTEGER NOT NULL REFERENCES custom_sounds(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('positive','negative','background','rejected')),
  clip_id         INTEGER NOT NULL REFERENCES audio_clips(id),
  start_s         REAL NOT NULL,
  end_s           REAL NOT NULL,
  spoken_label    TEXT,                       -- 鳴り終わってから喋ったラベル
  recording_id    TEXT,                       -- base.recordings（MCAP）の ID
  created_at      INTEGER NOT NULL
);
CREATE INDEX ix_samples_sound ON custom_sound_samples(custom_sound_id, kind);

CREATE TABLE ml_models (
  id          INTEGER PRIMARY KEY,
  purpose     TEXT NOT NULL CHECK (purpose IN ('custom_sound','embedding')),
  version     INTEGER NOT NULL,
  path        TEXT NOT NULL,                  -- files/models/<id>.mlmodelc
  sha256      TEXT NOT NULL,
  metrics     TEXT NOT NULL,                  -- JSON: recall, fp_per_hour, confusion
  trained_on  TEXT NOT NULL,                  -- 'pc-windows' / 'mac-createml'
  deployed_at INTEGER,
  active      INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX ux_models_active ON ml_models(purpose) WHERE active = 1 AND purpose = 'embedding';

CREATE TABLE alert_rules (
  id              INTEGER PRIMARY KEY,
  label           TEXT NOT NULL,              -- 内蔵の識別子 or 'custom:<id>'
  source          TEXT NOT NULL CHECK (source IN ('builtin','custom')),
  custom_sound_id INTEGER REFERENCES custom_sounds(id),
  display_name    TEXT NOT NULL,
  enabled         INTEGER NOT NULL DEFAULT 1,
  threshold       REAL NOT NULL DEFAULT 0.7,
  consecutive     INTEGER NOT NULL DEFAULT 3,
  cooldown_s      INTEGER NOT NULL DEFAULT 60,
  quiet_hours     TEXT,                       -- '22:00-07:00'
  to_pc           INTEGER NOT NULL DEFAULT 1,
  to_light        INTEGER NOT NULL DEFAULT 0,
  sound           INTEGER NOT NULL DEFAULT 1,
  created_at      INTEGER NOT NULL
);

CREATE TABLE sound_events (
  id              INTEGER PRIMARY KEY,
  session_id      INTEGER NOT NULL REFERENCES listen_sessions(id),
  source          TEXT NOT NULL CHECK (source IN ('builtin','custom','minute_summary')),
  label           TEXT NOT NULL,
  custom_sound_id INTEGER REFERENCES custom_sounds(id),
  status          TEXT NOT NULL CHECK (status IN ('candidate','confirmed','rejected','summary')),
  conf_max        REAL NOT NULL,
  conf_mean       REAL NOT NULL,
  started_at      INTEGER NOT NULL,
  ended_at        INTEGER,
  clip_id         INTEGER REFERENCES audio_clips(id),
  lat REAL, lon REAL,
  place_id        INTEGER REFERENCES places(id)
);
CREATE INDEX ix_events_time   ON sound_events(started_at DESC);
CREATE INDEX ix_events_label  ON sound_events(label, started_at DESC);
CREATE INDEX ix_events_status ON sound_events(status, started_at DESC);
CREATE INDEX ix_events_session ON sound_events(session_id);

CREATE TABLE alert_firings (
  id              INTEGER PRIMARY KEY,
  rule_id         INTEGER NOT NULL REFERENCES alert_rules(id),
  event_id        INTEGER NOT NULL REFERENCES sound_events(id),
  fired_at        INTEGER NOT NULL,
  delivered_phone INTEGER NOT NULL DEFAULT 0,
  delivered_pc    INTEGER NOT NULL DEFAULT 0,
  delivered_light INTEGER NOT NULL DEFAULT 0,
  user_ack_at     INTEGER,
  feedback        TEXT CHECK (feedback IN ('correct','false_positive'))
);
CREATE INDEX ix_firings_time ON alert_firings(fired_at DESC);
CREATE INDEX ix_firings_rule ON alert_firings(rule_id, fired_at DESC);

CREATE TABLE hum_queries (
  id                  INTEGER PRIMARY KEY,
  session_id          INTEGER NOT NULL REFERENCES listen_sessions(id),
  created_at          INTEGER NOT NULL,
  pitch_seq           BLOB NOT NULL,          -- float16 の Hz 列（10 ms ごと、無声は 0）
  interval_seq        BLOB NOT NULL,          -- int8 の半音差の列
  best_local_track_id INTEGER REFERENCES song_tracks(id),
  best_local_score    REAL,
  cloud_sent          INTEGER NOT NULL DEFAULT 0,
  cloud_candidates    TEXT,                   -- JSON
  chosen_track_id     INTEGER REFERENCES song_tracks(id),
  user_hint           TEXT,
  clip_id             INTEGER REFERENCES audio_clips(id)
);
CREATE INDEX ix_hum_time ON hum_queries(created_at DESC);

CREATE TABLE hum_melodies (
  id           INTEGER PRIMARY KEY,
  track_id     INTEGER NOT NULL REFERENCES song_tracks(id),
  interval_seq BLOB NOT NULL,
  source       TEXT NOT NULL CHECK (source IN ('user_hum','catalog')),
  created_at   INTEGER NOT NULL
);
CREATE INDEX ix_melodies_track ON hum_melodies(track_id);

CREATE TABLE feedback (
  id           INTEGER PRIMARY KEY,
  target_table TEXT NOT NULL,
  target_id    INTEGER NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('false_positive','missed','wrong_song','good')),
  note         TEXT,
  created_at   INTEGER NOT NULL
);
CREATE INDEX ix_feedback_target ON feedback(target_table, target_id);

CREATE TABLE lyrics_cache (                  -- 歌詞機能を足したときだけ作る
  track_id   INTEGER PRIMARY KEY REFERENCES song_tracks(id),
  synced     INTEGER NOT NULL,
  body       TEXT NOT NULL,                   -- LRC 形式 or 平文
  source     TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);

CREATE TABLE sync_outbox (
  id         INTEGER PRIMARY KEY,
  table_name TEXT NOT NULL,
  row_id     INTEGER NOT NULL,
  op         TEXT NOT NULL CHECK (op IN ('upsert','delete','file')),
  file_path  TEXT,
  queued_at  INTEGER NOT NULL,
  sent_at    INTEGER,
  tries      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ix_outbox_unsent ON sync_outbox(queued_at) WHERE sent_at IS NULL;

-- 全文検索（曲名・歌手・場所名・メモ）
CREATE VIRTUAL TABLE history_fts USING fts5(
  title, artist, place_name, note,
  content='', tokenize='trigram'               -- 日本語の部分一致のため trigram
);
-- song_matches / song_tracks の INSERT・UPDATE・DELETE でトリガーを張り、rowid = song_matches.id で同期する
```

### 5.3 行の読み書きの例（場面との対応）

| 場面 | 表と行 |
|---|---|
| C4 曲が当たった | `listen_sessions` に 1 行（mode=tap, result=match）→ `song_tracks` を `shazam_id` で UPSERT（total_count+1, last_heard_at）→ `song_matches` に 1 行（place_precision は場所の結果次第）→ `sync_outbox` に 3 行 |
| C8 同じ曲を 30 分以内に | `song_matches` の直近の行を `repeat_count+1` で UPDATE、`song_tracks.total_count+1` |
| D5 赤ちゃん確定 | `sound_events` に 1 行（status=confirmed）→ `alert_firings` に 1 行 → 通知が届いたら `delivered_phone=1`、PC から受領が返れば `delivered_pc=1` |
| D8 未確定のチャイム | `sound_events` に 1 行（status=candidate, conf_max=0.65）。通知は無いので `alert_firings` は書かない |
| E4 オフライン | `pending_signatures` に 1 行＋署名ファイル。照合できたら `song_matches`（matched_later=1）を書き、`pending_signatures` の行と署名ファイルを削除 |
| F3〜F7 教える | `custom_sounds` 1 行 → `audio_clips` に録音ごとの行 → `custom_sound_samples` に区間ごとの行 → `ml_models` に学習済みの行（active=1） → `custom_sounds.model_id` を更新 → `alert_rules` に 1 行 |
| G4〜G6 鼻歌 | `hum_queries` 1 行 → 選んだら `chosen_track_id` を UPDATE、`hum_melodies` に 1 行（source=user_hum） |
| I6 場所だけ消す | `song_matches` の `lat, lon, h_acc_m, place_name` を NULL、`place_precision='none'`、`sync_outbox` に upsert |

### 5.4 ファイル領域に置くもの

| フォルダ | 中身 | 大きさの目安 | 備考 |
|---|---|---|---|
| `artwork/` | ジャケット画像（600 px の JPEG） | 1 枚 60 KB | 再取得できるキャッシュ。PC に送らない。容量上限で古い順に消す |
| `signatures/` | オフライン・該当なしの署名（`SHSignature.dataRepresentation`） | 12 秒で数 KB | 照合できたら削除 |
| `clips/` | 通知した音の前後 5 秒（AAC 32 kbps モノラル）、教えた音（FLAC 16 kHz）、鼻歌（AAC） | 通知 1 件 40 KB、教えた音 1 回 30 秒で約 500 KB | 既定では通知の音は保存しない |
| `models/` | 自作の音のモデル（`.mlmodelc`）、埋め込みモデル（共有ライブラリから参照し、ここには置かない） | 1 モデル 100 KB〜2 MB | 古い版は 2 つまで残す |
| 土台の `recordings/` | 録画（録音）モードの MCAP | 1 分で約 6 MB（48 kHz の音＋画面の状態。画面の映像は低フレームの縮小） | 土台の管理。PC へ送ったら端末から消す |

### 5.5 PC への同期方針

- **送るもの**: 全表の行（`sync_outbox` 経由の差分）、`clips/`、MCAP。
- **送らないもの**: `artwork/`（再取得できる）、`signatures/`（端末で照合すれば済む。音の特徴の要約で、PC で使い道がない）、共有ライブラリのモデル。
- **経路**: 家の Wi-Fi で PC 常駐に直接、外では Tailscale。モバイル回線では行だけ送り、ファイルは送らない（設定で変更可）。
- **順序と再送**: `sync_outbox` を古い順に送り、PC が受領を返したら `sent_at` を書く。失敗は指数的に間隔を延ばす。PC 側は (table_name,row_id) で冪等に UPSERT。
- **消す**: ファイルは PC の受領（sha256 一致）を確認してから、保持期間を過ぎたものを端末から消し、`audio_clips.local_state='pc_only'` にする。
- **取り戻す**: `pc_only` の行を開くと PC から取り戻し、`restored` にする（7 日使わなければまた消す）。
- **衝突**: 端末が正本。PC で編集はしない（PC 側は控えと学習用）。ただし PC で学習したモデルの配置だけは PC → 端末の向き。

### 5.6 保持期間

| データ | 端末 | PC |
|---|---|---|
| 曲の履歴（`song_matches`・`song_tracks`） | 無期限（ユーザーが消すまで） | 無期限 |
| 周りの音の確定イベント | 365 日 | 無期限 |
| 周りの音の未確定・1 分集計 | 30 日 | 365 日 |
| 通知の音のクリップ | 30 日 | 365 日 |
| 教えた音のクリップ | 学習に使っている間はずっと（モデルを捨てたら 30 日後に削除） | 無期限（再学習用） |
| 鼻歌の音声 | 7 日（音高列は残る） | 90 日 |
| 署名 | 照合まで（最大 30 日。超えたら諦めて削除） | 送らない |
| 録画（MCAP） | PC に送ったら削除 | 試験に使う間はずっと。使わない物は 180 日 |
| ゴミ箱（論理削除） | 30 日で物理削除 | 同期で同じく削除 |

---
## 6. 必要な部品の一覧

### 6.1 既存の案にある部品（CONCEPT.md の層）で足りるもの

| 層 | 部品 | この小アプリでの使い方 | 補足（既存部品に足したい設定値） |
|---|---|---|---|
| 入力 | マイク | AudioHub の下地 | 「1 本を複数に配る」ができないなら新部品 `input.audio_hub` が要る（6.2） |
| 入力 | 音の分類 | 内蔵分類器で周りの音（`ambient`） | `window_s`・`overlap`・`top_k`・`label_map`（日本語名）・`model`（builtin.v1／自作モデル） |
| 入力 | 曲の認識 | ShazamKit（`song`） | `max_s`・`extend_on_noisy_s`・`offline: save_signature`・`custom_catalogs` |
| 入力 | 音声認識 | 名前の音声入力、教えるときの口頭ラベル、修正モード | 端末内限定の指定 |
| 入力 | GPS | 確定時に 1 回だけ（`gps`） | `mode: one_shot_on_event`（常時追跡しない） |
| 入力 | 通知への反応 | 「確認した」「違う」 | — |
| 入力 | タイマー | スケジュール（照合の再試行・掃除・週次の見直し） | — |
| 処理 | しきい値 | 入力レベルの補足、確定の判定 | 複数規則を 1 部品で持てること |
| 処理 | なめらかにする | 分類スコアの移動平均（3 窓） | — |
| 処理 | 状態機械 | 通知の状態（静か→候補→確定→クールダウン）、電池保護 | `rules_from: 表` で行ごとに状態機械を複製できること |
| 処理 | 集計 | 同じ曲をまとめる、1 分ごとの上位、夜のまとめ | `within_min` の重複まとめ |
| 処理 | Claude/Gemini に聞く | 鼻歌の候補（音声入力）、曲の解説（あると良い） | **音声を入力にできる**こと（画像だけでなく）、`confirm_before_send` |
| 処理 | フィルタ | 時間帯（夜は音なし） | — |
| 出力 | 画面表示 | 全画面 | — |
| 出力 | 効果音・振動 | 成功・警報 | 消音スイッチを尊重するか |
| 出力 | 通知 | 警報、遅れて判明した曲、止まった知らせ | `interruption: time_sensitive`、アクションボタン、時間帯で音を消す |
| 出力 | 保存 | 履歴 | — |
| 出力 | PC に送る | 警報の PC 通知、控え | `channel: desktop_notify`（PC 常駐で通知を出す種類） |
| 出力 | 家電操作 | SwitchBot のライト点滅 | — |
| 出力 | 地図にピン | 場所つき記録 | 登録地の丸め表示 |
| 画面 | リスト・カード・地図・グラフ・ボタン・タブ・検索欄・入力フォーム | 履歴・結果・設定 | 地図のクラスタリング、リストの払う操作 |

### 6.2 新しく必要な部品

| 名前 | 層 | 入力 | 出力 | 設定値 | なぜ要るか |
|---|---|---|---|---|---|
| `input.audio_hub` | 入力 | （マイク） | `pcm`（48 kHz float32）、`pcm_16k`、イベント `interrupted`/`resumed`/`route_changed`/`interrupted_unrecovered`/`terminated_detected` | `sample_rate`、`prefer_builtin_mic`、利用者ごとの音声セッションモード、`background: bool` | 曲の認識・分類・自作・音高・レベルを**同じマイクから同時に**動かす。iOS は録音エンジンを複数持つと競合する。中断・経路変更・復帰を一か所で扱う |
| `input.audio_ring_buffer` | 入力 | `pcm` | `last(n秒)`、`slice(t0,t1)` | `seconds`、`keep_in_memory_only` | 確定の**前**の音を保存する（通知の前 5 秒、教えるときの立ち上がり前）。鼻歌をクラウドに送る音の取り出し |
| `input.audio_level` | 入力 | `pcm` | `rms_db`、`peak_db`、`clip_ratio` | `rate_hz`、警告しきい値 | 向け方・距離の助言、騒音計（目安） |
| `input.custom_sound` | 入力 | `pcm` | `scores`（自作の音ごと） | 埋め込みモデル、簡易照合の元表、本モデルの元表、窓長 | 自作の音を、学習直後は近傍照合、PC 学習後は Core ML モデルで同じ出力形式にそろえる |
| `input.pitch_track` | 入力 | `pcm` | `seq`（10 ms ごとの Hz と有声確率） | `hop_ms`、`fmin_hz`、`fmax_hz`、`voiced_only` | 鼻歌。スクリプト部品では毎秒 100 フレームの自己相関が重い（JavaScriptCore で数十 ms/秒）ので、Accelerate を使うネイティブ部品にする |
| `input.device_power` | 入力 | （OS） | `level`、`charging`、`low_power`、`thermal` | — | 長時間の常駐で必須。他のペルソナ（録画系・位置記録系）でも使う |
| `input.network_state` | 入力 | （OS） | `online`、`expensive`（モバイル） | — | オフラインの保留と、モバイル回線でファイルを送らない判断 |
| `proc.place_tag` | 処理 | `gps.fix` | `{lat, lon, acc, place_id, place_name, precision}` | 登録地の表、逆ジオコーディング、おおよそ表示の半径 | 「場所つきの記録」は多くのペルソナで使う。登録地の丸め（プライバシー）を部品側で保証したい |
| `proc.queue_retry` | 処理 | 保留イベント、`online` | `matched`／`gave_up` | 表、間隔の列、最大回数、バックグラウンド更新で動くか | オフラインで保留 → 後で処理、は汎用（送信・照合・AI 呼び出し） |
| `proc.melody_match` | 処理 | 音高列 | 候補（track_id, score） | 方式（半音差の DTW）、目録の表、最小スコア | 鼻歌の端末内照合 |
| `proc.custom_sound_enroll` | 処理 | 正例・背景の区間 | `centroid`、`spread`、自動しきい値 | 最小の正例数、背景秒、しきい値の式 | 教えた直後から使える簡易版を作る |
| `output.save_audio_clip` | 出力 | リングバッファ | `audio_clips` の行 | 前後秒、コーデック | 「直前の音」を残す。保存は明示の設定時だけ |
| `output.live_activity` | 出力 | 状態 | ロック画面・Dynamic Island の表示 | テンプレート（状態＋止める）、更新は変化時だけ | 長時間の聞き取りが**動いていることを見せ、止めやすくする**。他の常駐系ペルソナでも使う |
| `output.open_url`／`output.share` | 出力 | 文字列 | 他アプリ・共有シート | テンプレート | 外部で開く・共有。既存「画面表示」に含めてもよいが、明示の部品にした方が権限・監査が分かりやすい |
| `ui.waveform` | 画面 | `rms` または音声区間 | 波形の描画、区間の×操作 | 編集可否 | 聞いている表示、教える画面の区間確認 |
| `ui.level_meter` | 画面 | `audio_level` | 3 色の帯 | 区間の境 | 向け方の助言 |
| `ui.pitch_plot` | 画面 | 音高列 | 点の列の描画 | 表示範囲（半音） | 鼻歌の手応え |
| `ui.steps` | 画面 | 手順の定義 | 手順の進み、各手順の取り込み | 最小・最大回数 | 教える手順（他の「教示」系ペルソナと共通化できる） |
| `ui.settings_form` | 画面 | 定義の `settings` | 設定画面 | — | 定義の設定値から自動で設定画面を作る（全ペルソナ共通） |

### 6.3 逃げ道が必要な所とその理由

| 場所 | 逃げ道 | 理由 | 昇格の見込み |
|---|---|---|---|
| 教えるときの区間切り出し（`segmenter`） | スクリプト部品（JS） | 立ち上がり検出のやり方（エネルギー・スペクトルフラックス・最小間隔）は音の種類で調整が要り、最初は部品の設定値に落とし込めない。16 kHz・フレーム単位なら JS でも 1 秒あたり数 ms で間に合う | 2〜3 のペルソナ（拍手を数える、ノックを数える等）で同じものを書いたら `proc.onset_detect` に昇格 |
| 同期歌詞のスクロール（歌詞機能を足したとき） | 自由画面部品（WebView） | LRC の時刻に合わせた行の強調・慣性スクロール・一致位置からの経過計算は、リスト部品では表せない | 他に「時刻つきテキスト」の需要（字幕・カラオケ）があれば `ui.timed_text` に昇格 |
| 曲の解説の文章整形 | 不要（`proc.ask_ai` の構造化出力で足りる） | — | — |
| 鼻歌の照合 | 当初はスクリプトで書く案もあったが、DTW が O(n·m) で目録が増えると JS では重いため、最初から新部品にした | — | — |

---

## 7. 試験（録画で確かめる項目と合格基準）

### 7.1 試験データ（録画＝MCAP）の作り方

- **曲の試験セット**: 端末をスピーカーから 0.5 m・1 m・3 m に置き、30 曲（邦楽 15・洋楽 10・クラシック等カタログ外 5）を流して録画。背景として、静か（35 dB）・カフェ（話し声 60 dB）・車内（走行音 70 dB）の 3 条件。正解ラベルは録画中に喋る代わりに、**再生側の PC のプレイリストの記録**を正解にする（喋ると曲に声が混ざるため）。
- **周りの音の試験セット**: 自宅で 8 時間の夜間録画（許可した区間のみ）＋意図して鳴らした音（ドアチャイム 20 回・赤ちゃんの泣き声は実録が難しいので**録音を別スピーカーから再生**して 20 回・犬の鳴き声の再生 20 回・火災報知器の試験ボタン 5 回）。正解ラベルは鳴らした時刻を土台の「ラベル付け」ボタン（無音で押せる）で付ける。
- **自作の音**: F3〜F7 の録画そのもの＋別の日の 2 時間の生活音（負例）。
- **バックグラウンド**: 8 時間の見守りを、電話の着信・他アプリでの録音・充電の抜き差しを決めた時刻に入れて実行し、土台の記録（MCAP の部品出力チャンネル）で検証。
- 試験は PC の MCP「録画で試験」で、入力部品（`hub`）を録画の再生に差し替えて実行する。端末で動かす（Core ML／SoundAnalysis／ShazamKit の挙動を本物にするため）か、PC で Mac 上のシミュレーターで動かす。ShazamKit の照合はネットが要る。

### 7.2 試験項目と合格基準

| ID | 項目 | 方法 | 合格基準 |
|---|---|---|---|
| T-SONG-01 | 曲の正解率 | 試験セットのカタログ内 25 曲 × 条件（距離 3 × 背景 3） | 静か・1 m 以内で 96% 以上、カフェ・1 m で 90% 以上、車内・3 m で 70% 以上 |
| T-SONG-02 | 当たるまでの時間 | 同上 | 静か・1 m で中央値 5 秒以内、95 パーセンタイル 10 秒以内 |
| T-SONG-03 | 誤った曲を出さない | カタログ外 5 曲 | 誤一致 0 件（該当なしが正しい） |
| T-SONG-04 | 起動から聞き始め | アイコンのタップ（タッチの時刻）から AudioHub の最初のバッファまで | 中央値 0.8 秒以内（土台の起動 0.5 秒を含む） |
| T-SONG-05 | 同じ曲のまとめ | 同じ曲を 10 分おきに 3 回当てる | `song_matches` は 1 行、`repeat_count=3` |
| T-SONG-06 | オフライン | 機内モードで 5 曲 → 解除 | 5 曲とも解除後 15 分以内に照合され通知、署名ファイルが消える |
| T-AMB-01 | 赤ちゃんの泣き声 | 再生 20 回 ＋ 8 時間の夜間音 | 見逃し 1/20 以下、確定までの遅れ 中央値 3 秒以内、誤通知 8 時間で 1 回以下 |
| T-AMB-02 | ドアチャイム（内蔵） | 20 回 | 見逃し 4/20 以下（内蔵分類器の限界を把握する目的。満たさなければ自作学習を勧める表示が出ること） |
| T-AMB-03 | 火災報知器 | 5 回 | 見逃し 0。夜間設定でも音あり（安全に関わる音は夜間の消音を効かせない） |
| T-AMB-04 | クールダウン | 泣き声を 3 分続けて再生 | 通知は 1 回だけ |
| T-AMB-05 | 夜間は振動のみ | 22:00 以降の時刻で再生 | 通知の音なし・振動あり（火災報知器を除く） |
| T-CUS-01 | 自作の音（本モデル） | うちのチャイム 20 回、ドアを閉める音 20 回、生活音 2 時間 | 見逃し 1/20 以下、閉める音を誤検知 1/20 以下、生活音で誤検知 1 時間あたり 0.2 回以下 |
| T-CUS-02 | 自作の音（簡易版） | 同上を学習直後の簡易照合で | 見逃し 3/20 以下、誤検知 1 時間あたり 1 回以下（劣化を許容） |
| T-CUS-03 | 声の除外 | 教えるときに喋った区間 | 学習データ（`custom_sound_samples` の positive）に発話区間が 0 秒含まれる |
| T-HUM-01 | 鼻歌（端末内） | 履歴にある 10 曲を、目録登録後に別の日に鼻歌 | 1 位正解 5/10 以上、3 位以内 7/10 以上（劣化を許容） |
| T-HUM-02 | 鼻歌の送信確認 | 送信を押さない | クラウドへの通信 0 件（ネットの記録で確認） |
| T-BG-01 | 一晩の見守り | 8 時間、途中に着信 2 回・他アプリ録音 1 回 | 着信後は 10 秒以内に再開。他アプリ録音で再開できないときは 30 秒以内に「止まっています」通知。止まっていた区間が `gaps` に全部ある |
| T-BG-02 | アプリ終了の検出 | 見守り中にスワイプで終了 → 翌朝起動 | 起動時に終了時刻（±30 秒）を表示 |
| T-PWR-01 | 電池 | 8 時間見守り（非充電、画面消灯、Wi-Fi） | 消費 40% 以下（1 時間あたり 5% 以下）。20% で節電状態に入り、10% で停止通知 |
| T-PWR-02 | 発熱 | 充電しながら 8 時間 | `thermalState` が serious に入らない、入ったら間引きに切り替わる |
| T-PRV-01 | 音を残さない | 既定設定で 1 時間使う | `clips/` にファイルが増えない。通信は ShazamKit の署名照合・PC 同期（行のみ）だけ |
| T-UI-01 | 向け方の助言 | 割れ・小さすぎ・話し声多めの録画 | それぞれの補足文が 2 秒以内に出る |
| T-EDIT-01 | 修正モード | H2〜H4 の録画を再生 | 命令が 3 つとも正しい部品・設定に結びつく（H4 は確認が出る） |

---

## 8. 性能と電池の予算・プライバシーと権限・Android での違い

### 8.1 性能の予算

| 項目 | 予算 | 根拠・工夫 |
|---|---|---|
| 定義の大きさ | 当面 gzip 後 8 KB 以内（v4 の実測 7.6 KB）。目標は gzip 後 4 KB | 表の宣言を土台の共通表へ寄せる、文言を共有ライブラリの文言表へ逃がす、ラベルの日本語対応表は共有ライブラリ（`builtin.sound_labels_ja`）から参照 |
| 起動（アイコン → 画面） | 0.5 秒以内 | 定義の解析結果をキャッシュ。地図・グラフは表示されるまで作らない |
| 聞き始めまで | 0.8 秒以内 | 起動と並行して `AVAudioSession` を設定し `AVAudioEngine.prepare()`。ShazamKit のセッションは先に作っておく |
| CPU（タップで聞く） | 平均 15% 以下（1 コア換算） | ShazamKit の署名生成＋内蔵分類器（Neural Engine）＋レベル計 |
| CPU（見守り） | 平均 5% 以下 | 分類は 1.5 秒窓・重なり 50%。曲の認識は既定でオフ。UI 更新なし（画面消灯）。ライブアクティビティは変化時だけ |
| メモリ | 80 MB 以下 | リングバッファ 10 秒 × 48 kHz × 4 B ≒ 1.9 MB。モデルは埋め込み 1 つ＋自作 1〜3 |
| ネット | タップ 1 回あたり数 KB〜十数 KB（署名照合）＋ジャケット 60 KB | 生の音は送らない |
| ストレージ | 小アプリ全体で 300 MB 上限（既定ではほぼ DB とジャケットのみで 10 MB 程度） | 超えたら古いクリップから PC に寄せて消す |

### 8.2 電池の予算

| 使い方 | 目安 | 備考 |
|---|---|---|
| タップで聞く 1 回（15 秒） | 0.05% 程度 | 誤差の範囲 |
| 曲の自動聞き取り 1 時間 | 6〜8% | ShazamKit の照合を連続で回すため重め。1 曲当たったら 60 秒待つ（`after_match_wait_s`）で抑える |
| 見守り 1 時間（分類のみ） | 3〜5% | マイク入力と Neural Engine の常時稼働。画面は消灯 |
| 見守り 1 時間（分類＋自作の音） | 4〜6% | 自作モデルが 1 つ増えるごとに約 +0.5% |
| 見守り＋曲の自動認識 | 8〜10% | 既定オフ |

- 実測で予算を確かめ、外れたら窓の重なり・自作モデルの数を減らす（T-PWR-01）。
- 一晩使うときは充電を勧める（D2 の確認シート）。

### 8.3 プライバシー

- **音は原則残さない・送らない**: 曲の照合で送るのは ShazamKit の署名（元の音に戻せない特徴の要約）だけ。分類・自作の音・鼻歌の端末内照合は端末内。
- **クラウドに音を送るのは鼻歌の AI 照合だけ**で、毎回「何を（10 秒の鼻歌）・どこへ（Gemini）送るか」を出して確認する。「いつも送る」は用意しない。
- **通知の音の保存は既定オフ**。オンにすると前後 5 秒だけ。
- **場所**: 確定の瞬間に 1 回だけ取る（追跡しない）。自宅などの登録地では座標を保存しない。場所だけ消す操作がある。おおよその位置しか許可されていなければ粗いまま保存。
- **他人の声**: 見守りは周りの人の声も入る。分類結果（「話し声」）の 1 分集計しか残らないこと、文字起こしはしないことを説明シートに書く。教えるときの録音には声が入りうるので、PC に送る前に発話区間を無音化する。
- **見えること**: 聞いている間は OS のオレンジの点が出る（隠さない）。バックグラウンドではライブアクティビティを必ず出す。
- **PC への控え**: 自宅 PC のみ。クラウドの保存先は使わない。
- **歌詞**: 外部の歌詞 API を使う場合、送るのは曲名・歌手名・長さだけ。

### 8.4 権限（必要なものだけ）

| 権限 | いつ求める | 拒否時 |
|---|---|---|
| マイク | 初回起動 | 履歴の閲覧だけできる。聞くボタンは無効と案内 |
| 位置（使用中のみ） | 初回起動（場所つき記録が頼まれているため） | 場所なしで記録 |
| 通知（＋時間指定通知） | 初回起動（通知する音が頼まれているため）。頼まれていなければ見守りを初めて使うとき | 見守りは画面を開いている間だけ音と振動で知らせる |
| バックグラウンド音声 | 権限ダイアログは無い（Info.plist の `UIBackgroundModes: audio`）。土台アプリが持つ能力で、小アプリ定義が宣言したときだけ使う | — |
| Apple Music（MusicKit） | 試聴を初めて押したとき | Apple Music アプリで開くだけ |
| 位置「常に」 | **求めない**。見守り中に位置は要らない（自宅にいる前提）。自動の曲聞き取りはバックグラウンドで位置が取れなければ「場所なし」 | — |
| 重大な通知（Critical Alerts） | 求めない（Apple の特別な許可が要る。9 章） | — |

- 土台アプリ側に必要な能力: ShazamKit の App Service を有効にした App ID、`UIBackgroundModes: audio`、時間指定通知のエンタイトルメント、ActivityKit（`NSSupportsLiveActivities`）、MusicKit。

### 8.5 Android での違い

| 項目 | iPhone | Android |
|---|---|---|
| 曲の認識 | ShazamKit（OS 標準） | **ShazamKit for Android**（Apple が配布する AAR）。**開発者トークン（JWT）が要る**。秘密鍵を端末に置けないので、PC 常駐がトークンを発行して端末に配る（有効期限つき）。PC に届かない間はクラウドの小さな発行口が要る → 9 章 |
| 周りの音の分類 | SoundAnalysis 内蔵（300 種以上） | MediaPipe の Audio Classifier＋YAMNet（AudioSet の 521 種）を LiteRT で。分類名が違うので、日本語対応表と通知の初期しきい値を別に持つ |
| 自作の音 | Core ML（`SNClassifySoundRequest(mlModel:)`） | LiteRT（`.tflite`）。PC の学習は共通の PyTorch で、変換先だけ分ける（coremltools／LiteRT 変換） |
| マイクの分配 | `AVAudioEngine` のタップ | `AudioRecord`（`VOICE_RECOGNITION` か `UNPROCESSED` の入力源）を 1 本だけ開き、自前で配る |
| バックグラウンド | `UIBackgroundModes: audio`＋ライブアクティビティ | **前面サービス**（`foregroundServiceType="microphone"`、`FOREGROUND_SERVICE_MICROPHONE` 権限）＋常駐通知。Android 14 以降は**アプリが前面にある間に開始**しなければならず、後から裏で開始はできない。機種ごとの省電力（独自の強制終了）で止まりやすい → 電池最適化の除外を案内 |
| 停止の表示 | Dynamic Island・ロック画面 | 常駐通知（止めるボタン）。Android 12 以降の「マイク使用中」インジケーター |
| 通知 | 時間指定通知 | 通知チャンネルの重要度「高」。全画面通知（`USE_FULL_SCREEN_INTENT`）は Android 14 から制限あり。夜間の音なしはチャンネル分けで |
| 権限 | マイク・位置・通知 | `RECORD_AUDIO`、`ACCESS_FINE/COARSE_LOCATION`、`POST_NOTIFICATIONS`（Android 13 以降）、前面サービスの種類の権限 |
| 鼻歌 | 同じ（端末内照合＋Gemini） | 同じ。端末の Google アプリの鼻歌検索は他アプリから呼べない |
| 音声セッションの中断 | 中断通知で再開 | `AudioRecord` は通話中に無音が来るだけのことが多い。無音が続く＝中断とみなして表示（通話状態は `READ_PHONE_STATE` を求めずに推定） |
| 地図 | MapKit | Google Maps SDK か OSM（土台の地図部品が吸収） |
| 試聴 | MusicKit | Apple Music の Android 版で開く／30 秒試聴は無し（劣化） |
| 位置 | CLLocationManager | Fused Location Provider |

---

## 9. 未解決の問題

| # | 問題 | 影響 | 今の案 |
|---|---|---|---|
| 1 | **見守り端末と手元の端末が別**のとき、手元に通知を届ける手段 | 赤ちゃん見守りの本来の使い方（古い iPhone を部屋に置く）ができない | PC 常駐を中継にして、手元の iPhone の土台アプリに通知（APNs は土台が自前で持つ必要あり）。それまでは PC のデスクトップ通知で代用（D4） |
| 2 | **重大な通知（Critical Alerts）** が使えない | 火災報知器・赤ちゃんを、消音モード・集中モード中に確実に鳴らせない | Apple に特別なエンタイトルメントを申請するのは個人用では難しい。時間指定通知＋集中モードの例外にこのアプリを入れてもらう案内で代用 |
| 3 | アプリをスワイプで終了されると見守りが止まる | 気づかずに一晩無防備になる | 終了の検出は次回起動時しかできない。PC 常駐が「生きている」通知の途絶（30 秒×4 回）を見て PC 側で警告する案 |
| 4 | **鼻歌の大規模カタログが無い** | 本家の鼻歌検索には遠く及ばない | 履歴から旋律目録を育てる＋AI 推測。MIDI 等の旋律データを PC で集めて目録を作るのは権利の確認が要る |
| 5 | **歌詞の権利** | 歌詞の表示は配信の許諾が無い | 個人利用に限り外部 API で取得し、端末内キャッシュのみ（PC に送らない・共有しない）。ペルソナ合格の必須からは外す |
| 6 | Create ML が macOS 専用 | Windows の PC 常駐では `MLSoundClassifier` が使えない | (a) PyTorch で埋め込み＋小さな分類器を学習し coremltools で変換（Windows では coremltools の変換は WSL で行う）、(b) Mac Studio に学習を回す。どちらを標準にするか未定 |
| 7 | 内蔵分類器の**ラベル名の確定** | `baby_crying`・ドアベル・火災報知器などの識別子のつづりは、実機で `knownClassifications` を出して確かめる必要がある（本書の識別子は仮） | 土台の初回起動時に一覧を取り、共有ライブラリの日本語対応表と突き合わせる |
| 8 | 教えるときの「喋ってラベル」と音の衝突 | 声が学習データに混ざる、音と声が同時だと区別できない | 「鳴り終わってから話す」誘導＋発話区間を自動で除外（T-CUS-03）。無音で押せるラベルボタンも用意 |
| 9 | 定義の大きさ | v4 の実測は YAML 約 22 KB・JSON 約 20 KB・gzip 約 7.6 KB で、「数 KB」の目標を超える。大半は表の宣言・画面の文言・SQL 文 | 履歴・場所・音声クリップの表を土台の共通表（他ペルソナと共有）に寄せる、画面の既定値を省略可能にする、文言を共有の文言表に逃がす。これで gzip 4 KB 前後を狙う |
| 10 | ShazamKit Android の開発者トークン | 秘密鍵の置き場所 | PC 常駐で発行（PC が落ちている間は期限内のトークンで動く。期限切れで曲の認識だけ止まる）。クラウドの発行口を作るかは未定 |
| 11 | 見守り中の曲の自動認識との同時動作 | ShazamKit の連続照合で電池が倍になる | 既定オフ。オンにしたら「1 分ごとに 10 秒だけ聞く」間欠動作を入れるかは未定 |
| 12 | 騒がしい場所での周りの音の分類 | 音楽が流れていると「音楽」が上位を占め、他の音が埋もれる | 上位 1 つでなく対象ラベルのスコアを直接見る（いまの設計）。それでも埋もれる場合は自作学習で背景に音楽を混ぜた例を足す |
| 13 | 自動聞き取り中の位置 | バックグラウンドで「使用中のみ」許可だと位置が取れない場合がある | 曲が当たったら場所なしで保存し、次に前面に来たときの位置で「〜付近？」と推定表示する案（推定であることを印で示す） |
| 14 | 他人の声の扱い（見守り・自動聞き取り） | 家族・同居人への説明が要る | 説明シートと、表示されるインジケーターで伝える。家族向けの短い説明文を設定画面に置くかは未定 |
| 15 | MCAP に音を入れる大きさ | 一晩の録画は数 GB になる | 夜間試験は 16 kHz FLAC に落として 1 時間あたり約 100 MB。それでも端末の空きと PC への送信時間の上限を決める必要 |
| 16 | ShazamKit の利用上限・規約 | 自動で聞き続けるモードで照合回数が多い | 公開されている上限が明確でない。1 曲当たったら 60 秒待つ・同じ署名は照合しない等で回数を抑える。実測で確認 |

---

## 付録: 参照した API の一次資料

- SoundAnalysis（内蔵分類器 `SNClassifierIdentifier.version1`、`knownClassifications`）: https://developer.apple.com/documentation/soundanalysis/snclassifysoundrequest
- WWDC21「Discover built-in sound classification in SoundAnalysis」: https://developer.apple.com/videos/play/wwdc2021/10036/
- ShazamKit（`SHSession`・`SHManagedSession`・`SHSignatureGenerator`・`SHCustomCatalog`・`SHLibrary`）、ActivityKit、AVFAudio、Core Location、UserNotifications、MusicKit は Apple Developer Documentation の各ページ。
