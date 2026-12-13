// p06 ひび帳の画面部品の共通の道具: 記号の追加・写真の小さな絵・記録の 1 行の情報・ロック・取り消しのトースト・シート。
import { h, icon, pressable } from '../../../../ui/dom.js';
import { ICONS } from '../../../../ui/icons-data.js';
import { button, spinner } from '../../../../ui/kit.js';
import { showToast, openSheet, openMenu } from '../../../../ui/overlays.js';
import { photoURL } from '../../../../render/ext/p06.js';
import { P06_ICONS } from './icons-data.js';
import { J, WEATHER, moodOf, attachmentsOf, firstPhoto, T, A } from '../../../ext/p06/journal.js';

for (const [k, v] of Object.entries(P06_ICONS)) if (!ICONS[k]) ICONS[k] = v;

export { h, icon, pressable };
export const accentIcon = (name) => { const e = icon(name); e.classList.add('p06-ic'); return e; };

/** 写真の小さな絵（img）。ratio は高さ/幅 */
export function photoImg(file, { size = 160, ratio = 1, alt = '写真', cls = '' } = {}) {
  return h('img', { class: `p06-img ${cls}`, src: photoURL(file, size, ratio), alt, draggable: 'false' });
}

/** 記録の「場所・天気・気分・声」の 1 行（記号＋短い文字）。見本の記録には「見本」と付ける */
export function metaLine(rt, e, { audio = true, sample = true, draft = true } = {}) {
  const parts = [];
  const add = (ic, text, cls = '') => parts.push(h('span', { class: `p06-meta-i ${cls}` }, ic ? icon(ic) : null, text));
  if (draft && e.status === 'draft') add(null, '書きかけ', 'draft');
  if (e.place?.name) add('mappin', e.place.name);
  if (e.weather?.c) add(WEATHER[e.weather.c]?.icon || 'cloud', `${e.weather.t}℃`);
  const m = moodOf(e.mood); if (m) add(m.icon, m.label);
  if (audio) { const a = attachmentsOf(rt, e.id, 'audio'); if (a.length) add('mic', fmtDur(a.reduce((s, x) => s + (x.duration_ms || 0), 0))); }
  if (e.starred) add('star', '', 'star');
  if (sample && e.sample) add(null, '見本', 'sample');
  return h('span', { class: 'p06-meta' }, parts);
}
export const fmtDur = (ms) => { const s = Math.round((ms || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export { firstPhoto, attachmentsOf };

/** 端末の座標（402×874）で長押しメニューを出す */
export function menuAt(c, ev, items) {
  const host = c.view.overlay, r = host.getBoundingClientRect(), k = r.width / 402 || 1;
  const x = ev?.clientX != null ? (ev.clientX - r.left) / k : 200, y = ev?.clientY != null ? (ev.clientY - r.top) / k : 400;
  return openMenu(host, { x, y, items, align: x > 220 ? 'right' : 'left' });
}
/** 削除（ゴミ箱へ）と取り消し（§5.6） */
export function deleteEntry(c, id, { after } = {}) {
  const rt = c.rt;
  rt.db.remove(T, id);
  after?.();
  showToast(c.view.overlay, { text: '削除しました', iconName: 'trash', action: { label: '取り消す', onTap: () => rt.db.update(T, id, { deleted_at: null }) } });
}
export function toggleStar(c, e) { c.rt.db.update(T, e.id, { starred: !e.starred }); }

/** 下シート（土台の部品）を出す。content は要素。返り値の close() で閉じる */
export function sheet(c, { title, content, detents = ['mid', 'high'], detent = 'mid' }) {
  return openSheet(c.view.overlay, { title, titleCenter: true, content, detents, detent });
}

/** 文字に強調の範囲を付ける（検索の抜粋）。marks は [[始め, 終わり)] の文字位置 */
export function marked(text, marks = []) {
  const chars = [...String(text || '')];
  const out = []; let i = 0;
  for (const [s, e] of marks) { if (s < i) continue; if (s > i) out.push(chars.slice(i, s).join('')); out.push(h('mark', {}, chars.slice(s, e).join(''))); i = e; }
  if (i < chars.length) out.push(chars.slice(i).join(''));
  return out;
}

/** 本文を段落に（「## 見出し」は小見出し、「- 」は箇条書き。それ以外は段落） */
export function renderBody(text) {
  const out = [];
  let list = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trimEnd();
    if (/^#{1,3}\s+/.test(line)) { list = null; out.push(h('h3', { class: 'p06-b-h' }, line.replace(/^#+\s+/, ''))); continue; }
    if (/^[-*]\s+/.test(line)) { if (!list) { list = h('ul', { class: 'p06-b-ul' }); out.push(list); } list.append(h('li', {}, line.replace(/^[-*]\s+/, ''))); continue; }
    list = null;
    if (line.trim()) out.push(h('p', { class: 'p06-b-p' }, line));
  }
  return out;
}

// ---------- ロック（meta.privacy.lock）。開いた時に本人確認の模擬を被せる ----------
export function ensureLock(c) {
  const rt = c.rt, s = J(rt);
  if (s.unlocked || !rt.def.meta?.privacy?.lock) return;
  const host = c.view.host;
  if (!host || host.querySelector(':scope > .p06-lock')) return;
  const mark = h('div', { class: 'p06-lock-mark', 'aria-hidden': 'true' }, icon('book.closed'));
  const status = h('div', { class: 'p06-lock-s', role: 'status' }, '開くときに本人か確かめます');
  const go = (how) => {
    if (el.classList.contains('busy')) return;
    el.classList.add('busy');
    rc(mark, icon(how === 'face' ? 'scan-face' : 'lock'));
    mark.classList.add('scan');
    status.textContent = how === 'face' ? '顔を確認しています' : 'パスコードを確認しています';
    setTimeout(() => {
      mark.classList.remove('scan'); mark.classList.add('ok'); rc(mark, icon('lock.open'));
      status.textContent = '確認できました';
      setTimeout(() => { s.unlocked = true; el.classList.add('leave'); setTimeout(() => el.remove(), 320); }, 380);
    }, 900);
  };
  const fid = button({ label: 'Face IDで開く', iconName: 'scan-face', variant: 'primary', block: true, onTap: () => go('face') });
  const pass = button({ label: 'パスコードを使う', variant: 'tertiary', block: true, onTap: () => go('code') });
  const el = h('div', { class: 'p06-lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'ひび帳はロックされています' },
    h('div', { class: 'p06-lock-in' }, mark, h('div', { class: 'p06-lock-t' }, 'ひび帳はロックされています'), status),
    h('div', { class: 'p06-lock-btns' }, fid, pass));
  host.append(el);
}

export function waitingRow(text, onCancel) {
  return h('div', { class: 'p06-wait', role: 'status' }, spinner(16), h('span', {}, text), onCancel ? pressable(h('button', { class: 'p06-link' }, 'やめる'), onCancel) : null);
}
export { T, A, J };
/** replaceChildren の null・false を飛ばす版（そのままだと「null」と出る） */
export function rc(el, ...kids) { el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== '')); return el; }
