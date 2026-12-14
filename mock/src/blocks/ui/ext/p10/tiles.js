// p10 家電操作: 型 T06 のタイルの作り方（ui.device_card）と、機器ごとの詳細シート。
// 状態は devices.state と output.device_control の出口（pending・flash）を合わせて出す。送信中は「送る先の値」を先に見せ、
// 失敗したら元の値に戻して理由を出す（T06 の failed）。
import { defineTileAdapter } from '../../../../app/tpl/T06.js';
import { h, svg, icon, pressable, hm, relDay } from '../../../../ui/dom.js';
import { showToast } from '../../../../ui/overlays.js';
import { button, segment, slider, holdToConfirm, spinner, toggle } from '../../../../ui/kit.js';
import { chart } from '../../../../ui/chart.js';
import { runQuery } from '../../_shared.js';
import { kindOf, fullName, fmtTemp, MODES, ROUTE, route, latencyOf, triggerText, syntheticWeek, freshness } from '../../../ext/p10/model.js';
import { openVoice } from './voice.js';

export const nodeOf = (rt, type = 'output.device_control') => [...rt.nodes.values()].find((n) => n.cfg.type === type) || null;
const devRow = (rt, slug) => rt.db.all('SELECT * FROM "devices" WHERE slug = ?', [slug], 'devices')[0] || null;
const shortName = (d) => (d.name.startsWith(`${d.room}の`) ? d.name.slice(d.room.length + 1) : d.name);

/** 画面に出す状態（送信中なら送る先の値） */
export function viewState(rt, d) {
  const n = nodeOf(rt);
  const p = n?.out.pending?.[d.slug];
  const f = n?.out.flash?.[d.slug];
  const s = { ...(d.state || {}), ...(p && !p.probe ? p.set : {}) };
  const status = p ? 'sending' : d.reach === 'unreachable' ? 'unreachable' : f ? 'failed' : 'idle';
  return { s, status, pending: p, flash: f, node: n };
}

// ---------- タイル ----------
defineTileAdapter('ui.device_card', { empty: (item, c) => ({ icon: 'house', title: `${c.rt.ui.room?.value ?? ''}の機器はまだありません`, body: '右上のカメラでリモコンを撮ると、この部屋に機器を足せます' }), tiles: (item, c) => {
  const rt = c.rt;
  const room = rt.ui.room?.value ?? 'すべて';
  const all = room === 'すべて';
  const rows = (runQuery(c, item.source) || []).filter((d) => all || d.room === room);
  const sense = nodeOf(rt, 'input.device_event');
  const nodeId = nodeOf(rt)?.id || 'home';
  failToasts(c, rows);
  // 右上の「声で操作」（emit:p10_voice）。家の画面を描くたびに、今の描き先を覚えておく
  rt._p10HomeC = c;
  if (!rt._p10VoiceHooked) { rt._p10VoiceHooked = true; rt.on('ev.p10_voice', () => rt._p10HomeC && openVoice(rt._p10HomeC)); }
  const cd = nodeOf(rt)?.out.countdown || {};
  return rows.map((d) => {
    const k = kindOf(d);
    const { s, status, flash } = viewState(rt, d);
    const on = status !== 'unreachable' && k.on(s);
    const t = {
      key: d.slug, size: d.tile || 's', group: all ? d.room : '', name: all ? shortName(d) : shortName(d),
      icon: on || !k.iconOff ? k.icon : k.iconOff, on, status, note: flash?.text,
      state: k.text(s),
      detail: (api) => detailView(d.slug, api),
      detailTitle: fullName(d),
    };
    // 自動実行・予定で動いた直後（30 分）は、それと分かるように
    const lastCmd = rt.db.all('SELECT * FROM "commands" WHERE dev = ? ORDER BY created_at DESC LIMIT 1', [d.slug], 'commands')[0];
    if (status === 'idle' && lastCmd?.source === 'auto' && lastCmd.status === 'ok' && rt.now() - lastCmd.created_at < 30 * 60000) t.state += '・自動';
    // PC: スリープ・シャットダウンの数え下げ中（もう一度押すと取り消す）
    if (cd[d.slug]) { t.state = `${Math.max(1, Math.ceil((cd[d.slug].until - rt.t) / 1000))}秒後に${cd[d.slug].verb}`; t.a11y = `${fullName(d)}、${t.state}。押して取り消す`; }
    const p = k.primary(s);
    if (p && d.kind !== 'sensor') t.tap = () => c.exec(`call:${nodeId}.tap`, { slug: d.slug });
    if (d.kind === 'sensor') {
      const ser = sense?.out.series?.[d.slug] || [];
      t.icon = 'thermometer'; t.value = s.temp == null ? '—' : s.temp.toFixed(1); t.unit = '℃';
      // 値がいつ届いたか（嘘の状態を出さない）。30 分を超えたら「古い値」と分かるように
      const fr = freshness(sense?.out.seen?.[d.slug], rt.now());
      t.state = `湿度 ${s.hum == null ? '—' : Math.round(s.hum)}%・${fr.text}`;
      if (fr.stale) t.tag = '古い値';
      // タイルは軸なしの小さな線だけ（§10 P10 の sparkline）。目盛りのあるグラフは詳細のシートに置く
      t.size = 'w';
      t.bodyKey = ser.map((x) => x.temp).join(',');
      t.body = () => sparkline(ser.map((x) => x.temp));
      t.a11y = `${fullName(d)}、${t.value}度、湿度${s.hum == null ? '不明' : Math.round(s.hum)}%、${fr.text === '今' ? 'たった今' : fr.text}の値。押して詳細`;
    }
    return t;
  });
} }, { app: 'home_control' });

