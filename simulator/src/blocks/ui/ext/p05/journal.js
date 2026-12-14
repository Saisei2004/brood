// p05 の「編集の記録」（設計書 H11・場面 G12〜G13）: いつ・どの写真を・何手順直して・何回保存したか、言葉で頼んだ指示の一覧。
// 数字は表 projects（手順の列。手順ごとに at を持つ）と exports からだけ数える。始まりの画面の右上「記録」から開くシート。
import { h, pressable } from '../../../../ui/dom.js';
import { segment, section, emptyState } from '../../../../ui/kit.js';
import { openSheet } from '../../../../ui/overlays.js';
import { LIBRARY } from '../../../../render/ext/p05.js';
import { renderThumb } from './common.js';

const WD = '日月火水木金土';
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayLabel = (key) => { const [y, m, d] = key.split('-').map(Number); const w = new Date(y, m - 1, d).getDay(); return `${m}月${d}日（${WD[w]}）`; };
const hm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const titleOf = (photo) => LIBRARY.find((x) => x.id === photo)?.title || '写真';

/** 表から記録を集める（DOM を使わない） */
export function collectJournal(db, now) {
  const has = (t) => db?.has(t);
  const projects = has('projects') ? db.all('SELECT * FROM "projects" ORDER BY edited_at DESC', [], 'projects') : [];
  const exports = has('exports') ? db.all('SELECT * FROM "exports"', [], 'exports') : [];
  const byId = new Map(projects.map((p) => [p.id, p]));
  const cells = new Map(); // `${day}|${photo}` → { day, photo, steps, words:Set, saved, last }
  const cell = (day, p) => {
    const k = `${day}|${p.photo}`;
    if (!cells.has(k)) cells.set(k, { day, photo: p.photo, recipe: p.recipe, steps: 0, words: new Set(), saved: 0, last: 0 });
    return cells.get(k);
  };
  const words = new Map(); // 指示ごと（同じ group の手順は 1 つ）
  for (const p of projects) {
    const recipe = Array.isArray(p.recipe) ? p.recipe : [];
    for (const s of recipe) {
      const at = s.at || p.edited_at;
      const c = cell(dayKey(at), p);
      c.steps++; c.last = Math.max(c.last, at);
      if (s.source === 'ai' && s.by) {
        const g = s.group || s.id;
        c.words.add(g);
        const w = words.get(g) || { text: s.by, at, photo: p.photo, recipe, on: false };
        w.on ||= s.on !== false;
        words.set(g, w);
      }
    }
  }
  for (const e of exports) {
    const p = byId.get(e.project); if (!p) continue;
    const c = cell(dayKey(e.created_at), p);
    c.saved++; c.last = Math.max(c.last, e.created_at);
  }
  const month = dayKey(now).slice(0, 7);
  const inMonth = [...cells.values()].filter((c) => c.day.startsWith(month));
  const total = {
    month: Number(month.slice(5)),
    photos: new Set(inMonth.filter((c) => c.steps).map((c) => c.photo)).size,
    saved: inMonth.reduce((a, c) => a + c.saved, 0),
    words: [...words.values()].filter((w) => dayKey(w.at).startsWith(month)).length,
  };
  const days = [...cells.values()].sort((a, b) => b.last - a.last);
  return { total, days, words: [...words.values()].sort((a, b) => b.at - a.at) };
}

export function openJournal(editor) {
  const rt = editor.rt;
  const J = collectJournal(rt.db, rt.now());
  let tab = 0, handle = null;
  const host = h('div', { class: 'p05-journal' });
  const open = (photo) => { handle?.close(); editor.P.open(photo); };
  const thumb = (photo, recipe) => h('span', { class: 'lead thumb p05-jthumb' }, renderThumb(photo, Array.isArray(recipe) ? recipe : [], { long: 120, square: true }));
  const row = ({ photo, recipe, title, subtitle, value, a11y }) => {
    const el = h('button', { class: 'row media', role: 'listitem', type: 'button', 'aria-label': a11y }, thumb(photo, recipe),
      h('span', { class: 'main' }, h('span', { class: 'title' }, title), h('span', { class: 'subtitle' }, subtitle)),
      value ? h('span', { class: 'value num' }, value) : null);
    el.style.setProperty('--sep-left', '88px');
    pressable(el, () => open(photo));
    return el;
  };
  const draw = () => {
    host.replaceChildren();
    if (!J.days.length) {
      host.append(emptyState({ iconName: 'clock', title: '編集の記録がここに並びます', body: '写真を直したり保存したりすると、日ごとに残ります。' }));
      return;
    }
    const t = J.total;
    host.append(h('div', { class: 'p05-jsum' },
      h('span', { class: 'p05-jsum-h' }, `${t.month}月`),
      h('span', { class: 'p05-jsum-v num' }, `写真${t.photos}枚を編集・${t.saved}回保存`),
      h('span', { class: 'p05-jsum-s num' }, t.words ? `言葉の指示${t.words}回（端末内）` : '言葉の指示はまだありません')));
    const seg = segment(['日ごと', '言葉の指示'], { value: ['日ごと', '言葉の指示'][tab], a11y: '記録の見方', onChange: (_, i) => { tab = i; draw(); } });
    seg.classList.add('p05-seg');
    host.append(seg);
    if (tab === 0) {
      const groups = new Map();
      for (const c of J.days) { if (!groups.has(c.day)) groups.set(c.day, []); groups.get(c.day).push(c); }
      for (const [day, cs] of groups) {
        const box = h('div', { class: 'inset', role: 'list' });
        for (const c of cs) {
          const parts = [c.steps ? `${c.steps}手順` : null, c.words.size ? `言葉の指示${c.words.size}回` : null].filter(Boolean);
          box.append(row({ photo: c.photo, recipe: c.recipe, title: titleOf(c.photo), subtitle: parts.join('・') || '保存だけ', value: c.saved ? `保存${c.saved}回` : '', a11y: `${titleOf(c.photo)}、${parts.join('、')}${c.saved ? `、保存${c.saved}回` : ''}。押すと続きを編集` }));
        }
        host.append(section(box, { header: dayLabel(day) }));
      }
      return;
    }
    if (!J.words.length) {
      host.append(emptyState({ iconName: 'doc.text', title: '言葉の指示がここに並びます', body: '「言葉で」の道具で頼んだことが残ります。' }));
      return;
    }
    const box = h('div', { class: 'inset', role: 'list' });
    for (const w of J.words) {
      const [, m, d] = dayKey(w.at).split('-').map(Number);
      box.append(row({ photo: w.photo, recipe: w.recipe, title: `「${w.text}」`, subtitle: `${titleOf(w.photo)}・${m}月${d}日 ${hm(w.at)}・端末内`, value: w.on ? '使用中' : '外しました', a11y: `「${w.text}」、${titleOf(w.photo)}、${w.on ? '使用中' : '外しました'}` }));
    }
    host.append(section(box, { footer: '写真は端末の外に送っていません。押すと、その写真の続きを編集できます。' }));
  };
  draw();
  handle = openSheet(editor.overlay, { title: '編集の記録', content: host, detents: ['high'], detent: 'high', closeButton: true });
  return handle;
}
