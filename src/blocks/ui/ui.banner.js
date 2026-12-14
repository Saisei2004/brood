// 画面部品: 帯（§4.14.7）。tone: info | warning | critical | positive。tap があれば右に操作。
import { registerBlock } from '../../core/registry.js';
import { banner } from '../../ui/kit.js';

const ACTION_LABEL = { light: '明るくする', go: '開く', sheet: '開く', run: '実行' };
registerBlock('ui.banner', {
  render(item, c) {
    const verb = typeof item.tap === 'string' ? item.tap.split(':')[0] : null;
    let text = String(c.val(item.text) ?? '');
    const el = banner({ text, tone: item.tone || 'info', onMedia: !!item._cam, action: item.tap ? { label: item.action_label || ACTION_LABEL[verb] || '開く', onTap: () => c.act(item) } : null });
    if (item._cam) el.style.margin = '0';
    // 文の式の値が変わったら書き換える（when で隠れている間に古い値で描かれた帯が、出た時に古いままにならないように）
    const tx = el.querySelector('.b-text');
    c.live(() => { const t = String(c.val(item.text) ?? ''); if (t !== text) { text = t; tx.textContent = t; } });
    return el;
  },
});
