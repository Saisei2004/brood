# コード小アプリ（brood-bundle/1）の決まり

部品目録（app.yaml）で作れない物は、ここに書く形のコード小アプリにします。たとえば:
ゲーム・独自の絵や動き・Bluetooth の機器・NFC・カメラの連写や重ね描き・声のやりとり・近くの端末どうし・
Postgres や Slack を使う物・部品の組み合わせでは表せない画面。

## 形

`bundle/` フォルダに置きます。

```
bundle/
  brood.json   … 目録
  index.html   … 入口（<script src="app.js"></script> のように同じフォルダの物だけ読む）
  app.js, app.css …
```

目録の例:

```json
{
  "format": "brood-bundle/1",
  "id": "英小文字・数字・_ で 2〜32 字",
  "name": "ランチャーの名前（日本語 6 字くらいまで）",
  "icon": "下の「使える記号」から 1 つ",
  "accent": "blue | indigo | purple | pink | red | orange | yellow | green | mint | teal | cyan | brown | gray",
  "version": 1,
  "entry": "index.html",
  "description": "40 字くらいの説明",
  "permissions": [{ "kind": "camera", "reason": "利用者に見せる理由（日本語）" }],
  "services": []
}
```

- permissions の kind: camera, microphone, speech, location, motion, photos, notifications, health_read, health_write, bluetooth, nfc, local_network, ai, contacts, calendar。**使う物だけ**書く。
- services: `{ "use": "postgres" }`、`{ "use": "slack", "channels": ["#home"] }`、`{ "use": "http", "hosts": ["api.example.com"] }`。使う物だけ。
- その場だけ使う物（集合写真のように、毎回ホームから開く物ではない）は `"moment": true`。

## 守ること

- **外の URL から何も読まない**（フォント・CDN・画像も）。ネットワークには出られません（CSP で止まる）。外へは橋（`brood.service.call`）だけ。
- `fetch` や `XMLHttpRequest` を使わない。データは `brood.db`（SQLite）か `brood.kv`。
- 文言はすべて日本語。です・ます。ボタンは動詞（「足す」「撮る」）。
- 上下の余白: `padding-top: calc(10px + max(env(safe-area-inset-top, 0px), var(--brood-safe-top, 0px)))`、下も同じ形（`--brood-safe-bottom`）。
- `[hidden] { display: none !important; }` を CSS に入れる。
- 明暗: `const info = await brood.ready(); document.documentElement.dataset.theme = info.theme; brood.on('theme', t => …)`。ダークの色も書く。
- 見た目: 紫のグラデーション・絵文字・✨・カードの乱用・影の付けすぎをしない。iOS の標準アプリに近い、落ち着いた見た目。押せる所は 44px 以上。
- 例外は橋が土台に知らせます。失敗は `brood.ui.toast('…')` で利用者の言葉で出す。
- 合わせて 5 MB まで、1 ファイル 2 MB まで、400 ファイルまで。

## 橋（window.brood）

`brood-sdk.js` は土台が差し込みます。**自分で読み込まない**。全部 Promise を返します。

