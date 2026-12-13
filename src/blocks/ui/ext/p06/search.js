// p06 ひび帳: 探す（recipe.search の仮の画面の中身）。入力欄・絞り込み・最近の検索・結果（一致した所を強調）・0 件の文言。
// 打つたびに 80ms 待って探す（題名・本文・タグ・場所・声の文字。かなとカナ・全角半角を区別しない）。マイクを押すと声で探せる。
import { registerBlock } from '../../../../core/registry.js';
import { h, icon, pressable, rc, photoImg, metaLine, marked, ensureLock, firstPhoto, fmtDur, J } from './common.js';
import { emptyState, section } from '../../../../ui/kit.js';
import { jDate, entryTitle, search, norm } from '../../../ext/p06/journal.js';

/** 題名の中の一致した所（かな・カナ・全角半角をそろえて比べる）を [始め, 終わり) の文字位置で返す */
function termMarks(text, terms) {
  const chars = [...String(text || '')];
  let s = ''; const at = [];
  chars.forEach((ch, i) => { const n = norm(ch); for (const _ of n) at.push(i); s += n; });
  const out = [];
  for (const t of terms || []) { let k = s.indexOf(t); while (k >= 0 && t) { out.push([at[k], at[k + t.length - 1] + 1]); k = s.indexOf(t, k + t.length); } }
  return out.sort((a, b) => a[0] - b[0]);
}

const FILTERS = [
  { k: 'photo', label: '写真あり', ic: 'photo' },
  { k: 'audio', label: '声あり', ic: 'mic' },
  { k: 'starred', label: '星', ic: 'star' },
  { k: 'period', v: 'month', label: '今月', ic: 'calendar' },
];
const FIELD = { title: '題名', body: '本文', tags: 'タグ', place: '場所', transcript: '声' };

