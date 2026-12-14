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
```

エラーは `e.code`（PermissionDenied・Cancelled・NotGranted など）と `e.message`（日本語）。

## 検査

`node check-bundle.mjs bundle` で、目録・大きさ・外の URL を確かめ、土台の中で開いて 5 秒動かし、ボタンを押してみます。
撮った絵（shots/*.png）を Read で見て、崩れていないか・頼みの通りかを確かめます。合格するまで直します。
