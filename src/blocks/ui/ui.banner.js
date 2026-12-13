// 画面部品: 帯（§4.14.7）。tone: info | warning | critical | positive。tap があれば右に操作。
import { registerBlock } from '../../core/registry.js';
import { banner } from '../../ui/kit.js';

const ACTION_LABEL = { light: '明るくする', go: '開く', sheet: '開く', run: '実行' };
registerBlock('ui.banner', {
  render(item, c) {
    const verb = typeof item.tap === 'string' ? item.tap.split(':')[0] : null;
    const el = banner({ text: String(c.val(item.text) ?? ''), tone: item.tone || 'info', onMedia: !!item._cam, action: item.tap ? { label: item.action_label || ACTION_LABEL[verb] || '開く', onTap: () => c.act(item) } : null });
    if (item._cam) el.style.margin = '0';
    return el;
  },
});