defineTileAdapter('scene_toast', (row, c) => {
  const ls = nodeOf(c.rt)?.out.last_scene;
  if (!ls || ls.slug !== row.slug) return null;
  if (!ls.total) return `「${row.name}」: 変える機器はありません`;
  return `「${row.name}」${ls.total}台を操作${ls.skipped.length ? `。${ls.skipped[0]}は応答なし` : ''}`;
}, { app: 'home_control' });

// 失敗した操作は、タイルの理由に加えて「再試行」付きのトーストでも知らせる（§5.5）
function failToasts(c, rows) {
  const rt = c.rt, n = nodeOf(rt), seen = (rt._p10FailSeen ||= {});
  for (const d of rows) {
    const f = n?.out.flash?.[d.slug];
    if (!f) { delete seen[d.slug]; continue; }
    if (seen[d.slug] === f.until || !c.view?.overlay) continue;
    seen[d.slug] = f.until;
    showToast(c.view.overlay, { text: `${shortName(d)}に${f.text}`, iconName: 'exclamationmark.triangle', action: { label: '再試行', onTap: () => c.exec(`call:${n.id}.tap`, { slug: d.slug }) } });
  }
}

// ---------- 小さなグラフ ----------
// 軸なしの線（高さ 32pt）。上下は最小・最大の ±0.5℃ に収め、枠からはみ出さない。右に 24 時間の幅を文字で添える
function sparkline(vals) {
  const box = h('div', { class: 'p10-spark', 'aria-hidden': 'true' });
  if (vals.length < 2) return box;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const W = 150, H = 32, y0 = lo - 0.5, y1 = hi + 0.5;
  const X = (i) => 2 + (i / (vals.length - 1)) * (W - 6), Y = (v) => 2 + (1 - (v - y0) / (y1 - y0)) * (H - 4);
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ');
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
  s.append(svg('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }));
  box.append(h('div', { class: 'p10-spark-plot' }, s, h('i', { class: 'p10-spark-dot', style: { top: `${(Y(vals.at(-1)) / H) * 100}%` } })));
  box.append(h('div', { class: 'p10-spark-cap num' }, `24時間 ${lo.toFixed(1)}〜${hi.toFixed(1)}℃`));
  return box;
}
function dayChart(ser, w, hgt) {
  // 1 時間ごとに間引く（目盛りは 4 時間おき）。最後は「今」
  const pts = ser.filter((_, i) => (ser.length - 1 - i) % 2 === 0);
  const data = pts.map((p, i) => ({ label: i === pts.length - 1 ? '今' : `${new Date(p.t).getHours()}時`, y: p.temp }));
  return chart({ kind: 'line', data, width: w, height: hgt, format: 'num1', a11y: `24時間の室温。${Math.min(...ser.map((p) => p.temp)).toFixed(1)}度から${Math.max(...ser.map((p) => p.temp)).toFixed(1)}度` });
}

// ---------- 詳細シート ----------
function detailView(slug, api) {
  const { c } = api;
  const rt = c.rt;
  const root = h('div', { class: 'p10-detail' });
  let sig = '', holdBusy = false;
  const node = () => nodeOf(rt);
  const send = (set, what) => c.exec(`call:${node()?.id || 'home'}.send`, { slug, set, what });
  const draw = () => {
    const d = devRow(rt, slug);
    if (!d) return;
    const v = viewState(rt, d);
    root.replaceChildren(...build(d, v, { send, c, rt, setBusy: (b) => { holdBusy = b; } }));
  };
  const sigOf = () => { const d = devRow(rt, slug); const v = d && viewState(rt, d); return JSON.stringify([d?.state, d?.reach, !!v?.pending, v?.flash?.text, rt.db.versions.commands, !!nodeOf(rt)?.out.countdown?.[slug]]); };
  draw(); sig = sigOf();
  api.live(() => { if (holdBusy) return; const s = sigOf(); if (s !== sig) { sig = s; draw(); } });
  return root;
}

function build(d, v, ctx) {
  const { rt } = ctx;
  const k = kindOf(d);
  const out = [];
  if (v.status === 'unreachable' || v.pending?.probe) { out.push(unreachableView(d, v, ctx)); out.push(historyView(d, rt)); return out; }
  if (v.flash) out.push(h('div', { class: 'banner critical p10-fail', role: 'alert' }, icon('exclamationmark.triangle'), h('div', { class: 'b-text' }, v.flash.reason)));
  const hero = h('div', { class: 'p10-hero' });
  out.push(hero);
  const s = v.s;
  switch (d.kind) {
    case 'light': hero.append(lightView(d, v, ctx)); break;
    case 'aircon': hero.append(airconView(d, v, ctx)); break;
    case 'curtain': hero.append(curtainView(d, v, ctx)); break;
    case 'tv': case 'audio': hero.append(remoteView(d, v, ctx)); break;
    case 'heater': hero.append(heaterView(d, v, ctx)); break;
    case 'lock': hero.append(lockView(d, v, ctx)); break;
    case 'pc': hero.append(pcView(d, v, ctx)); break;
    case 'sensor': hero.append(sensorView(d, v, ctx)); break;
    default: hero.append(h('div', {}, k.text(s)));
  }
  if (d.spec?.est && rt.settings.show_estimated !== false) out.push(h('p', { class: 'p10-note' }, icon('info.circle'), '赤外線の機器は状態を返さないため、表示は最後に送った設定です。本体のリモコンで操作すると合わなくなります'));
  out.push(infoRows(d));
  if (d.kind !== 'sensor') out.push(historyView(d, rt));   // 温湿度計は送る操作が無い
  return out;
}

// 予定（タイマー）: 点いている物を N 分後に消す
function timerField(d, { c, rt }) {
  const n = nodeOf(rt);
  const tm = n?.out.timers?.[d.slug];
  const opts = ['なし', '30分', '1時間', '2時間'];
  const mins = [0, 30, 60, 120];
  const cur = tm ? opts[mins.indexOf(tm.mins)] ?? 'なし' : 'なし';
  const left = tm ? Math.max(0, Math.round((tm.at - rt.t) / 60000)) : null;
  return h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, tm ? `切る予定　あと${left}分` : '切る予定'),
    segment(opts, { value: cur, a11y: '切る予定', onChange: (_, i) => c.exec(`call:${n?.id || 'home'}.timer`, { slug: d.slug, mins: mins[i] }) }));
}
function sendingLine(v) { return v.pending ? h('div', { class: 'p10-sending', role: 'status' }, spinner(14), '送信中') : null; }
function bigPower(label, onTap, primary) { const b = button({ label, variant: primary ? 'primary' : 'secondary', block: true, onTap }); b.classList.add('p10-power'); return b; }

