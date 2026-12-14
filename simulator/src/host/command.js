// まとめて頼む: ランチャーから話すか書いて、並んだ小アプリに後から指示を出す窓口。
//   言葉 → PC の AI（POST /api/command、Gemini）が操作の列に直す → 人の言葉の一覧（修正モードの案と同じ ✓/✕）→「N件を行う」→ 30 秒「元に戻す」。
//   消す（アーカイブ）・止める・定義の変更（色）も、この一覧で確かめてからしか行わない。
//   解釈の結果は fixtures/command/ に録り、台本（?cmd=replay か台本の "command": "replay"）はそれを再生する。
import { h, icon, pressable } from '../ui/dom.js';
import { button, spinner } from '../ui/kit.js';
import { openSheet, showToast, hideToast } from '../ui/overlays.js';
import { appIcon } from '../shell/launcher.js';
import { ACCENTS } from '../shell/accents.js';
import { describeLink, makeLink } from './link.js';
import { reminderFrom, whenText } from './remind.js';
import { refreshScreens } from './screen.js';
import { SLOTS, SUMMARY_TIMES, hmStr } from './host.js';
import { drawAssist, routeAi, routeLocal } from './assist.js';

export const ACCENT_WORDS = { blue: '青', indigo: '藍', purple: '紫', pink: 'ピンク', red: '赤', orange: 'オレンジ', yellow: '黄', amber: '黄', green: '緑', mint: 'ミント', teal: '青緑', cyan: '水色', brown: '茶', gray: '灰', graphite: '灰' };

export function normText(s) { return String(s || '').normalize('NFKC').replace(/[\s。、，,.！!？?「」]/g, ''); }

