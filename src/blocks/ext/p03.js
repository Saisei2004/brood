// ペルソナ p03 専用の処理系部品の入口。この担当だけが編集する。部品ファイルは src/blocks/ext/p03/ に置き、ここで import する。
// 共有の型名（input.location など）は、ほかの担当がまだ登録していない時だけ登録する（p03/_util.js の provide）。
import './p03/inputs.js';
import './p03/proc.js';
import './p03/outputs.js';
import './p03/recipe.session_recorder.js';
