// 画面部品: 機器のタイル（§4.14.11・T06）。押すと tap、長押しで詳細（hold）。状態は state の式。
import { registerBlock } from '../../core/registry.js';
import { deviceTile } from '../../ui/kit.js';

registerBlock('ui.device_card', {
  render(item, c) {
    const el = deviceTile({ name: String(c.val(item.label) ?? ''), iconName: item.icon || 'lightbulb', state: String(c.val(item.state) ?? ''), on: !!c.val(item.on), onTap: () => c.act(item), onLongPress: item.hold ? () => c.exec(item.hold) : null });
    return el;
  },
});
