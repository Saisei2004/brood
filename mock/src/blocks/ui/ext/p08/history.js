// p08 履歴（T01 一覧の変種: 媒体つきの行・日付の区切り・地図の切り替え）。画面定義の body を読んで描く:
//   ui.choice（曲 / 周りの音）・ui.search・ui.map（settings.history_map の時）・ui.list（曲）・ui.chart（音の日ごとの棒）・ui.list（音）
// 行は左へ払うと「削除」。長押しで「場所だけ消す」などのメニュー。右上の「選択」で何件かを選んでまとめて削除（取り消せる）。
// 照合待ち（オフラインで音の特徴だけ保存した）・見つからなかった行は、ジャケットの代わりに印を出し、押すとメニュー。
import { defineTemplate, navbar } from '../../../../app/templates.js';
import { h, icon, pressable, clear, relDay, jpDate } from '../../../../ui/dom.js';
import { iconButton, segment, searchField, emptyState, section, button } from '../../../../ui/kit.js';
import { chart } from '../../../../ui/chart.js';
import { openMenu } from '../../../../ui/overlays.js';
import { runQuery } from '../../_shared.js';
import { cityOf } from '../../../ui/ui.map.js';
import { coverArt } from './art.js';
import { mountNotices, rowXY, pendingArt } from './common.js';
import { SOUND_ICON } from '../../../ext/p08/catalog.js';

const hm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

