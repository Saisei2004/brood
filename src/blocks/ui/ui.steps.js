// 画面部品: 手順（§4.14.9 の段階表示）。steps: [{label}] か文字列の列。current は今の段（0 始まり）。
import { registerBlock } from '../../core/registry.js';
import { stepsList, section } from '../../ui/kit.js';

registerBlock('ui.steps', {
  render(item, c) {
    const steps = (item.steps || []).map((s) => (typeof s === 'string' ? { label: s } : { label: String(c.val(s.label ?? s.text ?? '')) }));
    return section(stepsList(steps, Number(c.val(item.current ?? 0)) || 0));
  },
});
