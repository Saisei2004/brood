// p06 ひび帳: 振り返り（T12）。カレンダー（週の帯⇔月）・時刻順の記録・1 年前の今日・今週のまとめへの入口・記録を読む画面。
import { claim } from '../../../ext/p06/claim.js';
import { h, icon, pressable, rc, photoImg, metaLine, menuAt, deleteEntry, toggleStar, ensureLock, renderBody, firstPhoto, attachmentsOf, T, A, J } from './common.js';
import { section, emptyState, button, segment } from '../../../../ui/kit.js';
import { openDialog } from '../../../../ui/overlays.js';
import { runQuery, queryTable } from '../../_shared.js';
import { dayKey, keyToMs, jDate, dayLabel, hm, entryTitle, entryExcerpt, getEntry, WEATHER, moodOf, stats } from '../../../ext/p06/journal.js';

const W = '月火水木金土日'; // 週は月曜から（今日が日曜でも、その週の記録が帯に並ぶ）
const dow = (d) => (d.getDay() + 6) % 7;
const bump = (rt) => { J(rt).ver = (J(rt).ver || 0) + 1; };
/** J の変化（選んだ日・月・開閉）と表の変化で描き直す */
function redrawOn(c, draw) { let v = J(c.rt).ver; c.live(() => { const n = J(c.rt).ver; if (n !== v) { v = n; draw(); } }); c.onData(draw); }

// ---------- カレンダー（T12 の上部。既定は週の帯、押すと月に広がる） ----------
claim('ui.calendar', {
  render(item, c) {
    ensureLock(c);
    const rt = c.rt, s = J(rt);
    if (s.calOpen == null) s.calOpen = item.mode === 'month';
    const box = h('section', { class: 'section p06-cal' });
    const draw = () => {
      const rows = runQuery(c, item.source) || [];
      const marks = new Set(rows.map((r) => r.local_date));
      const now = rt.now(), today = dayKey(now);
      const focus = s.focus || s.day || today;
      const f = new Date(keyToMs(focus));
      const open = !!s.calOpen;
      const cells = [];
      let start, n;
      if (open) { const first = new Date(f.getFullYear(), f.getMonth(), 1); start = new Date(first); start.setDate(1 - dow(first)); n = Math.ceil((dow(first) + new Date(f.getFullYear(), f.getMonth() + 1, 0).getDate()) / 7) * 7; }
      else { start = new Date(f); start.setDate(f.getDate() - dow(f)); n = 7; }
      for (let i = 0; i < n; i++) {
        const d = new Date(start); d.setDate(start.getDate() + i);
        const k = dayKey(d.getTime());
        const out = open && d.getMonth() !== f.getMonth();
        const future = k > today;
        const cell = h('button', {
          class: `p06-d ${k === today ? 'today' : ''} ${k === s.day ? 'sel' : ''} ${marks.has(k) ? 'has' : ''} ${out ? 'out' : ''} ${future ? 'future' : ''}`,
          'aria-label': `${jDate(d.getTime())}${marks.has(k) ? '、記録あり' : ''}${k === today ? '、今日' : ''}`, 'aria-pressed': String(k === s.day),
        }, h('span', { class: 'n num' }, String(d.getDate())), h('i', { 'aria-hidden': 'true' }));
        pressable(cell, () => { s.day = s.day === k ? null : k; s.focus = k; bump(rt); });
        cells.push(cell);
      }
      const label = open ? `${f.getFullYear()}年${f.getMonth() + 1}月` : weekLabel(start);
      const shift = (dir) => { const d = new Date(f); if (open) d.setMonth(d.getMonth() + dir, 1); else d.setDate(d.getDate() + dir * 7); s.focus = dayKey(d.getTime()); bump(rt); };
      const showingToday = open ? f.getFullYear() === new Date(now).getFullYear() && f.getMonth() === new Date(now).getMonth() : cells.some((x) => x.classList.contains('today'));
      const toggle = pressable(h('button', { class: 'p06-cal-title', 'aria-expanded': String(open), 'aria-label': `${label}。${open ? '週の表示にする' : '月の表示にする'}` }, h('span', {}, label), icon(open ? 'chevron.up' : 'chevron.down')), () => { s.calOpen = !open; bump(rt); });
      const todayBtn = showingToday && !s.day ? null : pressable(h('button', { class: 'p06-chipbtn' }, '今日'), () => { s.focus = null; s.day = null; bump(rt); });
      const nav = (ic, dir, a) => pressable(h('button', { class: 'p06-iconbtn', 'aria-label': a }, icon(ic)), () => shift(dir));
      const st = [...rt.nodes.values()].find((x) => x.cfg.type === 'proc.aggregate' && x.cfg.op !== 'group')?.out;
      // 自分の記録が 3 日たまるまでは日数を出さない（見本は数えない。途切れても責めない §5.15）
      const foot = st?.days >= 3 ? h('div', { class: 'p06-cal-foot' }, h('span', {}, st.value >= 2 ? `${st.value}日続けて書いています` : ''), h('span', { class: 'num' }, `記録した日 ${st.days}日`)) : null;
      rc(box, h('div', { class: 'p06-cal-card' },
        h('div', { class: 'p06-cal-head' }, toggle, h('span', { class: 'sp' }), todayBtn, nav('chevron.left', -1, open ? '前の月' : '前の週'), nav('chevron.right', 1, open ? '次の月' : '次の週')),
        h('div', { class: 'p06-cal-grid', role: 'grid' }, ...[...W].map((w, i) => h('div', { class: `wd ${i === 6 ? 'sun' : ''}` }, w)), ...cells),
        foot));
    };
    draw();
    redrawOn(c, draw);
    return box;
  },
});
function weekLabel(start) { const a = new Date(start), b = new Date(start); b.setDate(a.getDate() + 6); return a.getMonth() === b.getMonth() ? `${a.getFullYear()}年${a.getMonth() + 1}月` : `${a.getMonth() + 1}月〜${b.getMonth() + 1}月`; }

