# 部品カタログとアプリ定義の正式な形（BLOCKS.md）

10 本のペルソナ（personas/01〜10）の「アプリ定義」「必要な部品」「データベース設計」「未解決の問題」を突き合わせ、部品の名前・層・設定値をひとつにそろえたもの。これを元に実行系（ランタイム）とモック画面を作る。

## 0. ファイルの関係

| ファイル | 中身 |
|---|---|
| `spec/blocks.yaml` | 部品カタログの正本（機械可読）。部品名・層・区分・ポート・設定値の型と既定値・ペルソナ・iOS/Android の手段 |
| `spec/app-definition.schema.json` | アプリ定義の JSON Schema（draft 2020-12）。`blocks.yaml` から生成する。中核と拡張の部品だけを列挙し、部品ごとに設定値を検査する |
| `spec/examples/04-pose-fitness.yaml`・`06-journal.yaml` | 短くした正式形式の見本。どちらもスキーマで合格 |
| `spec/tools/gen.py` | `blocks.yaml` → スキーマと、この文書の 3 章の表を作り直す |
| `spec/tools/check.py` | 定義の検査（スキーマ・参照先の有無・既定値と同じ値の警告）と大きさの計測 |

部品を足す・直す時は `blocks.yaml` だけを直して `python spec/tools/gen.py` を回す。3 章の表とスキーマを手で直さない。

```
python spec/tools/gen.py
python spec/tools/check.py spec/examples/*.yaml
```

## 1. 区分の決め方と数

### 1.1 決め方

- **中核**（土台の初版に必須）: 4 本以上のペルソナで使う部品。加えて、逃げ道 2 つ（`proc.script`・`ui.free_screen`）。
- **拡張**: 2〜3 本で使う部品。1 本だけでも、そのペルソナの合格試験の芯（それが無いとメイン機能が成り立たない）なら拡張に入れる。レシピ（上位部品）は全部拡張。
- **後回し**: 1 本だけで使い、芯でもないもの。スキーマには入れない（定義に書くと検査で落ちる）。2 本目のペルソナで出たら拡張に上げる。

1 本だけで拡張に入れた「芯」: `input.pose`・`proc.joint_angle`・`proc.rep_counter`・`proc.subject_lock`・`proc.in_frame_check`・`proc.view_estimate`・`proc.hold_timer`・`proc.form_rules`・`proc.cue_scheduler`・`proc.gesture_trigger`・`proc.calibration`（04）、`proc.image_pipeline`・`ui.image_editor`（05）、`proc.translate`（07）、`input.sound_classify`・`input.song_recognize`（08）、`proc.route`・`proc.route_tracker`（02）、`ui.text_editor`（06）、`input.device_event`・`ui.device_card`（10）。04 の 4 つ（`subject_lock`・`in_frame_check`・`cue_scheduler`・`device_guard`）は、ダンス・リハビリ・ヨガのような次のカメラ系ペルソナでも要る見込みが高い。

### 1.2 数

| 層 | 中核 | 拡張 | 後回し |
|---|---|---|---|
| 入力 `input.*` | 16 | 16 | 6 |
| 処理 `proc.*` | 11（うち逃げ道 1） | 24 | 28 |
| 出力 `output.*` | 9 | 4 | 4 |
| データ `data.*` | 3 | 1 | 0 |
| 制御 `ctrl.*` | 6 | 1 | 0 |
| 画面 `ui.*` | 17（うち逃げ道 1） | 8 | 8 |
| レシピ `recipe.*` | 0 | 8 | 0 |
| 合計 | 62 | 62 | 46 |

10 本の「新しく必要な部品」の表は合わせて 217 行あった（重複を含む。CONCEPT の既存部品は別）。既存部品と合わせて統合し、170 個（うちスキーマに入るのは 124 個）にした。統合の主なものは 2 章の表のとおり。

## 2. 名前のそろえ方

### 2.1 規則

- 型名は `層.名前`。層は `input`・`proc`・`output`・`data`・`ctrl`・`ui`・`recipe` の 7 つ。名前は英小文字とアンダースコア。
- 同じ働きの部品は、設定値（`mode`・`kind`・`engine`）の違いとして 1 つにまとめる。新しい部品を足す前に、既存の部品に設定値を足して済まないかを先に見る。
- OS の名前を部品名に入れない（`healthkit_write` ではなく `output.health_write`）。中身の手段は 3 章の iOS・Android の欄に書く。
- 「画面表示」「地図にピン」「AR で物を置く」は出力でなく画面部品の役目（`ui.map` の `pins`、`ui.ar_view` の `place`）。

### 2.2 揺れの対応表（主なもの）

| 統一した名前 | ペルソナでの書き方 |
|---|---|
| `input.location` | `in.location`(01)・`gps`(02, 06)・`location.gps`(03)・`input.gps`(08)・`gps_once`(06) |
| `input.motion` | `in.imu`(01)・`motion.accelerometer`(03)・`device_motion`(04)・`gyroscope`(07)・`imu`(09) |
| `input.activity` | `in.motion_activity`(01)・`activity`(02)・`motion.activity`(03) |
| `input.mic` | `mic`(06)・`microphone`(05, 07, 09)・`input.audio_hub`・`input.audio_ring_buffer`・`input.audio_level`(08)・`input.mic`(10) |
| `input.speech` | `in.speech`(01)・`speech`(02)・`speech_commands`(04)・`speech.recognize`(05)・`speech_recognition`(06, 07)・`transcribe_file`(06)・`input.speech_recognition`(10) |
| `input.camera` | `in.camera`(01)・`camera_photo`・`camera_text`(02)・`camera`(04, 06, 07, 09)・`camera.capture`(05)・`camera_exposure`(04) |
| `input.text` | `camera_text`(02)・`vision_text`(06)・`text_recognition`(07, 09, 10) |
| `input.image_classify` | `in.image_classify`(01)・`object_recognition`(07, 09)・`photo_index`(06) |
| `input.photo_pick` | `photo_library`(06, 07, 09)・`photo_library.pick`(05)・`exif_read`(06) |
| `input.device_state` | `in.power_state`(01)・`battery_status`(02)・`device_status`(04)・`device.health`(05)・`thermal_state`(07)・`input.device_power`(08) |
| `input.network` | `in.network_state`(01)・`network_status`(02)・`net.reachability`(05)・`network_state`(07)・`input.network_state`(08) |
| `input.app_intent` | `input.hardware_button`(03)・`app_intent`(06)・`input.app_intent`(10) |
| `proc.smooth` | `smooth`(02, 04, 07, 09)・`process.smooth`(03)・`proc.smooth`(08) |
| `proc.threshold` | `proc.threshold`(01, 08, 10)・`process.threshold`(03)・`threshold`(07, 09)・`proc.hold_for`(10)・`light_check`(04 の一部) |
| `proc.ask_ai` | `ask_claude`・`ask_on_device_llm`(02, 06)・`ask_cloud`(06)・`ai.edit_planner`(05)・`ask_about_image`・`structured_extract`・`intent_classify`(07)・`proc.ask_ai`(08)・`ask_llm`(09)・`proc.intent_parse`・`proc.ask_image`(10) |
| `proc.gps_clean` | `proc.gps_outlier_filter`(01)・`gps_quality`(02)・`process.gps_quality_gate`(03) |
| `proc.geocode` | `geocode`(02)・`reverse_geocode`(06)・`proc.place_tag`(08) |
| `proc.capture_quality` | `light_check`(04)・`capture_quality`(07, 09) |
| `proc.format` | `title_rule`・`speech_text`(03, スクリプト)・`export_name`(05, スクリプト)・`template`(06) |
| `proc.redact` | `cloud_redact`(09)・`consent_sheet` の前処理(05)・`blur_faces`(07)・`strip_faces`(10) |
| `data.write` | `out.save_file`(01)・`save`(04, 06, 07, 09)・`output.save`(08, 10)・`data.transaction`(01)・`process.buffer`(03) |
| `data.query` | `fts_query`(06)・`date_match`(06)・`local_search`(02)・`nutrition_lookup` の検索部分(09) |
| `data.files` | `fetch_from_pc`(06)・`output.save_audio_clip` の保存部分(08) |
| `ctrl.state_machine` | `proc.state_machine`(01, 08)・`state_machine`(02, 04, 05, 07, 09)・`process.state_machine`(03) |
| `ctrl.background` | `proc.background_session`(01)・`background_location_session`(02)・`runtime.background`(03) |
| `ctrl.job_queue` | `pc_job`・`pending_jobs`(02)・`jobs`(06)・`proc.queue_retry`(08)・`job_queue`(09) |
| `ctrl.confirm` | `consent_sheet`(05)・`device_auth`(06)・`open_url.confirm`(07)・`proc.confirm_gate`(10) |
| `ctrl.budget` | `budgets.ai_monthly_yen`(05)・`cloud.monthly_limit`(07)・`cloud_usage`(09)・`proc.api_budget`(10) |
| `ctrl.device_guard` | `power_tiers`(03)・`device_guard`(04)・`device.memory_guard`(05)・電池保護(08) |
| `output.notify` | `out.notification`(01)・`notification`(02, 04, 07, 09)・`notify`(05, 06)・`output.notify`(08)・`output.notification`(10) |
| `output.speak` | `speech_out`(02)・`output.speech`(03)・`speech`(04)・`output.speak`(10) |
| `output.haptic` | `out.haptic`(01)・`vibration`(02, 07)・`haptics`(05)・`output.vibrate`(08) |
| `output.pc` | `out.send_pc`(01)・`send_to_pc`(02, 04, 05, 07, 09)・`output.pc_send`(03)・`send_pc`(06)・`output.send_pc`(08)・`output.send_to_pc`(10) |
| `output.light` | `light`(02, 07, 09)・`screen_light`(04) |
| `output.export` | `export_gpx`(02, スクリプト)・`output.file_export`(03)・`image.export`(05)・`export`(06)・`export_pdf`/`export_csv`(07) |
| `output.open` | `open_external_maps`(02)・`open_system_settings`(06)・`open_url`(07)・`output.open_url`(08) |
| `ui.choice` | `chips`(02, 06, 09)・`segmented`(03, 04)・`ui.segmented`(08) |
| `ui.metric` | `metric_grid`・`big_number`(03)・`big_counter`(04)・`ui.status_strip` の数字(10) |
| `ui.gauge` | `ui.ring`(01)・`bars`(03)・`depth_bar`(04)・`ui.level_meter`(08)・`ring`・`nutrient_bars`(09) |
| `ui.search` | `ui.search`(01, 08, 10)・`search`(02, 03, 06, 09)・`search_field`(05, 07) |
| `ui.text` | `ui.label`(01)・`caption`(04)・`markdown_view`(06)・`ui.text`(08)・`ui.link`(10) |
| `ui.banner` | `ui.banner`(01)・`banner`(02, 03, 09)・`data_request_banner`(09) |
| `ui.list` | `card_list`・`list`(全部)・`grid`(04)・`ui.history_row`(10) |
| `ui.image_view` | `photo_view`(09)・`still_view`・`region_select`・`translation_overlay`(07) |
| `ui.steps` | `placement_guide`・`teach_flow`(04)・`ui.steps`(08)・`ui.step_editor`(10) |
| `ui.timer` | `rest_timer`・`hold_clock`(04)・カウントダウン(03) |
| `ui.audio` | `audio_recorder`・`audio_player`(06)・`ui.waveform`(08) |

## 3. 部品の一覧

