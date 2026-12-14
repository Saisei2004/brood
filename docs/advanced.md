# 高度なアプリ・部品の追加・外の機能

部品を並べるだけでは作れないアプリも、ビルドせずに Brood に入れられるようにします。あわせて、PC の先にある機能（Postgres・GCP・Slack）と、同じネットワークへの公開を扱います。

- [3 つの層](#3-つの層)
- [コード小アプリ（brood-bundle/1）](#コード小アプリbrood-bundle1)
- [橋（window.brood）](#橋windowbrood)
- [部品を足す（brood-module/1）](#部品を足すbrood-module1)
- [外の機能（services）](#外の機能services)
- [同じネットワークに公開する](#同じネットワークに公開する)
- [作る流れ](#作る流れ)
- [守ること](#守ること)
- [iPhone・Android での形](#iphoneandroid-での形)

## 3 つの層

| 層 | 中身 | 誰が書くか | 速さ・安さ | 使う場面 |
|---|---|---|---|---|
| 定義（`brood/1`） | YAML 1 枚。部品を並べる | 作る役（Claude / Gemini） | 約 25〜50 秒・数円 | 記録・数える・測る・通知。ほとんどの頼み |
| コード小アプリ（`brood-bundle/1`） | HTML・JS・CSS のフォルダ | PC の Claude Code | 数分〜・数十円〜 | 盤面のあるゲーム、エディタ、独自の描画、外の機能を何本もつなぐ物 |
| 部品（`brood-module/1`） | JS 1 本。定義から使える部品になる | PC の Claude Code | 数分 | 同じ不足が 2 回出たら、定義の層に部品として足す |

下の層ほど自由で、上の層ほど検査しやすく安全です。頼みはまず定義で作り、部品で足りないと分かった時だけ下に降ります（[作る流れ](#作る流れ)）。

どの層も、端末の機能と外の機能には**同じ橋**を通って触ります。権限の確認・記録・PC の鍵の扱いは橋が 1 か所で持つので、層ごとに作り直しません。

## コード小アプリ（brood-bundle/1）

フォルダ 1 つです。

```
kanban/
  brood.json      … 目録（下）
  index.html      … 入口
  app.js, app.css, img/…
```

```json
{
  "format": "brood-bundle/1",
  "id": "kanban",
  "name": "かんばん",
  "icon": "square.grid.2x2",
  "accent": "teal",
  "version": 3,
  "entry": "index.html",
  "description": "家の用事を3列で動かす",
  "permissions": [{ "kind": "notifications", "reason": "期限の朝に知らせる" }],
  "services": [{ "use": "postgres", "reason": "PC と同じ盤面を見る" }],
  "share": { "lan": true }
}
```

- **大きさ**: 全体で 5 MB まで。1 ファイル 2 MB まで。外の URL から読み込まない（フォントも同梱）。
- **動かし方**: 小アプリごとに別の生まれ（origin）の、`sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock"` の枠で動かします。`allow-same-origin` は付けません。CSP は `default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'` で、`fetch` などでネットワークに出られません。外の機能は橋を通します（守れる範囲と穴は「守ること」の表）。
- **版**: 定義と同じく PC が版で持ち、差分・巻き戻し・配置ができます。端末は配置中の版の `sha256` で取りに来ます。

## 橋（window.brood）

土台が枠の中に `brood-sdk.js` を差し込みます。中身は `postMessage` の呼び出しで、土台が返事をします。

```js
await brood.ready();                                   // { app, version, theme, locale, permissions }
await brood.db.exec('create table if not exists card (id integer primary key, title text, col text)');
const rows = await brood.db.all('select * from card where col = ?', ['todo']);
await brood.kv.set('lastCol', 'doing');                // 小さな値
const fix = await brood.sensor.location();             // 権限が要る。初回は土台が理由つきで聞く
await brood.notify({ title: '期限です', body: '燃えないゴミ', at: '2026-12-15T07:30' });
await brood.service.call('postgres', 'query', { sql: 'select * from card' });
await brood.service.call('slack', 'post', { channel: '#home', text: 'ゴミ出し済み' });
brood.on('theme', (t) => …);                           // 明暗の切り替え
brood.ui.toast('保存しました'); brood.ui.close();
```

- **db** は小アプリ専用の SQLite です（定義の層と同じ置き場。表の名前に小アプリの id が前に付きます）。
- **sensor・camera・mic** は目録の `permissions` に書いた物だけ。書いていない物を呼ぶと `PermissionDenied` が返ります。
- **service** は目録の `services` に書いて、かつ利用者が許した物だけ。鍵は PC から出ません。
- 呼び出しは全部、土台の記録（何を・いつ・どの小アプリが）に残ります。

## 端末どうし（Bluetooth・NFC・ローカルネットワーク・近くの端末・AirDrop）

```js
// Bluetooth LE（権限 bluetooth）。値はバイトの配列
const list = await brood.ble.scan({ services: ['180d'], seconds: 2 });   // [{ id, name, rssi, services }]
await brood.ble.connect(list[0].id);
await brood.ble.subscribe(list[0].id, '180d', '2a37');                    // 心拍の知らせ
brood.on('ble', ({ characteristic, bytes }) => …);
await brood.ble.write(id, LAMP, LAMP_CTL, [1, 180]);

// NFC（権限 nfc）。かざす
const card = await brood.nfc.read({ felica: { system: '0003', services: ['090f'] }, ndef: true });
// FeliCa なら { type: 'felica', idm, services: { '090f': ['16 バイトの hex', …] } }、タグなら { type: 'ndef', records }
await brood.nfc.write({ records: [{ type: 'U', uri: 'https://…' }] });

// ローカルネットワーク（権限 local_network）。同じ LAN の中だけ
await brood.lan.discover('_http._tcp');                                   // Bonjour / mDNS
await brood.lan.fetch('http://192.168.1.20/status');                      // 私的なアドレスと .local だけ

// 近くの Brood どうし（Wi-Fi が無くても、Bluetooth と端末どうしの Wi-Fi でつながる）
await brood.nearby.start({ name: 'リビング' });
await brood.nearby.send('*', { text: 'いま出ます' });
brood.on('nearby', ({ from, data }) => …);

// 共有シート（AirDrop・LINE・メッセージ・ファイルに保存…）と、受け取り
await brood.share.sheet({ title: '集合写真', file: { name: 'group.jpg', type: 'image/jpeg', base64 } });
brood.on('incoming', ({ files }) => …);                                   // AirDrop や「このアプリで開く」で届いた物
```

| 機能 | iPhone | Android | シミュレーター |
|---|---|---|---|
| Bluetooth LE | Core Bluetooth（前に出ている間。裏で続けるには目録で `background: ['ble']`） | `BluetoothLeScanner`・GATT | 模擬の機器 3 台（心拍ベルト・温湿度計・ライト）。値は本物の GATT と同じ形 |
| NFC 読む | Core NFC の `NFCTagReaderSession`（FeliCa・ISO 7816・MIFARE・ISO 15693）。FeliCa はシステムコードを Info.plist に書く | `NfcAdapter` の reader mode（`NfcF`） | iOS と同じシートで、模擬の交通系 IC と NFC タグ |
| NFC 書く | NDEF の書き込み | 同じ | 書いたふり（記録に残る） |
| ローカルネットワーク | `NWBrowser`（Bonjour）・URLSession。初回にローカルネットワークの許可が出る | NSD・OkHttp | PC が本当に探し、本当に取りに行く |
| 近くの端末 | Multipeer Connectivity | Nearby Connections | 同じブラウザで開いたシミュレーターどうし＋模擬の 1 台 |
| 共有シート | `UIActivityViewController`（AirDrop を含む） | `Intent.ACTION_SEND`（Quick Share を含む） | 模擬のシート。「ファイルに保存」は本当に保存する |
| 受け取り | 共有の拡張・「このアプリで開く」 | `ACTION_SEND` を受ける | 右の板の「AirDrop で受け取る」 |

できないこと（正直に）:

- **交通系 IC の残高と履歴は読めますが、iPhone を Suica のように「かざして払う・改札を通る」側にはできません。** カードのふり（HCE）は、iOS では決済などの承認を受けた事業者にしか開かれていません。Android は HCE がありますが、交通系の FeliCa のふりは鍵を持つ事業者しかできません。Brood でできるのは「読む」「NFC タグに書く」「NFC タグを合図にする」までです。
- 読めるのは暗号の要らない所（交通系 IC の履歴サービス 090f など）だけです。
- AirDrop に「この人へ自動で送る」はありません。共有シートを出して、利用者が相手を選びます。LINE も同じで、送り先のトークは選べますが、**アルバムに直接入れる公開の仕組みはありません**（トークに送ったあと、LINE の中でアルバムに追加）。

見本: `simulator/bundles/pitto`（ピッと: かざして残高と履歴）と `simulator/bundles/tsunagu`（つなぐ: Bluetooth・ネットワーク・近くの端末・届いた物）。

## 相棒・いまやること・声・カメラ

### 相棒（呼び名で話しかける）

「ねえ ブルード、5 人で集合写真を撮りたい。掛け声は『いくよー』で」のように話すと、相棒が 4 つのどれかで応えます。

| 答え | いつ | どうなる |
|---|---|---|
| いまやる（moment） | その場で済ませたいこと | すぐ始める。アプリにはしない。終わったら「アプリとして残しますか？」と 1 回だけ聞く |
| 開く（open） | もう並んでいる物の名前が出た | 開く。「改造する」も出す |
| 提案（suggest） | 「〜のアプリを作って」だが近い物がある | 「開く・これを元に改造・それでも新しく作る」 |
| 作る（make） | 初めからアプリとして欲しい | 作る流れへ |

速さのために、**まず端末の中の決まり（言葉の型・並んでいる小アプリの名前）で決めます。待ちは 0 です。** 決まらない時だけ PC の Flash-Lite に聞きます（実測 0.6〜1.2 秒）。中身は `simulator/src/host/assist.js`。

呼び名で起こす仕組み（iPhone の決まりに合わせる）:

- Brood が前に出ている間: 端末の中の音声認識で呼び名を待つ（ネットに出さない）。
- 外から: Siri に「Brood で集合写真」（App Intents で Brood の「いまやること」を Siri に名乗らせる）、アクションボタン、背面タップ、ロック画面のコントロール。
- iOS は、裏に回ったアプリが常にマイクで呼び名を待つことを許していません。「Hey Siri」と同じ常時待ち受けは Siri だけです。
- シミュレーターでは、右の板に「ブルード、〜」と書くか、ブラウザの音声認識で待ちます。

### いまやること（moment）

目録に `"moment": true` と書いたコード小アプリは、ホームに並びません。相棒から `params`（人数・掛け声など）を受け取って始まり、終わった後に利用者が「残す」と言った時だけホームに並びます。見本は `simulator/bundles/shuugou`（集合写真）です。

1. カメラを開き、全員が入るのを待つ（端末の中の顔の判定で人数を数える）。
2. 「準備ができたら『いいよ』と言ってください」。声の合図かボタンで始める。
3. 「撮ります。3、2、1、はい、チーズ！」で 6 枚連写する。
4. 1 枚ずつ、全員の目・顔の向き・笑顔を見る。だめなら「左から二番目の方、目を閉じていました。もう一枚撮ります」と言って撮り直す（2 回まで）。
5. 一番いい 1 枚を、顔ごとの判定つきで見せる。共有シートで送る。

AI に聞く所はありません。顔の判定は端末の中（iPhone は Core Image の `CIDetector` の笑顔・目の閉じと Vision の顔の向き、Android は ML Kit）なので、1 枚あたり数十ミリ秒です。言うことは開いた時に全部先に声にしておくので、合図から掛け声まで待ちがありません。

LINE へは、共有シートから送り先のトークを選んで送れます。**アルバムに直接入れる公開の仕組みはありません**（LINE の中でアルバムに追加します）。

### 声

```js
await brood.voice.prepare(['撮ります。', '3', '2', '1', 'はい、チーズ！']);   // 先に声にして手元に置く
await brood.voice.say('撮ります。');                                       // 話し終わるまで待つ
brood.voice.say('はい、チーズ！', { wait: false });
const r = await brood.voice.listen({ phrases: ['いいよ', '撮って'], seconds: 60 });   // { text, matched }
```

普段は良い声を使い、機械的な声は最後の手段にします。順番:

1. **録っておいた声**: 利用者が自分で録った言葉・気に入って残した言葉（`store/voice/library/`、`POST /api/voice/library`）。そのまま流す。
2. **置いてある声**: 一度合成した言葉は置き場に残り、2 回目からは待ち 0（実測 6 ms）。
3. **クラウドの良い声**: Gemini の読み上げ（既定 `gemini-3.8-flash-tts`）を流しながら受け取る。**最初の音まで実測 0.57〜0.6 秒**（流さずに丸ごと待つと 2.5〜3.4 秒）。
4. **ローカル**: ネットが無い時。PC で VOICEVOX が動いていれば使う。
5. **端末の声**: 何も無い時だけ。iPhone は `AVSpeechSynthesizer` の「プレミアム」の声（設定でダウンロードする）。

iPhone の声について: 他のアプリから Siri の声そのものを指定する公開の手段はありません。代わりに、プレミアムの声と、利用者が自分の声から作る「パーソナルボイス」（iOS 17 から。利用者が許せばアプリが使える）を選べます。Google Cloud の Text-to-Speech（Chirp 3 HD）や OpenAI の読み上げも、同じ「クラウド」の段に差し替えられます（鍵は PC の中）。

### カメラと顔の判定

```js
await brood.cam.open();                          // 小アプリの「後ろ」に映像。body を透明にすると見える
const shots = await brood.cam.capture({ count: 6, interval_ms: 220 });
// [{ src, faces: [{ box, smile, leftEyeOpen, rightEyeOpen, lookingAtCamera }] }]
```

実機では、土台が `AVCaptureVideoPreviewLayer` を WebView の後ろに置き、WebView を透明にします。映像を WebView に流さないので軽く、遅れません。シミュレーターは絵で描いた場面（記号の人物 4 人が集まり、まばたきし、掛け声で笑う）で同じ重ね方をします。

### 必要な所だけ AI

```js
const r = await brood.ai.ask('この写真に写っている人数は？', { image: shots[0].src, schema: { type: 'object', properties: { people: { type: 'integer' } } } });
```

目録の `permissions` に `ai` が要ります。PC の Flash-Lite が答えます（鍵は PC の中）。決まりで済む所は決まりで済ませ、ここは最後に使います。

### どの小アプリからでもホームへ

左の端から右へ引くと、Brood のホームへ戻ります（iOS の「戻る」と同じ手つき）。端の細い帯は土台の層で、小アプリの枠より上にあるので、小アプリには消せません。実機の下からのスワイプは iOS のホームへ出る動きなので、Brood は使いません。小アプリの中からは `brood.ui.close()` で戻れます。

## 部品を足す（brood-module/1）

組み込みの部品（`simulator/src/blocks/`）と同じ形の JS を 1 本書くと、定義から `type:` で使える部品になります。

```js
export default {
  format: 'brood-module/1',
  type: 'ext.qr_scan',                  // 足す部品は ext. で始める
  version: 1,
  kind: 'input',
  outputs: { value: 'text' },
  cfg: { formats: { type: 'array', default: ['qr'] } },
  needs: ['camera.frames'],             // 土台に頼む端末の機能
  create(ctx) { … }                     // 組み込みの部品と同じ
};
```

- **検査**: 書式・`type` の重なり・`needs` が土台にあるか・付けた試験（`tests`）が通るか。
- **配る**: PC が版で持ち、土台は起動時と配置時に読み直します。作る役の目録（`catalog.md`）にも載るので、次からは定義の層で使えます。
- **土台に無い機能**: `needs` に土台が持たない機能（例: 新しいセンサー）を書いた部品は、「土台の更新が要る」として配りません。土台の作り直しは、その時だけ人がします。そうならないよう、土台は最初から端末の機能を広く橋に出しておきます（[一覧](#iphoneandroid-での形)）。

## 外の機能（services）

PC の常駐（`pc-server/`）に置きます。鍵は PC の環境変数か `secret.local` にあり、スマホにも小アプリにも渡しません。

| use | できること | 要る物 |
|---|---|---|
| `postgres` | `query`・`exec`・`tables`。小アプリごとに別のスキーマ（`app_<id>`）とロールに閉じ込める | `BROOD_PG_URL`（本物の Postgres・Cloud SQL）。無ければ PC の中の PGlite（WASM の Postgres）で、何も入れずに動く |
| `slack` | `post`（投稿）・`history`。Slack からの言葉を受信箱へ（Socket Mode なので外に URL を開けない） | `SLACK_BOT_TOKEN`・`SLACK_APP_TOKEN` |
| `gcp` | コード小アプリを Cloud Run に載せる（`deploy`・`status`・`delete`）。Cloud Storage に置く | `gcloud` のログインと `BROOD_GCP_PROJECT` |
| `http` | 目録に書いた相手（`hosts`）にだけ取りに行く | なし |
| `google` | カレンダー（`calendar_list`・`calendar_create`）、Gmail（`gmail_search`・`gmail_read`・`gmail_draft`）、スプレッドシート（`sheets_read`・`sheets_append`。目録の `spreadsheets` の表だけ、行を足すだけ）、ドライブ（`drive_search`・`drive_text`、読むだけ）。目録の `scopes`（`calendar.read`・`calendar.write`・`gmail.read`・`gmail.draft`・`sheets`・`drive.read`）に書いた分だけ。**メールを送る道は作っていない**。下書きまでで、送るのは本人が Gmail で確かめてから。予定を消す・変える道も無い | Google Cloud の OAuth クライアント（デスクトップ アプリ）を作り、`node pc-server/src/google-auth.mjs` で 1 回同意する。refresh token は `store/google-token.json`（PC の中だけ） |
| `weather` | `forecast`（今・1 時間ごと・日ごと。Open-Meteo） | なし |
| `maps` | `search`（地名）・`reverse`（住所）・`tile`（地図の絵。PC が取って貯める）。国土地理院。画面に「出典: 国土地理院」 | なし |
| `notion` | 目録の `databases` だけ `query`・`add`。消す・変える道は無い | `NOTION_TOKEN`（内部インテグレーション） |
| `github` | 目録の `repos` だけ `issues`・`issue_create`・`comment`。コードには触れない | `BROOD_GITHUB_TOKEN`（Issues だけの fine-grained token） |
| `discord` | 目録の `webhooks` の名前で `post`。`@everyone` などは効かない | `DISCORD_WEBHOOKS`（名前 → URL の JSON） |
| `home` | Home Assistant。目録の `entities` だけ `states`・`call`。鍵・警報・ガレージは動かせない | `HA_URL`・`HA_TOKEN` |

呼び出しの道は 1 本です。

```
小アプリ ─ 橋 ─▶ 土台 ─▶ PC POST /v1/services/<use>/<op>  ─▶ 許可を確かめる ─▶ 実行 ─▶ 記録
                         （共有の鍵）                     （store/grants.json）
```

許可は「小アプリ × use」ごとに、利用者が土台の画面で出します。消すのも同じ画面です。

## 同じネットワークに公開する

できます。2 つの道があります。

1. **PC が配る（既定）**: PC の常駐が共有用の口（既定 `:8791`）を開き、コード小アプリを `http://<PC の LAN のアドレス>:8791/s/<合言葉>/` で配ります。同じ Wi-Fi・同じテザリングの端末はブラウザで開くだけです。合言葉は推測できない長さで、期限（既定 2 時間）が過ぎるか止めると消えます。
2. **iPhone が自分で配る**: 土台が `Network.framework` の待ち受けを開き、同じ道で配ります。テザリングをしている iPhone なら、つないだ端末から `http://172.20.10.1:8791/…` で開けます。iOS は裏に回ったアプリの待ち受けを止めるので、**土台が前に出ている間だけ**です。Android は前景サービスで裏でも続けられます。

共有で開いた人の橋は「お客」の橋です。持ち主の db・センサー・services には触れず、`brood.room`（その共有だけの小さな値の置き場。PC にあり、開いている全員で同じ物を見る）だけが使えます。買い物リストを皆で埋める、簡単な対戦をする、といった用途を考えています。

ネットワークの外の人に見せたい時は、`gcp` の `deploy` で Cloud Run に載せます。

## 作る流れ

```
頼み ─▶ 理解 ─┬─ 部品で足りる ──────▶ 定義を作る（今まで通り）
              ├─ 部品が 1 つ足りない ─▶ 部品を作る ─▶ 定義を作る
              └─ 足りない ───────────▶ コード小アプリを作る（PC の Claude Code）
```

- 作る役（PC の Claude Code のヘッドレスのセッション）が、作業フォルダで `plan.json` に `route`（`blocks` か `bundle`）を書いて決めます。渡すのは `GUIDE.md`（部品目録と決まり）・`BUNDLE-GUIDE.md`（橋の説明・決まり・見本 1 本・使える記号）・`check.mjs`・`check-bundle.mjs`。道具は `Read`・`Write`・`Edit` と、この 2 つの検査だけを許します。
- `check-bundle.mjs` は、目録の書式 → 大きさ → 外の URL を読み込んでいないか → 試しの置き場（本物の置き場とは別）に入れて Playwright で開いて 5 秒、例外とコンソールのエラーが無いか → 主なボタンを押して撮る、を見ます。作る役は撮った画面を自分で Read で見て、通るまで直します。
- 通った版を PC が取り込み（版を上げ）、配置し、ホーム画面の巣房が孵ります。
- 「〜を元に改造」の時は、元の小アプリ（配置中のコード小アプリのフォルダか定義の YAML）を作業フォルダの `base/` に写して渡します。
- 実測（2026-12-14）: 「Bluetooth の心拍ベルトにつないで、いまの心拍を大きく出し、1 分間のグラフと平均・最高を見せる。走り終わったら記録に残したい」→ 作る役が自分で `bundle` を選び、96 秒・直し 0 回・約 0.43 ドルで配置。開いて「ベルトをさがす」→ 模擬の心拍ベルトにつながり、心拍・グラフ・平均・最高が動くことを確かめました。

PC の Claude を手で使ってガチガチに作り込んだアプリも、同じ `bundle_put` → `bundle_deploy`（MCP の道具）で入ります。ビルドの要るアプリ（React など）は、ビルドした結果のフォルダを渡します。

## 守ること（何を守り、何を守らないか）

守る相手は「作る役（AI）が書き損じた・行儀の悪い小アプリ」と「同じネットワークの他人」です。小アプリを書くのは自分の PC の作る役か自分なので、悪意のある作者が全力で抜けようとする場合までは守り切れません。その線引きを書いておきます。

| 守る物 | 守り方 | 残っている穴 |
|---|---|---|
| ほかの小アプリのデータ | 小アプリごとに別の生まれの枠（`allow-same-origin` なし。枠の HTML 自体にも CSP の `sandbox`）。db・kv は土台が id ごとに分ける。作った小アプリの id が既存と重なったら別の id にする（改造の元のときだけ同じ id） | なし |
| ネットワーク | CSP の `connect-src 'none'`。`fetch`・WebSocket・`<img src="外">` は止まる | **WebRTC（STUN）と、枠が自分で外のページへ移ること（`location = …`）は CSP では止まらない**。シミュレーターは 2 回目の読み込みで枠を捨てて橋を閉じる（移った後に気づく）。実機では WKWebView の `decidePolicyFor`・Android の `shouldOverrideUrlLoading` で移る前に止め、WebView の WebRTC を切る |
| 鍵 | 外の機能は PC が代わりに呼ぶ。小アプリの中身・ログに書かない | なし |
| 作る役（Claude Code） | 道具は作業フォルダの中だけ（`Read(./**)` など）。Bash は作業フォルダの外に置いた検査の 2 つのコマンドだけ（検査を書き換えられない）。外の機能の鍵は環境変数ごと渡さない（Gemini の鍵だけ、絵を作るために渡す） | 頼みの言葉や改造元に仕込まれた指示で、変な小アプリを作らせることはできる。それでも、できた小アプリは上の枠の中でしか動かない |
| 作る途中の検査 | 外の機能の鍵を抜いた server で動かし、PC の中で済む物（PGlite・天気・地図）だけ本当に呼ぶ。Slack・Cloud Run などは呼ばずに `dry_run` を返す | その場の文字起こしは本物の Gemini を使う（同時 2 つ・回数に上限） |
| Postgres | 字面の守り（スキーマの外の名前・ロールや設定を変える書き方・引用符付きの名前・`U&`・文字列の SQL を動かす関数）と、権限。PGlite では `set_config`・`current_setting`・`*_to_xml`・`ts_stat` などの実行権を PUBLIC から外す。本物の Postgres では小アプリごとにログインできるロールで別々につなぐ | 他の小アプリの**表の名前**はカタログから見える（中身は読めない）。2026-12-14 のレビューで `set_config` で戻る穴と、引用符付きでの回り込みが見つかり、塞いで試験にした |
| 許可 | 「小アプリ × 外の機能」ごとに利用者が出す。許した時の目録の宣言（channels・hosts・scopes など）と組にし、目録が広がったら効かなくなって聞き直す | なし |
| 足した部品 | 字面の検査と、`--permission` を付けた node での試し（ファイルを書けない・子プロセスを作れない） | 字面の検査は誤りを捕まえるための物で、檻ではない。Node 24 の `--permission` はネットワークを止めない。配った部品は土台と同じ所で動くので、**部品は信頼した人（自分と自分の作る役）が足す物**として扱う |
| 共有の口 | 合言葉（18 バイト）・期限・お客の橋だけ。持ち主の db・services は見せない。公開は毎回利用者が確かめる。持ち主の room の道（`/r`）は 127.0.0.1・名前の確認・持ち主の鍵つきでだけ | 同じネットワークの人は、合言葉を知れば期限まで開ける。共有で開いたお客どうしは同じ生まれなので、kv（localStorage）が混ざりうる |
| シミュレーターの server | 自分の PC のブラウザ専用。127.0.0.1 で待ち、`/api/` は名前が 127.0.0.1・localhost の時だけ、書き込みは同じ画面からの JSON だけ。土台の画面は外のサイトの枠に入れられない | 同じ PC の別のプログラムからは呼べる |
| LAN の機器に取りに行く | 私的な IPv4 だけ。`名前.local` は引いた先のアドレスも確かめ、この PC 自身（WSL・Hyper-V の口も含む）には行かない。返事は 1 MB で読むのをやめる | 同じネットワークの機器には取りに行ける（それが目的） |
| 外へ書く連携 | 書く先は目録に書いた相手だけ（Slack の channels は必須、Sheets・Notion・GitHub・Discord・家電も同じ）。メールは下書きまで、予定は足すだけ、家電は鍵・警報を動かせない。Cloud Run の公開先は PC の設定に固定し、小アプリからは誰でも開ける形にできない | なし |

外の機能を呼んだ記録は、断った物も含めて全部残します（`store/logs/services-*.jsonl`、引数は形だけ）。

この表は、公開の前後に 2 回、別の目でレビューして直したものです（1 回目で 4 件、2 回目で重大 3 件・高 3 件を含む 16 件。直した物は試験にしました）。

## iPhone・Android での形

| | iPhone | Android |
|---|---|---|
| コード小アプリ | `WKWebView`。小アプリごとに `WKWebsiteDataStore` を分け、`WKScriptMessageHandler` で橋をつなぐ | `WebView`＋`WebViewAssetLoader`。`addWebMessageListener` で橋 |
| 部品 | JS の部品は WebView 側で動かす。重い処理（Vision・Core ML）は土台の機能を `needs` で呼ぶ | 同じ（ML Kit・LiteRT） |
| 共有の口 | `NWListener`（前に出ている間だけ）・Bonjour で名乗る・ローカルネットワークの権限 | 前景サービスの `ServerSocket`・NSD |
| 規約 | 自分の端末に入れて使う（App Store に出さない）。出す時は 4.7（HTML5 の小アプリ）の範囲 | 同じ |

土台が最初から橋に出す機能: カメラの絵と枠・マイクの音と文字起こし・位置・方位・動き（加速度・ジャイロ・歩数）・気圧・近さ・明るさ・ARKit / ARCore の平面と姿勢・Vision / ML Kit（文字・物・顔の位置・体の姿勢・手）・端末内モデル（Core ML / LiteRT）・ヘルスケア・写真・ファイル・通知・触感・NFC（FeliCa・NDEF）・Bluetooth LE・ローカルネットワーク・近くの端末・共有シート。
