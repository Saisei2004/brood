# PC 常駐（最低限）brood-pc

土台アプリの PC 側。2 つの入口がある。

| 入口 | 起動 | 役目 |
|---|---|---|
| 受信口（HTTP） | `start.cmd`（ダブルクリック）/ `npm start` | スマホ（今はモック）から録画・行の控えを受け取る。依頼（inbox）と配置した定義を配る |
| MCP サーバー（stdio） | Claude Code が `node src/mcp.mjs` を起動 | PC の Claude が使う道具（定義の作成・検査・版・差分・配置、録画を見る、試験、学習の依頼、スマホへの依頼） |

2 つは同じ保存先 `D:\claude-chat\app-factory\store\` を読み書きするだけで、互いに通信しない（受信口を止めていても MCP は使える）。

## 構成

```
pc/
  start.cmd            受信口の起動（初回は npm install も）
  secret.local         共有の鍵（初回起動で自動生成。git に入れない）
  logs/                server-日付.log・mcp-日付.log
  src/
    server.mjs         受信口の入口       http.mjs  道と認証
    mcp.mjs            MCP の入口         tools.mjs 道具の定義と説明文
    apps.mjs           定義の検査（spec/tools/check.py を呼ぶ）・版・差分・巻き戻し・配置
    recordings.mjs     録画の受け取り（分割・再開・sha256）と概要づくり
    mcap.mjs           MCAP の最小の読み書き（依存なし）
    blocks.mjs         spec/blocks.yaml の検索
    store.mjs          行の控え・受け箱・学習の依頼
    config.mjs         場所・鍵・待ち受けるアドレス
  test/                node --test の試験
store/
  apps/<id>/index.json, versions/v0001.yaml …, deployed.json
  recordings/<app>/<録画名>/meta.json, data.mcap|data.json|…, frames/
  recordings/_uploads/  受け取り途中（再開用）
  sync/<app>/<table>.jsonl
  inbox/req-….json
  models/jobs/job-….json
```

依存は `@modelcontextprotocol/sdk`・`zod`（SDK の入力の型）・`yaml` の 3 つ。検査は Python（`jsonschema`・`PyYAML`）で `spec/tools/check.py` をそのまま使う。代表フレームの切り出しに `ffmpeg` があれば使う（無くても動く）。

## 起動

1. Node.js 24 と Python（`pip install jsonschema pyyaml`）を入れておく。
2. `pc\start.cmd` をダブルクリック。初回は `npm install` が走り、`secret.local` に鍵ができる。
3. 窓に `待ち受け開始 http://127.0.0.1:8790` と、Tailscale があれば `http://100.x.x.x:8790（Tailscale）` が出る。ログは `pc\logs\server-YYYY-MM-DD.log`。
4. 止めるときは窓を閉じるか Ctrl+C。

Windows のログオン時に自動で起動したいときは、`shell:startup` に `start.cmd` のショートカットを置く（今は置いていない）。

### 環境変数（すべて省略可）

| 名前 | 既定 | 中身 |
|---|---|---|
| `BROOD_PC_KEY` | — | 共有の鍵。あれば `secret.local` より優先 |
| `BROOD_PC_PORT` | 8790 | 待ち受けるポート |
| `BROOD_PC_HOSTS` | 127.0.0.1＋Tailscale | 待ち受けるアドレスを `,` 区切りで上書き（例: `127.0.0.1,192.168.1.20`） |
| `BROOD_STORE` | `app-factory\store` | 保存先 |
| `BROOD_PYTHON` | `python` | 検査に使う Python |
| `BROOD_FFMPEG` | `ffmpeg` | 動画から代表フレームを切り出す |

## MCP の登録（Claude Code）

このフォルダでは設定を変えていない。使うときに次のどちらかで登録する。

**A. コマンドで（ユーザー全体）**

```
claude mcp add brood-pc -- node D:\claude-chat\app-factory\pc\src\mcp.mjs
```

**B. プロジェクトの `.mcp.json`（`D:\claude-chat\app-factory\.mcp.json`）**

```json
{
  "mcpServers": {
    "brood-pc": {
      "command": "node",
      "args": ["D:\\claude-chat\\app-factory\\pc\\src\\mcp.mjs"]
    }
  }
}
```

登録後に Claude Code を開き直し、`/mcp` で `brood-pc` が接続済みか見る。先に `pc` で `npm install` を済ませておくこと（`start.cmd` を一度動かせば入る）。