列の読み方: ポートは `名前:型`。設定値は `名前: 型=既定値`（`!` は必須）。型は `int`・`num`・`bool`・`str`・`dur`（`500ms`・`30s`・`10min`・`8h`・`30d`）・`expr`・`ref`（部品 id か `部品.ポート`）・`refs`・`table`・`obj`・`list<型>`・`enum(a|b)`。どの設定値の欄にも `${...}` の式を書ける。ペルソナは番号。

<!-- BEGIN:blocks -->

### 入力（`input.*`）

| 部品 | 区分 | 説明 | 入力ポート | 出力ポート | 設定値（型=既定値、! は必須） | ペルソナ | iOS | Android |
|---|---|---|---|---|---|---|---|---|
| `input.camera` | 中核 | カメラ映像と静止画。露出の値も出す（04 の camera_exposure を統合） | — | frame:frame, still:image, exposure:obj | `facing: enum(back\|front)=back`<br>`mode: enum(video\|still\|ar)=video`<br>`resolution: enum(720p\|1080p\|4k)=720p`<br>`fps: int=30`<br>`torch: bool=false`<br>`zoom: bool=false`<br>`run_in: list<str>` | 01,02,04,05,06,07,09,10 | AVCaptureSession / ARSession（mode=ar） | CameraX / ARCore Session |
| `input.face` | 中核 | 顔の位置（主にクラウド送信前のぼかし・写り込み判定） | frame:frame | faces:any, count:number | `landmarks: bool=false` | 05,07,09,10 | VNDetectFaceRectanglesRequest / VNDetectFaceLandmarksRequest | ML Kit Face Detection |
| `input.text` | 中核 | 文字認識（ライブは速さ優先、静止画は正確さ優先） | frame:frame | blocks:any, text:text | `level: enum(fast\|accurate)=accurate`<br>`languages: list<str>=[ja-JP, en-US]`<br>`every_n_frames: int=1` | 02,06,07,09,10 | VNRecognizeTextRequest / DataScannerViewController | ML Kit Text Recognition v2（日本語モデル） |
| `input.barcode` | 中核 | バーコード・QR | frame:frame | codes:any, code:text | `symbologies: list<enum(qr\|ean13\|ean8\|upce\|code128\|code39\|itf\|datamatrix\|pdf417\|aztec)>=[qr, ean13]`<br>`stable_frames: int=2` | 02,07,09,10 | VNDetectBarcodesRequest / DataScanner | ML Kit Barcode Scanning |
| `input.image_classify` | 中核 | 物体・画像の分類（OS 内蔵 または 自作モデル） | image:image | labels:any, top:text, confidence:number | `model: str=system`<br>`top_k: int=5`<br>`min_confidence: num=0.3`<br>`every_n_frames: int=1` | 01,06,07,09 | VNClassifyImageRequest / VNCoreMLRequest（Core ML） | ML Kit Image Labeling / LiteRT |
| `input.location` | 中核 | 位置（連続・1 回だけ・大きな移動だけ）。背景での継続は ctrl.background と組む | — | fix:location, lat:number, lon:number, accuracy:number, speed:number | `mode: enum(continuous\|once\|significant)=continuous`<br>`accuracy_m: num=10`<br>`interval: dur=1s`<br>`timeout: dur=10s`<br>`reduced_ok: bool=false`<br>`activity: enum(other\|fitness\|navigation\|automotive)=other` | 01,02,03,06,07,08,10 | CLLocationManager / CLLocationUpdate.liveUpdates | FusedLocationProviderClient |
| `input.motion` | 中核 | 加速度・ジャイロ・重力・地磁気をまとめた端末の動き | — | accel:any, gyro:any, gravity:any, tilt_deg:number, shock:event, variance:number | `hz: int=20`<br>`window: dur=2s` | 01,02,03,04,07,09 | CMMotionManager deviceMotion | SensorManager |
| `input.activity` | 中核 | 移動の種類（静止・歩く・走る・自転車・乗り物） | — | kind:text, confidence:number, changed:event | `min_confidence: enum(low\|medium\|high)=medium` | 01,02,03,10 | CMMotionActivityManager | Activity Recognition Transition API |
| `input.mic` | 中核 | マイク（1 本を複数の部品に配る。録音ファイル・直前の音・音量も出す） | — | pcm:audio, level_db:number, file:any, interrupted:event, resumed:event | `mode: enum(continuous\|push_to_talk\|on_demand)=on_demand`<br>`sample_rate: int=16000`<br>`record_to_file: bool=false`<br>`codec: enum(aac\|flac\|pcm)=aac`<br>`max: dur=30min`<br>`ring_buffer: dur=0s`<br>`background: bool=false`<br>`echo_cancel: bool=false`<br>`duck_others: bool=false` | 01,02,04,05,06,07,08,09,10 | AVAudioEngine（土台で 1 つの AudioHub） | AudioRecord（土台で 1 つの AudioHub） |
| `input.speech` | 中核 | 音声認識。書き取り（dictation）と命令語（commands）、録音ファイルの文字起こし（source=file） | pcm:audio, file:any | text:text, partial:text, final:event, segments:any, command:event | `mode: enum(dictation\|commands)=dictation`<br>`source: enum(mic\|file)=mic`<br>`words: obj`<br>`min_confidence: num=0.5`<br>`locale: str=ja-JP`<br>`on_device_only: bool=true`<br>`vocabulary: str`<br>`timestamps: bool=false`<br>`max: dur=60s`<br>`mute_while_speaking: bool=true` | 01,02,04,05,06,07,08,09,10 | SpeechAnalyzer / SpeechTranscriber（iOS 26）、SFSpeechRecognizer（requiresOnDeviceRecognition） | SpeechRecognizer（オンデバイス） / ML Kit GenAI Speech |
| `input.photo_pick` | 中核 | 写真を選ぶ（権限なしのピッカー）。撮影日時・位置も出す（06 の exif_read を統合） | — | images:any, image:image, taken_at:number, location:location | `multiple: bool=false`<br>`max: int=1`<br>`media: enum(image\|video\|any)=image` | 02,05,06,07,09 | PHPickerViewController / PhotosPicker | Photo Picker（ActivityResultContracts.PickVisualMedia） |
| `input.timer` | 中核 | 時刻・間隔・一回きり（rules の when からも使える） | — | tick:event, done:event, running:bool, state:text, left_s:number, elapsed_s:number, total_s:number | `every: dur`<br>`at: str`<br>`days: list<enum(mon\|tue\|wed\|thu\|fri\|sat\|sun)>`<br>`once_after: dur` | 01,02,03,04,06,08,09,10 | Timer / UNCalendarNotificationTrigger / BGTaskScheduler | Handler / AlarmManager / WorkManager |
| `input.notification_response` | 中核 | 通知のタップ・ボタン | — | tap:event, action:event | — | 06,08,09,10 | UNUserNotificationCenterDelegate | PendingIntent |
| `input.app_intent` | 中核 | 外からの入口（ショートカット・Siri・アクションボタン・ウィジェット・コントロール）。土台の汎用 Intent に引数で小アプリを指す | — | invoked:event | `entry: str!`<br>`phrase: str` | 03,06,07,10 | App Intents（土台に 1 つ） | App Actions / Quick Settings タイル / ショートカット |
| `input.device_state` | 中核 | 電池・充電・省電力・熱・空きメモリ・空き容量 | — | battery:number, charging:bool, low_power:bool, thermal:text, free_mb:number, changed:event | `poll: dur=60s` | 01,02,04,05,07,08 | UIDevice / ProcessInfo.thermalState / os_proc_available_memory | BatteryManager / PowerManager / ActivityManager |
| `input.network` | 中核 | 回線の状態（オンライン・従量制） | — | online:bool, expensive:bool, back_online:event | — | 01,02,05,07,08 | NWPathMonitor | ConnectivityManager.NetworkCallback |
| `input.depth` | 拡張 | LiDAR・深度（平面・距離・体積の元） | frame:frame | depth:frame, planes:any | `smoothed: bool=true`<br>`min_confidence: enum(low\|medium\|high)=medium` | 01,02,09 | ARKit sceneDepth / AVCaptureDepthDataOutput | ARCore Depth API（対応機種のみ） |
| `input.pose` | 拡張 | 骨格推定（2D／3D、複数人） | frame:frame | people:pose, person:pose | `dims: enum(2d\|3d)=2d`<br>`max_people: int=1`<br>`min_confidence: num=0.1`<br>`fps: int=30` | 04 | Vision VNDetectHumanBodyPoseRequest / VNDetectHumanBodyPose3DRequest | ML Kit Pose Detection / MediaPipe Pose Landmarker |
| `input.subject_mask` | 拡張 | 人・前景の切り抜き（インスタンスごと） | image:image | instances:mask, mask:mask | `kind: enum(foreground\|person)=foreground`<br>`max_instances: int=8` | 05,07,09 | VNGenerateForegroundInstanceMaskRequest / VNGeneratePersonInstanceMaskRequest | ML Kit Subject Segmentation / Selfie Segmentation |
| `input.image_embedding` | 拡張 | 画像の特徴量（似た物探し・前に見た物） | image:image | vector:vector | `model: str=system` | 07,09 | VNGenerateImageFeaturePrintRequest / 自作 Core ML の埋め込み出力 | MediaPipe Image Embedder / LiteRT |
| `input.heading` | 拡張 | 方位（コンパス） | — | deg:number, accuracy:number | `min_accuracy_deg: num=25` | 01,02 | CLLocationManager heading | SensorManager（回転ベクトル） |
| `input.altimeter` | 拡張 | 気圧・相対高度・絶対高度 | — | relative_m:number, absolute_m:number, pressure_kpa:number | `absolute: bool=false` | 02,03 | CMAltimeter | Sensor.TYPE_PRESSURE |
| `input.pedometer` | 拡張 | 歩数・距離・ケイデンス、過去の履歴（閉じていた間の補い） | — | steps:number, distance_m:number, cadence_spm:number, history:rows | `history_days: int=0` | 01,02,03 | CMPedometer | Recording API on mobile / Health Connect / TYPE_STEP_COUNTER |
| `input.sound_classify` | 拡張 | 周りの音の分類（内蔵分類器・自作モデル。自作は教えた直後は近傍照合） | pcm:audio | scores:any, top:text, detected:event | `model: str=system`<br>`window: dur=1.5s`<br>`overlap: num=0.5`<br>`top_k: int=3`<br>`labels: list<str>`<br>`label_map: str` | 08 | SoundAnalysis SNClassifySoundRequest | MediaPipe Audio Classifier（YAMNet） |
| `input.song_recognize` | 拡張 | 曲の認識 | pcm:audio | match:row, no_match:event | `max: dur=12s`<br>`extend_on_noisy: dur=8s`<br>`offline_signature: bool=true` | 08 | ShazamKit SHManagedSession | ShazamKit for Android（開発者トークンは PC が発行） |
| `input.ble` | 拡張 | BLE（心拍ベルト・広告の受信） | — | value:any, adv:any, connected:bool | `profile: enum(heart_rate\|advertisement\|custom)=advertisement`<br>`device: str`<br>`auto_reconnect: bool=true`<br>`scan_on: dur=5s`<br>`scan_off: dur=30s` | 03,10 | Core Bluetooth | BluetoothLeScanner / BluetoothGatt |
| `input.health` | 拡張 | ヘルスケアの読み取り（体重・心拍・歩数・活動） | — | samples:rows, latest:row | `types: list<str>!`<br>`background: bool=false`<br>`range: dur=7d` | 03,09 | HealthKit（HKAnchoredObjectQuery） | Health Connect |
| `input.region` | 拡張 | 場所に入った／出た | — | enter:event, exit:event | `places: str!`<br>`min_radius_m: num=150` | 02,10 | CLMonitor（土台で上限を配分） | Geofencing API |
| `input.share_inbox` | 拡張 | 他アプリからの共有の受け口 | — | received:event, image:image, text:text | `accepts: list<enum(image\|text\|url\|file)>=[image]` | 05,07 | 土台の Share Extension | ACTION_SEND の Intent フィルタ |
| `input.weather` | 拡張 | 天気（現在・過去） | location:location | weather:row, condition:text, label:text, temp_c:number, rain_pct:number | `fields: list<enum(condition\|temperature\|humidity\|wind\|precipitation)>=[condition, temperature]`<br>`historical: bool=false`<br>`cache_km: num=1`<br>`cache: dur=60min` | 02,03,06 | WeatherKit | WeatherKit REST API（トークンは PC が発行） |
| `input.touch` | 拡張 | 画面の触れ方（録画・修正モード・ゲーム用の生の入力） | — | down:event, up:event, drag:any | — | 04,05,10 | SwiftUI のジェスチャ | Compose pointerInput |
| `input.device_event` | 拡張 | 外の機器からの状態変化（webhook・BLE・HomeKit・PC）を一本化 | — | event:event, value:any | `devices: str`<br>`dedupe: dur=5s` | 10 | 土台の PC 常駐経由 / HomeKit | 土台の PC 常駐経由 |
| `input.hand` | 後回し | 手の骨格・指さし | （初版では決めない） | （初版では決めない） | （初版では決めない） | 10 | VNDetectHumanHandPoseRequest | MediaPipe Hand Landmarker |
| `input.document` | 後回し | 書類スキャン・構造（段落・表） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 07 | VNDocumentCameraViewController / RecognizeDocumentsRequest | ML Kit Document Scanner |
| `input.pitch` | 後回し | 音高の列（鼻歌） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 08 | Accelerate（自己相関） | TarsosDSP 相当を土台に |
| `input.nfc` | 後回し | NFC タグの読み取り | （初版では決めない） | （初版では決めない） | （初版では決めない） | — | Core NFC | NfcAdapter |
| `input.calendar` | 後回し | カレンダーの予定 | （初版では決めない） | （初版では決めない） | （初版では決めない） | — | EventKit | CalendarContract |
| `input.visit` | 後回し | 滞在（訪問）の検出 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 02 | CLLocationManager.startMonitoringVisits | 自前の滞在判定 |