// 照明: 大きなオン/オフ・縦の太い明るさのスライダー・色温度
const CTS = [['電球色', 2700], ['温白色', 3500], ['昼白色', 5000], ['昼光色', 6500]];
function lightView(d, v, ctx0) {
  const { send, setBusy } = ctx0;
  const s = v.s, on = !!s.power;
  let level = s.level ?? 100;
  const fill = h('i', { class: 'vs-fill' });
  const num = h('div', { class: 'vs-num num' });
  const vs = h('div', { class: `p10-vslider ${on ? 'on' : ''}`, role: 'slider', tabindex: 0, 'aria-label': '明るさ', 'aria-valuemin': 1, 'aria-valuemax': 100 }, fill, num, h('div', { class: 'vs-ico' }, icon(on ? 'lightbulb' : 'lightbulb.slash')));
  // 数字が灯りの面に入る高さでは、数字を黒にする（明るい黄色の上の白い文字は読めない）
  const paint = () => { fill.style.height = `${on ? level : 0}%`; num.textContent = on ? `${level}%` : 'オフ'; vs.classList.toggle('full', on && level >= 84); vs.setAttribute('aria-valuenow', level); };
  paint();
  let drag = null;
  vs.addEventListener('pointerdown', (e) => { drag = { y: e.clientY, l0: on ? level : 0 }; setBusy(true); vs.setPointerCapture(e.pointerId); });
  vs.addEventListener('pointermove', (e) => { if (!drag) return; const r = vs.getBoundingClientRect(); level = Math.max(1, Math.min(100, Math.round(drag.l0 + ((drag.y - e.clientY) / r.height) * 100))); fill.style.height = `${level}%`; num.textContent = `${level}%`; vs.classList.add('on'); vs.classList.toggle('full', level >= 84); });
  const end = () => { if (!drag) return; const moved = level !== drag.l0; drag = null; setBusy(false); if (moved) send({ power: true, level }, `明るさ ${level}%`); };
  vs.addEventListener('pointerup', end); vs.addEventListener('pointercancel', end);
  vs.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); level = Math.max(1, Math.min(100, level + (e.key === 'ArrowUp' ? 10 : -10))); send({ power: true, level }); } });
  const ctNow = CTS.reduce((a, b) => (Math.abs(b[1] - (s.ct ?? 3500)) < Math.abs(a[1] - (s.ct ?? 3500)) ? b : a));
  const side = h('div', { class: 'p10-side' },
    bigPower(on ? '消す' : '点ける', () => send({ power: !on }), !on),
    sendingLine(v),
    d.spec?.ct === false ? null : h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, '色'),
      h('div', { class: 'p10-ct' }, CTS.map(([name, k]) => { const b = h('button', { class: `ct ${ctNow[1] === k ? 'on' : ''}`, 'aria-pressed': String(ctNow[1] === k), style: { '--ct': ctColor(k) } }, h('i'), name); pressable(b, () => send({ power: true, ct: k }, `色 ${name}`)); return b; }))));
  side.append(timerField(d, ctx0));
  return h('div', { class: 'p10-light' }, vs, side);
}
function ctColor(k) { return { 2700: '#F5B25A', 3500: '#F7CF8A', 5000: '#F4F1E6', 6500: '#DCE9FA' }[k]; }