### 道具

| 道具 | 中身 |
|---|---|
| `apps_list` | 定義の一覧（最新の版・配置中の版）と、控えが届いている表 |
| `app_get` | 定義の YAML と版の履歴。直す前に読み、`version` を `app_put` の `base_version` に使う |
| `app_put` | YAML を `check.py` で検査し、通れば新しい版で保存。`meta.version` は自動で上がる（コメントと書き方は残す）。既存のアプリは `base_version` 必須、ずれていたら衝突として断る |
| `app_validate` | 保存せずに検査（本文か、保存済みの版） |
| `app_diff` | 2 つの版、または保存前の案と最新の差。部品・画面・規則・設定・表・試験の増減の要約と、行の差分 |
| `app_rollback` | 前の版の中身で新しい版を作る（履歴は消さない） |
| `blocks_search` | `spec/blocks.yaml` から部品を探す。言葉・部品名・区分・tier・ペルソナ番号 |
| `recordings_list` / `recording_get` | 録画の一覧と概要（話題ごとの件数・時間・数値の要約・間引いた点、代表フレームの画像のパス） |
| `test_run` | `node simulator/tools/run-test.mjs --app <id> --test <id>` を呼ぶ。無ければ「実行器が未配置」 |
| `deploy` | 版を再検査して配置。スマホは `GET /v1/apps/<id>` で取りに来る |
| `model_train` / `model_status` | 学習の依頼を `store/models/jobs` に積むだけ（雛形） |
| `request_capture` / `inbox_list` | スマホへの依頼を積む・答えを見る |

`test_run` は実行器に環境変数 `BROOD_STORE`（保存先）と `BROOD_APP_FILE`（その小アプリの最新の版の YAML のパス）を渡す。実行器は標準出力に結果の JSON（全体か最後の 1 行）を出し、合格なら終了コード 0 にすると、道具がそのまま返す。

## API（受信口）

すべて JSON（録画の中身の PUT だけ生のバイト）。`/v1/health` 以外は鍵が要る。

```
Authorization: Bearer <secret.local の中身>
```

（`X-Brood-Key: <鍵>` でもよい）。誤りは `{"error": "日本語の理由", ...}` と HTTP の状態（400 形の誤り・401 鍵・404 無い・409 位置や版のずれ・413 大きすぎ・422 sha256 不一致）。

### 録画: `POST /v1/recordings` → `PUT …?offset=` → `POST …/complete`

1. **開始** `POST /v1/recordings`
   ```json
   {"app": "pose_fitness", "name": "squat_side_30", "kind": "mcap", "size": 52428800,
    "sha256": "<中身全体の sha256 16進64字>", "meta": {"device": "iPhone", "label": {"count": 30}}}
   ```
   - `kind`: `mcap`・`json`（下の JSON の束）・`file`（動画などそのまま）。`filename` で保存名を変えられる（既定 `data.mcap` / `data.json` / `data.bin`）。
   - 既にある録画にファイルを足す（例: 動画）: `{"recording_id": "pose_fitness/squat_side_30", "filename": "video.mp4", "kind": "file", "size": …, "sha256": …}`
   - 小さいもの（JSON 全体が 8MB まで、中身はおよそ 6MB まで）は `"content_base64": "…"` を入れると 1 回で完了まで進む。
   - 返り: `{"upload_id": "up-…", "size": …, "received": 0, "chunk_size": 4194304, "next": "PUT …"}`
   - **同じ sha256 の受け取り途中があれば、その `upload_id` と `received` を返す**（再開）。**受け取り済みなら `{"done": true, "receipt": …}`** を返す（受領が届かず再送した場合に二重に保存しない）。
2. **中身** `PUT /v1/recordings/uploads/<upload_id>?offset=<received>`（本文は生のバイト、1 回 16MB まで）。`offset` が今の位置と違うと 409 と `{"received": n}`。
3. **再開の確認** `GET /v1/recordings/uploads/<upload_id>` → `{"received": n, …}`
4. **完了** `POST /v1/recordings/uploads/<upload_id>/complete` → sha256 を確かめて保存し、
   ```json
   {"done": true, "receipt": {"recording_id": "pose_fitness/squat_side_30", "uri": "rec://pose_fitness/squat_side_30",
     "file": "data.mcap", "sha256": "…", "size": 52428800, "stored_at": "…", "delete_ok": true}}
   ```
   **スマホは `receipt.sha256` が自分の値と同じことを確かめてから端末の録画を消す。** sha256 が合わなければ 422 で、受け取った分は捨てる（最初から送り直す）。同じ名前の録画が既にあれば `-2`・`-3` を付けて別に保存する。