### 処理（`proc.*`）

| 部品 | 区分 | 説明 | 入力ポート | 出力ポート | 設定値（型=既定値、! は必須） | ペルソナ | iOS | Android |
|---|---|---|---|---|---|---|---|---|
| `proc.threshold` | 中核 | しきい値・帯・ヒステリシス・「T 秒続いたら」（10 の hold_for を統合） | value:number | state:text, above:event, below:event, band:text | `above: num`<br>`below: num`<br>`bands: obj`<br>`hysteresis: num=0`<br>`hold: dur=0s` | 01,02,03,04,07,08,09,10 | 土台共通（Swift） | 土台共通（Kotlin） |
| `proc.smooth` | 中核 | なめらかにする（EMA・移動平均・カルマン・One Euro・多数決） | value:any | value:any | `method: enum(ema\|moving_avg\|kalman\|one_euro\|majority)=ema`<br>`window: int=3`<br>`alpha: num=0.3`<br>`min_cutoff: num=1.0`<br>`beta: num=0.02` | 01,02,03,04,07,08,09,10 | 土台共通 | 土台共通 |
| `proc.distance_speed` | 中核 | 距離・速度・ペース・移動時間（数える条件つき） | fix:location | distance_m:number, distance_km:number, speed:number, pace:number, moving_s:number, avg_kmh:number, path:rows | `count_when: expr`<br>`pace_window_m: num=200` | 01,02,03,04 | 土台共通 | 土台共通 |
| `proc.aggregate` | 中核 | 集計（数・合計・平均・連続日数・区切りごと・上位 N） | rows:rows | value:any, rows:rows, count:number, latest:row | `source: str`<br>`op: enum(count\|sum\|avg\|min\|max\|consecutive_days\|top\|split_by_distance\|group)=count`<br>`field: str`<br>`group: str`<br>`period: enum(day\|week\|month\|year\|set\|session)`<br>`limit: int=10` | 01,02,03,04,05,06,07,08,09,10 | SQLite 集計（土台が SQL を生成） | 同左 |
| `proc.settle` | 中核 | 精算（割り勘）。立替の表から一人あたり・各人の差し引き・「誰が誰にいくら払えば終わるか」を出す | rows:rows | per_person:number, total:number, count:number, balances:rows, transfers:rows, remainder:text | `source: str`<br>`payer: str=payer`<br>`amount: str=amount`<br>`members: str`<br>`members_count: str`<br>`round: int=1` | — | 土台共通 | 土台共通 |
| `proc.filter` | 中核 | 条件で通す・重複を除く | value:any | value:any | `when: expr!`<br>`dedupe: dur` | 01,02,06,07,09,10 | 土台共通 | 土台共通 |
| `proc.ask_ai` | 中核 | AI に聞く（端末内 LLM／クラウドの Claude・Gemini。文字・画像・音声を入力に、型つきで受け取る）。画像について聞く・構造化取り出し・意図の分類もこれ | text:text, image:image, audio:audio | result:any, refused:event, failed:event | `engine: enum(on_device\|cloud\|on_device_then_cloud)=on_device`<br>`provider: enum(auto\|claude\|gemini)=auto`<br>`prompt: str!`<br>`input: obj`<br>`output: obj!`<br>`validate: obj`<br>`cache: bool=false`<br>`on_refused: enum(skip\|show)=skip`<br>`split_on_overflow: bool=false`<br>`consent: enum(per_request\|once\|none)=per_request`<br>`redact: ref`<br>`timeout: dur=20s` | 01,02,03,05,06,07,08,09,10 | Foundation Models（@Generable）/ クラウド API（PC 経由または直接） | ML Kit GenAI（Gemini Nano）/ クラウド API |
| `proc.format` | 中核 | 文字のひな型（日付・数値の書式、読み上げ用の日本語読み、ファイル名）。03 speech_text・05 export_name・06 template のスクリプトを昇格 | — | text:text | `template: str!`<br>`reading: bool=false` | 03,04,05,06,09 | 土台共通 | 土台共通 |
| `proc.extract` | 中核 | 正規表現で取り出す（ハッシュタグ・柱番号・成分表示・式） | text:text | matches:any, first:text | `pattern: str!`<br>`normalize: bool=true` | 02,06,07,09 | NSRegularExpression | kotlin.text.Regex |
| `proc.image_resize` | 中核 | 画像の縮小・形式変換・縮小版 | image:image | image:image, thumb:image | `long_edge: int=2048`<br>`format: enum(heic\|jpeg\|png)=heic`<br>`quality: num=0.8`<br>`thumb: int=256` | 05,06,07,09 | ImageIO | ImageDecoder / Bitmap |
| `proc.redact` | 中核 | クラウドに送る前の加工（顔ぼかし・人の塗り・EXIF 削除・縮小）。クラウドに画像を送る全部品の既定 | image:image | image:image | `faces: enum(blur\|none)=blur`<br>`persons: enum(mask\|none)=none`<br>`strip_exif: bool=true`<br>`max_side: int=1024` | 05,07,09,10 | Vision + Core Image | ML Kit + Bitmap |
| `proc.script` | 中核（逃げ道） | 逃げ道（スクリプト）。入出力が決まった箱の中の小さな JS。ネット不可・時間とメモリに上限 | value:any | value:any | `code: str!`<br>`out: list<str>`<br>`max_ms: int=5`<br>`memory_mb: int=16` | 01,02,03,04,05,06,07,08,09,10 | JavaScriptCore | QuickJS（土台に同梱） |
| `proc.text_normalize` | 拡張 | 文字の正規化（NFKC・小文字・カタカナ→ひらがな・Markdown 除去） | text:text | text:text | `ops: list<enum(nfkc\|lower\|kata_to_hira\|strip_markdown)>=[nfkc, lower, kata_to_hira]` | 06,09 | 土台共通（ICU） | 土台共通（ICU） |
| `proc.gps_clean` | 拡張 | 位置の品質ゲート（精度・飛び・速度・加速度で捨てる。喪失の判定・推定前進） | fix:location | fix:location, quality:text, lost:event, rejected:any | `max_accuracy_m: num=30`<br>`max_speed_mps: num=12`<br>`max_accel_mps2: num=6`<br>`lost_after: dur=15s`<br>`dead_reckoning: bool=false`<br>`smoother: enum(kalman\|ema\|none)=kalman` | 01,02,03 | 土台共通 | 土台共通 |
| `proc.geocode` | 拡張 | 住所⇔座標・地名。登録地への丸め（08 place_tag を統合） | fix:location, text:text | place:row | `direction: enum(reverse\|forward)=reverse`<br>`precision: enum(place\|city\|none)=place`<br>`snap_to_places: bool=true`<br>`offline: enum(queue\|skip)=queue` | 02,06,08 | MKReverseGeocodingRequest / CLGeocoder | Geocoder / Geocoding API |
| `proc.place_search` | 拡張 | 場所の検索・候補・周辺カテゴリ | text:text, region:any | places:rows, suggestions:rows | `kind: enum(text\|suggest\|nearby)=text`<br>`categories: list<str>`<br>`max_results: int=20` | 01,02 | MKLocalSearch / MKLocalSearchCompleter / MKLocalPointsOfInterestRequest | Places API（New） / PC の Nominatim・Photon |
| `proc.route` | 拡張 | 経路計算 | from:location, to:location | routes:rows, failed:event | `transport: enum(walk\|car\|transit\|cycle)=walk`<br>`alternates: bool=true` | 02 | MKDirections | Routes API / PC の OSRM・Valhalla |
| `proc.route_tracker` | 拡張 | 経路の追従（残り距離・次の指示・外れ・到着） | fix:location, route:row | remaining_m:number, next:row, announce:event, off_route:event, arrived:event | `off_route_m: num=40`<br>`announce_at_m: list<num>=[200, 50]`<br>`arrive_m: num=20` | 02 | 土台共通（線分への射影） | 土台共通 |
| `proc.polyline_simplify` | 拡張 | 線の間引き・エンコード | points:rows | line:text | `tolerance_m: num=5`<br>`encoding: enum(polyline\|geojson)=polyline` | 02,03 | Douglas-Peucker（土台共通） | 同左 |
| `proc.privacy_zone` | 拡張 | 自宅などを隠す（共有・書き出し・AI 送信の前） | points:rows | points:rows | `radius_m: num=200`<br>`mode: enum(trim\|circles)=trim` | 02,03 | 土台共通 | 土台共通 |
| `proc.sun_phase` | 拡張 | 日の出・日の入り・夜か | fix:location | is_night:bool, sunrise:number, sunset:number | `twilight: enum(official\|civil)=official` | 01,10 | 土台共通（天文計算） | 土台共通 |
| `proc.nearest` | 拡張 | 特徴量の近傍検索（前に見た物・似た物） | vector:vector | hits:rows | `table: table!`<br>`k: int=5`<br>`max_dist: num=0.5` | 07,09 | Accelerate（総当たり、1 万件まで） | 土台共通 |
| `proc.image_generate` | 拡張 | 画像生成 | text:text, image:image | image:image, failed:event | `prompt: str`<br>`engine: enum(on_device\|cloud)=on_device`<br>`style: enum(illustration\|photo\|icon\|sketch\|animation)=illustration`<br>`aspect: enum(1:1\|4:3\|3:4\|16:9)=1:1` | 01,05 | Image Playground（ImageCreator） | クラウド（Gemini） |
| `proc.translate` | 拡張 | 翻訳（端末内、対応外はクラウド） | text:text | text:text | `to: str=ja`<br>`cloud_fallback: bool=false` | 07 | Translation（TranslationSession） | ML Kit Translation |
| `proc.capture_quality` | 拡張 | 撮影品質（暗い・ぶれ・傾き・小さすぎ・距離）。04 light_check を統合 | frame:frame, person:pose | ok:bool, hints:any, bad:event, good:event | `checks: list<enum(dark\|blur\|tilt\|small\|distance\|low_confidence)>=[dark, blur]`<br>`hold: dur=2s` | 04,07,09 | 露出値・ラプラシアン分散（Metal）・重力 | CameraX の露出・RenderScript 代替 |
| `proc.joint_angle` | 拡張 | 関節角度（3 点・線と鉛直・x のずれの比） | person:pose, side:text | angles:any, primary:number | `angles: obj!`<br>`use_3d: bool=false` | 04 | 土台共通 | 土台共通 |
| `proc.rep_counter` | 拡張 | 往復を数える（ヒステリシス・最短最長・浅い回・小モデルへの差し替え） | value:number | count:number, rep:event, partial:event, phase:number | `top: num`<br>`bottom: num`<br>`direction: enum(down_first\|up_first)=down_first`<br>`partial_band: list<num>`<br>`min_rep: dur=500ms`<br>`max_rep: dur=8s`<br>`spec: obj`<br>`calib: ref`<br>`model: str` | 04 | 土台共通 | 土台共通 |
| `proc.subject_lock` | 拡張 | 主役 1 人を固定（複数人の中から） | people:pose | person:pose, lost:event, found:event | `pick: enum(largest_center\|largest\|leftmost\|rightmost)=largest_center`<br>`relock_on: refs`<br>`lost_after: dur=700ms` | 04 | 土台共通 | 土台共通 |
| `proc.in_frame_check` | 拡張 | 必要な関節が画面内か（欠けた関節と方向） | person:pose | ok:event, lost:event, missing:any | `required_joints: obj!`<br>`min_confidence: num=0.3`<br>`edge_margin: num=0.05`<br>`debounce: dur=1s` | 04 | 土台共通 | 土台共通 |
| `proc.view_estimate` | 拡張 | 体の向き（横・正面・斜め・寝） | person:pose | value:text | — | 04 | 土台共通 | 土台共通 |
| `proc.hold_timer` | 拡張 | 姿勢の保持時間（プランクなど） | angles:any | elapsed:number, broken:event, reached:event | `condition: expr!`<br>`grace: dur=1s`<br>`target: dur` | 04 | 土台共通 | 土台共通 |
| `proc.form_rules` | 拡張 | フォーム規則（条件式→違反・点数・関節の色） | angles:any, rep:event, view:text | violations:any, score:number, joint_status:any | `rules: obj!`<br>`evaluate_at: enum(rep_end\|continuous)=rep_end` | 04 | 土台共通（式の評価器） | 土台共通 |
| `proc.cue_scheduler` | 拡張 | 声の指示の順番係（優先度・間隔・1 回 1 つ） | cues:any | current:text, say:event | `priority: list<str>!`<br>`min_interval: dur=4s`<br>`max_per_rep: int=1`<br>`after_count_voice: bool=true` | 04 | 土台共通 | 土台共通 |
| `proc.gesture_trigger` | 拡張 | 身ぶりの合図（手を頭の上に） | person:pose | fired:event | `pose: enum(hand_above_head\|both_hands_up\|t_pose)=hand_above_head`<br>`hold: dur=1s` | 04 | 土台共通 | 土台共通 |
| `proc.calibration` | 拡張 | 較正（立った姿勢・いちばん深い姿勢を測って表に書く） | angles:any, person:pose | done:event, values:any | `steps: obj!`<br>`table: table!` | 04 | 土台共通 | 土台共通 |
| `proc.image_pipeline` | 拡張 | 非破壊の画像編集（手順の列から描画。プレビューと原寸） | image:image, steps:rows | preview:image, full:image | `ops: list<str>`<br>`color_space: enum(display_p3\|srgb)=display_p3`<br>`proxy_long_edge: int=2048` | 05 | Core Image + 土台の Metal カーネル | AGSL / RenderEffect / Vulkan |
| `proc.altitude_fusion` | 後回し | 気圧と GPS の標高の融合 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 03 | 土台共通 | 土台共通 |
| `proc.best_effort` | 後回し | 最速区間の探索（尺取り法） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 03 | 土台共通 | 土台共通 |
| `proc.segment_match` | 後回し | 経路の区間照合 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 03 | 土台共通 | 土台共通 |
| `proc.spawn_grid` | 後回し | マス目と時間枠での出現 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 01 | 土台共通 | 土台共通 |
| `proc.throw_gesture` | 後回し | 投げる操作の物理 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 01 | 土台共通 | 土台共通 |
| `proc.oscillator` | 後回し | 0〜1 の周期値（アニメ・リズム） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 01 | 土台共通 | 土台共通 |
| `proc.cooldown_loot` | 後回し | 待ち時間つきの抽選 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 01 | 土台共通 | 土台共通 |
| `proc.poi_biome` | 後回し | 周りの POI からすみかを決める | （初版では決めない） | （初版では決めない） | （初版では決めない） | 01 | MKLocalPointsOfInterestRequest | Places Nearby |
| `proc.melody_match` | 後回し | 鼻歌の照合（DTW） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 08 | Accelerate | 土台共通 |
| `proc.sound_enroll` | 後回し | 自作の音の簡易登録（重心・しきい値） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 08 | 土台共通 | 土台共通 |
| `proc.portion_volume` | 後回し | 深度から量（体積・g） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 09 | ARKit 深度 | ARCore Depth |
| `proc.candidate_fusion` | 後回し | 複数の認識候補の統合 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 09 | 土台共通 | 土台共通 |
| `proc.nutrient_calc` | 後回し | 栄養計算 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 09 | 土台共通 | 土台共通 |
| `proc.label_parse` | 後回し | 栄養成分表示の解析 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 09 | 土台共通 | 土台共通 |
| `proc.product_lookup` | 後回し | コード→外部 DB（JAN・ISBN） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 09 | URLSession | OkHttp |
| `proc.goal_calc` | 後回し | 目標カロリー等の計算 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 09 | 土台共通 | 土台共通 |
| `proc.image_inpaint` | 後回し | 不要物の消去（補完） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 05 | Metal + Core ML | LiteRT |
| `proc.image_edit_ai` | 後回し | 範囲つきの AI 画像編集 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 05 | クラウド | クラウド |
| `proc.edit_planner` | 後回し | 言葉→編集手順の計画 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 05 | Foundation Models | Gemini Nano |
| `proc.data_detect` | 後回し | 電話・URL・住所・日時の検出 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 07 | NSDataDetector | ML Kit Entity Extraction |
| `proc.code_parse` | 後回し | QR の中身の解析（Wi-Fi・URL） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 07 | 土台共通 | 土台共通 |
| `proc.route_pick` | 後回し | 機器への経路の選択（BLE・LAN・クラウド） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 10 | 土台共通 | 土台共通 |
| `proc.explain_run` | 後回し | 自動実行の理由の説明 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 10 | 土台共通 | 土台共通 |
| `proc.remote_map` | 後回し | リモコンのボタンと命令の照合 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 10 | 土台共通 | 土台共通 |
| `proc.visit_builder` | 後回し | 訪問・移動区間の組み立て | （初版では決めない） | （初版では決めない） | （初版では決めない） | 02 | CLVisit | 自前 |
| `proc.eta_blend` | 後回し | 到着予想の合成 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 02 | 土台共通 | 土台共通 |
| `proc.parking_detect` | 後回し | 駐車位置の検出 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 02 | CMMotionActivity | Activity Recognition |
| `proc.pedometer_backfill` | 後回し | 閉じていた間の距離の補い | （初版では決めない） | （初版では決めない） | （初版では決めない） | 01 | CMPedometer | Recording API |

