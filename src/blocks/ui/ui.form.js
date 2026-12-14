// 画面部品: 入力欄の束（§4.8・T07）。bind の表に 1 行を書く（submit: write:表 で保存）。
// 欄の種類（form_field.kind。無ければ列の型から決める）:
//   number（数字の鍵盤の欄。step が小数なら小数）・stepper（増減ボタン）・slider・toggle・text・multiline・
//   choice（options か列の enum。5 個までは segment、それ以上はチップ）・date・time・datetime・duration（分）
//   computed（読むだけ。default の式が同じフォームの他の欄を指していれば自動でこれ。他の欄が変わるたびに計算し直す）
// 日付・時刻は iOS の「コンパクトの日付」の形（右に淡い地の「12月13日（日）」「18:40」。押すと下に暦・時刻の輪が開く）。
// 文字の欄も左に欄名を出す（入れた後も何の欄か分かる）。例文は placeholder があればそれ、無ければ出さない。
// 書き込む行: 画面が行（scope.row）を持てばその行を直す。欄が「_corrected」（直した値）なら表の今の行を直す（04）。
//   それ以外は新しい行を足す（記録を足すフォーム）。default は新しい行の初めの値（式も可。例 "${today}"）。
// label は「身長（cm）」のように書くと、（）の中が単位として値の横にも出る（土台の labelOf も同じ読み方）。
import { registerBlock } from '../../core/registry.js';
import { h, icon } from '../../ui/dom.js';
import { section, stepper, toggle, button, textField, segment, chips, slider } from '../../ui/kit.js';
import { tableCols } from './_shared.js';
import { splitUnit } from '../../app/context.js';
import { referencedRoots } from '../../core/expr.js';
import { pressable } from '../../ui/dom.js';
import { imageUrl } from '../../core/image.js';
import { openPhotoPicker } from '../../ui/photo-picker.js';