defineTemplate('T01', (view, sd, c, o) => {
  const rt = view.rt;
  mountNotices(view);
  const body = sd.body || [];
  const choice = body.find((b) => b.type === 'ui.choice');
  const lists = body.filter((b) => b.type === 'ui.list');
  const songList = lists.find((l) => /song_matches/.test(l.source)), soundList = lists.find((l) => /sound_events/.test(l.source));
  const chartItem = body.find((b) => b.type === 'ui.chart');
  const mapItem = body.find((b) => b.type === 'ui.map');
  const searchItem = body.find((b) => b.type === 'ui.search');
  const title = sd.title || o.title;

  const el = h('div', { class: `screen grouped p08-history ${o.inTabs ? 'has-tabbar' : ''}` });
  const scroll = h('div', { class: 'scroll' });
  const mapBtn = iconButton('map', { a11y: '地図で見る', onTap: () => { c.exec(sd.toolbar?.[0]?.tap || 'toggle:history_map'); draw(); } });
  // 選んでまとめて削除（選んでいる間はタブバーの代わりに下の段）
  let sel = null;
  const selBtn = h('button', { class: 'nav-btn text glass p08-h-selbtn' }, '選択');
  pressable(selBtn, () => setSelecting(!sel));
  const bar = navbar(view, { title, canBack: o.canBack, right: [selBtn, mapBtn] });
  const selBar = h('div', { class: 'bottom-bar p08-h-selbar' });
  scroll.append(h('h1', { class: 'large-title' }, title));
  const items = choice?.items || ['曲', '周りの音'];
  const kind = () => rt.ui[choice?.id]?.value || items[0];
  const seg = segment(items, { value: kind(), a11y: '表示する記録', onChange: (v) => { rt.uiEvent(choice, 'change', {}, v); sel?.clear(); draw(); } });
  let q = '';
  const search = searchField({ placeholder: searchItem?.placeholder || '検索', onInput: (v) => { q = v.trim(); draw(); } });
  const content = h('div', { class: 'p08-h-content' });
  scroll.append(h('div', { class: 'p08-h-controls' }, seg, search), content);
  el.append(scroll, bar, selBar);
  scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 40), { passive: true });

  function setSelecting(on) {
    sel = on ? new Set() : null;
    selBtn.textContent = on ? '完了' : '選択';
    selBtn.setAttribute('aria-label', on ? '選ぶのをやめる' : '選んで削除');
    el.classList.toggle('selecting', !!on); el.classList.toggle('has-bottom', !!on);
    el.closest('.tabs-root')?.classList.toggle('p08-selecting', !!on);
    draw();
  }
  let shown = [];
  function drawSelBar() {
    clear(selBar);
    if (!sel) return;
    const n = sel.size, all = shown.length && n === shown.length;
    const pick = h('button', { class: 'p08-h-selall' }, all ? '選ぶのをやめる' : 'すべて選択');
    pressable(pick, () => { if (all) sel.clear(); else shown.forEach((r) => sel.add(r.id)); draw(); });
    selBar.append(h('div', { class: 'p08-h-selrow' }, pick, h('span', { class: 'p08-h-seln num', role: 'status' }, n ? `${n}件を選択` : '削除する記録を選んでください'),
      button({ label: '削除', iconName: 'trash', variant: 'destructive', state: n ? 'normal' : 'disabled', disabledReason: '記録を選んでください', a11y: `${n}件を削除`, onTap: removeSelected })));
  }
  function removeSelected() {
    const table = kind() === items[0] ? 'song_matches' : 'sound_events';
    const rows = shown.filter((r) => sel.has(r.id));
    if (!rows.length) return;
    const before = rows.map((r) => rt.db.get(table, r.id)).filter(Boolean);
    for (const r of rows) rt.db.remove(table, r.id);
    setSelecting(false);
    rt.effect({ type: 'toast', text: `${rows.length}件を削除しました`, icon: 'trash', undo: () => { for (const b of before) { if (rt.db.get(table, b.id)) rt.db.update(table, b.id, { deleted_at: null }); else rt.db.insert(table, b); } } });
  }
  function selectable(row, r) {
    const on = sel.has(r.id);
    row.classList.add('p08-h-sel'); row.classList.toggle('on', on);
    row.setAttribute('aria-pressed', String(on));
    row.prepend(h('span', { class: `p08-h-check ${on ? 'on' : ''}`, 'aria-hidden': 'true' }, on ? icon('checkmark') : null));
    pressable(row, () => { if (sel.has(r.id)) sel.delete(r.id); else sel.add(r.id); draw(); });
    return row;
  }

  function draw() {
    const top = scroll.scrollTop;
    clear(content);
    const isSong = kind() === items[0];
    search.style.display = isSong ? '' : 'none';
    mapBtn.style.display = isSong && !sel ? '' : 'none';
    shown = [];
    mapBtn.classList.toggle('on', !!rt.settings.history_map);
    mapBtn.setAttribute('aria-pressed', String(!!rt.settings.history_map));
    if (isSong) drawSongs(); else drawSounds();
    selBtn.style.display = shown.length || sel ? '' : 'none';
    drawSelBar();
    if (sel) scroll.scrollTop = top;
  }

  function drawSongs() {
    let rows = runQuery(c, songList.source) || [];
    if (q) rows = rows.filter((r) => [r.title, r.artist, r.place, r.album].some((x) => String(x || '').includes(q)));
    shown = rows;
    if (mapItem && rt.settings.history_map && rows.length && !sel) content.append(historyMap(rows.filter((r) => r.status !== 'no_match')));
    if (!rows.length) {
      content.append(q ? emptyState({ iconName: 'magnifyingglass', title: `「${q}」に合う曲はありません`, body: '曲名・歌手・場所の名前で探せます' })
        : emptyState({ iconName: 'music.note', title: songList.empty || '見つけた曲がここに並びます', body: '「聞く」で曲を当てると、場所と時刻つきで残ります' }));
      return;
    }
    for (const [key, group] of byDay(rows, 'matched_at')) {
      const box = h('div', { class: 'inset', role: 'list' });
      for (const r of group) box.append(sel ? selectable(songRow(r, true), r) : swipeRow(songRow(r), () => removeRow('song_matches', r)));
      content.append(section(box, { header: dayHeader(group[0].matched_at) }));
      void key;
    }
    content.append(h('p', { class: 'section-f p08-h-foot' }, '自宅で聞いた曲は、正確な位置の代わりに「自宅」と残します。'));
  }

  function songRow(r, bare = false) {
    const pend = r.status === 'pending', nm = r.status === 'no_match';
    const t = pend ? '照合待ちの曲' : nm ? '見つからなかった曲' : r.title;
    const sub = pend ? (view.offline ? 'つながったら照合します' : '照合しています') : nm ? '曲の一覧にありません' : r.artist;
    const el2 = h('button', { class: `row media p08-h-row ${pend ? 'pending' : nm ? 'nomatch' : ''}`, role: 'listitem', 'aria-label': `${t}、${sub}、${r.place || '場所なし'}、${hm(r.matched_at)}` },
      h('span', { class: 'lead thumb' }, pend || nm ? pendingArt(r, 56) : coverArt(r.art, 56)),
      h('span', { class: 'main' }, h('span', { class: 'title' }, t), h('span', { class: 'subtitle' }, sub),
        h('span', { class: 'p08-h-where' }, icon(r.precision === 'masked' ? 'house' : r.place ? 'mappin' : 'location'), r.place || '場所なし')),
      h('span', { class: 'p08-h-right' }, h('span', { class: 'p08-h-time' }, hm(r.matched_at)), (r.repeat || 1) > 1 ? h('span', { class: 'p08-badge' }, `${r.repeat}回`) : null));
    el2.style.setProperty('--sep-left', '88px');
    if (bare) return el2;
    pressable(el2, (e) => (pend || nm ? menuFor(e, r) : c.act(songList, { row: r })), { longPress: (e) => menuFor(e, r) });
    return el2;
  }
  function menuFor(e, r) {
    const host = view.overlay, hr = host.getBoundingClientRect(), k = hr.width / 402 || 1;
    const head = r.status === 'pending' ? `照合待ち・${hm(r.matched_at)}` : r.status === 'no_match' ? `見つからなかった曲・${hm(r.matched_at)}` : r.title;
    openMenu(host, { x: (e.clientX - hr.left) / k, y: (e.clientY - hr.top) / k, head, items: [
      { label: '場所だけ消す', icon: 'mappin', onTap: () => { rt.db.update('song_matches', r.id, { lat: null, lon: null, acc_m: null, place: null, precision: 'none' }); rt.effect({ type: 'toast', text: '場所を消しました' }); } },
      'sep',
      { label: '削除', icon: 'trash', destructive: true, onTap: () => removeRow('song_matches', r) },
    ] });
  }

  function historyMap(rows) {
    const city = cityOf(7);
    // 同じ場所（自宅など）は 1 つのピンにまとめて件数を出す
    const groups = new Map();
    for (const r of rows) { const p = rowXY(rt, r); if (!p) continue; const k = r.precision === 'masked' ? `m:${r.place}` : `${Math.round(p.x / 40)}:${Math.round(p.y / 40)}`; const g = groups.get(k) || { ...p, n: 0, label: r.place, id: r.id }; g.n++; groups.set(k, g); }
    const pins = [...groups.values()].map((g) => ({ x: g.x, y: g.y, id: g.id, label: g.n > 1 ? `${g.label}（${g.n}）` : g.label }));
    if (!pins.length) return section(h('div', { class: 'inset p08-h-nomap' }, h('div', { class: 'row' }, h('span', { class: 'main' }, h('span', { class: 'title' }, '場所つきの記録はありません'), h('span', { class: 'subtitle' }, '位置がオフの時に見つけた曲は、地図に出ません')))));
    const xs = pins.map((p) => p.x), ys = pins.map((p) => p.y);
    const center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    const span = Math.max(300, Math.max(...xs) - Math.min(...xs), (Math.max(...ys) - Math.min(...ys)) * 1.4);
    const m = h('div', { class: 'p08-h-map', role: 'img', 'aria-label': `地図。${pins.length}か所` });
    m.innerHTML = city.renderSVG({ width: 370, height: 260, center, zoom: Math.min(1.2, 300 / span), theme: view.theme === 'dark' ? 'dark' : 'light', pins, padding: 36 });
    return section(m, { cls: 'p08-h-mapsec' });
  }

  function drawSounds() {
    const rows = runQuery(c, soundList.source) || [];
    shown = rows;
    if (!rows.length) { content.append(emptyState({ iconName: 'ear', title: soundList.empty || '聞き分けた音がここに並びます', body: '「周りの音」で見守りを始めると、知らせた音と、知らせるほどではなかった音が残ります' })); return; }
    // 日ごとの棒（知らせる音の確定だけ。7 日）
    if (chartItem && !sel) {
      const conf = rows.filter((r) => r.status === 'confirmed');
      const labels = [...new Set(conf.map((r) => r.name))].slice(0, 4);
      const today = new Date(rt.now()); today.setHours(0, 0, 0, 0);
      const data = [];
      for (let i = 6; i >= 0; i--) {
        const d0 = today.getTime() - i * 86400000, d1 = d0 + 86400000;
        const day = conf.filter((r) => r.started_at >= d0 && r.started_at < d1);
        data.push({ label: i === 0 ? '今日' : `${new Date(d0).getDate()}日`, ys: labels.map((n) => day.filter((r) => r.name === n).length) });
      }
      if (labels.length) content.append(section(h('div', { class: 'chart-card' }, chart({ kind: 'stacked_bar', data, series: labels.map((n) => ({ name: n })), unit: '回', height: 150, title: '聞き分けた音（7日）', highlight: 'latest' })), { cls: 'p08-h-chart' }));
    }
    for (const [, group] of byDay(rows, 'started_at')) {
      const box = h('div', { class: 'inset', role: 'list' });
      for (const r of group) box.append(sel ? selectable(soundRow(view, c, r, { bare: true }), r) : swipeRow(soundRow(view, c, r), () => removeRow('sound_events', r)));
      content.append(section(box, { header: dayHeader(group[0].started_at) }));
    }
  }

  function removeRow(table, r) {
    const before = rt.db.get(table, r.id);
    rt.db.remove(table, r.id);
    // 「取り消す」で戻す（論理削除なら deleted_at を戻す・物理削除なら入れ直す）
    rt.effect({ type: 'toast', text: '削除しました', icon: 'trash', undo: () => { if (rt.db.get(table, r.id)) rt.db.update(table, r.id, { deleted_at: null }); else if (before) rt.db.insert(table, before); } });
  }
  function dayHeader(ms) { const rel = relDay(ms, rt.now()); return rel === '今日' || rel === '昨日' ? `${rel}・${jpDate(ms)}` : jpDate(ms); }

  draw();
  c.onData(() => draw());
  c.live(() => { if (el._map !== rt.settings.history_map) { el._map = rt.settings.history_map; draw(); } });
  return el;
}, { variant: 'history', app: 'sound_id' });

