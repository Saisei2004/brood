// p06 ひび帳: 写真で見る（月ごとの格子）・記録の写真・声の再生（文字の区切りを押すとそこから。音は出さない模擬）。
import { claim } from '../../../ext/p06/claim.js';
import { h, icon, pressable, rc, photoImg, fmtDur, ensureLock, J } from './common.js';
import { emptyState, section } from '../../../../ui/kit.js';
import { runQuery } from '../../_shared.js';
import { getEntry, jDate } from '../../../ext/p06/journal.js';

claim('ui.photo_grid', {
  render(item, c) {
    ensureLock(c);
    const box = h('div', { class: 'p06-photos' });
    const inEntry = /entry_id\s*=/.test(item.source);
    const draw = () => {
      const rows = (runQuery(c, item.source) || []).filter((a) => { const e = getEntry(c.rt, a.entry_id); return e && !e.deleted_at && e.status === 'saved'; });
      if (inEntry) { rc(box, ...entryPhotos(c, rows)); return; }
      if (!rows.length) { rc(box, emptyState({ iconName: 'photo', title: '写真がここに並びます', body: '記録に写真を足すと、月ごとにまとめて並びます' })); return; }
      // 「見本」の札は、見本と自分の写真が混ざって並ぶ時だけ（見本だけなら上の帯 1 本で足りる。C14）
      const own = rows.some((a) => !getEntry(c.rt, a.entry_id)?.sample), smp = rows.some((a) => getEntry(c.rt, a.entry_id)?.sample);
      const mixed = own && smp;
      const months = new Map();
      for (const a of rows) { const d = new Date(a.taken_at ?? a.created_at); const k = `${d.getFullYear()}年${d.getMonth() + 1}月`; if (!months.has(k)) months.set(k, []); months.get(k).push(a); }
      rc(box, ...[...months].map(([k, list]) => h('section', { class: 'section p06-pm' },
        h('h2', { class: 'section-h' }, k, h('span', { class: 'p06-h-sub num' }, `${list.length}枚`)),
        h('div', { class: 'p06-pgrid', role: 'list' }, list.map((a) => {
          const e = getEntry(c.rt, a.entry_id);
          const b = h('button', { class: 'p06-pcell', role: 'listitem', 'aria-label': `${jDate(a.taken_at ?? a.created_at)}の写真。${e?.title || ''}` }, photoImg(a.file, { size: 260, alt: '' }), mixed && e?.sample ? h('span', { class: 'p06-pcell-k' }, '見本') : null);
          pressable(b, () => item.tap && e && c.exec(item.tap, { row: e }));
          return b;
        })))));
    };
    draw();
    c.onData(draw);
    return box;
  },
});

/** 記録の中の写真: 1 枚目は読む画面の上に大きく出ているので、2 枚目からを格子で */
function entryPhotos(c, rows) {
  if (rows.length < 2) return [];
  const rest = rows.slice(1);
  return [section(h('div', { class: `p06-egrid n${Math.min(rest.length, 3)}` }, rest.map((a, i) => pressable(h('button', { class: 'p06-pcell', 'aria-label': `写真${i + 2}を大きく見る` }, photoImg(a.file, { size: 400, alt: '' })), () => viewer(c, rows, i + 1)))), { header: `写真 ${rows.length}枚` })];
}
function viewer(c, rows, start) {
  let i = start;
  const img = h('div', { class: 'p06-view-img' });
  const cap = h('div', { class: 'p06-view-cap num' });
  const show = () => { rc(img, photoImg(rows[i].file, { size: 804, ratio: 1.2, alt: `写真${i + 1}` })); cap.textContent = `${i + 1} / ${rows.length}`; };
  const el = h('div', { class: 'p06-view', role: 'dialog', 'aria-label': '写真' },
    pressable(h('button', { class: 'icon-btn glass p06-view-x', 'aria-label': '閉じる' }, icon('xmark')), () => el.remove()),
    img, h('div', { class: 'p06-view-nav' },
      pressable(h('button', { class: 'icon-btn glass', 'aria-label': '前の写真' }, icon('chevron.left')), () => { i = (i + rows.length - 1) % rows.length; show(); }), cap,
      pressable(h('button', { class: 'icon-btn glass', 'aria-label': '次の写真' }, icon('chevron.right')), () => { i = (i + 1) % rows.length; show(); })));
  show();
  c.view.overlay.append(el);
}

claim('ui.audio', {
  render(item, c) {
    const box = h('div', { class: 'p06-audio' });
    const s = J(c.rt);
    const draw = () => {
      const rows = runQuery(c, item.source) || [];
      if (!rows.length) { rc(box, ); return; }
      rc(box, section(h('div', { class: 'inset' }, rows.map((a) => player(c, a, s))), { header: '声の記録' }));
    };
    draw();
    c.onData(draw);
    return box;
  },
});
function player(c, a, s) {
  const segs = a.transcript || [];
  const dur = a.duration_ms || 1;
  const fill = h('i');
  const time = h('span', { class: 'num p06-pl-t' }, `0:00 / ${fmtDur(dur)}`);
  const btn = h('button', { class: 'p06-pl-btn', 'aria-label': '再生' }, icon('play.fill'));
  const segEls = segs.map((x) => pressable(h('button', { class: 'p06-seg' }, h('span', { class: 'num p06-seg-t' }, fmtDur(x.s)), h('span', { class: 'p06-seg-x' }, x.text)), () => play(Math.max(0, x.s - 300))));
  let p = null; // {from, t0}
  const set = (ms) => {
    fill.style.width = `${Math.min(100, (ms / dur) * 100)}%`;
    time.textContent = `${fmtDur(ms)} / ${fmtDur(dur)}`;
    segEls.forEach((el, i) => el.classList.toggle('on', p && ms >= segs[i].s && ms < (segs[i + 1]?.s ?? dur)));
  };
  function play(from = 0) { p = { from, t0: performance.now() }; rc(btn, icon('pause.fill')); btn.setAttribute('aria-label', '一時停止'); }
  function pause() { p = null; rc(btn, icon('play.fill')); btn.setAttribute('aria-label', '再生'); }
  pressable(btn, () => (p ? pause() : play(0)));
  // 検索で声の文字に当たって開いた時は、その発言の少し前から再生し、見える所まで送る（1 回だけ）
  const sk = c.scope?.seek;
  let wrap = null;
  if (sk && sk.aid === a.id && s.seekDone !== sk.q) {
    s.seekDone = sk.q;
    // 当たった発言は、再生が来る前から印を付けておく
    segEls.forEach((el, i) => el.classList.toggle('hit', segs[i].s === sk.s));
    setTimeout(() => { play(sk.ms); wrap?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 450);
  }
  c.live(() => { if (!p) return; const ms = p.from + (performance.now() - p.t0); if (ms >= dur) { pause(); set(0); return; } set(ms); });
  return (wrap = h('div', { class: 'p06-pl' },
    h('div', { class: 'p06-pl-row' }, btn, h('div', { class: 'p06-pl-bar', 'aria-hidden': 'true' }, fill), time),
    segs.length ? h('div', { class: 'p06-segs' }, segEls) : h('p', { class: 'p06-ai-note' }, '声が聞き取れませんでした。音声は残しています'),
    h('p', { class: 'p06-pl-note' }, '文字を押すと、その少し前から再生します')));
}
