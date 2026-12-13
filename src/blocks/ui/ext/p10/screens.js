// p10 家電操作: output.device_control が作る画面の中身。
//   ui.p10_autos  自動実行の一覧（オン/オフ）と、最近動いた記録。＋で作る・行を押して直す・削除（時刻・帰宅・温度・湿度）
//   ui.p10_log    操作の履歴。「なぜ動いたか」（きっかけ → 自動実行・場面 → 命令）を開いて見られる。失敗だけに絞れる
//   ui.p10_scan   リモコンを撮る（T03）→ 周りをぼかす → 送る → ボタンを読む → 命令と照合 → 下書き → 保存
import { registerBlock } from '../../../../core/registry.js';
import { h, icon, pressable, hm, relDay } from '../../../../ui/dom.js';
import { button, segment, chips, toggle, stepper, listRow, section, emptyState, aiWaiting, iconButton, shutterButton, holdToConfirm, textField, statusPill } from '../../../../ui/kit.js';
import { openSheet, showToast } from '../../../../ui/overlays.js';
import { drawRemoteScene, remoteKeyRect, REMOTE } from '../../../../render/ext/p10.js';
import { triggerText, fullName, describe, ROOMS } from '../../../ext/p10/model.js';
import { nodeOf } from './tiles.js';

const devName = (rt, slug) => { const d = rt.db.all('SELECT * FROM "devices" WHERE slug = ?', [slug], 'devices')[0]; return d ? fullName(d) : slug; };
function actionText(rt, a) {
  if (!a) return '';
  if (a.scene) { const sc = rt.db.all('SELECT * FROM "scenes" WHERE slug = ?', [a.scene], 'scenes')[0]; return `「${sc?.name ?? a.scene}」を実行`; }
  const d = rt.db.all('SELECT * FROM "devices" WHERE slug = ?', [a.dev], 'devices')[0];
  return d ? `${fullName(d)}を${describe(d, a.set)}` : '';
}
const TRIG_ICON = { time: 'clock', arrive: 'location.circle', leave: 'location.circle', temp: 'thermometer' };
const when = (rt, ms) => `${relDay(ms, rt.now())} ${hm(ms)}`;

// ---------- 自動実行 ----------
registerBlock('ui.p10_autos', {
  render(item, c) {
    const rt = c.rt, nid = item.node || 'home';
    const box = h('div', { class: 'p10-autos' });
    const draw = () => {
      const autos = rt.db.all('SELECT * FROM "automations" ORDER BY pos', [], 'automations');
      const runs = rt.db.all('SELECT * FROM "automation_runs" ORDER BY created_at DESC LIMIT 5', [], 'automation_runs');
      const rows = autos.map((a) => {
        const sw = toggle({ checked: !!a.enabled, label: `${a.name}を${a.enabled ? '止める' : '使う'}`, onChange: () => c.exec(`call:${nid}.auto_toggle`, { row: a }) });
        const sub = h('span', {}, h('span', { class: 'p10-when' }, triggerText(a.trigger, (s) => devName(rt, s))), h('br'), actionText(rt, a.action));
        const r = listRow({ title: a.name, subtitle: sub, lead: { icon: a.trigger?.metric === 'hum' ? 'droplets' : TRIG_ICON[a.trigger?.kind] || 'clock' }, trailing: sw, chevron: false, a11y: `${a.name}。${triggerText(a.trigger, (s) => devName(rt, s))}、${actionText(rt, a.action)}。${a.enabled ? 'オン' : 'オフ'}。押して編集` });
        if (!a.enabled) r.classList.add('p10-off');
        // 行を押すと編集（スイッチの所は切り替えだけ）
        r.dataset.auto = String(a.pos);
        pressable(r, (e) => { if (e?.target?.closest?.('.toggle, [role=switch], input')) return; openNew(c, nid, a); });
        return r;
      });
      const add = listRow({ title: '自動実行を追加', lead: { icon: 'plus' }, action: true, onTap: () => openNew(c, nid) });
      add.classList.add('p10-add');
      const list = h('div', { class: 'inset', role: 'list' }, ...rows, add);
      box.replaceChildren(
        section(list, { footer: '家にいない時に暖房器具を入れる・鍵を開ける自動実行は作れません' }),
        runs.length ? section(h('div', { class: 'inset', role: 'list' }, runs.map((r) => listRow({ title: r.result, subtitle: `${r.name}　${r.why}`, value: when(rt, r.created_at), chevron: false }))), { header: '最近動いた' }) : h('span'));
    };
    draw();
    c.onData((ch) => { if (!ch || ['automations', 'automation_runs'].includes(ch.table)) draw(); });
    rt._p10New = () => openNew(c, nid);
    if (!rt._p10NewHooked) { rt._p10NewHooked = true; rt.on('ev.p10_auto_new', () => rt._p10New?.()); }
    return box;
  },
});

