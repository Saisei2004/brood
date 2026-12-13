// 画面部品: 共有（OS の共有シートの模擬。CRITIQUE-r2 U-27）。
// 本物では土台が ShareLink / UIActivityViewController（Android は Sharesheet）を出す。ここでは同じ並びを描く:
// 上に送る物の下見、その下に送り先の列（AirDrop・メッセージ・メール・メモ・その他）、下に操作の一覧（コピー）。
//   text: 送る文（式）。title: 下見の題（任意）
//   send: メッセージなど送り先を押した時の操作。copy: コピーを押した時の操作（どちらも任意。無ければ土台が閉じてトースト）
import { registerBlock } from '../../core/registry.js';
import { h, icon, pressable } from '../../ui/dom.js';

const TARGETS = [
  { key: 'airdrop', label: 'AirDrop', icon: 'radio', bg: '#1E90FF' },
  { key: 'message', label: 'メッセージ', icon: 'message-circle', bg: '#34C759' },
  { key: 'mail', label: 'メール', icon: 'mail', bg: '#2F7CF6' },
  { key: 'notes', label: 'メモ', icon: 'sticky-note', bg: '#F5C33B' },
  { key: 'more', label: 'その他', icon: 'ellipsis', bg: 'var(--fill-quiet-2, #E5E5EA)', dark: true },
];

registerBlock('ui.share', {
  render(item, c) {
    const text = String(c.val(item.text) ?? '');
    const title = item.title ? String(c.val(item.title) ?? '') : '';
    const preview = h('div', { class: 'sh-preview' }, h('span', { class: 'sh-doc' }, icon('text-quote')), h('span', { class: 'sh-pv-main' }, title ? h('b', {}, title) : null, h('span', {}, text)));
    const row = h('div', { class: 'sh-targets', role: 'list' });
    const go = (key) => {
      if (key === 'copy') { if (item.copy) c.exec(item.copy); else { c.exec('close'); c.rt.effect({ type: 'toast', text: 'コピーしました', icon: 'doc.on.doc' }); } return; }
      if (item.send) c.exec(item.send, { target: key });
      else { c.exec('close'); c.rt.effect({ type: 'toast', text: `${TARGETS.find((t) => t.key === key)?.label || ''}に入れました`, icon: 'paperplane' }); }
    };
    for (const t of TARGETS) {
      const b = h('button', { class: 'sh-target', role: 'listitem', 'aria-label': `${t.label}で送る` },
        h('span', { class: `sh-ic ${t.dark ? 'dark' : ''}`, style: { background: t.bg } }, icon(t.icon)), h('span', { class: 'sh-l' }, t.label));
      pressable(b, () => go(t.key));
      row.append(b);
    }
    const copy = h('button', { class: 'row sh-act', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, 'コピー')), h('span', { class: 'sh-act-ic' }, icon('copy')));
    pressable(copy, () => go('copy'));
    return h('div', { class: 'sh-sheet' }, preview, row, h('div', { class: 'inset sh-acts', role: 'list' }, copy));
  },
});
