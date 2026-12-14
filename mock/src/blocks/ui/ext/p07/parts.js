// p07 の画面部品の登録（visual_lens のときだけ効く。他のアプリは前の実装へ）。
//   ui.camera_view  レンズ（renderLens）／教える（renderTeach。overlays に guide がある時）
//   ui.choice       モードの切り替え（調べる・文字・翻訳）。カメラ画面では下の段に移る
//   ui.list         履歴（縮小画像つき・日付で区切る・検索欄に追従）
//   ui.image_view   履歴の 1 件（撮った写真と選んだ範囲・訳・行）
import { claim } from '../../../ext/p07/claim.js';
import { h, icon } from '../../../../ui/dom.js';
import { segment, list, emptyState, chips, button } from '../../../../ui/kit.js';
import { renderLens } from './lens-view.js';
import { renderTeach } from './teach-view.js';
import { ic, lensNode, MODES, MODE_LABEL, thumb } from './common.js';
import { cropScene } from '../../../../render/ext/p07.js';
import { SCENES, blocksOf, linesOf, fitJa, parseCode } from '../../../ext/p07/world.js';

claim('ui.camera_view', {
  render(item, c) {
    const guide = (item.overlays || []).some((o) => o.kind === 'guide');
    return guide ? renderTeach(item, c) : renderLens(item, c);
  },
});

claim('ui.choice', {
  render(item, c) {
    const labels = c.val(item.items) || [];
    const ln = lensNode(c.rt);
    const cur = ln?.out.mode || 'look';
    const el = segment(labels, {
      value: labels[MODES.indexOf(cur)] ?? labels[0],
      onChange: (v) => {
        const m = MODES[labels.indexOf(v)] || MODES.find((k) => MODE_LABEL[k] === v);
        ln?.inst.actions.mode({ value: m });
        c.act(item, null, 'change', m);
        c.exec('haptic:selection');
      },
      a11y: 'モード',
    });
    return h('div', { class: 'p07-choice' }, el);
  },
});

// ---- 履歴
const DAY = 86400000;
function dayLabel(ts, now) {
  const d = new Date(ts), n = new Date(now);
  const d0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), n0 = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  if (d0 === n0) return '今日';
  if (n0 - d0 === DAY) return '昨日';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
