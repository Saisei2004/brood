// 画面部品: 入力欄の束（§4.8・T07）。bind の表に 1 行を書く（submit: write:表 で保存）。
// 欄の種類（form_field.kind。無ければ列の型から決める）:
//   number（数字の鍵盤の欄。step が小数なら小数）・stepper（増減ボタン）・slider・toggle・text・multiline・
//   choice（options か列の enum。5 個までは segment、それ以上はチップ）・date・time・datetime・duration（分）
// 書き込む行: 画面が行（scope.row）を持てばその行を直す。欄が「_corrected」（直した値）なら表の今の行を直す（04）。
//   それ以外は新しい行を足す（記録を足すフォーム）。default は新しい行の初めの値（式も可。例 "${today}"）。
// label は「身長（cm）」のように書くと、（）の中が単位として値の横にも出る（土台の labelOf も同じ読み方）。
import { registerBlock } from '../../core/registry.js';
import { h, icon } from '../../ui/dom.js';
import { section, stepper, toggle, button, textField, segment, chips, slider } from '../../ui/kit.js';
import { tableCols } from './_shared.js';
import { splitUnit } from '../../app/context.js';

const DAY = 86400000;
export function fieldKind(f, spec) {
  if (f.kind) return f.kind === 'tags' || f.kind === 'photo' || f.kind === 'location' || f.kind === 'date_range' ? 'text' : f.kind;
  if (/^enum\(/.test(spec) || f.options) return 'choice';
  if (/^(int|real)/.test(spec)) return 'number';
  if (/^bool/.test(spec)) return 'toggle';
  if (/^date/.test(spec)) return 'date';
  if (/^ts/.test(spec)) return 'datetime';
  return 'text';
}
export function enumOptions(spec) { const m = /^enum\(([^)]*)\)/.exec(spec); return m ? m[1].split('|') : []; }

const pad = (n) => String(n).padStart(2, '0');
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const hmS = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

