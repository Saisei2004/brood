// 型 T05 エディタ（DESIGN-SYSTEM §3.5）の本実装。担当 p05。
// 枠: [上] キャンセル・完了（比較・履歴は写真の右上、↶ ↷ は写真の下。部品が置く） ／ 中央 写真（キャンバス）／ 下 操作パネル（目盛り・チップ・格子）＋ 道具の列（横に送る）。
// 編集中（.editing）は常に暗い地（写真の色を正しく見るため）。編集する部品が無い時は大見出し＋中身の並び。
//
// 部品との約束: ui.image_editor など「エディタの部品」は c.t05 = {el, top, stage, panel, tools} を受け取り、
// stage 以外の帯に自分で中身を入れる。返した要素は stage に置く。
import { defineTemplate, navbar, bottomBar } from '../templates.js';
import { renderItem } from '../context.js';
import { h } from '../../ui/dom.js';

const EDITOR_PARTS = new Set(['ui.image_editor', 'ui.text_editor', 'ui.free_screen']);

defineTemplate('T05', (view, sd, c, o) => {
  const body = sd.body || [];
  const editor = body.find((b) => EDITOR_PARTS.has(b.type));
  if (!editor) return plain(view, sd, c, o);
  const el = h('div', { class: 'screen t05' });
  el._onMedia = () => el.classList.contains('editing');   // 編集中は暗い地なので状態バーを白に
  const slots = {
    el,
    top: h('div', { class: 't05-top' }),
    stage: h('div', { class: 't05-stage' }),
    panel: h('div', { class: 't05-panel' }),
    tools: h('div', { class: 't05-tools' }),
  };
  const cc = c.child({});
  cc.t05 = slots;
  const main = renderItem(cc, editor);
  if (main) slots.stage.append(main);
  // ほかの部品（帯・文字など）は操作パネルの上に置く
  for (const item of body) {
    if (item === editor) continue;
    const e = renderItem(c, item);
    if (e) slots.panel.before(e);
  }
  el.append(slots.stage, slots.top, h('div', { class: 't05-bottom' }, slots.panel, slots.tools));
  return el;
});

/** 編集する部品の無い T05（グラフが先頭の詳細など）: 大見出し＋中身、ボタンは下端 */
function plain(view, sd, c, o) {
  const title = sd.title ? String(c.val(sd.title) ?? '') : o.title || '';
  const el = h('div', { class: `screen grouped ${o.inTabs ? 'has-tabbar' : ''}` });
  const scroll = h('div', { class: 'scroll' });
  const bar = navbar(view, { title, canBack: o.canBack });
  scroll.append(h('h1', { class: 'large-title' }, title));
  const bottom = [];
  for (const item of sd.body || []) {
    if (item.type === 'ui.button' || item.type === 'ui.button_row') { bottom.push(item); continue; }
    const e = renderItem(c, item);
    if (e) scroll.append(e);
  }
  el.append(scroll, bar);
  if (bottom.length) { el.classList.add('has-bottom'); el.append(bottomBar(c, bottom)); }
  scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 40), { passive: true });
  return el;
}