### 出力（`output.*`）

| 部品 | 区分 | 説明 | 入力ポート | 出力ポート | 設定値（型=既定値、! は必須） | ペルソナ | iOS | Android |
|---|---|---|---|---|---|---|---|---|
| `output.speak` | 中核 | 読み上げ（他の音を下げる・通話中は保留・録音済みの数字を先に使う） | text:text | done:event | `voice: str=ja-JP`<br>`rate: num=0.5`<br>`duck: enum(never\|speaking\|always)=speaking`<br>`phrases: str`<br>`numbers: str`<br>`enabled: expr` | 02,03,04,07,08,10 | AVSpeechSynthesizer | TextToSpeech |
| `output.sound` | 中核 | 効果音（共有ライブラリの音だけ） | play:event | — | `clips: obj`<br>`respect_silent: bool=true` | 01,03,04,08,09,10 | AVAudioPlayer | SoundPool |
| `output.haptic` | 中核 | 振動（型は名前で選ぶ） | play:event | — | `pattern: enum(light\|medium\|heavy\|success\|warning\|error\|selection\|tick)=light`<br>`enabled: expr` | 01,02,03,04,05,06,07,08,09,10 | UIFeedbackGenerator / sensoryFeedback / Core Haptics | VibrationEffect / HapticFeedbackConstants |
| `output.notify` | 中核 | 通知（すぐ・予約。中身を隠す・ボタン・時間指定の割り込み）。予約は土台が 64 件を全小アプリで配分 | send:event | — | `text: str`<br>`content: enum(full\|generic)=full`<br>`interruption: enum(passive\|active\|time_sensitive)=active`<br>`actions: list<str>`<br>`thread: str` | 01,02,03,04,05,06,07,08,09,10 | UNUserNotificationCenter | NotificationManager |
| `output.pc` | 中核 | PC に送る（出来事・デスクトップ通知・作業の依頼）。表とファイルの控えは data.sync が受け持つ | send:event | — | `kind: enum(event\|desktop_notify\|job)=event`<br>`job: str`<br>`wifi_only: bool=false` | 01,02,03,04,05,06,07,08,09,10 | 土台の PC 常駐への HTTP（LAN / Tailscale） | 同左 |
| `output.live_activity` | 中核 | ロック画面・Dynamic Island の継続表示（雛形は土台。小アプリは値だけ） | update:any | — | `template: enum(metrics\|progress\|status)=metrics`<br>`fields: list<str>!`<br>`min_interval: dur=5s`<br>`end_after: dur=8h` | 01,02,03,08 | ActivityKit（土台の Widget Extension） | 進捗型通知（Notification.ProgressStyle）/ 前景サービス通知 |
| `output.export` | 中核 | ファイルに書き出す（Markdown・JSON+ZIP・PDF・CSV・GPX・画像） | rows:rows | file:any | `source: str`<br>`formats: list<enum(markdown\|json\|json_zip\|pdf\|csv\|gpx\|heic\|jpeg\|png)>!`<br>`include_files: bool=true`<br>`pdf_renderer: ref`<br>`then: enum(share\|save\|pc\|none)=share` | 02,03,05,06,07 | FileManager / PDFKit / UIActivityViewController | Storage Access Framework / PdfDocument |
| `output.open` | 中核 | 外を開く（URL・他の地図アプリ・OS の設定）。URL は確認を挟む | target:text | — | `kind: enum(url\|maps\|settings\|app)=url`<br>`confirm: bool=true` | 02,06,07,08 | UIApplication.open / MKMapItem.openMaps | Intent.ACTION_VIEW |
| `output.light` | 中核 | ライト（背面のトーチ、または画面の縁を白く・明るさ最大） | True:bool | — | `target: enum(torch\|screen)=torch`<br>`level: num=1.0` | 02,04,07,09 | AVCaptureDevice.torchMode / UIScreen.brightness | CameraManager.setTorchMode / WindowManager の明るさ |
| `output.share` | 拡張 | 共有シート | item:any | — | — | 02,07,08 | ShareLink | Intent.ACTION_SEND |
| `output.keep_awake` | 拡張 | 画面を点けたまま | True:bool | — | `when: expr` | 03,04 | isIdleTimerDisabled | FLAG_KEEP_SCREEN_ON |
| `output.health_write` | 拡張 | ヘルスケアに書く（ワークアウト・経路・栄養・体重） | write:any | — | `kind: enum(workout\|nutrition\|body_mass)!`<br>`activity: str`<br>`kcal: expr`<br>`route: bool=false`<br>`enabled: expr` | 03,04,09 | HealthKit（HKWorkoutBuilder / HKCorrelation） | Health Connect |
| `output.device_control` | 拡張 | 家電操作（SwitchBot・HomeKit・PC。経路の選択と再送は中で） | command:any | result:any, failed:event | `drivers: list<enum(switchbot_cloud\|switchbot_ble\|homekit\|pc_agent)>!`<br>`timeout: dur=8s`<br>`confirm_for: list<str>` | 08,10 | URLSession / Core Bluetooth / HomeKit | OkHttp / BluetoothGatt / Matter |
| `output.clipboard` | 後回し | クリップボード | （初版では決めない） | （初版では決めない） | （初版では決めない） | 07 | UIPasteboard | ClipboardManager |
| `output.add_contact` | 後回し | 連絡先に追加（標準画面のみ） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 07 | CNContactViewController | ContactsContract Intent |
| `output.wifi_join` | 後回し | Wi-Fi 接続 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 07 | NEHotspotConfiguration | WifiNetworkSuggestion |
| `output.wake_on_lan` | 後回し | PC を起こす | （初版では決めない） | （初版では決めない） | （初版では決めない） | 10 | UDP（マルチキャストの entitlement が要る） | DatagramSocket |