const DAY = 86400000;
export function fieldKind(f, spec) {
  if (f.kind === 'photo' || (!f.kind && /^file/.test(spec))) return 'photo';
  if (f.kind) return f.kind === 'tags' || f.kind === 'location' || f.kind === 'date_range' ? 'text' : f.kind;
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
    const binds = new Set(fields.map((f) => f.bind));
    // default の式が他の欄（素の名前か ui.form.<欄>）を指していれば計算の欄
    const isComputed = (f) => {
      if (f.kind === 'computed') return true;
      if (typeof f.default !== 'string' || !f.default.includes('${')) return false;
      const src = f.default.replace(/^\$\{|\}$/g, '');
      if (/\bui\.form\./.test(src)) return true;
      return referencedRoots(src).some((r) => r !== f.bind && binds.has(r));
    };
    const recompute = [];
    const changed = () => { for (const fn of recompute) fn(); };
    const scopeOf = () => ({ ...values, ui: { ...(rt.ui || {}), form: values } });
    for (const f of fields) {
      const col = f.bind;
      const spec = String(cols[col] || '');
      const kind = fieldKind(f, spec);
      let init = cur?.[col];
      if (init == null && /_corrected$/.test(col)) init = cur?.[col.replace(/_corrected$/, '')];
      const comp = isComputed(f);
      if (init == null && f.default !== undefined && !comp) init = c.val(f.default);
      if (init == null && (kind === 'date' || kind === 'datetime')) init = /^date/.test(spec) ? ymd(now) : now;
      // options は並びか、式（"${settings.members}" の「あなた・Aさん・Bさん」の文字、または並び）
      const optSrc = typeof f.options === 'string' ? (() => { const v = c.val(f.options); return Array.isArray(v) ? v : String(v ?? '').split(/[、,・\n]+/).map((x) => x.trim()).filter(Boolean); })() : f.options;
      const opts = kind === 'choice' ? (optSrc || enumOptions(spec)).map((o) => (typeof o === 'object' ? String(o.value ?? o.label) : String(o))) : [];
      const optLabels = kind === 'choice' ? (optSrc || enumOptions(spec)).map((o) => (typeof o === 'object' ? String(o.label ?? o.value) : String(o))) : [];
      if (init == null && kind === 'choice' && !f.optional) init = opts[0];
      values[col] = init ?? (kind === 'stepper' || kind === 'slider' ? (f.optional ? null : Number(f.min ?? 0)) : kind === 'number' || kind === 'duration' ? (f.optional || !legacy ? null : Number(f.min ?? 0)) : kind === 'toggle' ? false : '');
      const [label, unit] = splitUnit(f.label || c.label(col.replace(/_corrected$/, '')) || col);
      const unitEl = unit ? h('span', { class: 'gf-unit' }, unit) : null;
      const head = h('span', { class: 'main' }, h('span', { class: 'title' }, label));
      if (comp) {
        // 計算の欄: 値は他の欄から出す。読むだけ（淡い文字ではなく本文の色。iOS のヘルスケアの「計算済み」の行と同じ）
        const out = h('span', { class: 'value num gf-computed' }, '—');
        const fmt = (v) => (v == null || Number.isNaN(v) || !Number.isFinite(Number(v)) ? '—' : typeof v === 'number' ? String(Math.round(v * 10) / 10) : String(v));
        const calc = () => {
          let v = null;
          try { v = rt.resolve(f.default, scopeOf()); } catch { v = null; }
          if (typeof v === 'number' && !Number.isFinite(v)) v = null;
          values[col] = v;
          out.textContent = fmt(v);
        };
        recompute.push(calc);
        rows.append(h('div', { class: 'row gf-row gf-ro', 'aria-label': `${label}（自動で計算）` }, head, h('span', { class: 'gf-val' }, out, unitEl), h('span', { class: 'gf-auto' }, '自動')));
        continue;
      }
      if (kind === 'photo') {
        // 写真の欄: 付いている写真を小さく見せ、「選ぶ／変える」で写真を選ぶシート（撮った絵・作った絵もそのまま入る）
        const thumb = h('span', { class: 'gf-photo' });
        const drawPhoto = () => {
          const url = imageUrl(values[col], rt);
          thumb.replaceChildren(url ? h('img', { src: url, alt: '' }) : h('span', { class: 'gf-unit' }, f.optional ? '任意' : 'なし'),
            button({ label: url ? '変える' : '選ぶ', variant: 'tertiary', onTap: () => openPhotoPicker(c.view.overlay, { now: rt.now(), onPick: ([p]) => { values[col] = p; drawPhoto(); changed(); } }) }));
        };
        drawPhoto();
        rows.append(h('div', { class: 'row gf-row' }, head, thumb));
      } else if (values[col] && typeof values[col] === 'object') {
        // 撮った絵など（文字にできない値）: 書き換えず、付いていることだけ見せる
        rows.append(h('div', { class: 'row gf-row' }, head, h('span', { class: 'gf-attached' }, icon('photo'), '撮った写真')));
      } else if (kind === 'stepper' || (kind === 'number' && legacy)) {
        const st = stepper({ value: Number(values[col]) || 0, min: f.min ?? 0, max: f.max ?? 999, step: f.step ?? 1, onChange: (v) => { values[col] = v; changed(); } });
        rows.append(h('div', { class: 'row' }, head, h('span', { class: 'value num gf-big' }, st.valueEl, unitEl), st));
      } else if (kind === 'number' || kind === 'duration') {
        const step = f.step ?? (/^real/.test(spec) ? 0.1 : 1);
        const input = h('input', { class: 'gf-num num', type: 'text', inputmode: step % 1 ? 'decimal' : 'numeric', value: values[col] ?? '', placeholder: f.optional ? '任意' : '未入力', 'aria-label': label });
        input.addEventListener('input', () => { const t = input.value.replace(/[０-９．]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/[^0-9.\-]/g, ''); values[col] = t === '' ? null : Number(t); changed(); });
        rows.append(h('label', { class: 'row gf-row' }, head, input, unitEl || (kind === 'duration' ? h('span', { class: 'gf-unit' }, '分') : null)));
      } else if (kind === 'slider') {
        const lo = f.min ?? 0, hi = f.max ?? 10;
        const out = h('span', { class: 'value num' }, String(values[col] ?? lo));
        const sl = slider({ value: Number(values[col] ?? lo), min: lo, max: hi, label, onChange: (v) => { const s = f.step ?? 1; const r = Math.round(v / s) * s; values[col] = Number(r.toFixed(3)); out.textContent = String(values[col]); changed(); } });
        rows.append(h('div', { class: 'row gf-col' }, h('div', { class: 'gf-line' }, head, out, unitEl), sl));
      } else if (kind === 'toggle') {
        rows.append(h('div', { class: 'row' }, head, toggle({ checked: !!values[col], label, onChange: (v) => { values[col] = v; changed(); } })));
      } else if (kind === 'choice') {
        const idx = Math.max(0, opts.indexOf(String(values[col])));
        const ctl = opts.length <= 4 && optLabels.every((o) => o.length <= 6)
          ? segment(optLabels, { value: optLabels[idx], onChange: (_, i) => { values[col] = opts[i]; changed(); } })
          : chips(optLabels, { selected: values[col] != null ? [optLabels[idx]] : [], onChange: (v) => { const i = optLabels.indexOf(v[0]); values[col] = i >= 0 ? opts[i] : null; changed(); } });
        rows.append(h('div', { class: 'row gf-col' }, head, ctl));
      } else if (kind === 'date' || kind === 'time' || kind === 'datetime') {
        // 値の持ち方: 列が ts なら ms、日付の列なら 'YYYY-MM-DD'、時刻なら 'HH:MM'
        const isTs = /^ts/.test(spec);
        const toMs = (v) => (typeof v === 'number' ? v : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(v.length <= 10 ? `${v}T00:00` : v).getTime() : typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v) ? (() => { const d = new Date(now); const [hh, mm] = v.split(':').map(Number); d.setHours(hh, mm, 0, 0); return d.getTime(); })() : now);
        let ms = values[col] == null || values[col] === '' ? (f.optional ? null : now) : toMs(values[col]);
        const store = () => {
          if (ms == null) { values[col] = null; return; }
          values[col] = isTs ? ms : kind === 'time' ? hmS(ms) : kind === 'datetime' ? `${ymd(ms)}T${hmS(ms)}` : ymd(ms);
        };
        store();
        const pills = h('span', { class: 'gf-pills' });
        const row = h('div', { class: 'row gf-row gf-dt' }, head, pills);
        const panel = h('div', { class: 'gf-picker', hidden: true });
        let open = null;
        const draw = () => {
          pills.replaceChildren();
          if (kind !== 'time') pills.append(pill('date', ms == null ? '未設定' : jpDate(ms)));
          if (kind !== 'date') pills.append(pill('time', ms == null ? '--:--' : hmS(ms)));
        };
        const pill = (which, text) => {
          const b = h('button', { class: `gf-pill num ${open === which ? 'on' : ''}`, type: 'button', 'aria-label': `${label}、${text}`, 'aria-expanded': String(open === which) }, text);
          pressable(b, () => toggle(which));
          return b;
        };
        const toggle = (which) => {
          // 開いている別の欄の暦・輪は閉じる（同時に 1 つ）
          rows.querySelectorAll('.gf-picker:not([hidden])').forEach((p) => { if (p !== panel) p._close?.(); });
          open = open === which ? null : which;
          panel.hidden = !open;
          if (open === 'date') panel.replaceChildren(calendar(ms ?? now, now, (d) => { const x = new Date(ms ?? now); const y = new Date(d); x.setFullYear(y.getFullYear(), y.getMonth(), y.getDate()); ms = x.getTime(); store(); changed(); draw(); }));
          if (open === 'time') panel.replaceChildren(timeWheel(ms ?? now, (hh, mm) => { const x = new Date(ms ?? now); x.setHours(hh, mm, 0, 0); ms = x.getTime(); store(); changed(); draw(); }));
          draw();
        };
        panel._close = () => { open = null; panel.hidden = true; draw(); };
        draw();
        rows.append(row, panel);
      } else {
        const multi = kind === 'multiline';
        // 例文: 定義の placeholder（欄名と同じ語なら出さない）。無ければ、任意の欄だけ「任意」
        const ph0 = f.placeholder ? String(c.val(f.placeholder)) : '';
        const ph = ph0 && ph0 !== label ? ph0 : f.optional && !multi ? '任意' : '';
        const input = h(multi ? 'textarea' : 'input', { class: `gf-text ${multi ? 'multi' : ''}`, placeholder: ph, 'aria-label': label, rows: multi ? 3 : null });
        input.value = values[col] ?? '';
        input.addEventListener('input', () => { values[col] = input.value; changed(); });
        // 1 行の文字は左に欄名・右に値（連絡先の編集と同じ）。長い文は上に小さな欄名・下に本文
        rows.append(multi ? h('label', { class: 'row gf-col gf-multi' }, h('span', { class: 'gf-cap' }, label), input) : h('label', { class: 'row gf-row gf-textrow' }, head, input));
      }
    }
    changed();
    // 文字の欄が空なら保存しない（最初の必須の文字の欄）
    const need = fields.find((f) => !f.optional && fieldKind(f, String(cols[f.bind] || '')) === 'text');
    // 数の欄は空で始まる（0 を入れさせない）。必須の数の欄が空なら保存しない
    const needNums = legacy ? [] : fields.filter((f) => !f.optional && !isComputed(f) && ['number', 'duration'].includes(fieldKind(f, String(cols[f.bind] || ''))) && !/\?$/.test(String(cols[f.bind] || '')));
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