// ---------- 記録の並び（T12 の下部）。1 年前の今日のカード（style: cards）とゴミ箱もここ ----------
claim('ui.list', {
  render(item, c) {
    ensureLock(c);
    const box = h('div', { class: 'p06-list' });
    const draw = () => {
      const table = queryTable(item.source);
      if (table !== T) { rc(box, emptyState({ iconName: 'tray', title: '項目はまだありません' })); return; }
      if (item._trash) { rc(box, ...trash(c)); return; }
      const rows = runQuery(c, item.source) || [];
      rc(box, ...(item.style === 'cards' ? yearCards(c, item, rows) : timeline(c, item, rows)));
    };
    draw();
    redrawOn(c, draw);
    return box;
  },
});

function item_(c, e, tap, { mixed = false } = {}) {
  const rt = c.rt;
  const ph = firstPhoto(rt, e.id);
  const title = entryTitle(e) || (attachmentsOf(rt, e.id, 'audio').length ? '声の記録' : '（本文なし）');
  const ex = entryExcerpt(e);
  const m = moodOf(e.mood);
  // 付属は場所・天気の 2 つだけ。星は題名の横の小さな塗りの記号、気分は写真の左下に記号だけ（J3）。「見本」は自分の記録と混ざる時だけ（C14）
  const thumb = ph ? h('span', { class: 'p06-thumb-w' }, photoImg(ph.file, { size: 132, cls: 'p06-thumb', alt: '' }), m ? h('span', { class: 'p06-thumb-mood', 'aria-label': `気分、${m.label}` }, icon(m.icon)) : null) : null;
  const el = h('button', { class: `p06-item ${e.status === 'draft' ? 'draft' : ''}`, role: 'listitem', dataset: { rowId: e.id }, 'aria-label': `${hm(e.occurred_at)}、${title}${e.starred ? '、星付き' : ''}${ex ? '。' + ex.slice(0, 40) : ''}` },
    h('span', { class: 'p06-time num' }, hm(e.occurred_at)),
    h('span', { class: 'p06-main' }, h('span', { class: 'p06-title' }, title, e.starred ? h('span', { class: 'p06-star', 'aria-hidden': 'true' }, icon('star.fill')) : null), ex ? h('span', { class: 'p06-ex' }, ex) : null,
      metaLine(rt, e, { audio: false, mood: false, star: false, sample: mixed })),
    thumb);
  pressable(el, () => c.exec(e.status === 'draft' ? 'go:editor' : tap, { row: e }), {
    longPress: (ev) => menuAt(c, ev, [
      { label: e.starred ? '星を外す' : '星を付ける', icon: 'star', onTap: () => toggleStar(c, e) },
      { label: '編集', icon: 'pencil', onTap: () => c.exec('go:editor', { row: e }) },
      'sep',
      { label: '削除', icon: 'trash', destructive: true, onTap: () => deleteEntry(c, e.id) },
    ]),
  });
  return el;
}

