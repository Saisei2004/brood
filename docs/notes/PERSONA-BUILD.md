# ペルソナアプリをモックに載せる担当への共通の決まり

9 人の担当が同じ `mock\` で同時に作業する。ぶつからないよう、次の決まりを必ず守ること。

## 読むもの
1. `..\CONCEPT.md`
2. `..\DESIGN-SYSTEM.md`
   - 次の節は必読: §1・§2・§3、自分の型、§4、§5、§10 の自分のペルソナ、§11、§12、§13。
3. `..\BLOCKS.md` と `..\spec\app-definition.schema.json`。見本は `..\spec\examples\04-pose-fitness.yaml`。
4. 自分のペルソナの設計書 `..\personas\NN-*.md`。
5. `README.md`
   - モックの構成、部品の足し方、台本の書き方、録画の形式が書いてある。
   - 未実装の一覧も読むこと。

## 作るもの
- **アプリ定義**: `..\spec\apps\NN-<id>.yaml`
  - 正式形式 brood/1 で書く。
  - `python ..\spec\tools\check.py <file>` の検査と大きさの予算を通すこと。
  - `apps\index.json` の自分の行を差し替え、definition を指すようにする。行がなければ足す。
  - index.json は全員が触る。必ず読み直してから、自分の行だけを Edit で直すこと。
- **処理系の部品**: `src\blocks\ext\pNN\*.js` に置き、入口の `src\blocks\ext\pNN.js` で import する。
- **画面部品**: `src\blocks\ui\ext\pNN\*.js` に置き、入口の `src\blocks\ui\ext\pNN.js` で import する。
  - 見た目は `src\ui\kit.js` の部品とトークン（`src\styles\tokens.css`）だけで作る。
  - 自分用の CSS が要るときは `src\styles\ext\pNN.css` を作る。
  - それを index.html に 1 行足すときは、読み直してから Edit で足すこと。
- **型（共有部分）**: 自分が担当の型だけを `src\app\tpl\T0x.js` に `defineTemplate` で実装する。
  - 担当: T02 = p02、T05 = p05、T06 = p10、T10 = p08。
  - 他の担当もその型を使う。作ったら README の型の節に、使い方を数行書き足すこと。
- **フィクスチャ**: `fixtures\rec\<id>\` と `tools\fixtures\pNN.mjs`。
  - 共有の `tools\make-fixtures.mjs` には呼び出しを 1 行足すだけにする。
- **台本**: `scenarios\<id>.json`（通しの流れ）と `scenarios\<id>_more.json`（残りの画面・例外・空の状態・修正モード）。
- **映像の模擬**: 必要なら `src\render\ext\pNN.js` に作る。料理・物・植物・部屋・音の波形など。
  - 安っぽい絵にしない。既存の `scene.js` の水準に合わせる。

## 触ってはいけないもの
- 共有のコアは書き換えない。対象は `src\core\`、`src\app\templates.js`、`view.js`、`context.js`、`src\ui\`、`src\shell\`、`src\modes\`、`src\stage\` と、他の担当の物。
- コアの直しが本当に要るときは、`REQUESTS.md` に追記する。
  - 書く内容: 担当名、何が要るか、なぜか、代わりにどうしたか。
- 待っている間は、自分のファイルの中で回避して進める。
- git の commit はしない（調整役がまとめて行う）。

## 品質（いちばん大事）
- プロが作り込んだ水準を目指す。DESIGN-SYSTEM §11「AI っぽさを避ける」は全項目厳守。
- §12 の手順を毎回通す。
  1. 型の参照表を見る。
  2. 一番大事な 1 つを先に決める。
  3. 作る。
  4. 撮る。
  5. 批評の観点表（§12.4）で自分で批評する。
  6. 直す。
  - これを最低 3 周する。
- 撮影は `node tools\shoot.mjs <台本> [--theme dark]` で行い、ライトとダークの両方で確かめる。
  - コンソールのエラーは 0 件にする。
  - サーバーは `node serve.mjs`（:5180）。もう動いていれば、そのまま使う。
- 文言は §13 に従う日本語にする。実在アプリの名前・ロゴ・キャラクター・独自の見た目は使わない。
- 設計書のメイン機能（必須）は、画面で動いて見えるところまで作る。
  - 作り切れない物は、README の未実装に自分のペルソナの節を作って書く。
- 録画の試験は、少なくとも 2 本作る。
  - 定義の tests に書き、`node tools\run-test.mjs --app <id> --test <id>` で合格させる。

## 終わったら
次の 3 つを 8 行以内で報告する。
- 作った物
- スクリーンショットのパス（`shots\core\<id>-*.png`）
- 残った問題