### データ（`data.*`）

| 部品 | 区分 | 説明 | 入力ポート | 出力ポート | 設定値（型=既定値、! は必須） | ペルソナ | iOS | Android |
|---|---|---|---|---|---|---|---|---|
| `data.query` | 中核 | 表を読む（条件・並び・全文検索・変化の購読）。画面の source もこれに展開される | q:text | rows:rows, row:row, count:number | `source: str!`<br>`search: str`<br>`q: expr`<br>`limit: int=50`<br>`live: bool=true`<br>`debounce: dur=150ms` | 01,02,03,04,05,06,07,08,09,10 | SQLite（GRDB 相当）+ FTS5（trigram） | SQLite（Room なし、土台の薄い層） |
| `data.write` | 中核 | 表に書く（追加・更新・削除・まとめ書き・取引）。01 transaction と 03 buffer を統合 | value:any | done:event, failed:event | `table: table!`<br>`op: enum(insert\|update\|upsert\|delete\|soft_delete)=insert`<br>`values: obj`<br>`batch_every: dur=0s`<br>`revision: bool=false` | 01,02,03,04,05,06,07,08,09,10 | SQLite | SQLite |
| `data.files` | 中核 | 大きなファイル（写真・音声・骨格・録画）の置き場。PC へ控え、容量超えで端末から外し、PC から取り戻す（06 fetch_from_pc を統合） | file:any | path:text, restored:event | `kind: str!`<br>`keep_local: dur`<br>`offload: bool=true`<br>`protection: enum(until_first_unlock\|complete)=until_first_unlock` | 01,03,04,05,06,07,08,09 | FileManager（データ保護クラス） | Context.filesDir |
| `data.sample_collect` | 拡張 | 学習サンプルを集める（切り抜き＋確定ラベル→PC で学習） | sample:any | — | `table: table!`<br>`crop_side: int=384`<br>`priority_if_corrected: bool=true` | 07,08,09 | ImageIO / AVAudioFile | 同等 |

### 制御（`ctrl.*`）

| 部品 | 区分 | 説明 | 入力ポート | 出力ポート | 設定値（型=既定値、! は必須） | ペルソナ | iOS | Android |
|---|---|---|---|---|---|---|---|---|
| `ctrl.state_machine` | 中核 | 状態の切り替え（入る時の動作・時間での遷移） | — | state:text, changed:event | `initial: str!`<br>`states: obj!` | 01,02,03,04,05,07,08,09,10 | 土台共通 | 土台共通 |
| `ctrl.background` | 中核 | 裏で動き続ける枠（位置・音・ワークアウト）。落ちても戻る・電池の段・同時に 1 つだけ | — | — | `kind: enum(location\|audio\|workout)!`<br>`while: expr!`<br>`parts: refs`<br>`journal: table`<br>`relaunch_on_kill: bool=false`<br>`max: dur=8h` | 01,02,03,08 | CLBackgroundActivitySession / UIBackgroundModes / HKWorkoutSession（iOS 26） | 前景サービス（foregroundServiceType） |
| `ctrl.job_queue` | 中核 | 後で処理する待ち行列（オフライン・失敗の再試行・裏の仕事） | job:any | done:event, gave_up:event | `kinds: list<str>!`<br>`retry: list<str>=[1min, 10min, 1h]`<br>`run_on: list<enum(network_back\|app_open\|charging\|background_refresh)>=[network_back, app_open]` | 02,06,08,09 | BGTaskScheduler（BGProcessingTask / BGContinuedProcessingTask） | WorkManager |
| `ctrl.confirm` | 中核 | 関所（確認・クラウド送信の同意・本人確認）。送る中身の事前表示 | request:any | ok:event, denied:event | `kind: enum(confirm\|consent\|biometric)=confirm`<br>`scope: str`<br>`show_payload: bool=true`<br>`remember: dur=0s` | 05,06,07,09,10 | LocalAuthentication / 土台の同意シート | BiometricPrompt / 土台の同意シート |
| `ctrl.budget` | 中核 | 回数・費用の上限（クラウド AI・外部 API） | request:any | allowed:event, denied:event, remaining:number | `per_month: int`<br>`per_day: int`<br>`yen_per_month: int`<br>`scope: str!` | 05,07,09,10 | 土台の共通表 base.usage | 同左 |
| `ctrl.device_guard` | 中核 | 端末の見張り（電池・熱・メモリ・端末が動いた）と電池の段 | state:any, motion:any | warn:event, stop:event, reduce:event, moved:event | `battery_warn: num=0.15`<br>`battery_stop: num=0.05`<br>`thermal_reduce: enum(fair\|serious)=serious`<br>`thermal_stop: enum(serious\|critical)=critical`<br>`moved_deg: num=20` | 01,03,04,05,08 | 土台共通 | 土台共通 |
| `ctrl.debounce` | 拡張 | 連打をまとめる（最後の値を 1 回） | value:any | value:any | `wait: dur=600ms`<br>`max_wait: dur=2s` | 02,06,10 | 土台共通 | 土台共通 |

### 画面（`ui.*`）

