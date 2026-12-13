// meal_log の体重の入力（ui.form, bind: weights）。数字を押すと数字のキーボード、± は 0.1kg の微調整
import { h, icon, pressable } from '../../../../ui/dom.js';
import { section, button } from '../../../../ui/kit.js';
import { claim } from '../../../ext/p09/claim.js';

claim('ui.form', {
  render(item, c, base) {
    if (item.bind !== 'weights') return base(item, c);
    const f = (item.fields || [])[0] || {};
    const min = f.min ?? 30, max = f.max ?? 200, step = f.step ?? 0.1;
    const last = c.rt.db.all('SELECT kg FROM weights ORDER BY at DESC LIMIT 1', [], 'weights')[0];
    let kg = Number(last?.kg) || 60;
    const fix = (v) => Math.round(Math.max(min, Math.min(max, v)) * 10) / 10;
    const input = h('input', { class: 'p09-kg-in', type: 'text', inputmode: 'decimal', value: kg.toFixed(1), 'aria-label': '体重（kg）' });
    const sync = () => { input.value = kg.toFixed(1); };
    input.addEventListener('focus', () => input.select());
    input.addEventListener('change', () => {
      const v = parseFloat(input.value.replace(/[，,]/g, '.').replace(/[０-９．]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)));
      if (Number.isFinite(v)) kg = fix(v);
      sync();
    });
    const mk = (ic, d, a) => { const b = h('button', { 'aria-label': a }, icon(ic)); pressable(b, () => { kg = fix(kg + d); sync(); }); return b; };
    const row = h('div', { class: 'row p09-kg-row' },
      h('label', { class: 'p09-kg-field' }, input, h('span', { class: 'p09-kg-u' }, 'kg')),
      h('span', { class: 'stepper' }, mk('minus', -step, '0.1kg 減らす'), mk('plus', step, '0.1kg 増やす')));
    const save = button({ label: '保存', variant: 'primary', block: true, onTap: () => {
      input.blur(); input.dispatchEvent(new Event('change'));
      c.exec(item.submit || 'write:weights', { values: { kg, at: c.rt.db.now() } });
      c.exec('close');
      c.rt.effect({ type: 'toast', text: `${kg.toFixed(1)} kg を記録しました` });
    } });
    if (c.footer) c.footer.push(save); else save.classList.add('big');
    return h('div', {}, section(h('div', { class: 'inset' }, row), { footer: '数字を押すと入力できます。± は 0.1kg ずつ動きます' }), c.footer ? null : h('div', { style: { padding: 'var(--space-6) var(--gutter) 0' } }, save));
  },
});