#### JSON の束（`kind: json`、形式 `brood-rec/1`）

```json
{
  "format": "brood-rec/1", "app": "pose_fitness", "started_at": "2026-12-13T09:00:00+09:00", "duration_ms": 30000,
  "streams": {
    "pose":  {"kind": "pose",   "samples": [{"t": 0, "knee": 172.1}, {"t": 33, "knee": 170.4}]},
    "touch": {"kind": "touch",  "samples": [{"t": 1200, "x": 0.4, "y": 0.8, "target": "ui.start"}]}
  },
  "labels": [{"t": 500, "text": "ここから 1 回目"}],
  "frames": [{"t": 0, "jpeg_base64": "…"}]
}
```

`t` は録画の頭からのミリ秒。平らな形 `{"events": [{"t": 0, "topic": "pose", ...}]}` も読める。`frames` の画像は受け取り時に `frames/f_<t>.jpg` に取り出す。MCAP では、`json` で符号化した話題を読み、画像の添付（Attachment、`image/*`）を代表フレームにする。圧縮チャンク（zstd・lz4）は今は読まず、概要に「未対応」と出す（端末側は非圧縮で書くか、試験用の話題だけ非圧縮チャンクに置く）。

### 行の控え: `POST /v1/sync/<app>/<table>`

```json
{"rows": [{"id": "01JF…", "body": "きょうは…", "updated_at": "…"}]}
```

1 行だけの物、行の配列でもよい。どの行にも `id` が要る。`{"rows": […], "deleted": true}` で削除の控え。返り `{"ok": true, "accepted": 2, "ids": […], "delete_ok": true}`。保存は `store/sync/<app>/<table>.jsonl` に追記。

`GET /v1/sync/<app>/<table>?since=<ISO 時刻>` で、行ごとの最新を取り戻せる（端末から消した古い物の取り戻し用）。

### 依頼: `GET /v1/inbox?app=<id>&status=pending`

```json
{"items": [{"id": "req-…", "app": "visual_lens", "kind": "capture", "message": "このマグカップを横と上からも撮ってください",
  "target": "mug", "count": 5, "status": "pending", "created_at": "…", "expires_at": "…"}]}
```

答えは `POST /v1/inbox/<id>/ack` に `{"status": "done", "recording_id": "visual_lens/mug_side"}`（`done`・`declined`・`seen`）。閉じているスマホへの通知（APNs）はまだ無く、次に開いた時に取りに来る前提（BLOCKS.md 7 章 P1）。

### 定義の配布: `GET /v1/apps`、`GET /v1/apps/<id>`

`deploy` した版だけを返す。`{"id", "version", "sha256", "deployed_at", "definition": {…JSON に直した定義…}}`。`ETag` を付けるので、`If-None-Match` で変わっていなければ 304。`?format=yaml` で YAML。

### その他

- `GET /v1/health` … 鍵なしで `{"ok": true}`（起動の確認用。中身は出さない）
- CORS: `Origin` が `localhost`・`127.0.0.1`・`*.localhost`・Tailscale（`100.x`・`*.ts.net`）のときだけ許す（モックをブラウザで開いて叩けるように）。

## セキュリティ

- **鍵**: 32 バイトの乱数（base64url）。`BROOD_PC_KEY` か `pc\secret.local`。`secret.local` は `.gitignore` 済み。ログには鍵の中身を書かない。比べるときは sha256 にしてから一定時間比較。鍵を替えるときは `secret.local` を消して再起動し、スマホ（モック）にも新しい鍵を入れる。
- **待ち受けるアドレス**: 既定は `127.0.0.1` と、起動時に見つかった Tailscale のアドレス（`100.64.0.0/10`、`fd7a:115c:a1e0::/48`）だけ。家の Wi-Fi など LAN には開かない。LAN の Wi-Fi で直接受けたいときだけ `BROOD_PC_HOSTS` で明示する（その場合も鍵は要る。通信は平文の HTTP なので、外では Tailscale を使う）。Tailscale を後から起動した場合は受信口を再起動する。
- **入力の検査**: `app`・録画名・表名・`upload_id` は決まった文字だけ（フォルダをたどる `..` は通らない）。本文の上限は JSON 8MB、PUT 1 回 16MB、録画 20GB。
- **Windows ファイアウォール**: 初回に許可を聞かれたら「プライベート」だけで足りる（Tailscale のアダプタ用）。
- **定義**: 配置の前に必ず `check.py` を通す（スキーマ・参照・大きさの予算）。通らない版は配れない。
- 未対応（後で）: 録画の暗号化（BLOCKS.md 7 章 P1「PC の控えの暗号化」）、端末ごとの鍵、保持期限での削除。