| 部品 | 区分 | 説明 | 入力ポート | 出力ポート | 設定値（型=既定値、! は必須） | ペルソナ | iOS | Android |
|---|---|---|---|---|---|---|---|---|
| `ui.list` | 中核 | 一覧（まとまり・払う操作・並べ替え・ページ送り） | — | — | `source: str!`<br>`style: enum(plain\|cards\|grid\|compact)=plain`<br>`group_by: str`<br>`row: obj`<br>`tap: obj`<br>`swipe: list<enum(star\|trash\|restore\|delete\|archive\|edit)>`<br>`long_press: list<str>`<br>`reorder: bool=false`<br>`editable: bool=false`<br>`empty: str`<br>`page: int=50` | 01,02,03,04,05,06,07,08,09,10 | SwiftUI List / LazyVGrid | LazyColumn / LazyVerticalGrid |
| `ui.card` | 中核 | カード（見出し・本文・値の並び・AI の出力） | — | — | `text: str`<br>`fields: list<str>`<br>`source: str`<br>`kind: enum(plain\|chip\|ai\|header\|numbers)=plain`<br>`tap: obj`<br>`long_press: list<str>` | 01,02,03,04,05,06,07,08,09,10 | SwiftUI（土台の共有 UI） | Compose Card |
| `ui.button` | 中核 | ボタン | — | — | `label: str!`<br>`icon: str`<br>`tap: obj!`<br>`role: enum(primary\|secondary\|destructive)=secondary`<br>`prominence: enum(normal\|large\|half_screen)=normal` | 01,02,03,04,05,06,07,08,09,10 | SwiftUI Button | Compose Button |
| `ui.button_row` | 中核 | ボタンの横並び | — | — | `items: list<obj>!` | 02,04,08,09 | SwiftUI HStack | Compose Row |
| `ui.form` | 中核 | 入力フォーム（数値・選択・日付・タグ・写真 など。項目の型は列挙） | — | — | `fields: list<obj>!`<br>`bind: str`<br>`submit: obj` | 02,03,04,06,07,08,09,10 | SwiftUI Form | Compose（土台の Form） |
| `ui.search` | 中核 | 検索欄（声で検索も） | — | — | `target: ref!`<br>`voice: bool=false`<br>`placeholder: str` | 01,02,03,05,06,07,08,09,10 | .searchable | SearchBar |
| `ui.choice` | 中核 | 選択（セグメント・チップ・メニュー）。02/06/09 の chips と 04/08 の segmented を統合 | — | — | `items: list<str>!`<br>`mode: enum(segmented\|chips\|menu)=segmented`<br>`multi: bool=false`<br>`bind: str` | 02,03,04,06,08,09 | Picker（segmented）/ 土台のチップ | SegmentedButton / FilterChip |
| `ui.map` | 中核 | 地図（ピン・円・線・クラスタ・追従）。地図にピン（出力）もここ | — | — | `source: str`<br>`pins: obj`<br>`track: str`<br>`circles: obj`<br>`cluster: bool=false`<br>`follow: enum(none\|user\|heading)=none`<br>`on_region: obj` | 01,02,03,06,07,08,10 | MapKit（クラスタは MKMapView 包み） | Maps Compose / MapLibre |
| `ui.camera_view` | 中核 | カメラ映像と認識結果の重ね描き（重ね描きの種類は列挙） | — | — | `source: ref!`<br>`mirror: bool=false`<br>`overlays: list<obj>` | 01,02,04,07,09,10 | AVCaptureVideoPreviewLayer + SwiftUI Canvas | PreviewView + Compose Canvas |
| `ui.chart` | 中核 | グラフ（線・棒・面・点・積み上げ。範囲選択） | — | — | `kind: enum(line\|bar\|area\|point\|stacked_bar)=line`<br>`source: str!`<br>`x: str!`<br>`y: list<str>!`<br>`ranges: list<enum(day\|week\|month\|3month\|year)>`<br>`select: enum(none\|point\|range)=none` | 01,02,03,04,06,08,09,10 | Swift Charts | Vico（Compose） |
| `ui.photo_grid` | 中核 | 写真の格子（追加・並べ替え・PC から取り戻し） | — | — | `source: str!`<br>`add: list<enum(pick\|camera)>`<br>`reorder: bool=false`<br>`tap: obj` | 01,02,05,06,07,09 | LazyVGrid | LazyVerticalGrid |
| `ui.calendar` | 中核 | カレンダー表示（日ごとの飾り・年表示） | — | — | `source: str!`<br>`mode: enum(month\|week\|year)=month`<br>`value: str`<br>`decoration: enum(dot\|count\|photo\|heat)=dot`<br>`tap_day: obj` | 02,04,06,09 | 土台の共有 UI（UICalendarView） | 土台の共有 UI |
| `ui.text` | 中核 | 文の表示（Markdown 可・一時的な字幕） | — | — | `text: str!`<br>`format: enum(plain\|markdown)=plain`<br>`transient: dur=0s` | 01,04,06,08,10 | Text / AttributedString | Text / Markdown 描画 |
| `ui.share` | 中核 | 共有（OS の共有シート。送る物の下見・送り先の列・コピー） | — | — | `text: str!`<br>`title: str`<br>`send: obj`<br>`copy: obj` | 02,06 | ShareLink / UIActivityViewController | Sharesheet（Intent.createChooser） |
| `ui.banner` | 中核 | 帯（注意・案内・追加データの依頼） | — | — | `text: str!`<br>`tone: enum(info\|positive\|warning\|critical)=info`<br>`tap: obj`<br>`max_per_day: int=0` | 01,02,03,06,09 | 土台の共有 UI | 同左 |
| `ui.metric` | 中核 | 大きな数字（1 つまたは格子）。走行中・運動中の値 | — | — | `value: str`<br>`items: list<obj>`<br>`label: str`<br>`format: enum(int\|num1\|hms\|ms\|pace\|km\|kcal\|percent)=int`<br>`prominence: enum(normal\|hero)=normal`<br>`dim_when: expr` | 03,04,06,10 | 土台の共有 UI（数字は等幅） | 同左 |
| `ui.gauge` | 中核 | 進み具合（輪・棒・深さのバー・音量計） | — | — | `kind: enum(ring\|bar\|depth\|level)=ring`<br>`value: str!`<br>`min: num=0`<br>`max: num=1`<br>`target: str`<br>`label: str` | 01,03,04,08,09 | Gauge / Swift Charts SectorMark | 土台の共有 UI |
| `ui.free_screen` | 中核（逃げ道） | 逃げ道（自由画面）。WebView の中で自由に描く。土台の CSS 変数だけ使え、ネット不可 | — | — | `html: str!`<br>`input: obj`<br>`output: list<str>`<br>`network: enum(none)=none` | 01,02,03,04,05,06,07,08,09 | WKWebView | WebView |
| `ui.timer` | 拡張 | 休憩・保持・カウントダウンの時計 | — | — | `seconds: str!`<br>`mode: enum(countdown\|stopwatch)=countdown`<br>`announce_from: dur=10s`<br>`extend_by: dur=30s`<br>`next: str` | 03,04 | 土台の共有 UI | 同左 |
| `ui.text_editor` | 拡張 | 文章エディタ（Markdown。他部品から挿入できる） | — | — | `bind: str!`<br>`toolbar: list<enum(heading\|bold\|list\|check\|link)>=[heading, bold, list, check]`<br>`autosave: dur=2s` | 06 | TextEditor（AttributedString） | BasicTextField + 土台の Markdown |
| `ui.audio` | 拡張 | 録音ボタン・再生（区間の文字をタップで頭出し）・波形 | — | — | `mode: enum(recorder\|player\|waveform)!`<br>`input: ref`<br>`live_text: ref`<br>`insert_into: str`<br>`source: str`<br>`segments: str`<br>`seek: str` | 06,08 | AVAudioPlayer + 土台の共有 UI | MediaPlayer + 同左 |
| `ui.image_view` | 拡張 | 静止画の表示（文字選択・範囲選択・重ね描き） | — | — | `src: str`<br>`source: str`<br>`height: int`<br>`fit: enum(cover\|contain)=cover`<br>`caption: str`<br>`text_selection: bool=false`<br>`region_select: enum(none\|rect\|lasso)=none`<br>`overlays: list<obj>` | 05,07,09 | ImageAnalysisInteraction / 土台の共有 UI | 土台の共有 UI |
| `ui.ar_view` | 拡張 | AR 表示（物を置く・矢印） | — | — | `source: ref!`<br>`place: str`<br>`plane: enum(horizontal\|vertical\|any)=horizontal`<br>`fallback: enum(none\|flat)=flat` | 01,02 | RealityKit / ARKit | ARCore + SceneView |
| `ui.steps` | 拡張 | 手順の進み（教える手順・置き方の案内） | — | — | `steps: list<obj>!`<br>`current: str`<br>`live_check: refs` | 04,08,10 | 土台の共有 UI | 同左 |
| `ui.device_card` | 拡張 | 機器カード（能力表から操作部品を自動で並べる） | — | — | `source: str!`<br>`controls: enum(auto\|none)=auto`<br>`freshness: bool=true` | 10 | 土台の共有 UI | 同左 |
| `ui.image_editor` | 拡張 | 写真の上で編集する画面（拡大・比較・範囲・切り抜き・パラメータの目盛り） | — | — | `source: ref!`<br>`tools: list<enum(crop\|adjust\|filter\|mask\|erase\|text\|subject)>!`<br>`compare_on_long_press: bool=true` | 05 | MTKView + CIRenderDestination | AndroidExternalSurface + GL |
| `ui.canvas` | 後回し | お絵描きキャンバス | （初版では決めない） | （初版では決めない） | （初版では決めない） | — | PencilKit | Compose Canvas |
| `ui.pitch_plot` | 後回し | 音高の点の描画 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 08 | Swift Charts | Canvas |
| `ui.remote_pad` | 後回し | リモコンの格子 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 10 | 共有 UI | 共有 UI |
| `ui.rule_builder` | 後回し | 規則の組み立て | （初版では決めない） | （初版では決めない） | （初版では決めない） | 10 | 共有 UI | 共有 UI |
| `ui.curve_editor` | 後回し | トーンカーブ | （初版では決めない） | （初版では決めない） | （初版では決めない） | 05 | SwiftUI Canvas | Compose Canvas |
| `ui.skeleton_replay` | 後回し | 骨格の再生 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 04 | SwiftUI Canvas | Compose Canvas |
| `ui.spin_disc` | 後回し | 回す円盤（ゲーム） | （初版では決めない） | （初版では決めない） | （初版では決めない） | 01 | 共有 UI | 共有 UI |
| `ui.item_burst` | 後回し | 報酬の演出 | （初版では決めない） | （初版では決めない） | （初版では決めない） | 01 | 共有 UI | 共有 UI |

### レシピ（上位部品）（`recipe.*`）

| 部品 | 区分 | 説明 | 入力ポート | 出力ポート | 設定値（型=既定値、! は必須） | ペルソナ | iOS | Android |
|---|---|---|---|---|---|---|---|---|
| `recipe.set_progress` | 拡張 | セット進行（準備→カウントダウン→実施→一時停止→セット終了→休憩→次）。04 の状態機械 40 行を置き換える | — | state:text, active:bool, ex:row, set:row, target:number, rest_left:number, next_label:text, set_start:event, set_done:event, rest_start:event, rest_end:event, session_done:event | `menus: table!`<br>`items: table!`<br>`exercises: table!`<br>`target: expr!`<br>`progress: expr!`<br>`start_on: refs!`<br>`pause_on: refs`<br>`resume_on: refs`<br>`next_on: refs`<br>`extend_on: refs`<br>`finish_on: refs`<br>`end_on: refs`<br>`countdown: dur=5s`<br>`rest: dur=60s`<br>`rest_notify: bool=true`<br>`pause_timeout: dur=30s`<br>`sessions: table!`<br>`sets: table!` | 03,04 | 土台共通（状態機械に展開） | 土台共通 |
| `recipe.crud_list` | 拡張 | 一覧＋詳細＋編集＋ゴミ箱。画面 （部品id）.list / （部品id）.detail / （部品id）.edit / （部品id）.trash を作る | — | selected:row, saved:event | `table: table!`<br>`title: str`<br>`subtitle: str`<br>`thumb: str`<br>`row_action: obj`<br>`group_by: str`<br>`order: str`<br>`children: table`<br>`fields: list<obj>`<br>`empty: str`<br>`editor: ref`<br>`trash: dur=30d`<br>`revisions: int=0` | 02,04,05,06,09,10 | 土台共通（list/form/data.* に展開） | 土台共通 |
| `recipe.search` | 拡張 | 検索画面（検索欄・絞り込みチップ・最近の検索・結果）。画面 （部品id） を作る | — | results:rows | `index: str!`<br>`filters: list<str>`<br>`voice: bool=false`<br>`row: obj`<br>`tap: obj`<br>`history: int=10` | 02,06,07,08,09 | 土台共通 | 土台共通 |
| `recipe.history` | 拡張 | 振り返り画面（カレンダー・週や月のグラフ・一覧）。画面 （部品id） を作る | — | — | `table: table!`<br>`date: str!`<br>`value: str!`<br>`chart: enum(bar\|line)=bar`<br>`period: enum(week\|month)=week`<br>`tap: obj` | 03,04,06,08,09 | 土台共通 | 土台共通 |
| `recipe.capture_ask` | 拡張 | 撮る→送る前の加工→同意→AI→結果カード→直す | — | result:any | `source: ref!`<br>`ask: ref!`<br>`save_to: table`<br>`retake_hints: bool=true` | 05,07,09,10 | 土台共通 | 土台共通 |
| `recipe.session_recorder` | 拡張 | 記録の開始・一時停止・終了（裏での継続・落ちた時の復帰・止め忘れ） | — | state:text, started:event, stopped:event | `table: table!`<br>`background: enum(location\|audio\|workout)!`<br>`parts: refs!`<br>`auto_pause: expr`<br>`stale_after: dur=3h` | 01,03,08 | 土台共通 | 土台共通 |
| `recipe.teach` | 拡張 | 録画で教える流れ（録画→喋ってラベル→PC で作る→録画で試験→試しに配置） | — | deployed:event | `produces: table!`<br>`topics: list<str>!`<br>`labels: obj`<br>`pass: obj!`<br>`trial: bool=true` | 04,07,08,09,10 | 土台の録画モード（MCAP） | 同左 |
| `recipe.voice_note` | 拡張 | 声で書く（録音＋逐次の文字起こしを入力欄へ。録音ファイルも残す） | — | text:text, file:any | `insert_into: str!`<br>`keep_audio: bool=true`<br>`vocabulary: str` | 03,06,09,10 | 土台共通 | 土台共通 |
<!-- END:blocks -->

## 4. アプリ定義の正式な形（dodai/1）の要点

スキーマの本体は `spec/app-definition.schema.json`。ここでは決めごとだけを書く。

### 4.1 トップレベル

