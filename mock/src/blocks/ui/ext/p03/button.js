// 画面部品（p03 だけ）: ui.button に「文字だけのボタン（role: tertiary）」と「押す前の確認（confirm）」を足す。
// まとめの「破棄」（§5.9: 破棄は副の操作で確認あり）に使う。ほかは共有の描き方のまま。
import { registerBlock } from '../../../../core/registry.js';
import { button } from '../../../../ui/kit.js';
import { openDialog } from '../../../../ui/overlays.js';

registerBlock('ui.button', {
  render(item, c, base) {
    if (item.role !== 'tertiary' && !item.confirm) return base(item, c);
    const label = String(c.val(item.label) ?? '');
    const run = () => {
      if (!item.confirm) { c.act(item); return; }
      const k = item.confirm;
      openDialog(c.view.overlay, {
        title: k.title, message: k.message,
        buttons: [{ label: 'キャンセル', role: 'cancel' }, { label: k.ok || label, role: 'destructive', onTap: () => c.act(item) }],
      });
    };
    const el = button({ label, iconName: item.icon, variant: item.role === 'tertiary' ? 'tertiary' : 'secondary', onTap: run });
    el.classList.add('p03-text-btn');
    return el;
  },
}, { app: 'activity' });
