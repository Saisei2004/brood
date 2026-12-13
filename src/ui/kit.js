// 部品ライブラリ（§4 のカタログ）。どの部品も見た目はトークンだけで決まり、
// §4.0 の状態（通常・押下・無効・読み込み中・空・エラー・オフライン）を持つ。
import { h, icon, pressable, svg, fmtNumber } from './dom.js';

// ---------- ボタン（§4.9）----------
/** variant: primary|secondary|tertiary|destructive|big|glass。state: normal|disabled|loading */
export function button({ label, iconName, variant = 'secondary', size, onTap, state = 'normal', disabledReason, block = false, a11y, glass = false } = {}) {
  const cls = ['btn', variant === 'big' ? 'primary big' : variant, size === 'big' ? 'big' : '', size === 'half' ? 'half' : '', block ? 'block' : '', glass ? 'glass glass-btn' : ''].join(' ');
  const el = h('button', { class: cls, 'aria-label': a11y || null });
  if (iconName) el.append(icon(iconName));
  if (label) el.append(h('span', { class: 'label' }, label));
  if (state === 'loading') { el.append(spinner()); el.setAttribute('aria-busy', 'true'); }
  if (state === 'disabled') {
    el.setAttribute('aria-disabled', 'true');
    pressable(el, () => toastReason(el, disabledReason));
  } else pressable(el, (e) => { if (state !== 'loading') onTap?.(e); });
  return el;
}
function toastReason(el, reason) { if (reason) el.dispatchEvent(new CustomEvent('disabled-reason', { bubbles: true, detail: reason })); }

export function iconButton(name, { a11y, onTap, glass = true, cls = '' } = {}) {
  const el = h('button', { class: `icon-btn ${glass ? 'glass' : ''} ${cls}`, 'aria-label': a11y || name }, icon(name));
  pressable(el, onTap);
  return el;
}