```js
const info = await brood.ready();     // { app, version, theme, locale, params, permissions }
await brood.db.exec('create table if not exists item (id integer primary key, name text, done int default 0)');
await brood.db.exec('insert into item (name) values (?)', ['牛乳']);
const rows = await brood.db.all('select * from item order by id');
await brood.kv.set('best', 120); const best = await brood.kv.get('best');
brood.ui.toast('保存しました'); brood.ui.haptic('success'); brood.ui.close();
await brood.notify({ title: '期限です', body: '燃えないゴミ', at: '2026-12-15T07:30' });
await brood.sensor.location(); await brood.sensor.motion();
await brood.camera.photo({ source: 'camera' });                 // 1 枚選ぶ・撮る → { src }

// 外の機能（目録の services に書いた物だけ。鍵は PC の中）
await brood.service.call('postgres', 'exec', { sql: 'create table if not exists bought (name text, at timestamptz default now())' });
await brood.service.call('postgres', 'query', { sql: 'select * from bought where name = $1', params: ['牛乳'] });
await brood.service.call('slack', 'post', { channel: '#home', text: '買い物が終わりました' });
// Google（目録に { "use": "google", "scopes": ["calendar.read", "calendar.write", "gmail.read", "gmail.draft"] } の要る物だけ）
await brood.service.call('google', 'calendar_list', { from, to });     // { events: [{ title, start, end, all_day, location }] }
await brood.service.call('google', 'calendar_create', { title, start, end, location });
await brood.service.call('google', 'gmail_search', { q: 'newer_than:7d 見積もり' });   // { messages: [{ id, from, subject, date, snippet }] }
await brood.service.call('google', 'gmail_read', { id });              // { subject, from, text }
await brood.service.call('google', 'gmail_draft', { to, subject, body });   // 下書きだけ。メールを送る道は無い（送るのは本人が Gmail で）
await brood.service.call('google', 'sheets_append', { spreadsheet, range: 'シート1!A:D', rows: [[日付, 担当, 内容]] });   // scopes に sheets、目録の spreadsheets に ID
await brood.service.call('google', 'sheets_read', { spreadsheet, range: 'シート1!A1:D50' });
await brood.service.call('google', 'drive_search', { q }); await brood.service.call('google', 'drive_text', { id });   // scopes に drive.read

// 鍵の要らない物（目録に { "use": "weather" } などと書くだけ）
await brood.service.call('weather', 'forecast', { lat, lon, days: 3 });   // { now, hourly[], daily[] }（Open-Meteo）
await brood.service.call('maps', 'search', { q: '金沢駅' });              // { places: [{ name, lat, lon }] }（国土地理院）
await brood.service.call('maps', 'reverse', { lat, lon });                // { town }
await brood.service.call('maps', 'tile', { z, x, y });                    // { src: data URL }。地図を出す時は「出典: 国土地理院」を画面に書く

// 鍵の要る物（目録に相手を書く。書いた相手だけ）
await brood.service.call('notion', 'query', { database }); await brood.service.call('notion', 'add', { database, properties });   // databases: [ID]
await brood.service.call('github', 'issues', { repo }); await brood.service.call('github', 'issue_create', { repo, title, body });   // repos: ["me/app"]
await brood.service.call('discord', 'post', { webhook: 'home', text });   // webhooks: ["home"]（URL は PC にある）
await brood.service.call('home', 'states'); await brood.service.call('home', 'call', { entity: 'light.living', service: 'turn_on', data: { brightness_pct: 40 } });   // entities: [...]。鍵・警報は動かせない

// 共有: 同じネットワークの人にこの小アプリを開いてもらう（目録に "share": { "lan": true }）。開いた人どうしは room で同じ値を見る
await brood.room.set('items', [...]); const st = await brood.room.get(); brood.on('room', (st) => …);
await brood.share.sheet({ title, text, url, file: { name, type, base64 } });   // 共有シート（AirDrop・LINE など）
brood.on('incoming', ({ files }) => …);                                       // AirDrop などで届いた物

// 端末どうし
await brood.ble.scan({ services: ['180d'] }); await brood.ble.connect(id);
await brood.ble.read(id, service, characteristic); await brood.ble.write(id, service, characteristic, [1, 2]);
await brood.ble.subscribe(id, service, characteristic); brood.on('ble', ({ characteristic, bytes }) => …);
await brood.nfc.read({ felica: { system: '0003', services: ['090f'] }, ndef: true }); await brood.nfc.write({ records: [{ type: 'U', uri }] });
await brood.lan.discover('_http._tcp'); await brood.lan.fetch('http://192.168.1.20/');
await brood.nearby.start({ name }); await brood.nearby.send('*', data); brood.on('nearby', ({ from, data }) => …); brood.on('peers', (list) => …);

// 声とカメラ
await brood.voice.prepare(['撮ります。', '3', '2', '1']);   // 決まった言葉は先に声にする（待ち 0 になる）
await brood.voice.say('撮ります。'); brood.voice.say('はい！', { wait: false });
const heard = await brood.voice.listen({ phrases: ['いいよ'], seconds: 30 });   // { text, matched }
await brood.cam.open();                                   // 小アプリの後ろに映像（html・body の背景を transparent に）
const shots = await brood.cam.capture({ count: 6, interval_ms: 220 });   // [{ src, faces: [{ box, smile, leftEyeOpen, rightEyeOpen, lookingAtCamera }] }]
await brood.vision.faces(src);
await brood.ai.ask('質問', { image: src, schema: { type: 'object', properties: { … } } });   // 必要な所だけ（権限 ai）

// 録音・文字起こし（権限 microphone。live・文字起こしは speech も）
await brood.mic.start({ live: true, keywords: ['期限', '万円'] });   // live: その場で文字に（PC の Gemini Live、文ごとに約 1 秒）
brood.on('level', ({ rms }) => …);                                  // 音量 0〜1（0.1 秒ごと）
brood.on('transcript', ({ text, all }) => …);                       // 文が 1 つ届くたび。all はここまでの全文
brood.on('keyword', ({ word, sentence, context }) => …);            // keywords の単語が出た（決まりで探す。AI なし）
const rec = await brood.mic.stop({ transcribe: true });             // { wav_base64, ms, text, keywords: { 期限: 1 } }
await brood.speech.transcribe(rec.wav_base64, { keywords: ['田中'] });   // 録った音を後から文字に → { text, keywords }
await brood.audio.analyze(rec.wav_base64);   // { seconds, rms, peak, voiced_ratio, pitch_hz, levels[] }（端末の中で。AI なし）
```

文字起こしの文を表や項目に分けたい時は `brood.ai.ask(文, { schema })` を使う（Flash-Lite、約 1 秒）。決まりで分けられる物（単語・数字・日付の形）は AI を使わない。

エラーは `e.code`（PermissionDenied・Cancelled・NotGranted など）と `e.message`（日本語）。

## 検査

`node check-bundle.mjs bundle` で、目録・大きさ・外の URL を確かめ、土台の中で開いて 5 秒動かし、ボタンを押してみます。
撮った絵（shots/*.png）を Read で見て、崩れていないか・頼みの通りかを確かめます。合格するまで直します。
