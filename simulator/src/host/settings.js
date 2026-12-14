// アプリごとの通知の設定（土台が持つ。小アプリの中に同じ設定を作らない）。iOS の 設定 > 通知 > アプリ の作法:
//   一覧（アプリと今の設定の要約）→ アプリ（通知を許可・受け取る時間帯・届け方）。
import { h, icon, pressable } from '../ui/dom.js';
import { toggle } from '../ui/kit.js';
import { pushScreen } from './screen.js';
import { SLOTS, SUMMARY_TIMES } from './host.js';

export function prefText(p) {
  if (!p.on) return 'オフ';
  const parts = [];
  if (p.slots?.length) parts.push(`${p.slots.join('・')}だけ`);
  parts.push(p.summary ? `まとめて（${SUMMARY_TIMES.join('・')}）` : parts.length ? '' : 'すぐに届ける');
  return parts.filter(Boolean).join('・');
}

export function openNotifySettings(host, appId = null) {
  const st = host.stage;
  if (appId) return openApp(host, appId);
  const scr = pushScreen(st.phone.layers.launcher, {
    title: '通知の設定', grouped: true,
    build: (scroll) => {
      const apps = st.apps.filter((a) => a.def);
      const box = h('div', { class: 'inset' });
      for (const a of apps) {
        const p = host.pref(a.id);
        const r = h('button', { class: 'row h-app-row', role: 'listitem', dataset: { app: a.id }, 'aria-label': `${a.name}、${prefText(p)}` },
          h('span', { class: 'lead' }, host.iconFor({ app: a.id }, 30)),
          h('span', { class: 'main' }, h('span', { class: 'title' }, a.name), h('span', { class: `subtitle ${p.on ? '' : 'off'}` }, prefText(p))),
          h('span', { class: 'chev' }, icon('chevron.right')));
        r.style.setProperty('--sep-left', '60px');
        pressable(r, () => openApp(host, a.id));
        box.append(r);
      }
      scroll.append(h('h2', { class: 'section-h h-sec' }, '小アプリ'), box,
        h('p', { class: 'section-f' }, 'リマインダーは、ここの設定に関係なく決めた時刻に届きます'));
    },
    onClose: () => off(),
  });
  const off = host.on(() => scr.refresh());
  return scr;
}

function openApp(host, appId) {
  const st = host.stage;
  const a = host.findApp(appId);
  const scr = pushScreen(st.phone.layers.launcher, {
    title: a?.name || appId, grouped: true,
    build: (scroll) => {
      const p = host.pref(appId);
      const sw = toggle({ checked: p.on, label: '通知を許可', onChange: (v) => { p.on = v; host.changed(); scr.refresh(); } });
      scroll.append(h('div', { class: 'inset' }, h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, '通知を許可')), sw)));
      if (!p.on) { scroll.append(h('p', { class: 'section-f' }, `${a?.name || ''}の通知は届きません。通知の一覧にも積みません`)); return; }
      const check = (on) => (on ? h('span', { class: 'h-tick' }, icon('check')) : h('span', { class: 'h-tick' }));
      const opt = (label, sub, on, fn) => { const r = h('button', { class: 'row', role: 'listitem', 'aria-pressed': String(on) }, h('span', { class: 'main' }, h('span', { class: 'title' }, label), sub ? h('span', { class: 'subtitle' }, sub) : null), check(on)); pressable(r, () => { fn(); host.changed(); scr.refresh(); }); return r; };
      const any = !p.slots?.length;
      scroll.append(h('h2', { class: 'section-h h-sec' }, '受け取る時間帯'), h('div', { class: 'inset' },
        opt('いつでも', null, any, () => { p.slots = null; }),
        ...Object.entries(SLOTS).map(([k, [a0, a1]]) => opt(k, `${a0}:00〜${a1}:00`, !any && p.slots.includes(k), () => {
          const set = new Set(p.slots || []); set.has(k) ? set.delete(k) : set.add(k);
          p.slots = set.size ? Object.keys(SLOTS).filter((s) => set.has(s)) : null;
        }))),
      h('p', { class: 'section-f' }, '時間帯の外に来た通知は、次の時間帯の始めに届きます'));
      scroll.append(h('h2', { class: 'section-h h-sec' }, '届け方'), h('div', { class: 'inset' },
        opt('すぐに届ける', null, !p.summary, () => { p.summary = false; }),
        opt('まとめて届ける', `${SUMMARY_TIMES.join('と')}に1回ずつ`, !!p.summary, () => { p.summary = true; })));
    },
    onClose: () => off(),
  });
  const off = host.on(() => scr.refresh());
  return scr;
}
