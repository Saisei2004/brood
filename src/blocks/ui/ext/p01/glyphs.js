// p01 の記号。土台の記号表（icon-map）に無い物だけ、同じ線の太さ（2px・丸い端）で描く。ある物は土台の icon() を使う。
import { svg, icon } from '../../../../ui/dom.js';

const P = {
  bag: '<path d="M5 8.5h14l-1.1 10.6a2 2 0 0 1-2 1.9H8.1a2 2 0 0 1-2-1.9Z"/><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5"/><path d="M9 12.5a3 3 0 0 0 6 0"/>',
  binoculars: '<circle cx="7" cy="16" r="3.6"/><circle cx="17" cy="16" r="3.6"/><path d="M10.6 15.4V9.6L9.4 5.2a1.4 1.4 0 0 0-1.4-1H6.8a1.4 1.4 0 0 0-1.4 1.1L3.6 13"/><path d="M13.4 15.4V9.6l1.2-4.4a1.4 1.4 0 0 1 1.4-1h1.2a1.4 1.4 0 0 1 1.4 1.1l1.8 7.7"/><path d="M10.6 11h2.8"/>',
  footsteps: '<ellipse cx="8" cy="8.5" rx="2.6" ry="4" transform="rotate(-10 8 8.5)"/><path d="M6.6 15.2h3.4v1.3a1.7 1.7 0 0 1-3.4 0Z"/><ellipse cx="16" cy="10.5" rx="2.6" ry="4" transform="rotate(10 16 10.5)"/><path d="M14.2 17.2h3.4v1.3a1.7 1.7 0 0 1-3.4 0Z"/>',
  bus: '<rect x="5" y="3.5" width="14" height="15" rx="3"/><path d="M5 11.5h14"/><path d="M8 18.5V21M16 18.5V21"/><circle cx="8.5" cy="15" r=".6"/><circle cx="15.5" cy="15" r=".6"/><path d="M9 6.5h6"/>',
  book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5Z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5Z"/><path d="M7 8h1.5M16 8h1.5"/>',
  ar: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M12 7.5l4 2.2v4.6l-4 2.2-4-2.2V9.7Z"/><path d="M8 9.7l4 2.3 4-2.3M12 12v4.5"/>',
  run: '<path d="M4 12h9"/><path d="M9.5 7.5L14 12l-4.5 4.5"/><path d="M15 4.5h3a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-3"/>',
  berry: '<circle cx="9" cy="15" r="4.5"/><circle cx="15.5" cy="13.5" r="4"/><path d="M11 10.5c0-3 1.5-5 4-6.5"/><path d="M15 4c1.6-.4 3.2.2 4 1.6-1.5.6-3 .3-4-1.6Z"/>',
  ball: '<circle cx="12" cy="12" r="8"/><path d="M6.2 6.6c3 2.3 8.6 8 11.4 11"/><path d="M17.8 6.6c-3 2.3-8.6 8-11.4 11"/><path d="M4 12h16"/>',
};

export function glyph(name, { size = 22 } = {}) {
  const k = { 'book.closed': 'book', pawprint: null }[name] ?? name;
  if (!k || !P[k]) return icon(name);
  const s = svg('svg', { class: 'icon p01-g', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
  s.innerHTML = P[k];
  return s;
}
