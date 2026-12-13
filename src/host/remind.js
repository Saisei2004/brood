// リマインダー（土台）。小アプリの画面に結び付けた物と、土台だけの物の両方。
// iOS のリマインダーの作法: 左の丸で完了、行を押すと詳細、下の「新規リマインダー」。言葉で書くと時刻・繰り返し・場所・開く画面を埋める
// （iOS のリマインダーが「毎日 9 時」を読み取るのと同じく、端末の中の決まりで読む。まとめて頼むの解釈は PC の AI）。
import { h, icon, pressable } from '../ui/dom.js';
import { emptyState, button } from '../ui/kit.js';
import { openSheet, openMenu, showToast, openDialog } from '../ui/overlays.js';
import { pushScreen, refreshScreens } from './screen.js';
import { describeLink, makeLink } from './link.js';
import { hmStr } from './host.js';

export const REPEAT = { none: 'しない', daily: '毎日', weekdays: '平日', weekly: '毎週' };
export const PLACES = ['自宅', '弥生町駅', '会社'];
const WEEK = '日月火水木金土';

export const REMIND_SEED = [
  { id: 'r-lunch', title: '昼食を記録する', time: '12:30', repeat: 'weekdays', app: 'meal_log', link: 'dodai://meal_log/today', on: true },
  { id: 'r-pill', title: '薬を飲む', time: '22:00', repeat: 'daily', app: null, on: true },
  { id: 'r-key', title: '玄関の鍵を確かめる', place: '自宅', repeat: 'daily', app: 'home_control', link: 'dodai://home_control/home', on: true },
];

/** after より後で、次に鳴る時刻（場所のリマインダーは null） */
export function nextFire(r, after) {
  if (r.place || !r.time) return null;
  const [hh, mm] = r.time.split(':').map(Number);
  const d = new Date(after); d.setHours(hh, mm, 0, 0);
  for (let i = 0; i < 9; i++) {
    const t = d.getTime(), w = d.getDay();
    const ok = r.repeat === 'weekdays' ? w >= 1 && w <= 5 : r.repeat === 'weekly' ? w === (r.weekday ?? w) : true;
    if (t > after && ok) return t;
    d.setDate(d.getDate() + 1);
  }
  return null;
}
/** 今日これから鳴る数（通知の画面の入口に出す） */
export function activeToday(host) {
  const end = new Date(host.now()); end.setHours(23, 59, 59, 999);
  return host.reminders.filter((r) => r.on && !r.done && r.next != null && r.next <= end.getTime()).length;
}

// ---------- 言葉から作る ----------
const TARGETS = [
  [/日記|ひび帳/, 'journal', ['editor']], [/夕食|昼食|朝食|ご飯|食事/, 'meal_log', ['today']], [/走|ラン|ジョギング/, 'activity', ['run_start']],
  [/スクワット|筋トレ|姿勢/, 'pose_fitness', ['start']], [/鍵|エアコン|暖房|照明|家電/, 'home_control', ['home']], [/写真/, 'photo_editor', ['editor']],
  [/さんぽ|ノラリ/, 'location_game', ['adventure']],
];
const IMPERATIVE = [[/書け$/, '書く'], [/飲め$/, '飲む'], [/撮れ$/, '撮る'], [/行け$/, '行く'], [/しろ$/, 'する'], [/寝ろ$/, '寝る'], [/測れ$/, '測る'], [/確かめろ$/, '確かめる'], [/見ろ$/, '見る'], [/やれ$/, 'やる'], [/閉めろ$/, '閉める'], [/止めろ$/, '止める']];