/** 作る・直すシート: きっかけ（時刻・帰宅・温湿度）→ すること → 名前 → 保存。直す時は一番下に削除 */
function openNew(c, nid, edit = null) {
  const rt = c.rt;
  const sensors = rt.db.all('SELECT * FROM "devices" WHERE kind = \'sensor\' ORDER BY pos', [], 'devices');
  const scenes = rt.db.all('SELECT * FROM "scenes" ORDER BY pos', [], 'scenes');
  const st = { kind: 'time', at: '07:00', days: ['mon', 'tue', 'wed', 'thu', 'fri'], dev: sensors[1]?.slug || sensors[0]?.slug, metric: 'temp', dir: 'below', th: 18, mins: 10, act: null, name: '' };
  const ACTS = [
    ...scenes.map((s) => ({ label: `「${s.name}」を実行`, action: { scene: s.slug } })),
    { label: '寝室のエアコンを暖房20℃', action: { dev: 'bed_aircon', set: { power: true, mode: 'heat', set: 20 } } },
    { label: 'リビングのエアコンを冷房26℃', action: { dev: 'liv_aircon', set: { power: true, mode: 'cool', set: 26 } } },
    { label: 'リビングのエアコンを除湿24℃', action: { dev: 'liv_aircon', set: { power: true, mode: 'dry', set: 24 } } },
    { label: 'リビングのカーテンを開ける', action: { dev: 'liv_curtain', set: { pos: 100 } } },
  ];
  if (edit) {
    const tr = edit.trigger || {};
    Object.assign(st, { kind: tr.kind === 'leave' ? 'arrive' : tr.kind || 'time', name: edit.name });
    if (tr.kind === 'time') Object.assign(st, { at: tr.at, days: tr.days?.length ? tr.days : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] });
    if (tr.kind === 'temp') Object.assign(st, { dev: tr.dev, metric: tr.metric || 'temp', dir: tr.below != null ? 'below' : 'above', th: tr.below ?? tr.above, mins: tr.for_min });
    const key = JSON.stringify(edit.action);
    st.act = ACTS.find((x) => JSON.stringify(x.action) === key) || null;
    if (!st.act && edit.action) { st.act = { label: actionText(rt, edit.action).replace(/を実行$/, 'を実行'), action: edit.action }; ACTS.unshift(st.act); }
  }
  const body = h('div', { class: 'p10-new' });
  const trigBox = h('div');
  const preview = h('p', { class: 'p10-preview', role: 'status' });
  const save = button({ label: '保存', variant: 'primary', block: true, onTap: () => {
    if (!st.act) return;
    const name = st.name || autoName();
    c.exec(`call:${nid}.auto_save`, { draft: { id: edit?.id, name, trigger: trig(), action: st.act.action } });
    sheet.close();
    showToast(c.view.overlay, { text: edit ? `「${name}」を保存しました` : `「${name}」を作りました`, iconName: 'checkmark.circle' });
  } });
  const trig = () => (st.kind === 'time' ? { kind: 'time', at: st.at, days: st.days } : st.kind === 'arrive' ? { kind: 'arrive' } : { kind: 'temp', dev: st.dev, ...(st.metric === 'hum' ? { metric: 'hum' } : {}), [st.dir]: st.th, for_min: st.mins });
  const autoName = () => (st.kind === 'time' ? `${st.at}に${st.act?.label.replace(/を実行$/, '') ?? ''}` : st.kind === 'arrive' ? '帰ってきたら' : `${sensors.find((s) => s.slug === st.dev)?.room ?? ''}が${st.metric === 'hum' ? (st.dir === 'below' ? '乾いたら' : '湿ったら') : st.dir === 'below' ? '冷えたら' : '暑くなったら'}`).slice(0, 16);
  const refresh = () => {
    preview.textContent = st.act ? `${triggerText(trig(), (s) => devName(rt, s))}、${st.act.label}。` : '「すること」を選ぶと保存できます';
    save.toggleAttribute('aria-disabled', !st.act);
    save.classList.toggle('disabled', !st.act);
  };
  const drawTrig = () => {
    if (st.kind === 'time') {
      const time = h('input', { class: 'input p10-timein', type: 'time', value: st.at, 'aria-label': '時刻' });
      time.addEventListener('change', () => { st.at = time.value || st.at; refresh(); });
      const DAYS = [['mon', '月'], ['tue', '火'], ['wed', '水'], ['thu', '木'], ['fri', '金'], ['sat', '土'], ['sun', '日']];
      const dayChips = chips(DAYS.map((d) => d[1]), { multi: true, selected: DAYS.filter((d) => st.days.includes(d[0])).map((d) => d[1]), onChange: (sel) => { st.days = DAYS.filter((d) => sel.includes(d[1])).map((d) => d[0]); refresh(); } });
      trigBox.replaceChildren(field('時刻', time), field('曜日', dayChips));
    } else if (st.kind === 'arrive') {
      trigBox.replaceChildren(h('p', { class: 'p10-note' }, icon('location.circle'), '家から 200m 以内に入った時に動きます。位置情報（常に）を使います。位置は端末の外に出しません'));
    } else {
      const sensorSeg = segment(sensors.map((s) => s.room), { value: sensors.find((s) => s.slug === st.dev)?.room, onChange: (_, i) => { st.dev = sensors[i].slug; refresh(); } });
      const dir = segment(['下回る', '上回る'], { value: st.dir === 'below' ? '下回る' : '上回る', onChange: (_, i) => { st.dir = i ? 'above' : 'below'; refresh(); } });
      const hum = st.metric === 'hum', u = hum ? '%' : '℃';
      const metric = segment(['温度', '湿度'], { value: hum ? '湿度' : '温度', a11y: '見る値', onChange: (v) => { st.metric = v === '湿度' ? 'hum' : 'temp'; st.th = st.metric === 'hum' ? 65 : 18; st.dir = st.metric === 'hum' ? 'above' : 'below'; drawTrig(); } });
      const thV = h('span', { class: 'num p10-stepv' }, `${st.th}${u}`), mV = h('span', { class: 'num p10-stepv' }, `${st.mins}分`);
      const th = stepper({ value: st.th, min: hum ? 30 : 10, max: hum ? 90 : 32, step: hum ? 5 : 1, onChange: (x) => { st.th = x; thV.textContent = `${x}${u}`; refresh(); } });
      const mins = stepper({ value: st.mins, min: 1, max: 60, step: 5, onChange: (x) => { st.mins = x; mV.textContent = `${x}分`; refresh(); } });
      trigBox.replaceChildren(field('温湿度計', sensorSeg), field('見る値', metric), field('条件', dir),
        h('div', { class: 'inset', role: 'list' }, h('div', { class: 'row' }, h('span', { class: 'main' }, h('span', { class: 'title' }, hum ? '湿度' : '温度')), thV, th), h('div', { class: 'row' }, h('span', { class: 'main' }, h('span', { class: 'title' }, '続いた時間')), mV, mins)),
        h('p', { class: 'p10-note' }, icon('info.circle'), `一度動いたら、${hum ? '湿度' : '温度'}が戻るまで繰り返しません`));
    }
    refresh();
  };
  const kinds = [['time', '時刻'], ['arrive', '帰宅'], ['temp', '温湿度']];
  const kindSeg = segment(kinds.map((k) => k[1]), { value: kinds.find((k) => k[0] === st.kind)?.[1] || '時刻', a11y: 'きっかけ', onChange: (_, i) => { st.kind = kinds[i][0]; drawTrig(); } });
  // すること: チップを流して並べず、「場面」「機器」の 2 つの一覧に分け、選んだ行に印（CRITIQUE-r2 U-32）
  const actChips = h('div', { class: 'p10-actlist' });
  const drawActs = () => {
    const grp = (title, list) => list.length ? h('div', { class: 'p10-actgrp' }, h('div', { class: 'p10-acth' }, title), h('div', { class: 'inset', role: 'radiogroup', 'aria-label': title }, ...list.map((a) => {
      const on = st.act?.label === a.label;
      const r = h('button', { class: 'row', role: 'radio', 'aria-checked': String(on) }, h('span', { class: 'main' }, h('span', { class: 'title' }, a.label)), on ? h('span', { class: 'p10-act-on' }, icon('checkmark')) : null);
      pressable(r, () => { st.act = on ? null : a; drawActs(); refresh(); });
      return r;
    }))) : null;
    actChips.replaceChildren(...[grp('場面', ACTS.filter((a) => a.action?.scene)), grp('機器', ACTS.filter((a) => !a.action?.scene))].filter(Boolean));
  };
  drawActs();
  const nameField = textField({ label: '名前', value: st.name, placeholder: '空なら自動で付けます', onChange: (v) => { st.name = v.trim(); } });
  body.append(field('きっかけ', kindSeg), trigBox, field('すること', actChips), nameField);
  // 直す時だけ、一番下に削除（削除の後のトーストで取り消せる）
  if (edit) body.append(h('div', { class: 'p10-field' }, h('div', { class: 'inset p10-delete', role: 'list' }, listRow({ title: '自動実行を削除', destructive: true, action: true, onTap: () => { sheet.close(); c.exec('delete:automations', { row: edit }); } }))));
  drawTrig();
  // 保存は下端に固定し、そのすぐ上に「何が起きるか」の 1 文を置く。閉じる手段は左上の「キャンセル」1 つ
  const sheet = openSheet(c.view.overlay, { title: edit ? '自動実行を編集' : '自動実行を追加', titleCenter: true, content: body, detents: ['high'], detent: 'high', footer: [preview, save], cancel: true });
}
function field(label, el) { return h('div', { class: 'p10-field' }, label ? h('div', { class: 'p10-label' }, label) : null, el); }