export function spinner(size = 18) {
  const s = svg('svg', { viewBox: '0 0 24 24', class: 'spinner', width: size, height: size, 'aria-hidden': 'true' });
  for (let i = 0; i < 8; i++) {
    s.append(svg('line', { x1: 12, y1: 3, x2: 12, y2: 7, stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round', opacity: (0.25 + i * 0.1).toFixed(2), transform: `rotate(${i * 45} 12 12)` }));
  }
  return s;
}

/** 長押しで確定（1 秒で満ちる）。VoiceOver 時は確認に置き換えてよい（§4.9） */
export function holdToConfirm({ label = '長押しで終了', iconName = 'square', onConfirm, ms = 1000 } = {}) {
  const el = h('button', { class: 'hold', 'aria-label': `${label}。長押しで実行` }, h('i', { class: 'fill' }), icon(iconName), h('span', { class: 'label' }, label));
  let timer = null;
  const down = (e) => { e.preventDefault(); el.classList.add('holding'); timer = setTimeout(() => { el.classList.remove('holding'); onConfirm?.(); }, ms); };
  const up = () => { clearTimeout(timer); el.classList.remove('holding'); };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointerleave', up);
  el.addEventListener('pointercancel', up);
  return el;
}

export function recordButton({ on = false, onTap, a11y = '記録' } = {}) {
  const el = h('button', { class: `record-btn ${on ? 'on' : ''}`, 'aria-label': a11y }, h('i'));
  pressable(el, onTap); return el;
}
export function shutterButton({ onTap } = {}) { const el = h('button', { class: 'shutter', 'aria-label': '撮る' }, h('i')); pressable(el, onTap); return el; }

// ---------- 一覧（§4.1）----------
/** rows: [{title, subtitle, value, lead:{icon}|{thumb:el}, chevron, onTap, action, destructive}] */
export function list(rows, { variant = 'inset', header, footer, media = false } = {}) {
  const box = h('div', { class: variant === 'plain' ? 'plain-list' : 'inset', role: 'list' });
  for (const r of rows) box.append(listRow(r, { media }));
  return section(box, { header, footer });
}
/** 文の中の機械の日付（2026-12-13・2026-12-13T07:40）を画面の書き方（12月13日（日）・12月13日 7:40）に直す（§13.4）。
 *  AI が作る定義は「次回: ${next_date}」のように列をそのまま入れるので、表示の所で直す（式や問い合わせの値は変えない） */
const WD = ['日', '月', '火', '水', '木', '金', '土'];
export function humanDates(v) {
  if (typeof v !== 'string' || !/\d{4}-\d{2}-\d{2}/.test(v)) return v;
  return v.replace(/\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g, (m, y, mo, d, hh, mm) => {
    const dt = new Date(Number(y), Number(mo) - 1, Number(d));
    if (Number.isNaN(dt.getTime())) return m;
    const yr = Number(y) !== 2026 && Number(y) !== new Date().getFullYear() ? `${y}年` : '';
    const day = `${yr}${Number(mo)}月${Number(d)}日`;
    return hh != null ? `${day} ${Number(hh)}:${mm}` : `${day}（${WD[dt.getDay()]}）`;
  });
}
export function listRow(r, { media = false } = {}) {
  if (typeof r.title === 'string') r = { ...r, title: humanDates(r.title) };
  if (typeof r.subtitle === 'string') r = { ...r, subtitle: humanDates(r.subtitle) };
  if (typeof r.value === 'string') r = { ...r, value: humanDates(r.value) };
  const el = h(r.onTap ? 'button' : 'div', { class: `row ${media || r.media ? 'media' : ''} ${r.action ? 'action' : ''} ${r.destructive ? 'destructive' : ''}`, role: 'listitem', 'aria-label': r.a11y || [r.title, r.subtitle, r.value].filter(Boolean).join('、') });
  if (r.lead?.icon) el.append(h('span', { class: `lead ${r.lead.big ? 'big' : 'sym'}` }, icon(r.lead.icon)));
  else if (r.lead?.thumb) el.append(h('span', { class: 'lead thumb' }, r.lead.thumb));
  if (r.lead?.icon || r.lead?.thumb) el.style.setProperty('--sep-left', r.lead?.big ? '72px' : r.lead?.thumb ? '88px' : '58px');
  const main = h('span', { class: 'main' }, h('span', { class: `title ${r.strong ? 'strong' : ''}` }, r.title ?? ''));
  if (r.subtitle) main.append(h('span', { class: 'subtitle' }, r.subtitle));
  el.append(main);
  if (r.value != null && r.value !== '') el.append(h('span', { class: 'value' }, r.value));
  if (r.trailing) el.append(r.trailing);
  if (r.chevron ?? !!r.onTap) if (!r.action) el.append(h('span', { class: 'chev' }, icon('chevron.right')));
  if (r.onTap) pressable(el, r.onTap, { longPress: r.onLongPress });
  if (r.dataset) Object.assign(el.dataset, r.dataset);
  return el;
}
export function section(content, { header, footer, cls = '' } = {}) {
  return h('section', { class: `section ${cls}` }, header ? h('h2', { class: 'section-h' }, header) : null, content, footer ? h('p', { class: 'section-f' }, footer) : null);
}
export function listSkeleton(n = 6) {
  const box = h('div', { class: 'inset', 'aria-label': '読み込み中' });
  for (let i = 0; i < n; i++) box.append(h('div', { class: 'row' }, h('span', { class: 'main' }, h('span', { class: 'skeleton', style: { display: 'block', height: '14px', width: `${50 + ((i * 37) % 40)}%` } }), h('span', { class: 'skeleton', style: { display: 'block', height: '11px', width: '34%', marginTop: '8px' } }))));
  return section(box);
}

// ---------- 空・エラー・オフライン（§5.3・§5.5・§5.13）----------
export function emptyState({ iconName = 'tray', title, body, action } = {}) {
  return h('div', { class: 'empty', role: 'status' }, icon(iconName), h('div', { class: 'e-title' }, title), body ? h('div', { class: 'e-body' }, body) : null,
    action ? button({ label: action.label, variant: 'secondary', onTap: action.onTap }) : null);
}
export function errorState({ title = '読み込めませんでした', body = '電波の良い所でもう一度お試しください', onRetry } = {}) {
  return emptyState({ iconName: 'exclamationmark.triangle', title, body, action: onRetry ? { label: '再試行', onTap: onRetry } : null });
}
export function offlineStrip(time) { return statusPill({ kind: 'offline', text: `オフライン・${time}時点の内容です` }); }

// ---------- 状態の帯・バナー・トースト ----------
export function statusPill({ kind = 'recording', text, glass = true, onMedia = false } = {}) {
  const el = h('div', { class: `pill ${kind} ${glass ? (onMedia ? 'glass clear' : 'glass') : ''}`, role: 'status' });
  if (kind === 'offline') el.append(icon('wifi-off')); else if (kind === 'demo') el.append(icon('video')); else el.append(h('span', { class: 'dot', 'aria-hidden': 'true' }));
  el.append(h('span', { class: 'txt' }, text));
  return el;
}
export function banner({ text, tone = 'info', action, onMedia = false } = {}) {
  const ic = { info: 'info.circle', warning: 'exclamationmark.triangle', critical: 'exclamationmark', positive: 'checkmark.circle' }[tone] || 'info.circle';
  return h('div', { class: `banner ${tone} ${onMedia ? 'on-media' : ''}`, role: 'status' }, icon(ic), h('div', { class: 'b-text' }, text),
    action ? pressable(h('button', { class: 'b-act' }, action.label), action.onTap) : null);
}

// ---------- 大きな数字（§4.14.1）・回数（§4.14.13）----------
export function metric({ label, value, unit, size = 'm', format = 'int', delta, goal, roll = false } = {}) {
  const v = typeof value === 'number' ? fmtNumber(value, format) : value ?? '—';
  const el = h('div', { class: `metric ${size}`, role: 'group', 'aria-label': `${label ?? ''}、${v}${unit ? ' ' + unitName(unit) : ''}` });
  if (label) el.append(h('div', { class: 'm-label' }, label));
  el.append(h('div', { class: 'm-value' }, h('span', { class: roll ? 'count-roll' : '' }, v), unit ? h('span', { class: 'm-unit' }, unit) : null));
  if (delta != null) el.append(h('div', { class: 'm-delta' }, delta));
  if (goal) { const p = Math.max(0, Math.min(1, Number(goal.value) / Number(goal.of))); el.append(h('div', { class: 'm-goal' }, h('i', { style: { width: `${p * 100}%` } }))); }
  return el;
}
const UNIT_READ = { km: 'キロメートル', kcal: 'キロカロリー', '°': '度', ms: 'ミリ秒', '%': 'パーセント' };
function unitName(u) { return UNIT_READ[u] || u; }

// ---------- 選択（segment・chip・toggle・slider）----------
export function segment(items, { value, onChange, a11y } = {}) {
  const el = h('div', { class: 'segment', role: 'tablist', 'aria-label': a11y || null });
  const thumb = h('i', { class: 'thumb', 'aria-hidden': 'true' });
  el.append(thumb);
  const btns = items.map((it, i) => {
    const b = h('button', { class: 'seg', role: 'tab', 'aria-selected': String(it === value || i === value) }, it);
    pressable(b, () => { set(i); onChange?.(it, i); });
    return b;
  });
  el.append(...btns);
  let cur = Math.max(0, items.indexOf(value));
  function set(i) { cur = i; btns.forEach((b, j) => b.setAttribute('aria-selected', String(j === i))); place(); }
  function place() { const w = 100 / items.length; thumb.style.left = `calc(${w * cur}% + 2px)`; thumb.style.width = `calc(${w}% - 4px)`; }
  place();
  el.select = set;
  return el;
}
export function chips(items, { selected = [], multi = false, onChange, kind = 'filter' } = {}) {
  const sel = new Set(selected);
  const el = h('div', { class: 'chips', role: 'group' });
  for (const it of items) {
    const c = h('button', { class: `chip ${kind === 'suggestion' ? 'suggestion' : ''} ${sel.has(it) ? 'on' : ''}`, 'aria-pressed': String(sel.has(it)) }, it);
    pressable(c, () => {
      if (multi) { sel.has(it) ? sel.delete(it) : sel.add(it); } else { sel.clear(); sel.add(it); }
      [...el.children].forEach((x) => { const on = sel.has(x.textContent); x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
      onChange?.([...sel]);
    });
    el.append(c);
  }
  return el;
}
export function toggle({ checked = false, onChange, label } = {}) {
  const el = h('button', { class: 'toggle', role: 'switch', 'aria-checked': String(checked), 'aria-label': label || null }, h('i'));
  pressable(el, () => { checked = !checked; el.setAttribute('aria-checked', String(checked)); onChange?.(checked); });
  return el;
}
export function slider({ value = 0.5, min = 0, max = 1, onChange, label } = {}) {
  const el = h('div', { class: 'slider', role: 'slider', 'aria-label': label || null, 'aria-valuemin': min, 'aria-valuemax': max, tabindex: 0 });
  const fill = h('i', { class: 'fillbar' }), knob = h('i', { class: 'knob' });
  el.append(h('i', { class: 'track' }), fill, knob);
  const set = (v) => { value = Math.max(min, Math.min(max, v)); const p = (value - min) / (max - min); fill.style.width = `${p * 100}%`; knob.style.left = `${p * 100}%`; el.setAttribute('aria-valuenow', value); };
  set(value);
  let drag = false;
  const at = (e) => { const r = el.getBoundingClientRect(); return min + ((e.clientX - r.left) / r.width) * (max - min); };
  el.addEventListener('pointerdown', (e) => { drag = true; el.setPointerCapture(e.pointerId); set(at(e)); onChange?.(value); });
  el.addEventListener('pointermove', (e) => { if (drag) { set(at(e)); onChange?.(value); } });
  el.addEventListener('pointerup', () => { drag = false; });
  return el;
}
export function stepper({ value = 0, min = 0, max = 999, step = 1, onChange } = {}) {
  const out = h('span', { class: 'num' }, String(value));
  const mk = (ic, d, a) => { const b = h('button', { 'aria-label': a }, icon(ic)); pressable(b, () => { value = Math.max(min, Math.min(max, value + d)); out.textContent = String(value); onChange?.(value); }); return b; };
  const el = h('span', { class: 'stepper' }, mk('minus', -step, '減らす'), mk('plus', step, '増やす'));
  el.valueEl = out;
  return el;
}
export function textField({ label, value = '', placeholder = '', type = 'text', onChange, error } = {}) {
  const input = h('input', { class: 'input', value, placeholder, type, 'aria-label': label });
  input.addEventListener('change', () => onChange?.(input.value));
  return h('div', { class: 'field' }, label ? h('label', {}, label) : null, input, error ? h('div', { class: 'field-error' }, icon('exclamationmark'), error) : null);
}
export function searchField({ placeholder = '検索', value = '', onInput, voice = false } = {}) {
  const input = h('input', { type: 'search', placeholder, value, 'aria-label': placeholder });
  let t = null;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => onInput?.(input.value), 300); });
  return h('div', { class: 'search', role: 'search' }, icon('magnifyingglass'), input, voice ? icon('mic') : null);
}

// ---------- 進み具合（§4.14.9）----------
export function progressRing({ value = 0, size = 64, stroke = 8, rings = null, label } = {}) {
  const list = rings || [{ value }];
  const s = svg('svg', { class: 'ring', width: size, height: size, viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': label || `${Math.round(list[0].value * 100)}%` });
  list.forEach((rg, i) => {
    const r = size / 2 - stroke / 2 - i * (stroke + 3);
    const c = 2 * Math.PI * r;
    s.append(svg('circle', { class: 'bg', cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': stroke }));
    const fg = svg('circle', { class: 'fg', cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': stroke, 'stroke-linecap': 'round', 'stroke-dasharray': c, 'stroke-dashoffset': c * (1 - Math.max(0, Math.min(1, rg.value))), transform: `rotate(-90 ${size / 2} ${size / 2})` });
    if (rg.color) fg.style.stroke = rg.color;
    s.append(fg);
  });
  s.setValue = (v) => { const fg = s.querySelector('.fg'); const r = Number(fg.getAttribute('r')); fg.setAttribute('stroke-dashoffset', 2 * Math.PI * r * (1 - Math.max(0, Math.min(1, v)))); };
  return s;
}
export function linearProgress(value = null) {
  return h('div', { class: `linear ${value == null ? 'indet' : ''}`, role: 'progressbar', 'aria-valuenow': value == null ? null : Math.round(value * 100) }, h('i', { style: value == null ? {} : { width: `${value * 100}%` } }));
}
/** 段階の表示。steps: [{label, icon}]、current: 今の段（0 始まり） */
export function stepsList(steps, current = 0) {
  return h('ol', { class: 'steps' }, steps.map((s, i) => h('li', { class: i < current ? 'done' : i === current ? 'now' : '' },
    h('span', { class: 'n' }, i < current ? icon('checkmark') : String(i + 1)), h('span', {}, s.label))));
}
/** AI 待ち（§5.4）。stages: ['写真を送信','料理を判定','栄養を計算'] */
export function aiWaiting({ text, stages = [], current = 0, eta, onCancel, onBackground } = {}) {
  const line = h('div', { class: 'steps-line' });
  stages.forEach((s, i) => { if (i) line.append(icon('chevron.right')); line.append(h('span', { class: `st ${i < current ? 'done' : i === current ? 'now' : ''}` }, i < current ? icon('checkmark') : i === current ? spinner(14) : null, s)); });
  return h('div', { class: 'ai-wait', role: 'status' }, h('div', { style: { fontSize: 'var(--type-headline)', fontWeight: 'var(--w-semibold)' } }, text), line, eta ? h('div', { class: 'eta' }, eta) : null,
    h('div', { class: 'btn-row', style: { marginTop: 'var(--space-5)' } }, button({ label: 'やめる', variant: 'secondary', onTap: onCancel }), onBackground ? button({ label: '待たずに戻る', variant: 'tertiary', onTap: onBackground }) : null));
}
export function permissionPrompt({ iconName = 'camera', title, body, note, onContinue, onLater } = {}) {
  return h('div', { class: 'perm' }, icon(iconName), h('div', { class: 'p-title' }, title), h('div', { class: 'p-body' }, body, note ? h('div', { style: { marginTop: 'var(--space-3)' } }, note) : null),
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', width: '100%', marginTop: 'var(--space-5)' } },
      button({ label: '続ける', variant: 'primary', block: true, onTap: onContinue }), button({ label: '今はしない', variant: 'tertiary', block: true, onTap: onLater })));
}

// ---------- 結果カード（§4.14.10・§5.14）----------
export function resultCard({ media, title, confidence = 1, text, source = 'device', candidates = [], actions = {}, onMedia = false } = {}) {
  const head = h('div', { class: 'r-title' }, title);
  if (confidence < 0.85 && confidence >= 0.6) head.append(h('span', { class: 'conf' }, icon('exclamationmark'), '確認してください'));
  const body = h('div', { class: 'r-body' }, head, text ? h('div', { class: 'r-text' }, text) : null,
    h('div', { class: 'btn-row' }, actions.save ? button({ label: '保存', variant: 'primary', onTap: actions.save }) : null, actions.fix ? button({ label: '直す', variant: 'secondary', onTap: actions.fix }) : null, actions.again ? button({ label: 'もう一度', variant: 'secondary', onTap: actions.again }) : null),
    h('div', { class: 'r-src' }, icon(source === 'cloud' ? 'cloud-upload' : 'smartphone'), source === 'cloud' ? 'クラウドで推定' : '端末内で推定'));
  const el = h('div', { class: `result ${onMedia ? 'on-media' : ''}` }, media ? h('div', { class: 'r-media' }, media) : null, body);
  if (candidates.length) {
    const d = h('details', {}, h('summary', {}, 'ほかの候補', icon('chevron.down')));
    d.append(list(candidates.slice(0, 3).map((c) => ({ title: c.title, value: c.value, onTap: c.onTap })), { variant: 'plain' }));
    el.append(d);
  }
  return el;
}

// ---------- タイル・機器（T06・§4.14.11）----------
export function deviceTile({ name, iconName, state = '', on = false, status = 'normal', onTap, onLongPress, wide = false } = {}) {
  const st = h('div', { class: 't-state' });
  if (status === 'sending') st.append(spinner(14), '送信中');
  else if (status === 'unreachable') st.append('応答なし');
  else st.append(state);
  const el = h('button', { class: `tile ${on ? 'on' : ''} ${status === 'unreachable' ? 'unreachable' : ''} ${wide ? 'wide' : ''}`, 'aria-pressed': String(on), 'aria-label': `${name}、${status === 'unreachable' ? '応答なし' : state}` },
    h('span', { class: 't-ico' }, icon(iconName)), h('span', {}, h('div', { class: 't-name' }, name), st));
  pressable(el, onTap, { longPress: onLongPress });
  return el;
}
export function timelineItem({ time, title, subtitle, onTap } = {}) {
  const el = h('div', { class: 'tl-item' }, h('div', { class: 'tl-time' }, time), h('div', { class: 'tl-line' }), h('div', { class: 'tl-body' }, h('div', { class: 'tl-title' }, title), subtitle ? h('div', { class: 'tl-sub' }, subtitle) : null));
  if (onTap) pressable(el, onTap);
  return el;
}

// ---------- 聴取ボタン（§4.14.14）----------
export function listenButton({ state = 'idle', level = 0, onTap } = {}) {
  const size = 160;
  const s = svg('svg', { width: size + 120, height: size + 120, viewBox: `0 0 ${size + 120} ${size + 120}`, 'aria-hidden': 'true', style: 'position:absolute;inset:-60px;pointer-events:none' });
  if (state === 'listening') for (let i = 0; i < 3; i++) s.append(svg('circle', { cx: (size + 120) / 2, cy: (size + 120) / 2, r: size / 2 + 10 + i * 14 + level * 10, fill: 'none', stroke: 'var(--accent)', 'stroke-opacity': 0.35 - i * 0.1, 'stroke-width': 2 + level * 3 }));
  const el = h('button', { class: 'listen', 'aria-label': state === 'listening' ? '聴いています。押して止める' : '押して聴く', style: { position: 'relative', width: `${size}px`, height: `${size}px`, borderRadius: '50%', background: 'var(--accent)', color: 'var(--on-accent)', display: 'grid', placeItems: 'center' } }, s, icon(state === 'searching' ? 'waveform' : 'mic', { cls: 'big' }));
  el.querySelector('.big').style.cssText = 'width:64px;height:64px';
  pressable(el, onTap);
  return el;
}

// ---------- カレンダー（§4.13）----------
export function calendar({ month = new Date(), today = Date.now(), marks = new Set(), selected = null, onPick } = {}) {
  const y = month.getFullYear(), m = month.getMonth();
  const first = new Date(y, m, 1), start = first.getDay(), days = new Date(y, m + 1, 0).getDate();
  const grid = h('div', { class: 'cal-grid', role: 'grid' }, ...'日月火水木金土'.split('').map((w) => h('div', { class: 'wd' }, w)));
  for (let i = 0; i < start; i++) grid.append(h('div', { class: 'd out' }));
  const td = new Date(today);
  for (let d = 1; d <= days; d++) {
    const key = `${y}-${m + 1}-${d}`;
    const isToday = td.getFullYear() === y && td.getMonth() === m && td.getDate() === d;
    const cell = h('button', { class: `d ${isToday ? 'today' : ''} ${marks.has(key) ? 'has' : ''} ${selected === key ? 'sel' : ''}`, 'aria-label': `${m + 1}月${d}日${marks.has(key) ? '、記録あり' : ''}` }, h('span', {}, String(d)));
    pressable(cell, () => onPick?.(key));
    grid.append(cell);
  }
  return h('div', { class: 'cal' }, h('div', { class: 'cal-head' }, h('div', { class: 'cal-month' }, `${y}年${m + 1}月`)), grid);
}

// ---------- 写真グリッド（§4.12）----------
export function photoGrid(items, { variant = 'compact', onTap } = {}) {
  return h('div', { class: `photo-grid ${variant === 'album' ? 'album' : ''}` }, items.map((it, i) => {
    const c = h('button', { class: 'ph', 'aria-label': it.label || `写真${i + 1}` }, it.el || null);
    pressable(c, () => onTap?.(it, i));
    return c;
  }));
}

// ---------- 地図のピン用の記号 ----------
export function pinGlyph(name) { const g = icon(name); g.style.cssText = 'width:16px;height:16px;color:#fff'; return g; }

// ---------- 確信度（§5.14-2）: 数字（%・0.90）で出さず 3 段階の言葉で ----------
/** 'high'（≥0.85・印なし）| 'mid'（0.6〜0.85・「確認してください」）| 'low'（<0.6・候補として選ばせる） */
export function confidenceLevel(p, { high = 0.85, mid = 0.6 } = {}) { const v = Number(p); return !(v >= mid) ? 'low' : v >= high ? 'high' : 'mid'; }
/** 利用者に見せる言葉。高は何も付けない（空文字） */
export function confidenceWord(p, o) { return { high: '', mid: '確認してください', low: '候補' }[confidenceLevel(p, o)]; }
/** 試験の結果を件数で言う（「32枚中30枚を当てました」）。率（81%）では出さない */
export function hitsText(hit, total, unit = '件') { return `${total}${unit}中${hit}${unit}を当てました`; }
