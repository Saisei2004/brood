// 写真を選ぶシート（土台の共有 UI）。実機は PHPicker / Android の Photo Picker（権限なし）。
// 模擬はカメラロールの 12 枚（fixtures/img/p06）。選ぶと onPick([{kind:'image', src, taken_at}])。
import { h, icon, pressable } from './dom.js';
import { button } from './kit.js';
import { openSheet } from './overlays.js';
import { ROLL, imageUrl } from '../core/image.js';

export function openPhotoPicker(overlay, { multiple = false, max = 1, now = Date.now(), onPick } = {}) {
  const chosen = new Set();
  const lim = multiple ? Math.max(1, max || 20) : 1;
  const pick = (ids) => {
    const out = ids.map((id) => ROLL.find((r) => r.id === id)).filter(Boolean)
      .map((r, i) => ({ kind: 'image', src: r.file, taken_at: now - (ROLL.indexOf(r) + 1) * 86400000 * 0.7 - i }));
    sheet.close();
    if (out.length) onPick?.(out);
  };
  const done = multiple ? button({ label: '追加', variant: 'primary', block: true, onTap: () => { if (chosen.size) pick([...chosen]); } }) : null;
  const grid = h('div', { class: 'pp-grid', role: 'list' }, ROLL.map((r) => {
    const b = h('button', { class: 'pp-cell', role: 'listitem', 'aria-pressed': 'false', 'aria-label': '写真' },
      h('img', { src: imageUrl(r.file), alt: '', loading: 'lazy' }), h('span', { class: 'pp-check' }, icon('checkmark')));
    pressable(b, () => {
      if (!multiple) { pick([r.id]); return; }
      if (chosen.has(r.id)) chosen.delete(r.id); else if (chosen.size < lim) chosen.add(r.id);
      b.setAttribute('aria-pressed', String(chosen.has(r.id)));
      done.setAttribute('aria-disabled', String(!chosen.size));
      done.querySelector('.label')?.replaceChildren(chosen.size ? `${chosen.size}枚を追加` : '追加');
    });
    return b;
  }));
  done?.setAttribute('aria-disabled', 'true');
  const sheet = openSheet(overlay, { title: '写真', titleCenter: true, content: grid, detents: ['high'], detent: 'high', cancel: true, footer: done });
  return sheet;
}