// ---------- 履歴 ----------
const SRC = { tap: '家の画面から', detail: '機器の画面から', scene: '場面', auto: '自動実行', undo: '取り消し', retry: '送り直し', voice: '声で' };
registerBlock('ui.p10_log', {
  render(item, c) {
    const rt = c.rt;
    const box = h('div', { class: 'p10-log' });
    let filter = 'すべて';
    const open = new Set();
    const seg = h('div', { class: 't6-head' }, segment(['すべて', '失敗', '自動'], { value: filter, a11y: '絞り込み', onChange: (v) => { filter = v; draw(); } }));
    const listBox = h('div');
    box.append(seg, listBox);
    function draw() {
      let rows = rt.db.all('SELECT * FROM "commands" ORDER BY created_at DESC, id DESC LIMIT 80', [], 'commands');
      if (filter === '失敗') rows = rows.filter((r) => r.status === 'failed' || r.status === 'skipped');
      if (filter === '自動') rows = rows.filter((r) => r.auto);
      if (!rows.length) { listBox.replaceChildren(emptyState({ iconName: filter === '失敗' ? 'checkmark.circle' : 'list.bullet', title: filter === '失敗' ? '届かなかった操作はありません' : '操作した記録がここに並びます', body: filter === '失敗' ? '届かなかった操作と、応答しなかった機器がここに出ます' : null })); return; }
      const byDay = [];
      for (const r of rows) { const day = relDay(r.created_at, rt.now()); let g = byDay.find((x) => x.day === day); if (!g) byDay.push((g = { day, rows: [] })); g.rows.push(r); }
      listBox.replaceChildren(...byDay.map((g) => section(h('div', { class: 'inset', role: 'list' }, g.rows.map((r) => logRow(r))), { header: g.day })));
    }
    function logRow(r) {
      const failed = r.status === 'failed', skipped = r.status === 'skipped';
      const why = r.auto ? `自動実行「${r.auto}」` : r.source === 'voice' ? `声で${r.why ?? ''}` : r.scene ? `場面「${r.scene}」` : SRC[r.source];
      const st = failed ? h('span', { class: 'p10-st failed' }, '失敗') : skipped ? h('span', { class: 'p10-st skipped' }, '応答なし') : r.status === 'sending' ? h('span', { class: 'p10-st' }, '送信中') : h('span', { class: 'p10-ms num' }, r.ms ? `${(r.ms / 1000).toFixed(1)}秒` : '');
      const el = h('div', { class: `row p10-lrow ${open.has(r.id) ? 'open' : ''}`, role: 'listitem', tabindex: 0, 'aria-expanded': String(open.has(r.id)), 'data-source': r.source },
        h('span', { class: 'p10-time num' }, hm(r.created_at)),
        h('span', { class: 'main' }, h('span', { class: 'title' }, `${r.name}を${r.what.replace(/^(\d)/, ' $1')}`), h('span', { class: 'subtitle' }, failed || skipped ? r.reason : why)),
        st);
      const wrap = h('div', { class: 'p10-lwrap' }, el);
      if (open.has(r.id)) wrap.append(chain(r));
      pressable(el, () => { open.has(r.id) ? open.delete(r.id) : open.add(r.id); draw(); });
      return wrap;
    }
    function chain(r) {
      const steps = [];
      if (r.source === 'voice') steps.push(['話した言葉', r.why || '', 'mic']);
      else if (r.why) steps.push(['きっかけ', r.why, r.auto ? (/湿度/.test(r.why) ? 'droplets' : TRIG_ICON[/℃/.test(r.why) ? 'temp' : /家/.test(r.why) ? 'arrive' : 'time']) : 'clock']);
      if (r.auto) steps.push(['自動実行', `「${r.auto}」`, 'workflow']);
      if (r.scene) steps.push(['場面', `「${r.scene}」`, 'play.circle']);
      if (!r.auto && !r.scene && r.source !== 'voice') steps.push(['押した所', SRC[r.source] || '家の画面から', 'hand.tap']);
      steps.push(['送った操作', `${r.name}を${r.what}`, 'arrow.up.right']);
      steps.push(['結果', r.status === 'ok' ? `届きました（${r.via ?? ''}${r.ms ? `・${(r.ms / 1000).toFixed(1)}秒` : ''}）` : r.status === 'failed' ? `届きませんでした。${r.reason ?? ''}` : r.status === 'skipped' ? `送りませんでした。${r.reason ?? ''}` : '送信中', r.status === 'ok' ? 'checkmark.circle' : 'exclamationmark.triangle']);
      return h('ol', { class: 'p10-chain', 'aria-label': 'なぜ動いたか' }, steps.map(([k, v, ic], i) => h('li', { class: i === steps.length - 1 && r.status !== 'ok' ? 'bad' : '' }, h('span', { class: 'p10-cico' }, icon(ic)), h('span', {}, h('b', {}, k), v))));
    }
    draw();
    c.onData((ch) => { if (!ch || ch.table === 'commands') draw(); });
    return box;
  },
});

