// 土台の画面（通知・リマインダー・通知の設定）の骨組み。ランチャーの上に右から積む（iOS の push）。
// 小アプリの画面と同じ部品（.screen・.navbar・.large-title・.inset）で描き、色は土台の墨色（graphite）。
import { h, icon, pressable } from '../ui/dom.js';
import { hideToast } from '../ui/overlays.js';

const stack = [];

/**
 * @param host  積む場所（ランチャーの層）
 * @param o.title 大見出し（画面の題名。名詞）  o.sub 大見出しの下の小さな文  o.grouped 灰色の地
 * @param o.right ナビの段の右のボタンの列  o.build(scroll, api) 中身を描く（refresh で描き直す）
 * @param o.bottom 下端に固定する要素（任意）  o.onClose 閉じた時
 */
export function pushScreen(host, o) {
  hideToast(); // 前の画面の知らせ（元に戻す）を新しい画面の見出しに重ねない
  const scroll = h('div', { class: 'scroll' });
  const navTitle = h('div', { class: 'nav-title' }, o.title);
  const back = h('button', { class: 'icon-btn glass', 'aria-label': stack.length ? '戻る' : 'ホームに戻る' }, icon('chevron.left'));
  pressable(back, () => api.close());
  const bar = h('div', { class: 'navbar' }, back, navTitle, h('div', { class: 'h-nav-right' }, ...(o.right || [])));
  const el = h('div', { class: `screen h-screen ${o.grouped === false ? '' : 'grouped'} ${o.bottom ? 'has-bottom' : ''} push-enter`, 'data-accent': 'graphite', role: 'region', 'aria-label': o.title }, scroll, bar);
  if (o.bottom) el.append(h('div', { class: 'h-bottom' }, o.bottom));
  scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 40), { passive: true });
  const under = stack.at(-1);
  under?.el.classList.add('push-under');
  host.append(el);
  const api = {
    el, scroll,
    refresh() {
      const top = scroll.scrollTop;
      scroll.replaceChildren(h('h1', { class: 'large-title' }, o.title, o.sub ? h('span', { class: 'sub' }, typeof o.sub === 'function' ? o.sub() : o.sub) : null));
      o.build(scroll, api);
      scroll.scrollTop = top;
    },
    close({ instant = false } = {}) {
      const i = stack.indexOf(api); if (i < 0) return;
      stack.splice(i, 1);
      const below = stack.at(-1);
      if (below && i === stack.length) { below.el.classList.remove('push-under'); below.refresh(); }
      if (instant) el.remove();
      else { el.classList.remove('push-enter'); el.classList.add('h-pop'); setTimeout(() => el.remove(), 320); }
      o.onClose?.();
    },
  };
  stack.push(api);
  api.refresh();
  return api;
}

/** 開いている土台の画面を全部閉じる（深いリンクで小アプリへ飛ぶ時） */
export function closeAllScreens() { for (const s of [...stack].reverse()) s.close({ instant: true }); }
export function topScreen() { return stack.at(-1) || null; }
export function refreshScreens() { for (const s of stack) s.refresh(); }