registerBlock('ui.form', {
  render(item, c) {
    const rt = c.rt, table = item.bind;
    const fields = (item.fields || []).map((f) => (typeof f === 'string' ? { bind: f } : f));
    const legacy = /_corrected$/.test(fields[0]?.bind || '');
    const cur = c.scope.row?.id && rt.db.has(table) ? rt.db.get(table, c.scope.row.id) : legacy ? rt.current[table] || null : null;
    const values = cur ? { id: cur.id } : {};
    const cols = tableCols(rt, table);
    const rows = h('div', { class: 'inset gen-form' });
    const now = rt.now();
    for (const f of fields) {
      const col = f.bind;
      const spec = String(cols[col] || '');
      const kind = fieldKind(f, spec);
      let init = cur?.[col];
      if (init == null && /_corrected$/.test(col)) init = cur?.[col.replace(/_corrected$/, '')];
      if (init == null && f.default !== undefined) init = c.val(f.default);
      if (init == null && (kind === 'date' || kind === 'datetime')) init = /^date/.test(spec) ? ymd(now) : now;
      const opts = kind === 'choice' ? (f.options || enumOptions(spec)).map((o) => (typeof o === 'object' ? String(o.value ?? o.label) : String(o))) : [];
      const optLabels = kind === 'choice' ? (f.options || enumOptions(spec)).map((o) => (typeof o === 'object' ? String(o.label ?? o.value) : String(o))) : [];
      if (init == null && kind === 'choice' && !f.optional) init = opts[0];
      values[col] = init ?? (kind === 'stepper' || kind === 'slider' ? (f.optional ? null : Number(f.min ?? 0)) : kind === 'number' || kind === 'duration' ? (f.optional || !legacy ? null : Number(f.min ?? 0)) : kind === 'toggle' ? false : '');
      const [label, unit] = splitUnit(f.label || c.label(col.replace(/_corrected$/, '')) || col);
      const unitEl = unit ? h('span', { class: 'gf-unit' }, unit) : null;
      const head = h('span', { class: 'main' }, h('span', { class: 'title' }, label));
      if (values[col] && typeof values[col] === 'object') {
        // 撮った絵など（文字にできない値）: 書き換えず、付いていることだけ見せる
        rows.append(h('div', { class: 'row gf-row' }, head, h('span', { class: 'gf-attached' }, icon('photo'), '撮った写真')));
      } else if (kind === 'stepper' || (kind === 'number' && legacy)) {
        const st = stepper({ value: Number(values[col]) || 0, min: f.min ?? 0, max: f.max ?? 999, step: f.step ?? 1, onChange: (v) => { values[col] = v; } });
        rows.append(h('div', { class: 'row' }, head, h('span', { class: 'value num gf-big' }, st.valueEl, unitEl), st));
      } else if (kind === 'number' || kind === 'duration') {
        const step = f.step ?? (/^real/.test(spec) ? 0.1 : 1);
        const input = h('input', { class: 'gf-num num', type: 'text', inputmode: step % 1 ? 'decimal' : 'numeric', value: values[col] ?? '', placeholder: f.optional ? '未入力' : '0', 'aria-label': label });
        input.addEventListener('input', () => { const t = input.value.replace(/[０-９．]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/[^0-9.\-]/g, ''); values[col] = t === '' ? null : Number(t); });
        rows.append(h('label', { class: 'row gf-row' }, head, input, unitEl || (kind === 'duration' ? h('span', { class: 'gf-unit' }, '分') : null)));
      } else if (kind === 'slider') {
        const lo = f.min ?? 0, hi = f.max ?? 10;
        const out = h('span', { class: 'value num' }, String(values[col] ?? lo));
        const sl = slider({ value: Number(values[col] ?? lo), min: lo, max: hi, label, onChange: (v) => { const s = f.step ?? 1; const r = Math.round(v / s) * s; values[col] = Number(r.toFixed(3)); out.textContent = String(values[col]); } });
        rows.append(h('div', { class: 'row gf-col' }, h('div', { class: 'gf-line' }, head, out, unitEl), sl));
      } else if (kind === 'toggle') {
        rows.append(h('div', { class: 'row' }, head, toggle({ checked: !!values[col], label, onChange: (v) => { values[col] = v; } })));
      } else if (kind === 'choice') {
        const idx = Math.max(0, opts.indexOf(String(values[col])));
        const ctl = opts.length <= 4 && optLabels.every((o) => o.length <= 6)
          ? segment(optLabels, { value: optLabels[idx], onChange: (_, i) => { values[col] = opts[i]; } })
          : chips(optLabels, { selected: values[col] != null ? [optLabels[idx]] : [], onChange: (v) => { const i = optLabels.indexOf(v[0]); values[col] = i >= 0 ? opts[i] : null; } });
        rows.append(h('div', { class: 'row gf-col' }, head, ctl));
      } else if (kind === 'date' || kind === 'time' || kind === 'datetime') {
        const v0 = values[col];
        const asMs = typeof v0 === 'number' ? v0 : null;
        const type = kind === 'datetime' ? 'datetime-local' : kind;
        const str = kind === 'time' ? (typeof v0 === 'string' ? v0 : asMs != null ? hmS(asMs) : '') : kind === 'date' ? (typeof v0 === 'string' ? v0.slice(0, 10) : asMs != null ? ymd(asMs) : '') : (asMs != null ? `${ymd(asMs)}T${hmS(asMs)}` : '');
        const input = h('input', { class: 'gf-date num', type, value: str, 'aria-label': label });
        input.addEventListener('change', () => {
          const t = input.value;
          if (!t) { values[col] = null; return; }
          // 列が日付・時刻の文字なら文字のまま、ts なら ms
          if (/^ts/.test(spec)) values[col] = new Date(kind === 'date' ? `${t}T00:00` : t).getTime();
          else values[col] = t;
        });
        rows.append(h('label', { class: 'row gf-row' }, head, input));
      } else {
        const multi = kind === 'multiline';
        const input = h(multi ? 'textarea' : 'input', { class: `gf-text ${multi ? 'multi' : ''}`, placeholder: label, 'aria-label': label, rows: multi ? 3 : null });
        input.value = values[col] ?? '';
        input.addEventListener('input', () => { values[col] = input.value; });
        rows.append(h('div', { class: 'row gf-col' }, multi ? head : null, input));
      }
    }
    // 文字の欄が空なら保存しない（最初の必須の文字の欄）
    const need = fields.find((f) => !f.optional && fieldKind(f, String(cols[f.bind] || '')) === 'text');
    // 数の欄は空で始まる（0 を入れさせない）。必須の数の欄が空なら保存しない
    const needNums = legacy ? [] : fields.filter((f) => !f.optional && ['number', 'duration'].includes(fieldKind(f, String(cols[f.bind] || ''))) && !/\?$/.test(String(cols[f.bind] || '')));
    const doSave = () => {
      if (need && !String(values[need.bind] ?? '').trim()) { rt.effect({ type: 'toast', text: `${splitUnit(need.label || c.label(need.bind))[0]}を入れてください` }); return; }
      const nn = needNums.find((f) => values[f.bind] == null || Number.isNaN(values[f.bind]));
      if (nn) { rt.effect({ type: 'toast', text: `${splitUnit(nn.label || c.label(nn.bind))[0]}を入れてください` }); return; }
      const out = { ...values };
      c.exec(item.submit || `write:${table}`, { values: out });
      if (c.footer || c.rt.nav.sheet) c.exec('close');
      rt.effect({ type: 'toast', text: '保存しました' });
      if (!c.footer && !c.rt.nav.sheet && !cur) c.view?.rerender?.();
    };
    const save = button({ label: '保存', variant: 'primary', block: true, onTap: doSave });
    // シートの中なら保存のボタンは下端に固定（中身だけスクロールする）。シートの外では中身の末尾に
    if (c.footer) c.footer.push(save); else save.classList.add('big');
    const note = legacy ? h('p', { class: 'section-f' }, '直した回数は記録に残り、次からの数え方の見直しに使います。') : null;
    return h('div', {}, section(rows, { header: item.title ? String(c.val(item.title)) : null }), note, c.footer ? null : h('div', { style: { padding: 'var(--space-6) var(--gutter) 0' } }, save));
  },
});