## 試験

```
cd D:\claude-chat\app-factory\pc
npm test
```

`test/http.test.mjs`（受信口: 鍵・CORS・分割と再開・sha256 不一致・1 回送信・MCAP・同期・受け箱・配布と ETag）、`test/tools.test.mjs`（各道具。本物の `spec/` と `check.py` を使い、保存先は一時フォルダ）、`test/mcp.test.mjs`（本物の MCP の通信で道具 15 個の一覧と呼び出し）。

curl での確かめ方（Git Bash）:

```bash
K=$(tr -d '\r\n' < secret.local); B=http://127.0.0.1:8790
S=$(sha256sum rec.bin | cut -d' ' -f1); SZ=$(stat -c %s rec.bin)
curl -s -H "Authorization: Bearer $K" -H "Content-Type: application/json" \
  -d "{\"app\":\"pose_fitness\",\"name\":\"t1\",\"kind\":\"file\",\"size\":$SZ,\"sha256\":\"$S\"}" $B/v1/recordings
curl -s -X PUT -H "Authorization: Bearer $K" --data-binary @rec.bin "$B/v1/recordings/uploads/<upload_id>?offset=0"
curl -s -X POST -H "Authorization: Bearer $K" $B/v1/recordings/uploads/<upload_id>/complete
```

## モデル学習（雛形・Windows の手順）

`model_train` は依頼を `store/models/jobs/job-….json`（`status: queued`）に積むだけ。学習器ができるまでは次を手で回し、終わったら job の `status` を `done` にして成果物を `store/models/<name>/<版>/` に置く。

1. **データ**: job の `recordings` の録画から、`labels`（喋った内容）と `frames/` を使って学習用のフォルダ（`train/<ラベル>/*.jpg` など）を作る。
2. **学習（Windows・GPU）**: PyTorch（`pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124` など手元の CUDA に合わせる）。小さな元モデル（`mobilenet_v3_small`・`efficientnet_b0`）の最後の層を替えて微調整し、`model.pt` と、`torch.jit.trace` した `model_traced.pt` を残す。
3. **Core ML への変換（WSL）**: coremltools は Windows を正式に支えていないので WSL の Ubuntu で `pip install coremltools torch` し、
   ```python
   import coremltools as ct, torch
   m = torch.jit.load("model_traced.pt")
   ml = ct.convert(m, inputs=[ct.ImageType(name="image", shape=(1, 3, 224, 224), scale=1/255)],
                   classifier_config=ct.ClassifierConfig(labels), convert_to="mlprogram",
                   compute_precision=ct.precision.FLOAT16)
   ml.save("Model.mlpackage")
   ```
   量子化は `ct.optimize.coreml` の重み 8bit（`OpPalettizerConfig` か `OpLinearQuantizerConfig`）。
4. **LiteRT（Android）**: Windows で完結。`pip install ai-edge-torch` で `ai_edge_torch.convert(model.eval(), (sample,)).export("model.tflite")`。
5. **一致の確認**: 変換の前後で同じ検証データの top-1 一致が 99% 以上（BLOCKS.md 7 章 P1）。満たさなければ配らない。
6. Create ML 専用の物（Action / Sound Classifier）と最終確認は Mac Studio に回す。

モデルの配置（スマホが取りに来る道）は、学習器を作る時に `GET /v1/models/<name>` として足す。

## まだ無いもの

- 試験の実行器（`simulator/tools/run-test.mjs`、モック担当）
- 閉じているスマホへの通知（APNs）。今は次に開いた時に `GET /v1/inbox`
- 学習器そのものとモデルの配布
- 定義の git での版管理（今は `store/apps/<id>/versions/` に全版を残す。`index.json` が履歴）
