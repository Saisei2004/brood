// レシピ: 録画で教える流れ（録画 → 喋ってラベル → PC で作る → 録画で試験 → 試しに配置）。画面 <id> を作る。
// 「録画を始める」は土台の録画モード（§6.6）に入る。
import { registerBlock } from '../core/registry.js';

registerBlock('recipe.teach', {
  create(api) {
    const id = api.id;
    return {
      screens: () => ({
        [id]: {
          type: 'stack', template: 'T08', variant: 'teach', recipe: id, title: '種目を教える',
          body: [
            { type: 'ui.steps', steps: [
              { label: '動きを録画する', icon: 'video' },
              { label: '回数を声で数える', icon: 'mic' },
              { label: 'PC で判定を作る', icon: 'desktopcomputer' },
              { label: '録画で試験する', icon: 'checkmark.circle' },
              { label: '試しに使う', icon: 'play.circle' },
            ], current: '0' },
            { type: 'ui.text', text: '端末を床に置き、体の横が映るようにしてから始めてください。数えた声がそのまま正解になります。' },
            { type: 'ui.button', label: '録画を始める', icon: 'record.circle', role: 'primary', tap: 'record:teach' },
          ],
        },
      }),
    };
  },
});
