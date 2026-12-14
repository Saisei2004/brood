// 出力: 読み上げ。実際の発話は動作 speak:（runtime の VERBS）が行い、ここは文言の辞書（phrases）を持つだけ。
// モックでは音を出さず、画面の字幕と解説パネルの記録にする（?sound=1 の時だけ合成音声で読む）。
import { registerBlock } from '../core/registry.js';
registerBlock('output.speak', { create() { return {}; } });