registerBlock('ui._p06_search', {
  render(item, c) {
    ensureLock(c);
    const rt = c.rt, s = J(rt), node = rt.nodes.get(item.node);
    const st = s.search ||= { q: '', f: {} };
    const input = h('input', { type: 'search', placeholder: '言葉・場所・タグで探す', 'aria-label': '記録を探す', enterkeyhint: 'search', autocomplete: 'off' });
    input.value = st.q;
    const clearBtn = pressable(h('button', { class: 'p06-s-clear', 'aria-label': '入力を消す' }, icon('xmark.circle.fill')), () => { input.value = ''; setQ(''); input.focus(); });
    const micBtn = h('button', { class: 'p06-s-mic', 'aria-label': '声で探す' }, icon('mic'));
    const field = h('div', { class: 'search p06-s-field', role: 'search' }, icon('magnifyingglass'), input, clearBtn, micBtn);
    const chipsBox = h('div', { class: 'p06-s-chips', role: 'group', 'aria-label': '絞り込み' });
    const out = h('div', { class: 'p06-s-out', 'aria-live': 'polite' });
    let t = null, listening = false, offSpeech = null;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => setQ(input.value), 80); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { remember(input.value); input.blur(); } });
    pressable(micBtn, () => {
      if (listening) { stopListen(); return; }
      if (rt.perm.microphone === false) { out.prepend(h('p', { class: 'section-f' }, 'マイクへのアクセスがオフです')); return; }
      listening = true; micBtn.classList.add('on'); input.placeholder = '話してください';
      offSpeech = rt.on('sim.speech', (p) => { const q = String(p?.text || '').replace(/[。、]$/, ''); input.value = q; setQ(q); remember(q); stopListen(); });
    });
    function stopListen() { listening = false; micBtn.classList.remove('on'); input.placeholder = '言葉・場所・タグで探す'; offSpeech?.(); offSpeech = null; }
    function remember(q) { q = String(q || '').trim(); if (!q) return; s.recent = [q, ...(s.recent || []).filter((x) => x !== q)].slice(0, 6); }
    function setQ(q) { st.q = q; draw(); }

    function drawChips() {
      const tags = [...new Set(rt.db.all(`SELECT tags FROM "entries" WHERE deleted_at IS NULL AND status = 'saved' AND tags IS NOT NULL`).flatMap((r) => { try { return JSON.parse(r.tags) || []; } catch { return []; } }))];
      const count = new Map(); for (const r of rt.db.all(`SELECT tags FROM "entries" WHERE deleted_at IS NULL AND status = 'saved' AND tags IS NOT NULL`)) for (const x of JSON.parse(r.tags || '[]')) count.set(x, (count.get(x) || 0) + 1);
      tags.sort((a, b) => count.get(b) - count.get(a));
      const all = [...FILTERS, ...tags.slice(0, 5).map((x) => ({ k: 'tag', v: x, label: `#${x}` }))];
      rc(chipsBox, ...all.map((f) => {
        const on = f.k === 'tag' ? st.f.tag === f.v : f.k === 'period' ? st.f.period === f.v : !!st.f[f.k];
        const b = h('button', { class: `chip ${on ? 'on' : ''}`, 'aria-pressed': String(on) }, f.ic ? icon(f.ic) : null, f.label);
        pressable(b, () => {
          if (f.k === 'tag') st.f.tag = on ? null : f.v; else if (f.k === 'period') st.f.period = on ? null : f.v; else st.f[f.k] = !on;
          draw();
        });
        return b;
      }));
    }
    function draw() {
      clearBtn.style.visibility = st.q ? 'visible' : 'hidden';
      drawChips();
      const anyF = Object.values(st.f).some(Boolean);
      if (!st.q.trim() && !anyF) { rc(out, ...idle()); return; }
      const r = search(rt, st.q, st.f);
      if (node) node.out.last = r;
      if (!r.hits.length) {
        rc(out, emptyState({ iconName: 'magnifyingglass', title: st.q.trim() ? `"${st.q.trim()}" は見つかりませんでした` : '条件に合う記録はありません', body: anyF ? '絞り込みを外すと見つかるかもしれません' : 'ひらがなや短い言葉でも探せます' }));
        if (anyF) out.append(h('div', { class: 'p06-center' }, pressable(h('button', { class: 'p06-link' }, '絞り込みを外す'), () => { st.f = {}; draw(); })));
        return;
      }
      const list = h('div', { class: 'inset', role: 'list' }, r.hits.slice(0, 30).map((x) => hit(x, r.terms)));
      rc(out, h('div', { class: 'p06-s-count num', role: 'status' }, `${r.hits.length}件`), section(list));
    }
    function hit({ entry: e, snippet: sn }, terms) {
      const ph = firstPhoto(rt, e.id);
      const b = h('button', { class: 'p06-item p06-hit', role: 'listitem', 'aria-label': `${jDate(e.occurred_at, { year: true })}、${entryTitle(e)}` },
        h('span', { class: 'p06-main' },
          h('span', { class: 'p06-hit-d num' }, jDate(e.occurred_at, { year: new Date(e.occurred_at).getFullYear() !== new Date(rt.now()).getFullYear() })),
          h('span', { class: 'p06-title' }, marked(entryTitle(e), termMarks(entryTitle(e), terms))),
          sn && sn.field !== 'title' ? h('span', { class: 'p06-ex' }, sn.field === 'transcript' && sn.at ? h('span', { class: 'p06-hit-f au' }, icon('mic'), fmtDur(sn.at.s)) : sn.field !== 'body' ? h('span', { class: 'p06-hit-f' }, FIELD[sn.field] || '') : null, ...marked(sn.text, sn.marks)) : null,
          metaLine(rt, e, { audio: false, draft: false })),
        ph ? photoImg(ph.file, { size: 132, cls: 'p06-thumb', alt: '' }) : null);
      // 声の文字に当たった時は、読む画面でその発言の 2 秒前から再生する（personas/06 S5-3）
      pressable(b, () => { remember(st.q); c.exec(item.tap || 'go:entry', { row: e, ...(sn?.at ? { seek: { aid: sn.at.aid, s: sn.at.s, ms: Math.max(0, sn.at.s - 2000), q: Date.now() } } : {}) }); });
      return b;
    }
    function idle() {
      const rec = s.recent || [];
      const sug = ['雨', 'こもれび', 'ゼミ', '散歩'].filter((x) => !rec.includes(x));
      const row = (q, ic) => pressable(h('button', { class: 'row', role: 'listitem' }, h('span', { class: 'lead sym' }, icon(ic)), h('span', { class: 'main' }, h('span', { class: 'title' }, q))), () => { input.value = q; setQ(q); remember(q); });
      const out = [];
      if (rec.length) out.push(section(h('div', { class: 'inset', role: 'list' }, rec.map((q) => row(q, 'clock'))), { header: '最近の検索' }));
      out.push(section(h('div', { class: 'inset', role: 'list' }, sug.map((q) => row(q, 'magnifyingglass'))), { header: '言葉の例', footer: 'ひらがなとカタカナ、全角と半角を区別せずに探します。声で残した記録の文字も探します。' }));
      return out;
    }
    const box = h('div', { class: 'p06-search' }, field, chipsBox, out);
    draw();
    c.onData(() => { if (st.q || Object.values(st.f).some(Boolean)) draw(); });
    return box;
  },
});