export function parseReminder(text) {
  let s = String(text || '').trim().replace(/[。．.！!]+$/, '');
  const r = { title: '', time: null, repeat: 'none', place: null, app: null, path: null, weekday: null };
  if (/明日|あした/.test(s)) r.day = 1;
  if (/毎晩|毎日|毎朝|毎夜|毎夕/.test(s)) r.repeat = 'daily';
  else if (/平日/.test(s)) r.repeat = 'weekdays';
  const wk = /毎週([日月火水木金土])曜(日)?/.exec(s);
  if (wk) { r.repeat = 'weekly'; r.weekday = WEEK.indexOf(wk[1]); }
  const evening = /毎晩|毎夜|夜|晩|午後|夕方|夕/.test(s);
  let m = /(午前|午後|朝|夜|晩|夕方)?\s*(\d{1,2})\s*時\s*(半|(\d{1,2})\s*分)?/.exec(s) || null;
  if (m) {
    let hh = Number(m[2]); const mm = m[3] === '半' ? 30 : Number(m[4] || 0);
    if ((m[1] && /午後|夜|晩|夕方/.test(m[1]) || (!m[1] && evening)) && hh < 12) hh += 12;
    r.time = `${hh}:${String(mm).padStart(2, '0')}`;
  } else if ((m = /(\d{1,2}):(\d{2})/.exec(s))) r.time = `${Number(m[1])}:${m[2]}`;
  const pl = /(家|自宅|うち|弥生町駅|駅|会社)に(着|つ)いたら/.exec(s);
  if (pl) { r.place = { 家: '自宅', うち: '自宅', 駅: '弥生町駅' }[pl[1]] || pl[1]; }
  for (const [re, app, path] of TARGETS) if (re.test(s)) { r.app = app; r.path = path; break; }
  // 題名: 時刻・繰り返し・場所・頼み方の言葉を外し、命令形を辞書形に
  s = s.replace(/毎週[日月火水木金土]曜(日)?(の)?|毎晩|毎日|毎朝|毎夜|毎夕|平日(の)?|(明日|あした|今日)(の)?/g, '')
    .replace(/(午前|午後|朝|夜|晩|夕方)?\s*\d{1,2}\s*時\s*(半|\d{1,2}\s*分)?(に|には)?/g, '').replace(/\d{1,2}:\d{2}(に)?/g, '')
    .replace(/(家|自宅|うち|弥生町駅|駅|会社)に(着|つ)いたら、?/g, '')
    .replace(/(って|と|ように)(言って|知らせて|教えて|通知して|リマインドして)(ください|ね)?$/, '').replace(/を?リマインドして(ください)?$/, '')
    .replace(/^[、,\s]+|[、,\s]+$/g, '');
  const quoted = /(って|と|ように)(言って|知らせて|教えて|通知して)/.test(String(text));
  let fixed = false;
  for (const [re, to] of IMPERATIVE) if (re.test(s)) { s = s.replace(re, to); fixed = true; break; }
  // 「〜を買えって言って」のような五段の命令形（え段）→ 辞書形（う段）。頼み方の言葉が付いていた時だけ
  if (!fixed && quoted && /[をにへ][\u4e00-\u9fff]+[えけげせてねべめれ]$/.test(s)) s = s.slice(0, -1) + { え: 'う', け: 'く', げ: 'ぐ', せ: 'す', て: 'つ', ね: 'ぬ', べ: 'ぶ', め: 'む', れ: 'る' }[s.at(-1)];
  r.title = s || '';
  return r;
}

/** 言葉か解釈の結果から、リマインダーの形にする */
export function reminderFrom(o, host) {
  const r = { id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, title: o.title || '', time: o.time || null, repeat: o.repeat || 'none', weekday: o.weekday ?? null, place: o.place || null, app: o.app || null, link: o.link || (o.app && o.path?.length ? makeLink(o.app, o.path) : o.app ? makeLink(o.app) : null), on: true };
  if (r.repeat === 'weekly' && r.weekday == null) r.weekday = new Date(host.now()).getDay();
  if (!r.time && !r.place) r.time = '9:00';
  if (o.day) r.day = o.day;
  const now = host.now(), d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  r.next = nextFire(r, r.day ? d0.getTime() + r.day * 86400000 - 1 : now);
  return r;
}

export function whenText(r, now) {
  if (r.place) return `${r.place}に着いたとき`;
  const rep = r.repeat === 'weekly' ? `毎週${WEEK[r.weekday ?? 0]}曜` : r.repeat !== 'none' ? REPEAT[r.repeat] : '';
  if (r.next == null) return [r.time, rep].filter(Boolean).join('・');
  const d = new Date(r.next), today = new Date(now);
  const day = d.toDateString() === today.toDateString() ? '今日' : new Date(now + 86400000).toDateString() === d.toDateString() ? '明日' : `${d.getMonth() + 1}月${d.getDate()}日`;
  return [`${day} ${hmStr(r.next)}`, rep].filter(Boolean).join('・');
}

