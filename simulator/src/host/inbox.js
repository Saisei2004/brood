// 通知（土台の通知の一覧）。iOS の通知センターの作法:
//   新しい順・アプリごとに重ねて束ねる（押すと広がる）・左へ払うと「あとで」「消去」、いっぱいに払うと消去（取り消せる）・
//   長押しでメニュー（既読・あとで・このアプリの通知の設定・消去）。押すとその小アプリのその画面・その記録を開く。
import { h, icon, pressable } from '../ui/dom.js';
import { emptyState } from '../ui/kit.js';
import { openMenu, showToast } from '../ui/overlays.js';
import { pushScreen } from './screen.js';
import { whenStr, hmStr } from './host.js';
import { openReminders, activeToday } from './remind.js';

const KIND_LABEL = { pc: 'PCから', make: '作成', remind: 'リマインダー' };

export function openInbox(host) {
  const st = host.stage;
  st.phone.layers.overlay.querySelector('.h-banner')?.remove();   // 一覧を開いたら上の帯は要らない
  const expanded = new Set();
  const more = h('button', { class: 'icon-btn glass', 'aria-label': 'その他' }, icon('ellipsis'));
  pressable(more, () => {
    const r = more.getBoundingClientRect(), pr = st.phone.layers.overlay.getBoundingClientRect(), k = pr.width / 402;
    openMenu(st.phone.layers.overlay, {
      x: (r.right - pr.left) / k, y: (r.bottom - pr.top) / k + 6, align: 'right',
      items: [
        { label: 'すべて既読にする', icon: 'check-check', onTap: () => { host.markAllRead(); } },
        host.order === 'app' ? { label: '時刻順に並べる', icon: 'list', onTap: () => { host.order = 'time'; scr.refresh(); } }
          : { label: 'アプリごとにまとめる', icon: 'layers', onTap: () => { host.order = 'app'; scr.refresh(); } },
        'sep',
        { label: '通知の設定', icon: 'bell', onTap: () => host.openSettings() },
      ],
    });
  });
  const scr = pushScreen(st.phone.layers.launcher, {
    title: '通知',
    sub: () => { const u = host.unread(); return u ? `未読${u}件` : 'すべて既読'; },
    right: [more],
    build: (scroll) => build(scroll),
    onClose: () => off(),
  });
  scr.kind = 'inbox';
  const off = host.on(() => scr.refresh());

  function build(scroll) {
    const now = host.now();
    // リマインダーへの入口（iOS のリマインダーの「今日」の行に倣う）
    const today = activeToday(host);
    scroll.append(h('div', { class: 'inset h-entry' },
      rowLink({ ic: 'clock', title: 'リマインダー', value: today ? `今日${today}件` : '', onTap: () => openReminders(host) })));

    const items = host.visible().sort((a, b) => b.t - a.t);
    const held = host.held();
    if (held.length) {
      const next = Math.min(...held.map((n) => n.held));
      scroll.append(h('p', { class: 'h-foot-note' }, icon('clock'), `通知の設定で${held.length}件を保留しています。${hmStr(next)}に届きます`));
    }
    if (!items.length) {
      scroll.append(emptyState({ iconName: 'bell', title: '通知がここに並びます', body: '小アプリの知らせ、リマインダー、作成の完了が届きます' }));
    } else if (host.order === 'time') {
      const box = h('div', { class: 'h-list' });
      for (const n of items) box.append(card(n, now));
      scroll.append(box);
    } else {
      // アプリごとに束ねる。束の並びは最新の通知の時刻の順
      const groups = new Map();
      for (const n of items) { const k = n.app; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); }
      const box = h('div', { class: 'h-list' });
      for (const [app, list] of groups) box.append(group(app, list, now));
      scroll.append(box);
    }
    const sn = host.snoozed().sort((a, b) => a.snooze - b.snooze);
    if (sn.length) {
      scroll.append(h('h2', { class: 'section-h h-sec' }, 'あとで'));
      const box = h('div', { class: 'inset' });
      for (const n of sn) {
        const row = h('button', { class: 'row h-snz', role: 'listitem', 'aria-label': `${host.appName(n.app)}、${n.text}、${hmStr(n.snooze)}にもう一度` },
          h('span', { class: 'lead' }, host.iconFor(n, 30)), h('span', { class: 'main' }, h('span', { class: 'title' }, n.text), h('span', { class: 'subtitle' }, `${host.appName(n.app)}・${hmStr(n.snooze)}にもう一度`)));
        pressable(row, () => host.openItem(n));
        box.append(row);
      }
      scroll.append(box);
    }
  }

  function rowLink({ ic, title, value, onTap }) {
    const r = h('button', { class: 'row', role: 'listitem' }, h('span', { class: 'lead sym h-graphite' }, icon(ic)), h('span', { class: 'main' }, h('span', { class: 'title' }, title)), value ? h('span', { class: 'value' }, value) : null, h('span', { class: 'chev' }, icon('chevron.right')));
    r.style.setProperty('--sep-left', '58px');
    pressable(r, onTap);
    return r;
  }

  function group(app, list, now) {
    const unread = list.filter((n) => !n.read).length;
    if (list.length === 1) return card(list[0], now);
    if (!expanded.has(app)) {
      // 重なった束: 一番新しい 1 件＋後ろに 2 枚の影。押すと広がる
      const top = card(list[0], now, { onTap: () => { expanded.add(app); scr.refresh(); }, stackCount: list.length - 1, stackUnread: unread - (list[0].read ? 0 : 1) });
      return h('div', { class: `h-stack ${list.length > 2 ? 'deep' : ''}`, dataset: { app } }, top);
    }
    const less = pressable(h('button', { class: 'h-less' }, '表示を減らす'), () => { expanded.delete(app); scr.refresh(); });
    const clear = pressable(h('button', { class: 'h-clear', 'aria-label': `${host.appName(app)}の通知をすべて消去` }, icon('xmark')), () => {
      const undo = host.dismiss(list.map((n) => n.id));
      showToast(st.phone.layers.overlay, { text: `${list.length}件の通知を消去しました`, iconName: 'trash', action: { label: '取り消す', onTap: undo } });
    });
    return h('div', { class: 'h-group', dataset: { app } }, h('div', { class: 'h-group-head' }, h('span', { class: 'h-group-name' }, host.appName(app)), less, clear), ...list.map((n) => card(n, now)));
  }

  /** 通知 1 件。左へ払うと「あとで」「消去」が出る */
  function card(n, now, o = {}) {
    const kind = KIND_LABEL[n.kind];
    const name = host.appName(n.app);
    const label = n.kind === 'remind' && n.app === 'host' ? 'リマインダー' : name;
    const body = h('div', { class: `h-note ${n.read ? 'read' : 'unread'}`, role: 'listitem', dataset: { id: n.id },
      'aria-label': `${n.read ? '' : '未読、'}${label}${kind && label !== kind ? `、${kind}` : ''}、${host.textOf(n)}、${whenStr(n.t, now)}${o.stackCount ? `、ほか${o.stackCount}件` : ''}` },
    host.iconFor(n, 38),
    h('span', { class: 'hn-main' },
      // 1 行目はアプリ名と時刻だけ。出どころ（PCから・作成・リマインダー）は本文の下の副文へ（CRITIQUE-r2）
      h('span', { class: 'hn-head' }, h('b', {}, label), h('span', { class: 'hn-time' }, whenStr(n.t, now)), n.read ? null : h('i', { class: 'hn-dot', 'aria-hidden': 'true' })),
      h('span', { class: `hn-text ${host.textOf(n) !== n.text ? 'hidden' : ''}` }, host.textOf(n)),
      kind && label !== kind ? h('span', { class: 'hn-src' }, kind) : null,
      o.stackCount ? h('span', { class: 'hn-more' }, `ほか${o.stackCount}件${o.stackUnread > 0 ? `（未読${o.stackUnread}）` : ''}`) : null));
    const later = h('button', { class: 'h-act', 'aria-label': 'あとで' }, icon('clock'), h('span', {}, 'あとで'));
    const del = h('button', { class: 'h-act', 'aria-label': '消去' }, icon('xmark'), h('span', {}, '消去'));
    const wrap = h('div', { class: 'h-swipe', dataset: { app: n.app, kind: n.kind } }, h('div', { class: 'h-acts' }, later, del), body);
    pressable(later, () => laterMenu(later, [n.id]));
    pressable(del, () => remove([n.id]));
    pressable(body, () => {
      if (wrap.classList.contains('open')) { setX(0, true); wrap.classList.remove('open'); return; }
      if (o.onTap) return o.onTap();
      host.openItem(n);
    }, { longPress: () => menu(n, body) });
    swipe(wrap, body, [n.id]);
    return wrap;

    function setX(x, anim) { body.style.transition = anim ? 'transform var(--dur-spring-snappy) var(--ease-spring-snappy)' : 'none'; body.style.transform = x ? `translateX(${x}px)` : ''; wrap.style.setProperty('--reveal', `${Math.min(1, -x / 150)}`); }
  }

  function swipe(wrap, body, ids) {
    let x0 = null, y0 = 0, dx = 0, base = 0, horiz = false;
    const k = () => (st.phone.phone.getBoundingClientRect().width / 402) || 1;
    const set = (x, anim) => { body.style.transition = anim ? 'transform var(--dur-spring-snappy) var(--ease-spring-snappy)' : 'none'; body.style.transform = x ? `translateX(${x}px)` : ''; wrap.style.setProperty('--reveal', `${Math.min(1, -x / 150)}`); };
    body.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; dx = 0; horiz = false; base = wrap.classList.contains('open') ? -158 : 0; });
    body.addEventListener('pointermove', (e) => {
      if (x0 == null) return;
      const ddx = (e.clientX - x0) / k(), ddy = (e.clientY - y0) / k();
      if (!horiz && Math.abs(ddx) > 10 && Math.abs(ddx) > Math.abs(ddy)) horiz = true;
      if (!horiz) return;
      dx = ddx;
      const x = Math.min(0, base + dx);
      set(x < -230 ? -230 - (Math.abs(x) - 230) * 0.3 : x, false);
      wrap.classList.toggle('full', base + dx < -230);
    });
    const end = () => {
      if (x0 == null) return;
      x0 = null;
      if (!horiz) return;
      const x = base + dx;
      wrap.classList.remove('full');
      if (x < -230) { set(-420, true); setTimeout(() => remove(ids), 180); return; }
      if (x < -50) { set(-158, true); wrap.classList.add('open'); }
      else { set(0, true); wrap.classList.remove('open'); }
    };
    body.addEventListener('pointerup', end);
    body.addEventListener('pointercancel', end);
  }

  function remove(ids) {
    const undo = host.dismiss(ids);
    showToast(st.phone.layers.overlay, { text: '通知を消去しました', iconName: 'trash', action: { label: '取り消す', onTap: undo } });
  }

  function laterMenu(anchor, ids) {
    const r = anchor.getBoundingClientRect(), pr = st.phone.layers.overlay.getBoundingClientRect(), k = pr.width / 402;
    openMenu(st.phone.layers.overlay, { x: (r.right - pr.left) / k, y: (r.bottom - pr.top) / k + 6, align: 'right', head: 'もう一度知らせる時刻', items: laterItems(ids) });
  }
  function laterItems(ids) {
    const now = host.now();
    const at = (hh) => { const d = new Date(now); if (d.getHours() >= hh) d.setDate(d.getDate() + 1); d.setHours(hh, 0, 0, 0); return d.getTime(); };
    const tonight = at(21), morning = at(8);
    const done = (until) => { host.snooze(ids, until); showToast(st.phone.layers.overlay, { text: `${hmStr(until)}にもう一度知らせます`, iconName: 'clock' }); };
    return [
      { label: '1時間後', icon: 'clock', onTap: () => done(now + 3600000) },
      tonight - now > 3600000 * 1.5 ? { label: `今夜（${hmStr(tonight)}）`, icon: 'moon', onTap: () => done(tonight) } : null,
      { label: `明日の朝（${hmStr(morning)}）`, icon: 'sunrise', onTap: () => done(morning) },
    ].filter(Boolean);
  }

  function menu(n, el) {
    const r = el.getBoundingClientRect(), pr = st.phone.layers.overlay.getBoundingClientRect(), k = pr.width / 402;
    openMenu(st.phone.layers.overlay, {
      lift: el, x: (r.left - pr.left) / k + 16, y: (r.bottom - pr.top) / k + 8,
      items: [
        n.read ? { label: '未読にする', icon: 'circle', onTap: () => host.markRead([n.id], false) } : { label: '既読にする', icon: 'check', onTap: () => host.markRead([n.id]) },
        ...laterItems([n.id]).map((it) => ({ ...it, label: `あとで: ${it.label}` })),
        'sep',
        n.app !== 'host' && n.app !== 'budget_wip' ? { label: `${host.appName(n.app)}の通知の設定`, icon: 'bell', onTap: () => host.openSettings(n.app) } : null,
        { label: '消去', icon: 'trash', destructive: true, onTap: () => remove([n.id]) },
      ].filter(Boolean),
    });
  }
  return scr;
}
