// 画面部品: 検索欄（§4.11）。打つと ui.<id>.value に入り、ui.<id>.change を出す（一覧の source から ${ui.<id>.value} で使う）。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { searchField } from '../../ui/kit.js';

registerBlock('ui.search', {
  render(item, c) {
    const el = searchField({ placeholder: c.val(item.placeholder) || '検索', voice: !!item.voice, onInput: (v) => c.act(item, null, 'change', v) });
    return h('div', { style: { margin: 'var(--space-2) 0 var(--space-4)' } }, el);
  },
});