// ---------- 画面 ----------
export function openReminders(host) {
  const st = host.stage;
  const add = h('button', { class: 'h-new', 'aria-label': '新規リマインダー' }, h('span', { class: 'h-new-plus' }, icon('plus')), h('span', {}, '新規リマインダー'));
  pressable(add, () => editReminder(host, null));
  const scr = pushScreen(st.phone.layers.launcher, {
    title: 'リマインダー', grouped: true, bottom: add,
    sub: () => { const n = host.reminders.filter((r) => r.on && !r.done).length; return `${n}件`; },
    build: (scroll) => {
      const now = host.now();
      const live = host.reminders.filter((r) => r.on && !r.done);
      const end = new Date(now); end.setHours(23, 59, 59, 999);
      const today = live.filter((r) => r.next != null && r.next <= end.getTime()).sort((a, b) => a.next - b.next);
      const later = live.filter((r) => r.next != null && r.next > end.getTime()).sort((a, b) => a.next - b.next);
      const places = live.filter((r) => r.place);
      if (!live.length) scroll.append(emptyState({ iconName: 'clock', title: 'リマインダーがここに並びます', body: '時刻か場所を決めて、小アプリの画面を開くように知らせます' }));
      const sec = (title, list) => { if (!list.length) return; scroll.append(h('h2', { class: 'section-h h-sec' }, title)); const box = h('div', { class: 'inset h-rem-list' }); for (const r of list) box.append(row(r, now)); scroll.append(box); };
      sec('今日', today); sec('予定', later); sec('場所', places);
      const done = host.reminders.filter((r) => r.done).length;
      if (done) scroll.append(h('p', { class: 'section-f h-done' }, `完了${done}件`));
    },
    onClose: () => off(),
  });
  scr.kind = 'reminders';
  const off = host.on(() => scr.refresh());

  function row(r, now) {
    const check = h('button', { class: 'h-check', role: 'checkbox', 'aria-checked': 'false', 'aria-label': `${r.title}を完了にする` });
    pressable(check, () => {
      check.setAttribute('aria-checked', 'true'); check.classList.add('on');
      setTimeout(() => {
        if (r.repeat === 'none') { r.done = true; showToast(st.phone.layers.overlay, { text: `「${r.title}」を完了にしました`, iconName: 'check', action: { label: '取り消す', onTap: () => { r.done = false; host.changed(); } } }); }
        else { r.next = nextFire(r, Math.max(now, r.next ?? now)); showToast(st.phone.layers.overlay, { text: `次は${whenText(r, host.now()).split('・')[0]}です`, iconName: 'check' }); }
        host.changed();
      }, 380);
    });
    const target = r.link ? describeLink(r.link, st.allApps) : '';
    const app = r.app && host.findApp(r.app);
    const el = h('div', { class: 'row h-rem', role: 'listitem', 'aria-label': [r.title, whenText(r, now), target].filter(Boolean).join('、') },
      check,
      h('span', { class: 'main' }, h('span', { class: 'title' }, r.title),
        h('span', { class: `subtitle ${r.next != null && r.next < now ? 'late' : ''}` }, r.place ? icon('map-pin') : null, whenText(r, now)),
        target ? h('span', { class: 'h-target' }, app ? host.iconFor({ app: r.app }, 18) : null, target) : null));
    const open = h('button', { class: 'h-info', 'aria-label': `${r.title}の詳細` }, icon('info'));
    pressable(open, () => editReminder(host, r));
    el.append(open);
    return el;
  }
  return scr;
}