| 鍵 | 必須 | 中身 |
|---|---|---|
| `spec` | ○ | `dodai/1` 固定 |
| `meta` | ○ | `id`・`name`・`version`（整数）・`icon`（SF Symbols 名）・`accent`（パレットの列挙）・`permissions`・`entry`・`entry_points`・`orientation`・`privacy` |
| `settings` |  | 利用者が変えられる値。`bool=true` のような短い書き方。設定画面（`type: settings`）は土台がここから自動で作る |
| `data` |  | `tables`（表の宣言）・`indexes`・`search`（全文検索）・`packs`（共有ライブラリのデータ）・`seed`・`files`・`sync`・`retention` |
| `nodes` |  | 入力・処理・出力・データ・制御・レシピの部品。`id: {type: 部品名, from: つなぎ, 設定値...}` |
| `screens` | ○ | 画面。`type`（`stack`・`tabs`・`camera`・`map`・`sheet`・`settings`）と `body`（画面部品の並び）・`toolbar`・`on_open` |
| `rules` |  | いつ→何をする。`when`（出来事・時刻）・`if`（条件式）・`do`（動作の列） |
| `scripts` |  | 逃げ道のスクリプト本体（`proc.script` の `code` から名前で引く）。1 本 4KB まで |
| `tests` |  | 録画での試験と合格基準。大きさの予算には数えない |

### 4.2 つなぎ方は `from` に統一

部品のつなぎは、受け手の部品に `from` を書く形だけにした（`edges` の一覧は持たない）。受け手を見ればどこから来るか分かり、部品を消した時に壊れたつなぎを検査で見つけやすい。

- `from: cam` … 部品 `cam` の既定の出口
- `from: pose.people` … 出口を名指し
- `from: [angles, counter.rep, view]` … 複数
- `from: {image: shrink.image, text: ocr.text}` … 入口を名指し

### 4.3 式・出来事・動作

- **式**: 設定値の中の `${...}`。参照できるもの: 部品の出口（`${counter.count}`）、`settings.*`、`perm.*`（権限）、`row`（一覧で選んだ行）、`item`、`entry`、`today`。`if`・`when`（画面部品の表示条件）は `${}` なしの式。言葉は四則・比較・and/or・`??`・三項・長さ・日付関数だけ（06 の決めを全体に）。
- **出来事**（`rules.when`・`start_on` など）: `部品.出来事`（`counter.rep`、`voice.start` … 命令語は `部品.語`）、`ui.画面部品id.tap`、`ev.名前`（`emit:名前` で出したもの）、`app.open`・`app.background`・`app.first_run`、`data.表.insert`。時刻は `{at: "21:00", days: [sun], via: background}`。
- **動作**（`do`・`tap`・`enter`）: `動詞:引数` の短い文字列か `{動詞: 引数, if: 条件}`。動詞は `go`・`back`・`sheet`・`close`・`run`・`start`・`stop`・`toggle`・`set`・`emit`・`write`・`delete`・`notify`・`speak`・`sound`・`haptic`・`light`・`toast`・`confirm`・`enqueue`・`sync`・`open`・`export`・`share`・`record`・`call` の 26 個に限る。

### 4.4 データ

- 列の型は `id | text | int | real | bool | json | blob | file | ts | date | enum(a|b)`。`?` で空を許す、`pk`・`unique`・`fk(表)`・`cascade`・`=既定値` を続ける。
- **自動列**: どの表にも `id`（ULID）・`created_at`・`updated_at` が付く。`recipe.crud_list` で使う表には `deleted_at` も付く。付けたくない表は `_plain: true`、複合主キーは `_pk: [a, b]`。
- **土台の共通表**: `base.places`（場所）・`base.jobs`（待ち行列）・`base.sync_outbox`（PC への送り待ち）・`base.consents`（同意）・`base.usage`（クラウドの回数・費用）・`base.recordings`（録画）・`base.settings`。4 本以上のペルソナで同じ表を作っていた（`settings` 6 本、`places`・`sync_outbox` 4 本、`jobs` 系 4 本）ので土台に移した。小アプリは `fk(base.places)` のように参照するだけ。
- **共有パック**: `packs: {fitness: shared/fitness/bodyweight_v1}` で読み取り専用のデータ（種目・栄養表・ラベル対応表・LUT）を付ける。`seed: {exercises: "pack:fitness"}` で初期の行を入れる。

### 4.5 見た目は書けない

- 色は `meta.accent` の 13 色（`blue`・`indigo`・`purple`・`pink`・`red`・`orange`・`yellow`・`green`・`mint`・`teal`・`cyan`・`brown`・`gray`、iOS のシステム色と同名。Android は土台の対応表で Material の色に置き換える）だけ。
- 画面部品の強さは意味の列挙で選ぶ: `role`（primary/secondary/destructive）、`tone`（info/positive/warning/critical）、`prominence`（normal/large/half_screen/hero）、`kind`（plain/chip/ai/header/numbers）。
- スキーマで止める所: 画面部品と部品の設定は `additionalProperties: false`（知らない鍵は全部落ちる）。自由な入れ物（`obj`）の中も、`color`・`tint`・`font`・`size`・`width`・`padding` などの鍵と、`#RRGGBB`・`12pt`・`rgb(...)` の値は落ちる。`ui.free_screen` の中だけは HTML を書けるが、土台の CSS 変数しか読み込ませない（土台の実装で守る）。

### 4.6 レシピの画面

`recipe.crud_list` の部品 `menus_ui` は画面 `menus_ui.list`・`menus_ui.detail`・`menus_ui.edit`・`menus_ui.trash` を作る。`recipe.search`・`recipe.history`・`recipe.teach` は部品 id と同じ名前の画面を作る。タブや `go:` からその名前で呼べる。

### 4.7 YAML の読み方

定義は YAML 1.2（core schema）で読む。YAML 1.1 の読み手（PyYAML など）は `off`・`on`・`yes`・`no` を真偽に変えてしまうので、列挙の値にはこの 4 語を使わない（`cloud_ai: never|ask|allow`、`precision: place|city|none`）。また 1.1 の読み手は流れ形式 `{...}` の中の `ts?` を読めないので、表の宣言はブロック形式で書く（見本どおり）。

## 5. 定義の大きさ：予算の見直しと短くする仕組み

### 5.1 いまの大きさ

コメントを除き、tests を除いた本体を最小化した JSON（UTF-8）で測った（`check.py` と同じ測り方）。

| ペルソナ | 元の定義 生 | 元の定義 gzip | 正式形式の見本 生 | 正式形式の見本 gzip |
|---|---|---|---|---|
| 01 位置ゲーム | 20.8KB | 7.5KB | | |
| 02 地図 | 約 19KB（文書の値。読み込めず） | — | | |
| 03 運動記録 | 23.9KB | 7.9KB | | |
| 04 姿勢フィットネス | 16.0KB | 5.7KB | **8.9KB** | **3.3KB** |
| 05 写真編集 | 18.5KB | 7.0KB | | |
| 06 ジャーナル | 約 12KB（文書の値） | 約 3.5KB（YAML の値） | **10.0KB** | **3.9KB** |
| 07 カメラ認識 | 17.3KB | 6.2KB | | |
| 08 音の認識 | 19.9KB | 7.3KB | | |
| 09 食事記録 | 約 19KB（文書の値） | 約 5KB | | |
| 10 家電操作 | 8.6KB | 3.2KB | | |

10 本すべてが CONCEPT の「数 KB」を超えていた（10 は表を 5 章に逃がしたので小さく見えるだけ）。06 の見本は元にあった表の宣言・検索・AI の 5 本・試験の参照をほぼ全部入れたうえで、生 12→10KB。日本語は UTF-8 で 1 字 3 バイトなので、プロンプトと文言が生の大きさの 2〜3 割を占める。

### 5.2 新しい予算

| 項目 | 上限（超えたら配置しない） | 目標 |
|---|---|---|
| 生（最小化 JSON、tests を除く） | **16KB** | 8KB |
| gzip | **6KB** | 3KB |
| 1 本のスクリプト | 4KB | — |
| 起動 | 0.5 秒（変えない） | — |

- 数えないもの: `tests`、共有パック（種目・栄養表・文言・音）、共有ライブラリのプロンプト、土台の共通表。
- 上限 16KB の根拠: 元の 10 本のうち、仕組みを入れずにそのまま書いて 16KB を切るのは 2 本だけ。仕組みを入れた見本は 9〜10KB。初版のメイン機能だけなら全部 16KB に収まり、目標 8KB は「よく書けた定義」の物差しにする。
- 端末の中では、定義は読み込み時に部品のグラフへ展開してキャッシュする。起動の 0.5 秒は展開後のキャッシュから描く前提で、定義の大きさは主に「AI が読み書きする量」と「修正の差分の読みやすさ」に効く。

### 5.3 短くする仕組み

1. **既定値の省略**: 既定値はスキーマ（`blocks.yaml`）が持つ。定義には既定と違う値だけを書く。`check.py` は既定と同じ値に「省ける」と警告を出す。AI が定義を作る道具（MCP「値を変える」）も既定値と同じ値は書かない。
2. **レシピ（上位部品）**: 頻出の組み合わせを 1 つにする。`recipe.set_progress`（セット進行。04 の状態機械 40 行 → 15 行）、`recipe.crud_list`（一覧・詳細・編集・ゴミ箱・版。5 本で同じ形）、`recipe.search`（検索欄・絞り込み・最近の検索・結果）、`recipe.history`（カレンダー・週月のグラフ・一覧）、`recipe.capture_ask`（撮る→加工→同意→AI→結果）、`recipe.session_recorder`（記録の開始・一時停止・終了・裏での継続）、`recipe.teach`（録画で教える流れ）、`recipe.voice_note`（声で書く）。レシピは実行時に基本の部品に展開されるので、試験・修正モードは展開後の部品で動く。
3. **データの中身は表に置く**: 種目のしきい値・フォーム規則・置き方（04）、ノラリ 24 種（01）、栄養（09）、テンプレート（06）、ラベル対応表（08）は共有パックか表に置き、定義は `${sets.ex.spec.*}` で引くだけ。修正モードで「休憩 90 秒」と言われた時も、変わるのは表の行で定義ではない（04 の未解決 18 への答え）。
4. **土台の共通表と自動列**: 4.4 のとおり。表の宣言が 3〜5KB あったのを半分以下にする。
5. **設定画面・権限の理由文の自動生成**: `settings` から設定画面、`permissions` の `reason` を省くと土台の既定文。
6. **文言・プロンプトを共有ライブラリへ**: 読み上げの文言（`phrases`）、数字の録音、長いプロンプトは `shared/...` を指す。定義に残すのは小アプリ固有の短いものだけ。

## 6. 逃げ道（スクリプト・自由画面）

### 6.1 使用箇所

