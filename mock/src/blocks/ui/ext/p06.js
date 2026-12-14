// ペルソナ p06 専用の画面部品の入口（ブラウザだけ）。この担当だけが編集する。ファイルは src/blocks/ui/ext/p06/ に置く。
// 共有の部品（ui.calendar・ui.list・ui.card・ui.text_editor・ui.photo_grid・ui.audio）は claim() で包み、
// ひび帳（meta.id = journal）の時だけこちらの描き方にする。他のアプリは元の描き方のまま。地図は共有の型 T02 に任せる（印は proc.aggregate の op: group）。
import './p06/common.js';
import './p06/timeline.js';
import './p06/editor.js';
import './p06/media.js';
import './p06/search.js';
import './p06/export.js';
