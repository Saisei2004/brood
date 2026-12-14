// 画面部品: 選択（§4.10）。2〜5 個は segment、それ以上（または mode: chips）は chip。
// 選択肢は items（スキーマの鍵。式でもよい。古い定義の options も読む）。値は ui.<id>.value、変更で ui.<id>.change。
// bind: 今の値をどこから読むか（式 ${...} か、settings.x・<部品>.<出口>・ui.<id> の道）。settings.x の時は変更をそこへ書く。
import { registerBlock } from '../../core/registry.js';
import { h } from '../../ui/dom.js';
import { segment, chips } from '../../ui/kit.js';

export function choiceOptions(item, c) {
  let raw = item.items ?? item.options ?? [];
  if (typeof raw === 'string') raw = c.val(raw) ?? [];
  return (Array.isArray(raw) ? raw : []).map((o) => (typeof o === 'string' ? o : o?.label ?? String(o)));
}

export function choiceValue(item, c, opts) {
  let v;
  if (item.bind) v = c.val(/\$\{/.test(item.bind) ? item.bind : `\${${item.bind}}`);
  if (v == null || v === '') v = c.rt.ui[item.id]?.value;
  return v ?? opts[0];
}

registerBlock('ui.choice', {
  render(item, c) {
    const opts = choiceOptions(item, c);
    const value = choiceValue(item, c, opts);
    const onChange = (v) => {
      const val = Array.isArray(v) ? (item.multi ? v : v[0]) : v;
      const m = /^settings\.([a-z0-9_]+)$/.exec(String(item.bind || '').replace(/^\$\{(.*)\}$/, '$1'));
      if (m) { c.rt.settings[m[1]] = val; c.rt.emitLocal('settings', c.rt.settings); }
      c.act(item, null, 'change', val);
    };
    const chip = item.mode === 'chips' || item.multi || opts.length > 5;
    const el = chip ? chips(opts, { selected: [].concat(value ?? []), multi: !!item.multi, onChange }) : segment(opts, { value, onChange });
    return h('div', { style: { margin: 'var(--space-3) 0' } }, item.title && !c.onMedia ? h('div', { class: 'section-header' }, item.title) : null, el);
  },
});