/** 12月13日（日）。今年でなければ年も */
const WD = ['日', '月', '火', '水', '木', '金', '土'];
function jpDate(ms) { const d = new Date(ms); return `${d.getFullYear() !== 2026 ? `${d.getFullYear()}年` : ''}${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`; }

/** その場に開く暦（iOS のグラフィカルの日付）。月の見出し＋前後の月・曜日・日の格子。選んだ日はアクセントの丸 */
function calendar(selMs, todayMs, onPick) {
  let view = new Date(selMs); view.setDate(1);
  const box = h('div', { class: 'gf-cal' });
  const draw = () => {
    const y = view.getFullYear(), m = view.getMonth();
    const sel = new Date(selMs), today = new Date(todayMs);
    const head = h('div', { class: 'gf-cal-head' }, h('span', { class: 'gf-cal-title' }, `${y}年${m + 1}月`),
      nav('chevron.left', '前の月', () => { view = new Date(y, m - 1, 1); draw(); }), nav('chevron.right', '次の月', () => { view = new Date(y, m + 1, 1); draw(); }));
    const grid = h('div', { class: 'gf-cal-grid', role: 'grid' }, ...WD.map((w) => h('span', { class: 'gf-cal-wd' }, w)));
    const first = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate();
    for (let i = 0; i < first; i++) grid.append(h('span'));
    for (let d = 1; d <= n; d++) {
      const isSel = sel.getFullYear() === y && sel.getMonth() === m && sel.getDate() === d;
      const isToday = today.getFullYear() === y && today.getMonth() === m && today.getDate() === d;
      const b = h('button', { class: `gf-day num ${isSel ? 'sel' : ''} ${isToday ? 'today' : ''}`, type: 'button', 'aria-label': `${m + 1}月${d}日`, 'aria-selected': String(isSel) }, String(d));
      pressable(b, () => { selMs = new Date(y, m, d).getTime(); onPick(selMs); draw(); });
      grid.append(b);
    }
    box.replaceChildren(head, grid);
  };
  const nav = (ic, a11y, fn) => { const b = h('button', { class: 'gf-cal-nav', type: 'button', 'aria-label': a11y }, icon(ic)); pressable(b, fn); return b; };
  draw();
  return box;
}

