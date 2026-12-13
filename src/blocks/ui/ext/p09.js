// ペルソナ p09 専用の画面部品の入口（ブラウザだけ）。この担当だけが編集する。ファイルは src/blocks/ui/ext/p09/ に置く。
// 部品は meal_log の時だけ自分の描き方に回す包みで登録する（../../ext/p09/claim.js）。
import { reclaimAll } from '../../ext/p09/claim.js';
import './p09/camera.js';
import './p09/today.js';
import './p09/lists.js';
reclaimAll();