/** 解釈を得る。mode: replay（録った物だけ）| live（PC の AI だけ）| auto（録った物があればそれ、無ければ PC の AI） */
async function interpret(host, text) {
  const st = host.stage;
  const mode = host.commandMode || 'auto';
  if (mode !== 'live') {
    const idx = await fetch('/fixtures/command/index.json').then((r) => (r.ok ? r.json() : { items: [] })).catch(() => ({ items: [] }));
    const hit = idx.items.find((x) => x.norm === normText(text));
    if (hit) { const r = await fetch(`/fixtures/command/${hit.file}`).then((x) => x.json()); return { ...r, source: `録った解釈（fixtures/command/${hit.file}）` }; }
    if (mode === 'replay') throw new Error(`録った解釈がありません: ${text}`);
  }
  const apps = st.allApps.filter((a) => a.def && a.status === 'ready').map((a) => ({ id: a.id, name: a.name, about: a.about, accent: a.accent, icon: a.icon, archived: host.archived.includes(a.id) }));
  const r = await fetch('/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, apps, now: hmStr(host.now()) }) }).then((x) => x.json());
  if (!r.ok) throw new Error(r.detail || r.reason);
  return { ...r, source: `${r.model}・${(r.ms / 1000).toFixed(1)}秒${r.fixture ? `（${r.fixture} に録りました）` : ''}` };
}

export function openCommand(host, { listen = true, text = '' } = {}) {
  const st = host.stage;
  hideToast(); // 前の「元に戻す」をシートの見出しに重ねない
  let words = text, plan = null, rows = [];
  host.planReady = false;
  const quote = h('div', { class: 'c-words', role: 'status', 'aria-live': 'polite' });
  const input = h('input', { class: 'c-input', type: 'text', placeholder: '例: 道帳と家電はいらない', 'aria-label': '頼むことを書く' });
  input.addEventListener('change', () => { if (input.value.trim()) run(input.value.trim()); });
  const mic = h('button', { class: 'h-mic', 'aria-label': '話して頼む' }, icon('mic'));
  pressable(mic, () => startListen());
  const body = h('div', { class: 'c-body' });
  const content = h('div', { class: 'cmd' }, quote, body);
  const foot = h('div', { class: 'c-foot' });
  const sheet = openSheet(st.phone.layers.overlay, { title: '頼む', titleCenter: true, content, footer: foot, cancel: true, detents: ['high'], detent: 'high', onClose: () => { host.hearFn = null; host.planReady = false; } });
  sheet.el.dataset.accent = 'graphite';
  sheet.el.classList.add('cmd-sheet');

  function drawQuote(live = false) {
    quote.replaceChildren(
      words ? h('p', { class: `c-said ${live ? 'live' : ''}` }, `「${words}」`) : h('div', { class: 'c-type' }, input, mic),
    );
  }
  function startListen() {
    words = ''; plan = null; host.planReady = false;
    quote.replaceChildren(h('div', { class: 'c-listen' }, h('span', { class: 'c-wave', 'aria-hidden': 'true' }, ...[0, 1, 2, 3, 4].map(() => h('i'))), h('span', {}, '聞いています。小アプリの名前と、してほしいことを話してください')));
    body.replaceChildren(examples());
    foot.replaceChildren(button({ label: '書いて頼む', variant: 'secondary', onTap: () => { host.hearFn = null; words = ''; drawQuote(); body.replaceChildren(examples()); foot.replaceChildren(); input.focus(); } }));
    host.hearFn = async (t) => {
      const chars = [...t];
      for (let i = 2; i <= chars.length; i += 3) { words = chars.slice(0, i).join(''); drawQuote(true); await sleep(40); }
      words = t; host.hearFn = null; run(t);
    };
  }
  function examples() {
    return h('div', { class: 'c-ex' }, h('h2', { class: 'section-h' }, 'たとえば'),
      ...['ノラリさんぽと道帳はいらない', '食事記録の通知は昼と夜だけ', 'おとしるべとなにこれを並べて', '毎朝7時に天気と予定を知らせて'].map((s) => h('p', { class: 'c-ex-row' }, `「${s}」`)));
  }

  async function run(t) {
    words = t; drawQuote();
    body.replaceChildren(h('div', { class: 'c-wait' }, spinner(20), h('span', {}, '頼んだことを調べています')));
    foot.replaceChildren(button({ label: 'やめる', variant: 'secondary', onTap: () => sheet.close() }));
    // 相棒: いまやること・開く・作る・近い物の提案。端末の中の決まりで決まれば待ち 0、決まらなければ Flash-Lite
    const close = () => sheet.close();
    const local = routeLocal(st.allApps, t);
    if (local) { drawAssist(st, local, { body, foot, close }); return; }
    if (/したい|して(ほしい|欲しい)?$|撮|作|欲しい|ほしい|やりたい|始め|手伝/.test(t) && host.commandMode !== 'replay') {
      const ai = await routeAi(st.allApps, t);
      if (ai) { drawAssist(st, ai, { body, foot, close }); return; }
    }
    try {
      const r = await interpret(host, t);
      st.note(`まとめて頼む: ${r.source}`);
      plan = r;
      rows = toRows(host, r);
      draw();
    } catch (e) {
      st.note(`まとめて頼む: ${e.message}`, 'warn');
      body.replaceChildren(h('div', { class: 'c-wait err' }, icon('wifi-off'), h('span', {}, '頼んだことを読み取れませんでした。電波の良い所でもう一度お試しください')));
      foot.replaceChildren(button({ label: '再試行', variant: 'primary', block: true, onTap: () => run(t) }), button({ label: '言い直す', variant: 'secondary', onTap: () => startListen() }));
    }
  }

  function draw() {
    const doable = rows.filter((r) => !r.info);
    const list = h('div', { class: 'proposal c-plan' });
    rows.forEach((r, i) => list.append(rowEl(r, i)));
    body.replaceChildren(
      h('h2', { class: 'section-h c-h' }, doable.length ? `行うこと ${doable.length}件` : 'できることがありませんでした'),
      list,
      h('p', { class: 'section-f c-note' }, '行った後30秒は「元に戻す」で戻せます。アーカイブした小アプリの記録は消えません'));
    const n = doable.filter((r) => r.yes).length;
    const go = button({ label: n ? `${n}件を行う` : '行う', variant: 'primary', block: true, state: n ? 'normal' : 'disabled', disabledReason: '行うことを1つ以上選んでください', onTap: () => apply() });
    foot.replaceChildren(go, button({ label: '言い直す', variant: 'secondary', onTap: () => startListen() }));
    host.planReady = true;
  }

  function rowEl(r, i) {
    // 選ぶ／外すは行の左の丸いチェック 1 つ（塗りの丸を行ごとに並べて主ボタンと競わせない）。
    // 関わるアプリの記号は右に横に重ねた小さな束（iOS のショートカットの作法）。CRITIQUE-r2 V-20
    const check = r.info ? h('span', { class: 'c-info', 'aria-hidden': 'true' }, icon('info'))
      : pressable(h('button', { class: `c-check ${r.yes ? 'on' : ''}`, role: 'checkbox', 'aria-checked': String(r.yes), 'aria-label': `${i + 1}を${r.yes ? '行わない' : '行う'}` }, r.yes ? icon('checkmark') : null), () => { r.yes = !r.yes; draw(); });
    const row = h('div', { class: `pr-item c-row ${r.info ? 'info' : ''} ${!r.info && !r.yes ? 'off' : ''}`, role: 'listitem', dataset: { op: r.op } },
      check,
      h('div', { class: 'pr-text' }, r.text, r.sub ? h('small', {}, r.sub) : null, r.preview || null),
      h('div', { class: 'c-icons' }, ...(r.icons || [])));
    if (!r.info) pressable(row, () => { r.yes = !r.yes; draw(); });
    return row;
  }

  function apply() {
    const snap = host.snapshot();
    const done = rows.filter((r) => !r.info && r.yes);
    for (const r of done) { r.apply(); st.log('notify', `まとめて頼む　${r.text}`, st.view?.rt.t ?? 0); }
    sheet.close();
    st.launcher.redraw(); host.changed(); refreshScreens();
    const tt = showToast(st.phone.layers.overlay, { text: `${done.length}件を行いました`, iconName: 'checkmark.circle', ms: 30000, action: { label: '元に戻す', onTap: () => { host.restore(snap); st.note('まとめて頼む: 元に戻しました'); } } });
    // ランチャーの上では下端に出る（overlays.js の placeToast）。地は不透明にしてアイコンの名前と混ざらないように
    if (!st.view) tt.el.classList.add('h-solid');
  }

  if (text) run(text);
  else if (listen) startListen();
  else { drawQuote(); body.replaceChildren(examples()); }
  return { sheet, run };
}

/** 解釈（操作の列）→ 人の言葉の行。定義の場所や id は画面に出さない（解説パネルにだけ） */
export function toRows(host, plan) {
  const st = host.stage;
  const app = (id) => host.findApp(id);
  const names = (ids) => ids.map((id) => `「${app(id)?.name || id}」`).join('');
  const icons = (ids, o = {}) => ids.slice(0, 3).map((id) => { const a = app(id); return a ? appIcon(o.accent ? { ...a, accent: o.accent } : a, { size: 30 }) : null; }).filter(Boolean);
  const rows = [];
  for (const o of plan.ops || []) {
    const ids = (o.apps || []).filter((id) => app(id));
    const note = o.note ? o.note : '';
    const base = { op: o.op, yes: true, icons: icons(ids) };
    if (o.op === 'archive') {
      const live = ids.filter((id) => !host.archived.includes(id));
      if (!live.length) continue;
      rows.push({ ...base, icons: icons(live), text: `${names(live)}をアーカイブする`, sub: ['ランチャーから外します。記録は残り、あとで戻せます', note].filter(Boolean).join('。'),
        apply: () => { for (const id of live) { const i = st.apps.findIndex((a) => a.id === id); if (i >= 0) st.apps.splice(i, 1); if (!host.archived.includes(id)) host.archived.push(id); if (st.app?.id === id && st.view) st.closeApp(true); } } });
    } else if (o.op === 'restore') {
      const back = ids.filter((id) => host.archived.includes(id));
      if (!back.length) continue;
      rows.push({ ...base, icons: icons(back), text: `${names(back)}をランチャーに戻す`, sub: note,
        apply: () => { for (const id of back) { host.archived = host.archived.filter((x) => x !== id); const a = st.allApps.find((x) => x.id === id); if (a && !st.apps.includes(a)) st.apps.splice(st.apps.length - (st.apps.at(-1)?.status === 'building' ? 1 : 0), 0, a); } } });
    } else if (o.op === 'notify') {
      let text, sub;
      if (o.notify_on === false) { text = `${names(ids)}の通知を止める`; sub = '通知の一覧にも積みません。設定からいつでも戻せます'; }
      else if (o.slots?.length) { text = `${names(ids)}の通知を${o.slots.join('と')}だけにする`; sub = `${o.slots.map((s) => `${s}${SLOTS[s][0]}:00〜${SLOTS[s][1]}:00`).join('・')}。外の時間に来た物は次の時間帯に届きます`; }
      else if (o.summary) { text = `${names(ids)}の通知をまとめて届ける`; sub = `${SUMMARY_TIMES.join('と')}に1回ずつ届きます`; }
      else { text = `${names(ids)}の通知をオンにする`; sub = ''; }
      rows.push({ ...base, text, sub: [note, sub].filter(Boolean).join('。'),
        apply: () => { for (const id of ids) { const p = host.pref(id); if (o.notify_on === false) p.on = false; else { p.on = true; if (o.slots?.length) p.slots = Object.keys(SLOTS).filter((s) => o.slots.includes(s)); if (o.summary != null) p.summary = !!o.summary; } } } });
    } else if (o.op === 'arrange') {
      if (ids.length < 2) continue;
      rows.push({ ...base, text: `${names(ids)}を隣どうしに並べる`, sub: [o.folder ? 'フォルダは作らず、隣に並べます' : '', note].filter(Boolean).join('。'),
        apply: () => {
          const list = ids.map((id) => st.apps.find((a) => a.id === id)).filter(Boolean);
          const at = Math.min(...list.map((a) => st.apps.indexOf(a)));
          const anchor = st.apps[at];
          for (const a of list) if (a !== anchor) st.apps.splice(st.apps.indexOf(a), 1);
          st.apps.splice(st.apps.indexOf(anchor) + 1, 0, ...list.filter((a) => a !== anchor));
        } });
    } else if (o.op === 'remind') {
      const target = ids[0] || null;
      const r = reminderFrom({ title: o.title, time: o.time, repeat: o.repeat, weekday: o.weekday, place: o.place, app: target, link: target ? makeLink(target, o.screen && app(target)?.def?.screens?.[o.screen] ? [o.screen] : []) : null }, host);
      const where = r.link ? describeLink(r.link, st.allApps) : '';
      rows.push({ ...base, icons: target ? icons([target]) : [appIcon({ accent: 'graphite', icon: 'clock' }, { size: 30 })], text: r.repeat && r.repeat !== 'none' && !r.place ? `${whenText({ ...r, next: null }, host.now()).split('・').reverse().join(' ')} に「${r.title}」を知らせる` : `${whenText(r, host.now())}に「${r.title}」を知らせる`, sub: [r.repeat && r.repeat !== 'none' && !r.place && r.next != null ? `初回は${whenText({ ...r, repeat: 'none' }, host.now())}` : '', where ? `押すと${where}を開きます` : 'リマインダーとして届きます'].filter(Boolean).join('。'),
        apply: () => { host.reminders.push({ ...r, next: r.next }); } });
    } else if (o.op === 'appearance') {
      const theme = o.theme || 'dark';
      const all = ids.length >= st.apps.filter((a) => a.def).length - 1;
      const word = { dark: 'ダーク', light: 'ライト', auto: '端末の設定に合わせた表示' }[theme];
      rows.push({ ...base, define: true, text: `${all ? `${ids.length}本の小アプリ` : names(ids)}を、いつも${word}${theme === 'auto' ? 'に戻す' : 'で表示する'}`, sub: [note, '端末がライトでも、開くとこの表示になります'].filter(Boolean).join('。'),
        preview: previewTheme(ids.slice(0, 4).map(app), theme),
        apply: () => { for (const id of ids) { if (theme === 'auto') delete host.appearance[id]; else host.appearance[id] = theme; } } });
    } else if (o.op === 'accent') {
      const to = o.accent;
      if (!to || !ACCENTS[to]) continue;
      const change = ids.filter((id) => app(id)?.accent !== to);
      rows.push({ ...base, define: true, text: `${names(ids)}の色を${ACCENT_WORDS[to]}にそろえる`, sub: [note, change.length < ids.length ? `${names(ids.filter((id) => !change.includes(id)))}はもう${ACCENT_WORDS[to]}です` : ''].filter(Boolean).join('。'),
        preview: previewAccent(ids.map(app), to),
        apply: () => { for (const id of change) { const a = app(id); a.accent = to; if (a.def?.meta) { a.def.meta.accent = to; a.def.meta.version = (a.def.meta.version || 1) + 1; } } } });
    }
  }
  for (const u of plan.unknown || []) rows.push({ op: 'unknown', info: true, icons: [], text: `「${u}」はできません`, sub: '小アプリの中の変更は、そのアプリの「直す」から頼んでください' });
  return rows;
}

/** 色の変更の前後（アイコンの見本）。§6.5 の「前後の比較」 */
function previewAccent(apps, to) {
  return h('span', { class: 'c-prev', 'aria-label': `変更の前後` },
    h('span', { class: 'c-prev-set' }, ...apps.slice(0, 4).map((a) => appIcon(a, { size: 26 }))), h('span', { class: 'c-arrow' }, icon('arrow-right')),
    h('span', { class: 'c-prev-set' }, ...apps.slice(0, 4).map((a) => appIcon({ ...a, accent: to }, { size: 26 }))));
}
function previewTheme(apps, theme) {
  const mini = (dark) => h('span', { class: `c-mini ${dark ? 'dark' : ''}` }, h('i'), h('i'), h('i'));
  return h('span', { class: 'c-prev' }, mini(theme === 'light'), h('span', { class: 'c-arrow' }, icon('arrow-right')), mini(theme === 'dark'));
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