function timeline(c, item, rows) {
  const rt = c.rt, s = J(rt), now = rt.now();
  const out = [];
  const samples = rows.filter((r) => r.sample).length;
  const mixed = samples > 0 && samples < rows.length;
  // 見本の帯は footnote の 1 行。× で閉じられ、2 回閉じたらもう出さない（06-10）
  const closed = Number(localStorage.getItem('p06.sampleNoteClosed') || 0);
  if (samples && !s.hideSampleNote && !s.day && closed < 2) {
    out.push(h('div', { class: 'p06-note', role: 'note' },
      h('span', { class: 't' }, `見本の記録${samples}件を表示中`),
      pressable(h('button', { class: 'p06-link' }, '見本を削除'), () => removeSamples(c, samples)),
      pressable(h('button', { class: 'p06-note-x', 'aria-label': '見本の案内を閉じる' }, icon('xmark')), () => { localStorage.setItem('p06.sampleNoteClosed', String(closed + 1)); s.hideSampleNote = true; bump(rt); })));
  }
  let list = rows;
  if (s.day) {
    list = rows.filter((r) => r.local_date === s.day);
    const head = h('div', { class: 'p06-dayhead' }, h('h2', { class: 'section-h' }, `${jDate(keyToMs(s.day), { year: new Date(keyToMs(s.day)).getFullYear() !== new Date(now).getFullYear() })}の記録`),
      pressable(h('button', { class: 'p06-link' }, 'すべて表示'), () => { s.day = null; bump(rt); }));
    out.push(head);
    // 選んだ日の記録が画面の外にならないように、見出しが見える所まで送る
    if (s.scrolledDay !== s.day) {
      s.scrolledDay = s.day;
      requestAnimationFrame(() => { const sc = head.closest('.scroll'); if (!sc) return; const y = head.getBoundingClientRect().top - sc.getBoundingClientRect().top; const k = sc.getBoundingClientRect().height / sc.clientHeight || 1; const top = y / k + sc.scrollTop; if (top > sc.clientHeight * 0.55) sc.scrollTo({ top: top - sc.clientHeight * 0.3, behavior: 'smooth' }); });
    }
    if (!list.length) {
      const at = keyToMs(s.day) + 20 * 3600000;
      out.push(h('div', { class: 'p06-dayempty' }, h('div', { class: 't' }, s.day > dayKey(now) ? 'まだ来ていない日です' : 'この日の記録はありません'),
        s.day > dayKey(now) ? null : button({ label: 'この日の記録を書く', iconName: 'square.and.pencil', variant: 'secondary', onTap: () => c.exec('go:editor', { at: Math.min(at, now) }) })));
      return out;
    }
    out.push(section(h('div', { class: 'inset', role: 'list' }, list.map((e) => item_(c, e, item.tap, { mixed })))));
    return out;
  }
  if (!list.length) {
    out.push(emptyState({ iconName: 'book', title: '記録がここに並びます', body: '書いた日にカレンダーの印が付きます', action: { label: item.empty || '最初の記録を書く', onTap: () => c.exec('go:editor') } }));
    return out;
  }
  const groups = new Map();
  for (const e of list.slice(0, 80)) { const k = e.status === 'draft' ? 'draft' : e.local_date; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  for (const [k, es] of groups) {
    const head = k === 'draft' ? '書きかけ' : dayLabel(k, now);
    const sub = k !== 'draft' && /^今日|^昨日/.test(head) ? jDate(keyToMs(k)) : null;
    out.push(h('section', { class: 'section p06-group' },
      h('h2', { class: 'section-h' }, head, sub ? h('span', { class: 'p06-h-sub' }, sub) : null),
      h('div', { class: 'inset', role: 'list' }, es.map((e) => item_(c, e, item.tap, { mixed })))));
  }
  return out;
}

function removeSamples(c, n) {
  openDialog(c.view.overlay, {
    title: '見本の記録を削除しますか？',
    message: `見本の${n}件と、その写真・音声を削除します。自分で書いた記録は残ります。`,
    buttons: [{ label: 'キャンセル', role: 'cancel' }, {
      label: '削除', role: 'destructive', onTap: () => {
        const rt = c.rt;
        const ids = rt.db.all(`SELECT id FROM "${T}" WHERE sample = 1`).map((r) => r.id);
        for (const id of ids) { for (const a of attachmentsOf(rt, id)) rt.db.remove(A, a.id, { soft: false }); rt.db.remove(T, id, { soft: false }); }
        J(rt).hideSampleNote = true; bump(rt);
      },
    }],
  });
}

/** 1 年前の今日: 年ごとの大きなカード（写真が大きく、本文の最初の 3 行） */
function yearCards(c, item, rows) {
  const rt = c.rt;
  if (!rows.length) return [emptyState({ iconName: 'calendar', title: '過去の同じ日の記録はありません', body: '1年続けると、ここに去年の今日が出ます' })];
  const nowY = new Date(rt.now()).getFullYear();
  return [notifyAsk(c), ...rows.map((e) => {
    const y = new Date(e.occurred_at).getFullYear();
    const ph = firstPhoto(rt, e.id);
    const card = h('button', { class: 'p06-yc', 'aria-label': `${nowY - y}年前、${jDate(e.occurred_at, { year: true })}。${entryTitle(e)}` },
      ph ? photoImg(ph.file, { size: 640, ratio: 0.56, cls: 'p06-yc-img', alt: '' }) : null,
      h('span', { class: 'p06-yc-body' },
        h('span', { class: 'p06-yc-k' }, `${nowY - y}年前`, h('span', { class: 'p06-yc-d' }, jDate(e.occurred_at, { year: true }))),
        h('span', { class: 'p06-yc-t' }, entryTitle(e)),
        h('span', { class: 'p06-yc-x' }, entryExcerpt(e)),
        metaLine(rt, e, { draft: false })));
    pressable(card, () => c.exec(item.tap, { row: e }));
    return h('section', { class: 'section' }, card);
  })];
}
/** 「1年前の今日」を初めて開いた時に、毎朝の通知を聞く（既定はオフ。§5.8・06-3）。決めたら出さない */
function notifyAsk(c) {
  const rt = c.rt, s = J(rt), k = 'on_this_day_notify';
  if (!(k in (rt.def.settings || {})) || rt.settings[k] || s.otdAsked || localStorage.getItem('p06.otdAsked')) return null;
  const done = () => { s.otdAsked = true; localStorage.setItem('p06.otdAsked', '1'); bump(rt); };
  const on = () => { rt.settings[k] = true; rt.emitLocal('settings', rt.settings); done(); };
  const gate = c.view.perms;
  return h('section', { class: 'section' }, h('div', { class: 'inset p06-ask' },
    h('div', { class: 'p06-ask-t' }, '毎朝、1年前の今日を知らせますか？'),
    h('div', { class: 'p06-ask-s' }, '中身は通知に出さず「1年前の記録があります」とだけ知らせます。設定でいつでも変えられます。'),
    h('div', { class: 'p06-ask-a' },
      button({ label: '今はしない', variant: 'tertiary', onTap: done }),
      button({ label: '知らせる', variant: 'secondary', onTap: () => (gate && rt.perm.notifications !== true ? gate.request('notifications', { after: on }) : on()) }))));
}

function trash(c) {
  const rt = c.rt;
  const rows = rt.db.all(`SELECT * FROM "${T}" WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`, [], T);
  if (!rows.length) return [emptyState({ iconName: 'trash', title: '最近削除した記録はありません', body: '削除した記録は30日間ここに残ります' })];
  return [section(h('div', { class: 'inset', role: 'list' }, rows.map((e) => {
    const el = h('button', { class: 'p06-item', role: 'listitem' }, h('span', { class: 'p06-time num' }, jDate(e.occurred_at, { week: false })),
      h('span', { class: 'p06-main' }, h('span', { class: 'p06-title' }, entryTitle(e) || '（本文なし）'), h('span', { class: 'p06-ex' }, `あと${Math.max(1, 30 - Math.floor((rt.now() - e.deleted_at) / 86400000))}日で完全に削除されます`)));
    pressable(el, (ev) => menuAt(c, ev, [
      { label: '元に戻す', icon: 'arrow.uturn.backward', onTap: () => rt.db.update(T, e.id, { deleted_at: null }) },
      { label: 'すぐに削除', icon: 'trash', destructive: true, onTap: () => openDialog(c.view.overlay, { title: 'この記録を削除しますか？', message: 'この操作は取り消せません', buttons: [{ label: 'キャンセル', role: 'cancel' }, { label: '削除', role: 'destructive', onTap: () => { for (const a of attachmentsOf(rt, e.id)) rt.db.remove(A, a.id, { soft: false }); rt.db.remove(T, e.id, { soft: false }); } }] }) },
    ]));
    return el;
  })), { footer: '押すと、元に戻すか、すぐに削除するかを選べます。' })];
}

// ---------- カード: 入口（1 年前の今日・今週のまとめ）と、記録を読む画面の本体 ----------
claim('ui.card', {
  render(item, c) {
    ensureLock(c);
    if (item.kind === 'ai') return aiCard(item, c);
    if (item.kind === 'numbers') return statsView(item, c);
    if (item.kind === 'header' && item.source) return reader(item, c);
    const box = h('div');
    const draw = () => rc(box, teaser(item, c) || '');
    draw();
    redrawOn(c, draw);
    return box;
  },
});

/** 入口（1 年前の今日・今週のまとめ）は 1 枚の段に 2 行でまとめる（J2）。最初の入口がまとめて描き、後の入口は何も描かない */
function teaser(item, c) {
  const rt = c.rt;
  if (J(rt).day) return null; // 日を選んでいる間は、その日の記録をカレンダーのすぐ下に出す
  const sd = rt.def.screens?.[c.view?.screen?.name] || Object.values(rt.def.screens || {}).find((x) => (x.body || []).includes(item));
  const all = (sd?.body || []).filter((b) => b.type === 'ui.card' && b.kind === 'header' && !b.source && (!b.when || c.val(`\${${b.when}}`)));
  if (all.length > 1 && all[0] !== item && all.includes(item)) return null;
  const rows = (all.length > 1 && all.includes(item) ? all : [item]).map((it) => teaserRow(it, c)).filter(Boolean);
  if (!rows.length) return null;
  return h('section', { class: 'section p06-tz-sec' }, h('div', { class: 'inset', role: 'list' }, rows));
}
function teaserRow(item, c) {
  const rt = c.rt, tap = String(item.tap || '');
  let lead, sub;
  if (/on_this_day/.test(tap)) {
    const rows = rt.nodes.get('on_this_day')?.out.rows || [];
    if (!rows.length) return null;
    const e = rows[0], ph = rows.map((r) => firstPhoto(rt, r.id)).find(Boolean);
    lead = ph ? photoImg(ph.file, { size: 120, cls: 'p06-tz-img', alt: '' }) : h('span', { class: 'p06-tz-ic' }, icon('calendar'));
    const y = new Date(rt.now()).getFullYear() - new Date(e.occurred_at).getFullYear();
    sub = `${y}年前「${entryTitle(e).slice(0, 18)}」${rows.length > 1 ? `ほか${rows.length - 1}件` : ''}`;
  } else if (/stats/.test(tap)) {
    const y = new Date(rt.now()).getFullYear(), st = stats(rt, { year: y });
    if (st.days < 3) return null;
    lead = h('span', { class: 'p06-tz-ic' }, icon('calendar-days'));
    sub = `${y}年は${st.days}日${st.places[0] ? `・よく行った場所 ${st.places[0].name}` : ''}`;
  } else {
    const from = dayKey(rt.now() - 6 * 86400000);
    const n = rt.db.all(`SELECT COUNT(*) AS n FROM "${T}" WHERE deleted_at IS NULL AND status = 'saved' AND local_date >= ?`, [from])[0].n;
    if (!n) return null;
    lead = h('span', { class: 'p06-tz-ic' }, icon('text-quote'));
    sub = `この7日間の${n}件をまとめます`;
  }
  const el = h('button', { class: 'p06-tz', role: 'listitem', 'aria-label': `${item.title}。${sub}` }, lead, h('span', { class: 'p06-tz-m' }, h('span', { class: 'p06-tz-t' }, item.title), h('span', { class: 'p06-tz-s' }, sub)), h('span', { class: 'chev' }, icon('chevron.right')));
  pressable(el, () => c.exec(item.tap));
  return el;
}

/** 記録を読む（詳細）。先頭の写真・日付・場所/天気/気分・題名・本文・タグ・星と削除 */
function reader(item, c) {
  const rt = c.rt;
  const box = h('article', { class: 'p06-reader' });
  const draw = () => {
    const e = (runQuery(c, item.source) || [])[0] || getEntry(rt, c.scope.row?.id);
    if (!e || e.deleted_at) { rc(box, emptyState({ iconName: 'trash', title: 'この記録は削除されました' })); return; }
    const ph = firstPhoto(rt, e.id);
    const m = moodOf(e.mood);
    const facts = [
      e.place?.name ? h('span', { class: 'f' }, icon('mappin'), e.place.name) : null,
      e.weather?.c ? h('span', { class: 'f' }, icon(WEATHER[e.weather.c]?.icon || 'cloud'), `${WEATHER[e.weather.c]?.label ?? ''} ${e.weather.t}℃`) : null,
      m ? h('span', { class: 'f' }, icon(m.icon), m.label) : null,
    ].filter(Boolean);
    rc(box, 
      ph ? h('div', { class: 'p06-hero' }, photoImg(ph.file, { size: 804, ratio: 0.72, alt: '記録の写真' })) : h('div', { class: 'p06-hero-pad' }),
      h('header', { class: 'p06-r-head' },
        h('div', { class: 'p06-r-date' }, jDate(e.occurred_at, { year: new Date(e.occurred_at).getFullYear() !== new Date(rt.now()).getFullYear() }), h('span', { class: 'p06-r-time num' }, hm(e.occurred_at))),
        facts.length ? h('div', { class: 'p06-r-facts' }, facts) : null,
        e.sample ? h('div', { class: 'p06-r-sample' }, '見本の記録です') : null),
      e.title ? h('h1', { class: 'p06-r-title' }, e.title) : null,
      h('div', { class: 'p06-r-body' }, renderBody(e.body)),
      (e.tags || []).length ? h('div', { class: 'p06-r-tags' }, e.tags.map((t) => h('span', { class: 'p06-tag' }, `#${t}`))) : null,
      links(c, e));
  };
  draw();
  c.onData(draw);
  return box;
}
/** 記録を読む画面の最後に置く操作（星・削除）。写真・声・要約の後に来るよう、要約のカードの後ろに付ける */
function entryActions(c, e) {
  if (!e || e.deleted_at) return null;
  const past = e.status === 'saved' && e.local_date < dayKey(c.rt.now());
  return section(h('div', { class: 'inset' },
    past ? rowBtn('square.and.pencil', 'この記録に続けて今日書く', () => c.exec('go:editor', { link: e.id })) : null,
    rowBtn('star', e.starred ? '星を外す' : '星を付ける', () => toggleStar(c, e), e.starred ? 'on' : ''),
    rowBtn('trash', 'この記録を削除', () => deleteEntry(c, e.id, { after: () => c.exec('back') }), 'danger')), { cls: 'p06-r-acts' });
}
/** つながり（personas/06 S6-3）: この記録が続きを書いた元の記録と、この記録の続きとして書いた記録 */
function links(c, e) {
  const rt = c.rt, nowY = new Date(rt.now()).getFullYear();
  const to = (e.links || []).map((id) => getEntry(rt, id)).filter((x) => x && !x.deleted_at);
  const from = rt.db.all(`SELECT * FROM "${T}" WHERE deleted_at IS NULL AND status = 'saved' AND links LIKE ?`, [`%"${e.id}"%`], T);
  if (!to.length && !from.length) return null;
  const row = (x, kind) => {
    const y = new Date(x.occurred_at).getFullYear();
    const when = jDate(x.occurred_at, { year: y !== nowY });
    return pressable(h('button', { class: 'row p06-link-row', role: 'listitem', 'aria-label': `${kind}、${when}、${entryTitle(x)}` },
      h('span', { class: 'lead sym' }, icon(kind === '続きを書いた元の記録' ? 'arrow.uturn.backward' : 'arrow-right')),
      h('span', { class: 'main' }, h('span', { class: 'title' }, entryTitle(x) || '（本文なし）'), h('span', { class: 'subtitle' }, `${kind === '続きを書いた元の記録' ? '元の記録' : '続き'}・${when}`)),
      h('span', { class: 'chev' }, icon('chevron.right'))), () => c.exec('go:entry', { row: x }));
  };
  return h('section', { class: 'section p06-r-links' }, h('h2', { class: 'section-h' }, 'つながり'),
    h('div', { class: 'inset', role: 'list' }, ...to.map((x) => row(x, '続きを書いた元の記録')), ...from.map((x) => row(x, 'この記録の続き'))));
}
function rowBtn(ic, label, onTap, cls = '') { return pressable(h('button', { class: `row action p06-rowbtn ${cls}` }, h('span', { class: 'lead sym' }, icon(ic)), h('span', { class: 'main' }, h('span', { class: 'title' }, label))), onTap); }

// ---------- AI のカード（問いかけ・要約・週のまとめ）。出どころ（端末内）と、直す道（違う・隠す）を必ず付ける ----------
function aiCard(item, c) {
  const rt = c.rt;
  const m = /\$\{\s*([a-z_][a-z0-9_]*)\.result/.exec(String(item.text || ''));
  const node = m && rt.nodes.get(m[1]);
  const box = h('div', { class: 'p06-ai-wrap' });
  if (!node) return box;
  const o = node.out;
  const role = Object.keys(node.cfg.output || {})[0];
  let last = '';
  const draw = () => {
    const ent = role === 'digest' ? getEntry(rt, c.scope.row?.id) : null;
    const key = `${o.state}|${o.for}|${JSON.stringify(o.result)?.length}|${J(rt).ver}|${c.scope.row?.id}|${ent?.starred}|${ent?.deleted_at}`;
    if (key === last) return; last = key;
    rc(box, ...(role === 'question' ? question(c, node) : role === 'digest' ? [...digest(c, node, item), entryActions(c, ent)] : role === 'lines' ? weekly(c, node, item) : []));
  };
  draw();
  c.live(draw);
  return box;
}
const src = () => h('div', { class: 'p06-ai-src' }, icon('smartphone'), '端末内で推定');
function aiShell(title, body, { onClose } = {}) {
  return h('section', { class: 'section' }, h('div', { class: 'p06-ai' },
    h('div', { class: 'p06-ai-h' }, h('span', {}, title), onClose ? pressable(h('button', { class: 'p06-iconbtn sm', 'aria-label': '閉じる' }, icon('xmark')), onClose) : null),
    ...body));
}
function question(c, node) {
  const o = node.out, rt = c.rt;
  if (o.state === 'unavailable') return [];
  if (o.state === 'running') return [aiShell('問いかけ', [h('div', { class: 'p06-ai-wait' }, waiting('問いを考えています'), pressable(h('button', { class: 'p06-link' }, 'やめる'), () => rt.exec(`call:${node.id}.cancel`)))])];
  if (!o.result || o.for !== J(rt).editingId) return [];
  const q = o.result.question;
  return [aiShell('問いかけ', [
    h('p', { class: 'p06-ai-q' }, q),
    h('div', { class: 'p06-ai-acts' },
      button({ label: 'この問いで書く', variant: 'secondary', onTap: () => { const e = getEntry(rt, J(rt).editingId); if (e) rt.db.update(T, e.id, { body: `${String(e.body || '').replace(/\s+$/, '')}${e.body ? '\n\n' : ''}## ${q}\n` }); rt.exec(`call:${node.id}.clear`); } }),
      button({ label: '別の問い', variant: 'tertiary', onTap: () => rt.exec(`run:${node.id}`) })),
    src()], { onClose: () => rt.exec(`call:${node.id}.clear`) })];
}
function waiting(text) { return h('span', { class: 'p06-wait-t' }, h('span', { class: 'p06-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), text); }
function digest(c, node, item) {
  const o = node.out, rt = c.rt, row = c.scope.row;
  if (!row || o.state === 'unavailable') return [];
  const mine = o.for === row.id;
  if (mine && o.state === 'running') return [aiShell(item.title || '要約', [h('div', { class: 'p06-ai-wait' }, waiting('この記録を要約しています'))])];
  if (mine && o.state === 'refused') return [aiShell(item.title || '要約', [h('p', { class: 'p06-ai-note' }, 'この記録は要約できませんでした'), src()])];
  if (mine && o.result && !J(rt).hiddenDigest?.[row.id]) {
    return [aiShell(item.title || '要約', [h('p', { class: 'p06-ai-q' }, o.result.digest), h('div', { class: 'p06-ai-foot' }, src(),
      pressable(h('button', { class: 'p06-link' }, '要約を隠す'), () => { (J(rt).hiddenDigest ||= {})[row.id] = true; bump(rt); }))])];
  }
  const el = pressable(h('button', { class: 'row action p06-rowbtn' }, h('span', { class: 'lead sym' }, icon('text-quote')), h('span', { class: 'main' }, h('span', { class: 'title' }, '2文で要約する'), h('span', { class: 'subtitle' }, '端末内のAIで、本文の文だけを使います'))), () => { if (J(rt).hiddenDigest) delete J(rt).hiddenDigest[row.id]; rt.exec(`run:${node.id}`, { row }); });
  return [section(h('div', { class: 'inset' }, el))];
}
function weekly(c, node, item) {
  const o = node.out, rt = c.rt;
  if (o.state === 'unavailable') return [emptyState({ iconName: 'text-quote', title: '端末内のAIはオフです', body: '設定の「端末内のAIで問いとまとめ」をオンにすると使えます' })];
  if (o.state === 'running' || o.state === 'idle') {
    return [h('section', { class: 'section' }, h('div', { class: 'p06-ai p06-ai-big' }, h('div', { class: 'p06-ai-h' }, h('span', {}, 'この7日間をまとめています')),
      h('ol', { class: 'p06-steps' }, ['記録を読む', '1件ずつ要約', 'まとめる'].map((t, i) => h('li', { class: i === 0 ? 'done' : i === 1 ? 'now' : '' }, t))),
      h('p', { class: 'p06-ai-note' }, '数秒かかります。端末の外には送りません。'),
      pressable(h('button', { class: 'p06-link' }, 'やめる'), () => { rt.exec(`call:${node.id}.cancel`); c.exec('back'); })))];
  }
  const r = o.result;
  if (!r || !r.lines.length) return [emptyState({ iconName: 'calendar', title: 'この7日間の記録はまだありません', body: '書いた記録が、ここに日ごとにまとまります' })];
  const lines = r.lines.filter((l) => !J(rt).hiddenLines?.[l.source_ids[0]]);
  const list = h('div', { class: 'inset', role: 'list' }, lines.map((l) => {
    const e = getEntry(rt, l.source_ids[0]);
    const el = h('button', { class: 'row p06-wl', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, l.text), e ? h('span', { class: 'subtitle' }, `元の記録: ${jDate(e.occurred_at)} ${hm(e.occurred_at)}`) : null), h('span', { class: 'chev' }, icon('chevron.right')));
    pressable(el, () => e && c.exec(item.tap || 'go:entry', { row: e }), {
      longPress: (ev) => menuAt(c, ev, [
        { label: '違う（次から外す）', icon: 'xmark.circle', onTap: () => { J(rt).feedback[l.source_ids[0]] = true; rt.exec(`run:${node.id}`); } },
        { label: 'この行を隠す', icon: 'eye', onTap: () => { (J(rt).hiddenLines ||= {})[l.source_ids[0]] = true; bump(rt); } },
      ]),
    });
    return el;
  }));
  return [
    h('div', { class: 'p06-wk-head' }, h('div', { class: 'p06-wk-range' }, `${jDate(keyToMs(r.from) + 86400000, { week: false })}〜${jDate(keyToMs(r.to), { week: false })}`), h('div', { class: 'p06-wk-sub' }, `${r.count}件の記録から${lines.length}行`)),
    section(list, { footer: '端末内で推定。行を押すと元の記録を開きます。事実と違う行は長押しで外せます。' }),
  ];
}

// ---------- 記録の数字（personas/06 C7・S6-9）。記録した日・続けた日・文字数・よく行った場所・よく付けたタグ。気分は数えない ----------
function statsView(item, c) {
  const rt = c.rt, s = J(rt);
  const box = h('div', { class: 'p06-stats' });
  const draw = () => {
    const nowY = new Date(rt.now()).getFullYear();
    const per = s.statsPer || 'year';
    const st = stats(rt, { year: per === 'year' ? nowY : null });
    const seg = h('div', { class: 'p06-stats-seg' }, segment([`${nowY}年`, 'すべて'], { value: per === 'year' ? 0 : 1, a11y: '期間', onChange: (_, i) => { s.statsPer = i ? 'all' : 'year'; bump(rt); } }));
    if (!st.entries) { rc(box, seg, emptyState({ iconName: 'calendar', title: '数字がここに並びます', body: '記録を書くと、書いた日や場所を数えます' })); return; }
    const big = (n, unit, label) => h('div', { class: 'p06-big' }, h('div', { class: 'v' }, h('span', { class: 'num' }, n.toLocaleString('ja-JP')), h('span', { class: 'u' }, unit)), h('div', { class: 'l' }, label));
    const rank = (list, ic, onTap) => h('div', { class: 'inset', role: 'list' }, list.map((x, i) => {
      const r = h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'p06-rank num' }, String(i + 1)), h('span', { class: 'main' }, h('span', { class: 'title' }, ic === 'tag' ? `#${x.name}` : x.name)), h('span', { class: 'value num' }, `${x.n}件`));
      return r;
    }));
    rc(box, seg,
      h('section', { class: 'section' }, h('div', { class: 'p06-bigs' },
        big(st.days, '日', '記録した日'), big(st.best, '日', 'いちばん長く続けた日数'), big(st.entries, '件', '記録'), big(st.chars, '字', '書いた文字'))),
      h('p', { class: 'section-f p06-stats-f' }, `写真${st.photos}枚・声${st.audio}件${st.first ? `。最初の記録は${jDate(keyToMs(st.first), { year: true, week: false })}` : ''}`),
      st.places.length ? section(rank(st.places, 'mappin'), { header: 'よく行った場所' }) : null,
      st.tags.length ? section(rank(st.tags, 'tag'), { header: 'よく付けたタグ' }) : null,
      h('p', { class: 'section-f' }, `${st.samples ? `見本の記録${st.samples}件を含みます。` : ''}気分は数えず、点数にもしません。`));
  };
  draw();
  redrawOn(c, draw);
  return box;
}
