// ペルソナ p01 専用の処理系部品の入口。この担当だけが編集する。部品ファイルは src/blocks/ext/p01/ に置き、ここで import する。
// どれも「位置ゲーム（location_game）の時だけ」差し込む（src/blocks/ext/p01/own.js）。他の小アプリでは元の実装のまま。
import './p01/location.js';
import './p01/state_machine.js';
import './p01/walking.js';