/** 時刻の輪（時・分の 2 列。中央の帯に止まった値を選ぶ）。分は 1 分きざみ */
function timeWheel(ms, onPick) {
  const d = new Date(ms);
  let hh = d.getHours(), mm = d.getMinutes();
  const ROW = 34;
  const col = (n, cur, a11y, set) => {
    const list = h('div', { class: 'gf-wheel-col', role: 'listbox', 'aria-label': a11y, tabindex: '0' });
    for (let i = 0; i < n; i++) list.append(h('div', { class: `gf-wheel-item num ${i === cur ? 'on' : ''}`, role: 'option' }, String(i).padStart(2, '0')));
    let t = null;
    list.addEventListener('scroll', () => {
      clearTimeout(t);
      t = setTimeout(() => { const i = Math.max(0, Math.min(n - 1, Math.round(list.scrollTop / ROW))); [...list.children].forEach((e, k) => e.classList.toggle('on', k === i)); set(i); }, 120);
    }, { passive: true });
    requestAnimationFrame(() => { list.scrollTop = cur * ROW; });
    return list;
  };
  return h('div', { class: 'gf-wheel' }, h('div', { class: 'gf-wheel-band' }),
    col(24, hh, '時', (i) => { hh = i; onPick(hh, mm); }), h('span', { class: 'gf-wheel-sep' }, ':'), col(60, mm, '分', (i) => { mm = i; onPick(hh, mm); }));
}