// エアコン: 温度の ±・運転モード
function airconView(d, v, { send, rt }) {
  const s = v.s, on = !!s.power;
  const room = rt.db.all('SELECT * FROM "devices" WHERE kind = \'sensor\' AND room = ?', [d.room], 'devices')[0];
  const temp = h('div', { class: 'p10-temp num' }, `${Number(s.set).toFixed(0)}`, h('small', {}, '℃'));
  let pendingSet = s.set, timer = null;
  const bump = (dv) => { pendingSet = Math.max(16, Math.min(30, pendingSet + dv)); temp.firstChild.textContent = String(pendingSet); clearTimeout(timer); timer = setTimeout(() => send({ set: pendingSet }), 700); };
  const pm = (ic, dv, a) => { const b = h('button', { class: 'p10-pm', 'aria-label': a }, icon(ic)); pressable(b, () => bump(dv)); return b; };
  const modes = ['heat', 'cool', 'dry', 'fan'];
  return h('div', { class: 'p10-ac' },
    h('div', { class: `p10-dial ${on ? 'on' : ''}` }, pm('minus', -1, '1度下げる'), h('div', { class: 'p10-dial-c' }, h('div', { class: 'p10-label' }, on ? `${MODES[s.mode]}の設定` : '止まっています'), temp, h('div', { class: 'p10-sub num' }, room ? `室温 ${fmtTemp(room.state?.temp)}` : '')), pm('plus', 1, '1度上げる')),
    h('div', { class: 'p10-field' }, segment(modes.map((m) => MODES[m]), { value: MODES[s.mode], a11y: '運転モード', onChange: (_, i) => send({ mode: modes[i], power: true }) })),
    bigPower(on ? '止める' : `${MODES[s.mode]}で入れる`, () => send({ power: !on }), !on),
    sendingLine(v), timerField(d, arguments[2]));
}