// ---------- リモコンを撮る ----------
const STAGES = ['周りをぼかす', '送信', 'ボタンを読む', '使えるボタンを探す'];
registerBlock('ui.p10_scan', {
  slot: 'media',   // カメラの型で画面いっぱいに置く（映像を自分で描く）
  render(item, c) {
    const rt = c.rt, nid = item.node || 'home';
    const W = 402, H = 874, dpr = Math.min(2, window.devicePixelRatio || 1);
    const canvas = h('canvas', { width: W * dpr, height: H * dpr, 'aria-hidden': 'true' });
    const g = canvas.getContext('2d'); g.scale(dpr, dpr);
    const NS = 'http://www.w3.org/2000/svg';
    const over = document.createElementNS(NS, 'svg'); over.setAttribute('viewBox', `0 0 ${W} ${H}`); over.setAttribute('class', 'p10-scan-over');
    const guide = h('div', { class: 'p10-scan-guide', 'aria-hidden': 'true' }, h('i', { class: 'tl' }), h('i', { class: 'tr' }), h('i', { class: 'bl' }), h('i', { class: 'br' }));
    const pill = statusPill({ kind: 'demo', text: 'リモコン全体を枠に入れてください', onMedia: true });
    pill.querySelector('.icon')?.remove(); pill.querySelector('.dot')?.remove();
    const close = iconButton('xmark', { a11y: 'やめる', cls: 'clear', onTap: () => { c.exec(`call:${nid}.scan_cancel`); c.exec('back'); } });
    const top = h('div', { class: 'p10-scan-top' }, close, pill);
    const hint = h('p', { class: 'p10-scan-hint' }, '写真はボタンを読むためだけに送り、リモコンの周りはぼかします');
    const shutter = shutterButton({ onTap: () => c.exec(`call:${nid}.scan_shoot`) });
    const bottom = h('div', { class: 'p10-scan-bottom' }, hint, h('div', { class: 'p10-scan-shut' }, shutter));
    const wait = h('div', { class: 'p10-scan-wait' });
    const el = h('div', { class: 'p10-scan', role: 'img', 'aria-label': 'カメラの映像。机の上のリモコン' }, canvas, over, guide, top, bottom, wait);
    let lastPhase = null, blur = 0, frozenT = 0, sheet = null;
    c.live((now) => {
      const sc = nodeOf(rt)?.out.scan;
      const phase = sc?.phase || 'aim';
      const t = now / 1000;
      const target = phase === 'aim' ? 0 : 1;
      blur += (target - blur) * 0.12;
      if (phase === 'aim') frozenT = t;
      drawRemoteScene(g, { width: W, height: H, t: frozenT, blur: phase === 'aim' ? 0 : blur, shake: phase === 'aim' });
      if (phase !== lastPhase) { lastPhase = phase; onPhase(phase, sc); }
    });
    function onPhase(phase, sc) {
      const aiming = phase === 'aim';
      guide.style.display = aiming ? '' : 'none';
      bottom.style.display = aiming ? '' : 'none';
      pill.style.display = aiming ? '' : 'none';
      el.classList.toggle('frozen', !aiming);
      over.replaceChildren();
      if (!aiming && phase !== 'draft') {
        const i = Math.max(0, STAGES.findIndex((_, k) => ['blur', 'send', 'read', 'match'][k] === phase));
        wait.replaceChildren(aiWaiting({ text: 'リモコンのボタンを読んでいます', stages: STAGES, current: i, eta: 'あと数秒', onCancel: () => { c.exec(`call:${nid}.scan_cancel`); c.exec('back'); } }));
        wait.style.display = '';
        if (phase === 'read' || phase === 'match') drawBoxes(phase === 'match');
      } else wait.style.display = 'none';
      if (phase === 'draft' && sc?.result) { drawBoxes(true, sc.result); openDraft(sc.result); }
    }
    function drawBoxes(matched, result) {
      const keys = (result || nodeOf(rt)?.out.scan?.result || { keys: DEFAULT_KEYS }).keys;
      over.replaceChildren();
      for (const k of keys) {
        const b = remoteKeyRect(k, W, H);
        const cls = !matched ? 'seen' : k.code ? 'ok' : 'miss';
        const r = document.createElementNS(NS, 'rect');
        Object.entries({ x: b.x - 3, y: b.y - 3, width: b.w + 6, height: b.h + 6, rx: 7, class: `kbox ${cls}` }).forEach(([a, v]) => r.setAttribute(a, v));
        over.append(r);
      }
    }
    function openDraft(res) {
      if (sheet) return;
      const st = { name: res.name, room: res.room };
      const mapped = res.keys.filter((k) => k.code).length;
      // 下書きのリモコン画面: 写真の並び（上から下・左から右）のまま、使えるボタンと対応の無いボタン
      const order = [...res.keys].sort((p, q) => (Math.abs(p.y - q.y) < 0.03 ? p.x - q.x : p.y - q.y));
      const pad = h('div', { class: 'p10-pad p10-draftpad', role: 'group', 'aria-label': `${res.keys.length}個のボタンのうち${mapped}個を使えるようにしました` },
        order.map((k) => h('div', { class: `p10-key ${k.code ? '' : 'miss'} ${k.primary ? 'wide' : ''}` }, k.code ? null : icon('link.slash'), k.label)));
      const missing = res.keys.filter((k) => !k.code);
      const body = h('div', { class: 'p10-draft' },
        h('div', { class: 'p10-draft-meta' },
          h('div', { class: 'r-title' }, 'オーディオのリモコン'),
          h('span', { class: 'conf' }, icon('exclamationmark'), '確認してください'),
          h('p', { class: 'p10-sub' }, `${res.keys.length}個のボタンのうち${mapped}個を使えるようにしました`)),
        pad,
        missing.length ? h('p', { class: 'p10-note' }, icon('info.circle'), `${missing.map((k) => `「${k.label}」`).join('')}は、あとで本体のリモコンから覚えさせてください`) : null,
        h('div', { class: 'p10-field' }, textField({ label: '名前', value: st.name, onChange: (v) => { st.name = v.trim() || res.name; } })),
        h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, '部屋'), segment(ROOMS, { value: st.room, onChange: (v) => { st.room = v; } })),
        h('div', { class: 'r-src' }, icon('cloud-upload'), 'クラウドで推定。写真は読み終えたら消します'));
      // 保存は下端に固定。撮り直すは灰色の副ボタン（全幅にしない）
      const foot = h('div', { class: 'btn-row p10-draft-foot' }, button({ label: '撮り直す', variant: 'secondary', onTap: () => { sheet.close(); sheet = null; c.exec(`call:${nid}.scan_start`); } }),
        button({ label: '保存', variant: 'primary', onTap: () => { c.exec(`call:${nid}.scan_save`, { name: st.name, room: st.room }); sheet.close(); sheet = null; c.exec('back'); showToast(c.view.overlay, { text: `${st.name}を${st.room}に追加しました`, iconName: 'checkmark.circle' }); } }));
      sheet = openSheet(c.view.overlay, { title: '下書き', titleCenter: true, content: body, footer: foot, detents: ['mid', 'high'], detent: 'high', onClose: () => { if (sheet) { sheet = null; if (nodeOf(rt)?.out.scan?.phase === 'draft') { c.exec(`call:${nid}.scan_start`); } } } });
    }
    return el;
  },
});
const DEFAULT_KEYS = [{ x: 0.5, y: 0.11, w: 0.2, h: 0.07 }, { x: 0.25, y: 0.25, w: 0.22, h: 0.06 }, { x: 0.75, y: 0.25, w: 0.22, h: 0.06 }, { x: 0.5, y: 0.38, w: 0.26, h: 0.07 }, { x: 0.5, y: 0.56, w: 0.26, h: 0.07 }, { x: 0.25, y: 0.47, w: 0.2, h: 0.06 }, { x: 0.75, y: 0.47, w: 0.2, h: 0.06 }, { x: 0.3, y: 0.72, w: 0.22, h: 0.06 }, { x: 0.7, y: 0.72, w: 0.22, h: 0.06 }];
export { REMOTE, holdToConfirm };