| ペルソナ | 所 | 逃げ道 | この統一での扱い |
|---|---|---|---|
| 01 | 捕獲・逃げる確率、育成、まゆの中身、初期のつよさ | スクリプト | 昇格候補 `proc.random`（重みつき抽選・確率・範囲）。1 本で 4 か所 |
| 01 | 2D の捕獲台（AR の代わり） | 自由画面 | そのまま（遊び画面は形が決まらない） |
| 02 | オフライン地図（MapLibre GL JS） | 自由画面 | 昇格候補 `ui.map` に `tiles: offline_pack`（03 と 2 本） |
| 02 | 他アプリの保存場所の取り込み | スクリプト | 昇格候補 `input.file_import`（03・06 と 3 本） |
| 02 | GPX/GeoJSON の書き出し | スクリプト | **昇格済み** `output.export` の `gpx` |
| 02 | 他社地図の共有 URL の解釈 | スクリプト | そのまま（形式が頻繁に変わる） |
| 03 | 題名の自動付け・週のまとめの文 | スクリプト | **昇格済み** `proc.format` |
| 03 | 読み上げの文（5分48秒など日本語の読み） | スクリプト | **昇格済み** `proc.format` の `reading: true` |
| 03 | トレーニング負荷（TRIMP） | スクリプト | 昇格候補 `proc.calc` |
| 03 | 自分の道の重ね合わせ・圏外の地図 | 自由画面 | 昇格候補 `ui.map` の重ね描き・`tiles` |
| 03 | GPX の取り込み | スクリプト | 昇格候補 `input.file_import` |
| 04 | 左右どちら側の関節か（`pick_side`） | スクリプト | 見本に残した。3 種目以上で同じ形なら `proc.side_select` |
| 04 | ランジの前脚 | スクリプト | そのまま |
| 04 | 条件式で書けないフォーム規則 | スクリプト | 昇格候補 `proc.calc`（式の言葉を増やす） |
| 04 | 骨格の 3D 再生 | 自由画面（three.js） | そのまま（後回し機能） |
| 05 | AI の計画の値を範囲に収める | スクリプト | **昇格済み** `proc.ask_ai` の `validate` で範囲を書く |
| 05 | 書き出しのファイル名 | スクリプト | **昇格済み** `proc.format` |
| 05 | コラージュ・二重露光 | 自由画面 | そのまま（後回し） |
| 06 | PDF の組版 | 自由画面 | `output.export` の `pdf_renderer` から自由画面を呼ぶ形に正式化。2 本目で部品化 |
| 06 | 他の日記アプリからの読み込み | スクリプト | 昇格候補 `input.file_import` |
| 06 | 年の一覧（365 マス） | 自由画面 | **昇格済み** `ui.calendar` の `mode: year` |
| 06 | 週のまとめの段の組み方 | スクリプト | **昇格済み** `proc.ask_ai` の `split_on_overflow` |
| 07 | 数式の表示（KaTeX） | 自由画面 | 昇格候補 `ui.math`（宿題系で再利用） |
| 07 | 検算・割り勘の式の評価 | スクリプト | 昇格候補 `proc.calc` |
| 07 | OCR の文字から式を組む | スクリプト | `proc.extract`＋`proc.calc` で置き換える見込み |
| 08 | 教える時の区間切り出し（立ち上がり検出） | スクリプト | 昇格候補 `proc.onset_detect`（拍手・ノックを数える系） |
| 08 | 同期歌詞のスクロール | 自由画面 | 昇格候補 `ui.timed_text`（字幕・カラオケ） |
| 09 | 写真の上で皿の境界を直す | 自由画面 | 昇格候補 `ui.region_edit`（05 の範囲・07 の範囲選択と 3 本） |
| 09 | 助言の規則（複数日・複数条件） | スクリプト | 昇格候補 `proc.rule_table` |
| 10 | SwitchBot の BLE 広告の解析 | スクリプト | 機器ドライバの表に取り込む（部品の外） |
| 10 | エアコンの命令の組み立て | スクリプト | 同上 |
| 10 | 不快指数など計算値 | スクリプト | 昇格候補 `proc.calc` |

### 6.2 昇格させる順

| 順 | 候補 | 使うペルソナ | 理由 |
|---|---|---|---|
| 1 | `proc.calc`（式の評価。式は 4.3 の式の言葉＋数学関数） | 03・04・07・09・10 | 5 本のスクリプトがこれで消える。式の評価器は土台に既にあるので、部品にするだけ |
| 2 | `input.file_import`（GPX・JSON・Markdown・CSV を表へ） | 02・03・06 | 読み込みの形を表で書けば済む。形式の解析は土台 |
| 3 | `ui.region_edit`（画像の上の範囲を描く・直す） | 05・07・09 | 3 本とも WebView では指の追従が遅い。ネイティブにする |
| 4 | `ui.map` の `tiles: offline_pack` と重ね描き | 02・03 | 新部品でなく地図の設定値として足す。PC で PMTiles を作る手順と組 |
| 5 | `proc.random`（重みつき抽選・確率・乱数の種） | 01 | 1 本だが 4 か所。ゲーム系の次のペルソナで要る |
| 6 | `proc.rule_table`（複数日・複数条件の規則表） | 09（10 の自動実行も近い） | 規則の表をデータに置けば修正モードで直しやすい |
| 7 | `ui.math`・`ui.timed_text`・`proc.onset_detect`・`proc.side_select` | 各 1 本 | 2 本目が出たら |

## 7. 共通の未解決問題（優先順位つき）

P0 = ランタイムとモックを作る間に決める。P1 = 最初の小アプリを実機に配置する前に決める。P2 = その後でよい。

| 優先 | 問題 | 出した所 | 案 |
|---|---|---|---|
| P0 | **処理部品を PC（Windows）で動かす試験実行器**。処理部品は Swift と Kotlin、PC は Windows | 03 U05、04-7、10 U-15、01 U4 | 部品の意味（入出力・設定値・状態）を `blocks.yaml` と「部品ごとの試験ケース集」（入力の列→期待する出力の列）で固定する。これから作る TypeScript のランタイムを PC の試験実行器とモックの両方に使い、Swift・Kotlin の実装も同じ試験ケース集を通すことを合格条件にする。Vision・ARKit のように PC で動かない入力は、入力部品の**出力**を録画（MCAP）に残して差し替える（AR は結果の再生で後段だけ試す） |
| P0 | **定義の大きさの予算と測り方** | 全 10 本 | 5 章で決めた（上限 生 16KB・gzip 6KB、tests と共有物は数えない） |
| P0 | **同じセンサー・枠の取り合い**（位置・マイク・通知の予約 64 件・場所の監視の上限・バックグラウンド） | 01 U15、02-5、03 U04、06 U11、08 AudioHub | 土台が位置とマイクを 1 本ずつ持ち、購読で配る（精度は一番高い要求に合わせる）。`ctrl.background` の「主」は同時に 1 つ。通知の予約と場所の監視は小アプリごとに上限を配分し、近い物から詰める |
| P0 | **定義を誰が作るか・版の衝突**（スマホからクラウドの Claude に直接か、PC の Claude 経由か） | 04-2、06 U14 | 定義の正本は PC（git で版管理）。外出先ではクラウドの Claude で作れるが「下書き」として扱い、PC に戻った時に親の版番号で衝突を見る。定義の生成だけならデータは外に出ない |
| P0 | **権限・entitlement が土台 1 つに集まる** | 02-4、05 Q3、06 U1、07-7、10 U-06、03 U14 | 土台のビルドに起こりうる権限の説明文を全部入れ、小アプリごとの許可は土台の中で二重に管理する（許可した小アプリにだけ配る）。OS のダイアログの前に土台の画面で小アプリの理由を出す。当面は個人用（開発署名・TestFlight）で、審査の説明は公開する時に考える |
| P1 | **PC での学習経路が Windows**（Create ML は Mac だけ、coremltools は Windows を正式に支えていない） | 04-8、07-8、08-6、09 H・U17 | 学習は Windows の PyTorch（GPU）。Core ML への変換は WSL の coremltools、Android は LiteRT（Windows で完結）。変換の前後で同じ検証データの出力一致（top-1 99% 以上）を見る。Create ML 専用の物（Action / Sound Classifier）と最終確認は家の Mac Studio に回す。画像の特徴量（FeaturePrint）は端末で計算して録画に同梱し、モデルを変えたらギャラリーの特徴量を PC で作り直して一緒に配る |
| P1 | **PC→iPhone の通知**（アプリが閉じている時に届けたい：追加データの依頼・見守りの警報・家電の見張り） | 07-10、08-1・3、10 U-04 | iOS では最終的に APNs が要り、有料の開発者登録が前提。登録したら APNs の鍵を PC 常駐に置き、PC から直接送る（自前の送信サーバは作らない）。それまでは「次に開いた時に出す」＋ PC のデスクトップ通知で代用し、見守りのように即時性が要る機能は「代用中」と画面に出す |
| P1 | **端末内 LLM の条件** | 05 Q8、06 U5、07-2、09 U11、10（声の意図） | iOS の Foundation Models は Apple Intelligence の対応機種と設定オンが条件で、文脈は約 4K トークン、画像入力は対応する OS の版を実装時に確かめる。Android は ML Kit GenAI（Gemini Nano、対応機種のみ）。`proc.ask_ai` で「使えない・断られた時」の扱い（`on_refused`、`engine: on_device_then_cloud` は同意つき）を必ず書く形にし、モックでは「使えない」状態も切り替えて試す。日記のような機微な内容は端末内だけ。断られる率は見本 100 件で測る |
| P1 | **クラウドの規約・費用・同意** | 05 Q7、07-11・12、09 U8、10 U-17 | 提供元・モデル名・単価は定義に書かず土台の共有設定に置き、PC の Claude が更新する。費用は `ctrl.budget`、送る前の加工は `proc.redact`、同意は `ctrl.confirm` を全部の小アプリで同じ形に |
| P1 | **録画に私的な物が入る**（他人の顔・写真・日記の本文・声） | 01 U8、04-12、05 Q13、06 U13、08-14・15 | `meta.privacy.recording_deny` で録らない流れを定義に書く。録画ごとに「試験に使ってよいか」を聞き、PC 側でぼかした版を作る。保持は 90 日を既定に |
| P1 | **PC の控えの暗号化とファイル保護の級** | 06 U8・U9、09 U9・U10 | `data.sync.encrypt` を既定で真に。端末は `until_first_unlock` を既定（裏の仕事が動く）、強い保護を選んだ小アプリは裏の仕事を開いた時に回す |
| P1 | **修正モードの入り方と、試しの記録** | 01 U12、07-17、04-18 | 入り方は土台共通の 1 つ（画面の端からの 3 本指など、カメラのピンチと競合しないもの）。修正中の書き込みは試しの印を付ける。定義を変えるかデータの行を変えるかは、差分の確認画面で「この行だけ／全部」を選ばせる |
| P2 | 外からの入口（Share Extension・ウィジェット・App Intents・ハードボタン）を全小アプリで共有する仕組み | 03、05 Q14、06 U20、07-18、10 U-07 | 土台に 1 つずつ持ち、引数で小アプリを選ぶ（`input.app_intent`・`input.share_inbox`）。言い回しに土台の名前が入る問題は、土台の名前を短くする |
| P2 | 地図の方針（Android の地図・POI、オフライン地図） | 01 U9、02-7・14、03 U07 | MapLibre＋PC で作る PMTiles を両 OS の共通の道にし、iOS は MapKit を既定に残す。6.2 の 4 番と組 |
| P2 | 安全と医療・危機の扱い | 02-15、03 U16、04-10、06 U6、09 U15 | 移動中（車・速い移動）は修正モードと入力系の操作を土台が止める。医療・危機的な内容への対応は勝手に決めず、本人と決める項目として残す |
| P2 | 「頼まれた機能だけ」と提案 | 06 U15 | 「よく一緒に使う機能」の提案は 1 回だけ・既定オフ、を全小アプリの決まりにするかを本人と決める |
| P2 | 複数の端末（iPad など）での同期 | 06 U19 | PC を中継にした双方向。衝突は両方の版を残す。初版は 1 端末 |