/** 詳細のシート（新規・編集）。上の欄に言葉で書くと、下の項目を埋める */
export function editReminder(host, orig, { words = '' } = {}) {
  const st = host.stage;
  const r = orig ? { ...orig } : { title: '', time: null, repeat: 'none', place: null, app: null, link: null };
  let heard = false;
  const wordsIn = h('input', { class: 'h-words-in', type: 'text', placeholder: '例: 毎晩9時に日記を書く', value: words, 'aria-label': '言葉で書く' });
  const mic = h('button', { class: 'h-mic', 'aria-label': '話して入力' }, icon('mic'));
  const wordsNote = h('p', { class: 'section-f h-words-note' });
  const fields = h('div');
  const apply = (text) => {
    const p = parseReminder(text);
    if (p.title) r.title = p.title;
    if (p.time) { r.time = p.time; r.place = null; }
    if (p.place) { r.place = p.place; r.time = null; }
    r.repeat = p.repeat; r.weekday = p.weekday; r.day = p.day || 0;
    if (p.app) { r.app = p.app; r.link = makeLink(p.app, p.path); }
    heard = true;
    const got = [p.time && '時刻', p.repeat !== 'none' && '繰り返し', p.place && '場所', p.app && '開く画面'].filter(Boolean);
    wordsNote.textContent = got.length ? `言葉から${got.join('・')}を入れました。違う時は下で直せます` : '時刻や場所は読み取れませんでした。下で選んでください';
    draw();
  };
  wordsIn.addEventListener('change', () => apply(wordsIn.value));
  pressable(mic, () => listen());
  function listen() {
    mic.classList.add('on'); wordsIn.placeholder = '聞いています…';
    host.hearFn = async (text) => {
      // 文字起こしは少しずつ流れる（§6.5 と同じ見せ方）
      const chars = [...text];
      for (let i = 1; i <= chars.length; i += 3) { wordsIn.value = chars.slice(0, i).join(''); await sleep(45); }
      wordsIn.value = text; host.hearFn = null; mic.classList.remove('on'); wordsIn.placeholder = '例: 毎晩9時に日記を書く';
      apply(text);
    };
  }

  const pick = (anchor, items) => {
    const b = anchor.getBoundingClientRect(), pr = st.phone.layers.overlay.getBoundingClientRect(), k = pr.width / 402;
    openMenu(st.phone.layers.overlay, { x: (b.right - pr.left) / k, y: (b.bottom - pr.top) / k + 4, align: 'right', items });
  };
  function draw() {
    const title = h('input', { class: 'h-title-in', type: 'text', value: r.title, placeholder: 'タイトル', 'aria-label': 'タイトル' });
    title.addEventListener('input', () => { r.title = title.value; });
    // 時刻は 24 時間の札。押すとよく使う時刻から選ぶ（端末の言語に関係なく「21:00」の形）
    const time = h('button', { class: 'h-time-in', 'aria-label': `時刻、${r.time || 'なし'}` }, r.time || '時刻を選ぶ');
    pressable(time, () => {
      const list = [...new Set(['6:00', '7:00', '8:00', '9:00', '12:00', '12:30', '18:00', '19:00', '20:00', '21:00', '22:00', r.time].filter(Boolean))].sort((a, b) => toMin(a) - toMin(b));
      pick(time, list.map((t) => ({ label: t, icon: t === r.time ? 'check' : null, onTap: () => { r.time = t; r.place = null; draw(); } })));
    });
    const rowEl = (label, value, onTap, ic) => {
      const e = h('button', { class: 'row', role: 'listitem' }, h('span', { class: 'lead sym h-graphite' }, icon(ic)), h('span', { class: 'main' }, h('span', { class: 'title' }, label)), h('span', { class: 'value' }, value), h('span', { class: 'chev' }, icon('chevrons-up-down')));
      e.style.setProperty('--sep-left', '58px');
      pressable(e, () => onTap(e));
      return e;
    };
    const timeRow = h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'lead sym h-graphite' }, icon('clock')), h('span', { class: 'main' }, h('span', { class: 'title' }, '時刻')), r.place ? h('span', { class: 'value' }, 'なし') : time);
    timeRow.style.setProperty('--sep-left', '58px');
    const repRow = rowEl('繰り返し', r.repeat === 'weekly' ? `毎週${WEEK[r.weekday ?? new Date(host.now()).getDay()]}曜` : REPEAT[r.repeat], (e) => pick(e, Object.entries(REPEAT).map(([k, v]) => ({ label: v, icon: r.repeat === k ? 'check' : null, onTap: () => { r.repeat = k; if (k === 'weekly') r.weekday = new Date(host.now()).getDay(); draw(); } }))), 'calendar-clock');
    const placeRow = rowEl('場所', r.place ? `${r.place}に着いたとき` : 'なし', (e) => pick(e, [{ label: 'なし', icon: !r.place ? 'check' : null, onTap: () => { r.place = null; if (!r.time) r.time = '9:00'; draw(); } }, ...PLACES.map((p) => ({ label: `${p}に着いたとき`, icon: r.place === p ? 'check' : null, onTap: () => { r.place = p; r.time = null; draw(); } }))]), 'map-pin');
    const targets = [{ label: 'なし（土台だけ）', link: null, app: null }, ...st.apps.filter((a) => a.def).map((a) => ({ label: a.name, app: a.id, link: makeLink(a.id, [TARGETS.find((t) => t[1] === a.id)?.[2]?.[0]].filter(Boolean)) }))];
    const appRow = rowEl('開く画面', r.link ? describeLink(r.link, st.allApps) : 'なし', (e) => pick(e, targets.map((t) => ({ label: t.link ? describeLink(t.link, st.allApps) : t.label, icon: t.link === r.link ? 'check' : null, onTap: () => { r.app = t.app; r.link = t.link; draw(); } }))), 'square.grid.2x2');
    fields.replaceChildren(
      h('div', { class: 'inset h-form' }, h('div', { class: 'row h-title-row' }, title)),
      h('div', { class: 'inset h-form' }, timeRow, repRow, placeRow),
      h('div', { class: 'inset h-form' }, appRow),
      h('p', { class: 'section-f' }, r.link ? '通知を押すと、この画面を開きます' : '小アプリを決めないと、リマインダーだけが届きます'));
  }
  draw();
  const content = h('div', { class: 'h-rem-edit' }, h('div', { class: 'h-words' }, icon('text-quote'), wordsIn, mic), wordsNote, fields);
  // 確定は下端の主ボタン（左上キャンセル＋下端の主ボタン。土台の入力シートと同じ型。CRITIQUE-r2 U-16）
  let sheet = null;
  const finish = () => {
    const made = reminderFrom({ ...r, link: r.link }, host);
    if (orig) { Object.assign(orig, { ...made, id: orig.id }); } else host.reminders.push(made);
    sheet.close(); host.changed(); refreshScreens();
    const off = made.place && host.locationAlways === false;
    showToast(st.phone.layers.overlay, { text: orig ? 'リマインダーを変更しました' : off ? '位置がオフのため、着いた時には鳴りません' : `${whenText(made, host.now())}に知らせます`, iconName: off ? 'map-pin-off' : 'clock' });
  };
  const save = button({ label: orig ? '完了' : '追加', variant: 'primary', block: true, onTap: () => {
    if (!r.title.trim()) { wordsNote.textContent = 'タイトルを入れてください'; return; }
    // 場所で鳴らすには、閉じている間も位置を使う許可が要る。初めての時だけ理由を 1 枚出してから OS に聞く（CRITIQUE-r2 U-21）
    if (r.place && host.locationAlways == null) {
      openDialog(st.phone.layers.overlay, { title: '位置情報を使います', message: `${r.place}に着いた時に知らせるため、アプリを閉じていても位置を使います。位置は端末の外に送りません。`, buttons: [
        { label: '今はしない', onTap: () => { host.locationAlways = false; finish(); } },
        { label: '続ける', role: 'primary', onTap: () => { host.locationAlways = true; finish(); } },
      ] });
      // 土台の画面の色（墨）で主ボタンを塗る
      const dl = st.phone.layers.overlay.querySelector('.dialog-scrim:last-of-type');
      if (dl) dl.dataset.accent = 'graphite';
      return;
    }
    finish();
  } });
  save.dataset.save = '1';
  sheet = openSheet(st.phone.layers.overlay, { title: orig ? '詳細' : '新規リマインダー', titleCenter: true, content, cancel: true, footer: save, detents: ['high'], detent: 'high', onClose: () => { host.hearFn = null; } });
  sheet.el.dataset.accent = 'graphite';
  if (words) apply(words);
  return { sheet, listen };
}

function toMin(t) { const [a, b] = String(t).split(':').map(Number); return a * 60 + b; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