// カーテン: 開閉の位置
function curtainView(d, v, { send }) {
  const pos = v.s.pos ?? 0;
  const left = h('i', { class: 'cl' }), right = h('i', { class: 'cr' });
  const win = h('div', { class: 'p10-window', 'aria-hidden': 'true' }, h('div', { class: 'sky' }), left, right);
  const setVis = (p) => { left.style.width = right.style.width = `${(100 - p) / 2}%`; };
  setVis(pos);
  const label = h('div', { class: 'p10-label num' }, pos >= 95 ? '開いている' : pos <= 5 ? '閉まっている' : `${pos}%開いている`);
  const sl = slider({ value: pos, min: 0, max: 100, label: '開ける幅', onChange: (x) => { setVis(Math.round(x)); label.textContent = `${Math.round(x)}%開ける`; clearTimeout(sl._t); sl._t = setTimeout(() => send({ pos: Math.round(x) }), 500); } });
  return h('div', { class: 'p10-curtain' }, win, label, h('div', { class: 'p10-field' }, sl),
    h('div', { class: 'btn-row' }, button({ label: '開ける', variant: pos >= 95 ? 'secondary' : 'primary', onTap: () => send({ pos: 100 }) }), button({ label: '半分', variant: 'secondary', onTap: () => send({ pos: 50 }) }), button({ label: '閉める', variant: pos <= 5 ? 'secondary' : 'primary', onTap: () => send({ pos: 0 }) })),
    sendingLine(v));
}

// テレビ・オーディオ（赤外線）: 電源と、リモコンのボタン
function remoteView(d, v, { send }) {
  const on = !!v.s.power;
  const keys = (d.spec?.keys || []).filter((k) => k !== '電源');
  const pad = h('div', { class: 'p10-pad' }, keys.map((k) => { const b = h('button', { class: 'p10-key' }, k); pressable(b, () => send({ key: k })); return b; }));
  return h('div', { class: 'p10-remote' }, bigPower(d.kind === 'audio' ? (on ? '電源を切る' : '電源を入れる') : on ? '消す' : '点ける', () => send({ power: !on }), !on), sendingLine(v),
    keys.length ? h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, d.spec?.from_photo ? 'リモコン（写真から作った物）' : 'リモコン'), pad) : null);
}

// 暖房器具のプラグ: 入れるのは長押し
function heaterView(d, v, { send }) {
  const on = !!v.s.power;
  return h('div', { class: 'p10-danger' },
    h('div', { class: `p10-state-big ${on ? 'on' : ''}` }, icon('heater'), on ? '入っています' : '切れています'),
    on ? bigPower('切る', () => send({ power: false }), true) : holdToConfirm({ label: '長押しで入れる', iconName: 'power', onConfirm: () => send({ power: true }, '入れる') }),
    sendingLine(v),
    h('p', { class: 'p10-note' }, icon('exclamationmark.triangle'), `${d.spec?.watt ?? ''}Wの暖房器具です。誤って入らないよう、入れる時だけ長押しにしています。家の画面で押すと切れます`));
}

// 鍵: 施錠はすぐ、解錠は長押し
function lockView(d, v, { send }) {
  const locked = !!v.s.locked;
  return h('div', { class: 'p10-danger' },
    h('div', { class: `p10-state-big ${locked ? '' : 'warn'}` }, icon(locked ? 'lock' : 'lock.open'), locked ? '施錠しています' : '開いています'),
    locked ? holdToConfirm({ label: '長押しで解錠', iconName: 'lock.open', onConfirm: () => send({ locked: false }, '解錠') }) : bigPower('施錠する', () => send({ locked: true }), true),
    sendingLine(v),
    h('p', { class: 'p10-note' }, icon('info.circle'), `電池 ${d.spec?.battery ?? '—'}%。家の外から解錠する時は、もう一度確かめます`));
}

// 記号＋文字の 2 列の操作（塗りの大きなボタンを並べない）
function actTile(ic, label, onTap) { const b = h('button', { class: 'p10-act' }, icon(ic), h('span', {}, label)); pressable(b, onTap); return b; }