function byDay(rows, col) {
  const m = new Map();
  for (const r of rows) { const k = dayKey(r[col]); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return m;
}

/** 周りの音の 1 行（履歴と「周りの音」で共通） */
/** 音の行の名前。知らせるほど確かでなかった音は「〇〇かもしれない音」（「?」や数字は出さない） */
export function soundTitle(r) { return r.status === 'candidate' ? `${String(r.name).replace(/の音$/, '')}かもしれない音` : r.name; }
export function soundRow(view, c, r, { onTap, bare = false } = {}) {
  const st = r.status === 'candidate' ? { t: '知らせていない', cls: 'cand' } : r.status === 'rejected' ? { t: '違う音', cls: 'rej' } : r.notified ? { t: '知らせた', cls: 'fired' } : { t: '記録だけ', cls: 'log' };
  const name = soundTitle(r);
  const el = h('button', { class: `row p08-s-row ${st.cls}`, role: 'listitem', 'aria-label': `${name}、${st.t}、${hm(r.started_at)}` },
    h('span', { class: 'lead sym p08-s-ic' }, icon(SOUND_ICON[r.label] || (String(r.label).startsWith('custom_') ? 'waveform' : 'waveform'))),
    h('span', { class: 'main' }, h('span', { class: 'title' }, name), h('span', { class: 'subtitle num' }, hm(r.started_at))),
    st.cls === 'cand' ? null : h('span', { class: `p08-chip ${st.cls}` }, st.t));
  if (bare) return el;
  if (onTap) pressable(el, (e) => onTap(e, el), { longPress: (e) => onTap(e, el) });
  else pressable(el, (e) => soundMenu(view, c, r, e, el), { longPress: (e) => soundMenu(view, c, r, e, el) });
  return el;
}
export function soundMenu(view, c, r, e, rowEl) {
  const rt = view.rt, host = view.overlay, hr = host.getBoundingClientRect(), k = hr.width / 402 || 1;
  const x = e?.clientX != null ? (e.clientX - hr.left) / k : 200;
  let y = e?.clientY != null ? (e.clientY - hr.top) / k : 400;
  // 下にタブバーがあって入らない時は、行の上側に開く（ガラスの上にガラスを重ねない）
  const lift = rowEl?.isConnected ? rowEl : null;
  if (lift) { const sr = lift.closest('.scroll')?.getBoundingClientRect(), r0 = lift.getBoundingClientRect(); if (sr && (r0.bottom > sr.bottom - 120 * k || r0.top < sr.top + 100 * k)) lift.scrollIntoView({ block: 'center', behavior: 'instant' }); }
  if (lift) { const rb = lift.getBoundingClientRect(); const bottom = (rb.bottom - hr.top) / k; y = bottom + 4; if (bottom + 150 > host.clientHeight - 100) y = host.clientHeight; }
  const items = [];
  if (r.status !== 'rejected') items.push({ label: '違う音だった', icon: 'xmark.circle', onTap: () => { rt.db.update('sound_events', r.id, { status: 'rejected', feedback: 'false_positive' }); rt.effect({ type: 'toast', text: '違う音として記録しました' }); } });
  if (!String(r.label).startsWith('custom_')) items.push({ label: 'この音を覚えさせる', icon: 'plus', onTap: () => { rt.ui.p08_teach = { step: 0, from: r.label, name: r.label === 'door_bell' ? 'うちのチャイム' : `うちの${r.name}` }; rt.navigate('teach'); } });
  const m = openMenu(host, { x, y, head: `${soundTitle(r)}・${hm(r.started_at)}`, items, align: x > 200 ? 'right' : 'left' });
  // 持ち上げた行に重ねない: 行の下に入ればその下、入らなければ（タブバーにかかるなら）行の上に置く
  // （高さは描き終えてから測る。開いた直後は中身の高さがまだ出ていない）
  const place = () => {
    if (!lift || !m?.el?.isConnected) return;
    const rb = lift.getBoundingClientRect(), top = (rb.top - hr.top) / k, bottom = (rb.bottom - hr.top) / k;
    const mh = Math.max(m.el.offsetHeight, m.el.scrollHeight, 1), H = host.clientHeight, tabTop = H - 110;
    const want = bottom + 8 + mh <= tabTop ? bottom + 8 : top - 8 - mh;
    m.el.style.top = `${Math.max(60, want)}px`;
    m.el.style.setProperty('--my', `${(want < top ? mh : 0)}px`);
  };
  // 行が動いている間（スクロールの途中）も追う。0.8 秒で止める
  const t0 = performance.now();
  const follow = () => { place(); if (performance.now() - t0 < 800 && m?.el?.isConnected) requestAnimationFrame(follow); };
  follow(); setTimeout(place, 300); setTimeout(place, 700);
}

/** 左へ払うと「削除」が出る行 */
export function swipeRow(row, onDelete) {
  const wrap = h('div', { class: 'p08-swipe' });
  const del = h('button', { class: 'p08-swipe-del', 'aria-label': '削除' }, icon('trash'), h('span', {}, '削除'));
  pressable(del, () => onDelete());
  wrap.append(del, row);
  let x0 = null, dx = 0, open = false;
  row.addEventListener('pointerdown', (e) => { x0 = e.clientX; dx = 0; row.style.transition = 'none'; wrap.classList.add('dragging'); });
  row.addEventListener('pointermove', (e) => { if (x0 == null) return; dx = Math.min(0, e.clientX - x0 + (open ? -88 : 0)); if (Math.abs(dx) > 8) row.style.transform = `translateX(${Math.max(-120, dx)}px)`; });
  const end = () => { if (x0 == null) return; x0 = null; wrap.classList.remove('dragging'); row.style.transition = ''; open = dx < -50; row.style.transform = open ? 'translateX(-88px)' : ''; wrap.classList.toggle('open', open); };
  row.addEventListener('pointerup', end); row.addEventListener('pointercancel', end);
  return wrap;
}