const hm = (ts) => { const d = new Date(ts); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
claim('ui.list', {
  render(item, c) {
    const rt = c.rt;
    const root = h('div', { class: 'p07-history-wrap' });
    const box = h('div', { class: 'p07-history' });
    // 種類で絞る（すべて・調べる・文字・翻訳・保存済み）。絞り込みは開いている間だけ覚える
    const FILTERS = ['すべて', '調べる', '文字', '翻訳', '保存済み'];
    const MODE_OF = { 調べる: 'look', 文字: 'text', 翻訳: 'translate' };
    let filter = rt._p07HistFilter || 'すべて';
    let filterRow = null;
    const makeFilter = () => {
      const el = chips(FILTERS, { selected: [filter], onChange: (v) => { filter = v[0] || 'すべて'; rt._p07HistFilter = filter; draw(); } });
      el.classList.add('p07-filter');
      el.setAttribute('aria-label', '種類で絞り込む');
      return el;
    };
    filterRow = makeFilter();
    root.append(filterRow, box);
    const draw = () => {
      const q = String(rt.ui.q?.value || '').trim();
      let rows = [];
      try { rows = rt.db.select(String(item.source), rt.ctx(c.scope)); } catch (e) { rt.warnOnce(e.message); }
      const any = rows.length > 0;
      if (q) rows = rows.filter((r) => `${r.title} ${r.detail || ''} ${r.fix || ''}`.includes(q));
      if (filter === '保存済み') rows = rows.filter((r) => r.pinned);
      else if (MODE_OF[filter]) rows = rows.filter((r) => r.mode === MODE_OF[filter]);
      filterRow.style.display = any ? '' : 'none';
      box.replaceChildren();
      if (!rows.length) {
        const clear = () => { filter = 'すべて'; rt._p07HistFilter = filter; const n = makeFilter(); filterRow.replaceWith(n); filterRow = n; draw(); };
        if (!any) box.append(emptyState({ iconName: 'camera', title: '調べた物がここに並びます', body: 'カメラで物や文字を映すと、ここに残ります' }));
        else if (q) box.append(emptyState({ iconName: 'magnifyingglass', title: `"${q}" は見つかりませんでした`, action: filter !== 'すべて' ? button({ label: '絞り込みを外す', variant: 'tertiary', onTap: clear }) : null }));
        else box.append(emptyState({ iconName: 'magnifyingglass', title: `${filter}の記録はまだありません`, action: button({ label: '絞り込みを外す', variant: 'tertiary', onTap: clear }) }));
        return;
      }
      const groups = new Map();
      for (const r of rows) { const k = dayLabel(r.created_at, rt.now()); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
      for (const [label, rs] of groups) {
        box.append(list(rs.map((r) => ({
          // 右端は矢印だけ。保存済みの星は題名の前、時刻は副文の末尾
          title: r.pinned ? h('span', { class: 'p07-title' }, h('span', { class: 'p07-pin', 'aria-hidden': 'true' }, icon('star')), h('span', {}, r.title)) : r.title,
          subtitle: [MODE_LABEL[r.mode], r.verdict === 'wrong' ? '名前を直した' : r.detail, hm(r.created_at)].filter(Boolean).join('・'),
          lead: { thumb: thumb(r.scene, r.region, 56) },
          onTap: item.tap ? () => c.act(item, { row: r }) : null,
          dataset: { rowId: r.id },
          a11y: `${r.title}、${MODE_LABEL[r.mode]}、${label} ${hm(r.created_at)}${r.pinned ? '、保存済み' : ''}`,
        })), { header: label, media: true }));
      }
    };
    draw();
    c.onData((ch) => { if (!ch || ch.table === 'captures') draw(); });
    const off = rt.on('ui.q.change', () => { if (!box.isConnected) { off?.(); return; } draw(); });
    return root;
  },
});

// ---- 1 件の写真（範囲・訳・行を重ねる）
claim('ui.image_view', {
  render(item, c) {
    const row = c.scope.row || {};
    const scene = c.val(item.source) || row.scene || 'desk';
    const reg = row.region || SCENES[scene]?.objects[0]?.box;
    const wrap = h('div', { class: 'p07-image' });
    const size = 370;
    const cv = cropScene({ scene, box: { x: 0.02, y: 0.08, w: 0.96, h: 0.74 }, size: size / 2 });
    cv.style.width = '100%'; cv.style.height = 'auto'; cv.style.display = 'block';
    cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', `${SCENES[scene]?.label || ''}の写真`);
    const frame = h('div', { class: 'p07-image-frame' }, cv);
    // crop の座標（0..1 → 枠の %）
    const side = Math.max(0.96 * 402, 0.74 * 874), ox = 0.5 * 402 - side / 2, oy = (0.08 + 0.37) * 874 - side / 2;
    const pct = (b) => ({ left: `${((b.x * 402 - ox) / side) * 100}%`, top: `${((b.y * 874 - oy) / side) * 100}%`, width: `${((b.w * 402) / side) * 100}%`, height: `${((b.h * 874) / side) * 100}%` });
    if (row.mode === 'translate') {
      for (const b of blocksOf(scene)) {
        const f = fitJa(b.ja, b.box, { maxPx: b.srcPx });
        const k = 370 / side; // 画面の幅 370px に縮めた分だけ文字も小さく
        const e = h('div', { class: 'p07-tr small', style: { ...pct(b.box), background: b.bg, color: b.fg, fontSize: `${(f.px * k).toFixed(1)}px`, lineHeight: `${(f.lh * k).toFixed(1)}px`, transform: `rotate(${SCENES[scene].tilt || 0}deg)` } }, f.rows.map((r) => h('span', {}, r)));
        frame.append(e);
      }
    } else if (row.mode === 'text') {
      for (const l of linesOf(scene)) frame.append(h('div', { class: 'p07-line on frozen static', style: pct(l.box) }));
    } else if (reg) frame.append(h('div', { class: 'p07-image-region', style: pct(reg) }));
    wrap.append(frame);
    if (item.region_select && item.region_select !== 'none' && row.mode === 'look') wrap.append(h('p', { class: 'p07-muted p07-pad' }, ic('lasso-select'), 'カメラ画面で撮った時は、指で囲んで範囲を選び直せます'));
    return wrap;
  },
});

// ---- 1 件の中身（題名・いつ・何で調べたか、訳・文字・説明）
claim('ui.card', {
  render(item, c) {
    const rt = c.rt;
    const id = c.scope.row?.id;
    const box = h('div', { class: 'p07-detail' });
    const draw = () => {
      const r = id && rt.db.has('captures') ? rt.db.get('captures', id) : c.scope.row;
      box.replaceChildren();
      if (!r) return;
      const d = new Date(r.created_at);
      box.append(h('div', { class: 'd-title' }, r.title), h('div', { class: 'd-sub' }, `${MODE_LABEL[r.mode]}・${d.getMonth() + 1}月${d.getDate()}日 ${hm(r.created_at)}${r.pinned ? '・保存済み' : ''}`));
      if (r.mode === 'translate') box.append(h('div', { class: 'p07-pairs' }, blocksOf(r.scene).map((b) => h('div', { class: 'pair' }, h('div', { class: 'ja' }, b.ja), h('div', { class: 'en' }, b.src)))));
      else if (r.mode === 'text') box.append(h('div', { class: 'p07-quote' }, linesOf(r.scene).map((l) => h('p', {}, l.text))));
      else {
        const o = SCENES[r.scene]?.objects.find((x) => x.id === r.obj);
        const cd = o?.kind === 'code' ? parseCode(SCENES[r.scene]?.code?.value, SCENES[r.scene]?.code?.sym) : null;
        if (cd && cd.kind === 'url') {
          box.append(h('p', { class: 'd-text' }, 'QRコードの中身（ウェブサイト）'), h('div', { class: 'p07-quote' }, h('p', {}, cd.value)));
          box.append(h('div', { class: 'p07-acts' }, button({ label: '開く', iconName: 'external-link', variant: 'secondary', onTap: () => { c.exec(`open:${cd.value}`); rt.effect({ type: 'toast', text: `${cd.head}を開きます`, icon: 'globe' }); } })));
        } else if (o) box.append(h('p', { class: 'd-text' }, o.text));
        if (r.verdict === 'wrong' && r.fix) box.append(h('p', { class: 'p07-verdict-note' }, ic('pencil'), `端末の推定は「${o?.label || '別の名前'}」でした。「${r.fix}」に直しました`));
        else if (r.verdict === 'right') box.append(h('p', { class: 'p07-verdict-note' }, ic('circle-check'), '合ってたと記録しました'));
      }
      box.append(h('div', { class: 'p07-src' }, ic('smartphone'), r.mode === 'translate' ? '端末内で翻訳' : r.mode === 'text' ? '端末内で読み取り' : '端末内で推定'));
    };
    draw();
    c.onData((ch) => { if (!ch || ch.table === 'captures') draw(); });
    return box;
  },
});

// ---- 削除の行（一覧の型で行になる時、土台の行は赤くならず › が付くので、削除の形にする） ----
claim('ui.button', {
  render(item, c, base) {
    if (item.role === 'destructive' && (item._asRow || c.scope._asRow)) {
      const label = String(c.val(item.label) ?? '');
      return list([{ title: label, onTap: () => c.act(item), destructive: true, action: true, chevron: false, a11y: `この記録を${label}` }]);
    }
    return base ? base(item, c) : null;
  },
});