// PC: スリープ・画面ロック・音量・シャットダウン（長押し）
function pcView(d, v, { send, setBusy, rt, c }) {
  const s = v.s, awake = s.power === 'on';
  const n = nodeOf(rt), cd = n?.out.countdown?.[d.slug];
  // 数え下げ中: PC の画面にも同じ数え下げが出ている。ここで取り消せる
  if (cd) {
    return h('div', { class: 'p10-pc' },
      h('div', { class: 'p10-state-big on' }, icon('moon'), `まもなく${cd.verb}します`),
      bigPower('取り消す', () => c.exec(`call:${n.id}.cancel_countdown`, { slug: d.slug }), true),
      h('p', { class: 'p10-note' }, icon('info.circle'), `5秒待ってから${cd.verb}します。PCの画面にも同じ数え下げが出ます`));
  }
  const vol = slider({ value: s.vol ?? 30, min: 0, max: 100, label: '音量', onChange: (x) => { setBusy(true); clearTimeout(vol._t); vol._t = setTimeout(() => { setBusy(false); send({ vol: Math.round(x) }); }, 500); } });
  return h('div', { class: 'p10-pc' },
    h('div', { class: `p10-state-big ${awake ? 'on' : ''}` }, icon(awake ? 'desktopcomputer' : 'desktopcomputer.slash'), kindOf(d).text(s)),
    awake ? h('div', { class: 'p10-acts' }, actTile('moon', 'スリープ', () => send({ power: 'sleep' }, 'スリープ')), actTile('lock', '画面をロック', () => send({ locked: true }, '画面をロック')))
      : bigPower(s.power === 'sleep' ? '起こす' : '起動する', () => send({ power: 'on', locked: true }), true),
    sendingLine(v),
    awake ? h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, '音量'), vol) : null,
    awake ? holdToConfirm({ label: '長押しでシャットダウン', iconName: 'power', onConfirm: () => send({ power: 'off' }) }) : null,
    h('p', { class: 'p10-note' }, icon('info.circle'), '止まっている時は、PCを起こしてから送ります'));
}

// 24 時間の線 と 7 日の幅（日ごとの最低〜最高）を切り替える
function rangeChart(d, ser, rt) {
  const box = h('div', { class: 'p10-chart' });
  const plot = h('div');
  const show = (v) => {
    if (v === '7日') {
      const wk = syntheticWeek(d.slug, rt.now(), d.state);
      plot.replaceChildren(chart({ kind: 'range', data: wk, width: 350, height: 170, format: 'num1', a11y: `7日間の室温。${wk.map((x) => `${x.label}${x.lo}度から${x.hi}度`).join('、')}` }));
    } else plot.replaceChildren(dayChart(ser, 350, 170));
    rt._p10Range = v;
  };
  const seg = segment(['24時間', '7日'], { value: rt._p10Range || '24時間', a11y: 'グラフの期間', onChange: (v) => show(v) });
  box.append(h('div', { class: 'p10-chart-head' }, seg), plot);
  show(rt._p10Range || '24時間');
  return box;
}

// 温湿度計: 今の値・24 時間のグラフ・この値を見ている自動実行
function sensorView(d, v, { rt }) {
  const ser = nodeOf(rt, 'input.device_event')?.out.series?.[d.slug] || [];
  const autos = rt.db.all('SELECT * FROM "automations" ORDER BY pos', [], 'automations').filter((a) => a.trigger?.dev === d.slug);
  return h('div', { class: 'p10-sensor' },
    h('div', { class: 'p10-pair' }, h('div', {}, h('div', { class: 'p10-label' }, '室温'), h('div', { class: 'p10-temp num' }, (v.s.temp ?? 0).toFixed(1), h('small', {}, '℃'))),
      h('div', {}, h('div', { class: 'p10-label' }, '湿度'), h('div', { class: 'p10-temp num' }, String(Math.round(v.s.hum ?? 0)), h('small', {}, '%')))),
    h('p', { class: 'p10-sub num' }, (() => { const at = nodeOf(rt, 'input.device_event')?.out.seen?.[d.slug]; const fr = freshness(at, rt.now()); return at ? `${hm(at)}に届いた値（${fr.text === '今' ? 'たった今' : fr.text}）・1分ごとに届きます` : '値が届いていません'; })()),
    ser.length > 1 ? rangeChart(d, ser, rt) : null,
    autos.length ? h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, 'この値で動く自動実行'), h('div', { class: 'inset', role: 'list' }, autos.map((a) => h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, a.name), h('span', { class: 'subtitle' }, triggerText(a.trigger, (s) => devRow(rt, s)?.name || s))), h('span', { class: 'value' }, a.enabled ? 'オン' : 'オフ'))))) : null);
}

