// 画面部品: ボタン（§4.9）。役割 role と強さ prominence は型の中で見た目に変わる。
// 一覧の型の中で主でないボタンは「操作の行」になる（_asRow）。カメラの型では大きなボタン（half_screen）。
import { registerBlock } from '../../core/registry.js';
import { button, listRow } from '../../ui/kit.js';

registerBlock('ui.button', {
  render(item, c) {
    const label = String(c.val(item.label) ?? '');
    if (item._asRow || c.scope._asRow) {
      return listRow({ title: label, lead: item.icon ? { icon: item.icon } : null, action: false, onTap: () => c.act(item), chevron: true });
    }
    const variant = item.role === 'destructive' ? 'destructive' : item.role === 'primary' ? 'primary' : 'secondary';
    const el = button({ label, iconName: item.icon, variant, block: true, onTap: () => c.act(item), glass: item._cam && variant === 'secondary' });
    if (item.prominence === 'half_screen') el.classList.add('half');
    else if (item._cam || c.scope._focus) el.classList.add('big');
    if (item.role === 'primary' && item.prominence === 'half_screen') el.setAttribute('aria-label', `${label}。声で「${label}」と言っても始まります`);
    return el;
  },
});