// 応答なし: 原因の候補と再試行
function unreachableView(d, v, { c, rt }) {
  const probing = !!v.pending?.probe;
  const hub = d.spec?.hub || 'ハブ';
  const last = d.spec?.last_seen ? `最後に応答したのは${relDay(d.spec.last_seen, rt.now()) === '今日' ? '今朝' : relDay(d.spec.last_seen, rt.now())} ${hm(d.spec.last_seen)}です` : '';
  const retry = button({ label: probing ? '確かめています' : '再試行', variant: 'primary', block: true, state: probing ? 'loading' : 'normal', onTap: () => c.exec(`call:${nodeOf(rt)?.id || 'home'}.retry`, { slug: d.slug }) });
  return h('div', { class: 'p10-unreach' },
    h('div', { class: 'p10-state-big alert' }, icon('wifi.slash'), '応答がありません'),
    h('p', { class: 'p10-sub' }, `${hub}から返事がありません。${last}`),
    h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, '確かめること'),
      h('ol', { class: 'p10-causes' },
        h('li', {}, h('b', {}, `${hub}の電源`), h('span', {}, 'ランプが消えていたら、コンセントを差し直してください')),
        h('li', {}, h('b', {}, 'Wi-Fi'), h('span', {}, 'ルーターを替えた・再起動した後は、ハブをつなぎ直す必要があります')),
        h('li', {}, h('b', {}, '距離'), h('span', {}, `${d.name}と${hub}の間が 5m を超えると届きにくくなります`)))),
    retry);
}

// つなぎ方と届くまでの時間は、ふだん見なくてよいので畳む
function infoRows(d) {
  const r = route(d);
  const rows = h('div', { class: 'inset', role: 'list' },
    h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, 'つなぎ方')), h('span', { class: 'value' }, ROUTE[r])),
    h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, '届くまで')), h('span', { class: 'value num' }, `約${(latencyOf(d) / 1000).toFixed(1)}秒`)));
  const head = h('button', { class: 'p10-fold', 'aria-expanded': 'false' }, h('span', {}, 'つなぎ方'), icon('chevron.down'));
  const box = h('div', { class: 'p10-field p10-folded' }, head, rows);
  pressable(head, () => { const open = box.classList.toggle('open'); head.setAttribute('aria-expanded', String(open)); });
  return box;
}

const SRC = { tap: '家の画面から', detail: 'この画面から', scene: '場面', auto: '自動', undo: '取り消し', retry: '送り直し', voice: '声で' };
function historyView(d, rt) {
  const rows = rt.db.all('SELECT * FROM "commands" WHERE dev = ? ORDER BY created_at DESC LIMIT 4', [d.slug], 'commands');
  if (!rows.length) return h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, '最近の操作'), h('p', { class: 'p10-sub' }, 'まだ操作していません。上のボタンで送ると、ここに届いたかどうかが残ります'));
  return h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, '最近の操作'), h('div', { class: 'inset', role: 'list' }, rows.map((r) => h('div', { class: 'row', role: 'listitem' },
    h('span', { class: 'p10-time num' }, hm(r.created_at)),
    h('span', { class: 'main' }, h('span', { class: 'title' }, r.what), h('span', { class: 'subtitle' }, [relDay(r.created_at, rt.now()) === '今日' ? null : relDay(r.created_at, rt.now()), r.auto ? `自動「${r.auto}」` : r.scene ? `場面「${r.scene}」` : SRC[r.source], r.status === 'failed' ? r.reason : null].filter(Boolean).join('・'))),
    h('span', { class: `value p10-st ${r.status}` }, r.status === 'ok' ? '' : r.status === 'failed' ? '失敗' : r.status === 'skipped' ? '応答なし' : r.status === 'sending' ? '送信中' : '')))));
}

export { toggle };
