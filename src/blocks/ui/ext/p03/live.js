// 画面部品（p03 の内部）: 記録中のダッシュボード（DESIGN-SYSTEM §3.4 T04・§10 P03）。
// 上: 状態の帯（● 記録中＋経過）と鍵。中: 主数字（押すと距離 → 時間 → ペース）・副数字 3 つ・地図の小窓（押すと地図が主）。
// 下: ラップ（記録中。灰色の地の副ボタン）・一時停止（記録中）／再開（一時停止中・主）と、長押し 1 秒で終了。ロック中は鍵の長押しで解除するまで触れない。
import { registerBlock } from '../../../../core/registry.js';
import { h, icon, pressable } from '../../../../ui/dom.js';
import { button, holdToConfirm } from '../../../../ui/kit.js';
import { city, fit } from './_map.js';
import { paceText, clock } from '../../../ext/p03/_util.js';

const MAIN = ['distance', 'time', 'pace'];

registerBlock('ui._p03_live', {
  slot: 'media',   // T04 の画面いっぱいに置く（状態の帯・主数字・操作を自分で並べる）
  render(item, c) {
    const rt = c.rt, id = item.rec, o = () => rt.nodes.get(id)?.out || {};
    const theme = c.view.theme === 'dark' ? 'dark' : 'light';
    let mainKey = 'distance', bigMap = false;

    const val = (k) => {
      const r = o();
      if (k === 'distance') return { label: '距離', v: ((r.distance_m || 0) / 1000).toFixed(2), unit: 'km' };
      if (k === 'time') return { label: '時間', v: clock(r.moving_s || 0), unit: '' };
      if (k === 'pace') return { label: r.sport === 'ride' ? '速さ' : 'ペース', v: r.sport === 'ride' ? (r.pace_s ? (3600 / r.pace_s).toFixed(1) : '—') : paceText(r.pace_s), unit: r.sport === 'ride' ? 'km/h' : '/km' };
      if (k === 'hr') return { label: '心拍', v: r.hr ? String(r.hr) : '—', unit: r.hr ? 'bpm' : '' };
      return { label: '', v: '' };
    };

    // 状態の帯と鍵
    const pauseMark = icon('pause.fill'); pauseMark.classList.add('p03-pmark');
    const pill = h('div', { class: 'pill recording', role: 'status' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), pauseMark, h('span', { class: 'txt' }, ''));
    const lockBtn = h('button', { class: 'icon-btn p03-lock', 'aria-label': '画面をロック' }, icon('lock.open'));
    pressable(lockBtn, () => { if (!o().locked) c.exec(`call:${id}.lock`); }, { longPress: () => { if (o().locked) c.exec(`call:${id}.unlock`); }, longMs: 1000 });
    const top = h('div', { class: 'p03-live-top' }, pill, lockBtn);

    // 帯（ラップ）。自動一時停止は状態の帯だけで伝える（同じことを 2 回言わない）
    const lapBand = h('div', { class: 'p03-lap', role: 'status', 'aria-live': 'polite' });

    // 主数字
    const mLabel = h('div', { class: 'm-label' }), mVal = h('span'), mUnit = h('span', { class: 'm-unit' });
    // 押せる手がかり: 下に 3 つの点（今どれか）。初めの 1 回だけ「押すと切り替わります」
    const dots = h('div', { class: 'p03-dots', 'aria-hidden': 'true' }, MAIN.map(() => h('i')));
    const tip = h('div', { class: 'p03-tip' }, '押すと切り替わります');
    if (rt.ui.p03_main_tried) tip.style.display = 'none';
    const main = h('button', { class: 'metric xl p03-main', 'aria-label': '主な数字。押すと距離・時間・ペースを切り替え' }, mLabel, h('div', { class: 'm-value' }, mVal, mUnit), dots, tip);
    pressable(main, () => { mainKey = MAIN[(MAIN.indexOf(mainKey) + 1) % MAIN.length]; rt.ui.p03_main_tried = true; tip.style.display = 'none'; paint(true); });
    // 副数字（主以外の 3 つ）
    const subs = [0, 1, 2].map(() => { const l = h('div', { class: 'm-label' }), v = h('span'), u = h('span', { class: 'm-unit' }); return { el: h('div', { class: 'metric m' }, l, h('div', { class: 'm-value' }, v, u)), l, v, u }; });
    const subRow = h('div', { class: 'p03-subs' }, subs.map((s) => s.el));

    // 地図の小窓
    const mapEl = h('button', { class: 'p03-minimap', 'aria-label': '地図。押すと大きく' });
    pressable(mapEl, () => { bigMap = !bigMap; root.classList.toggle('map-main', bigMap); mapKey = ''; paint(true); });
    let mapKey = '';
    const drawMap = () => {
      const r = o(), route = r.route || [], p = r.pos;
      const w = 370, hgt = bigMap ? 360 : Math.round(Math.max(150, Math.min(300, mapEl.clientHeight || 168)));
      const key = `${route.length}:${p ? Math.round(p.x / 5) + ',' + Math.round(p.y / 5) : ''}:${bigMap}:${hgt}`;
      if (key === mapKey) return;
      mapKey = key;
      const f = route.length > 3 ? fit([...route, ...(p ? [p] : [])], w, hgt, 28, 1.6) : { center: p || { x: 0, y: 0 }, zoom: 1.6 };
      mapEl.innerHTML = city().renderSVG({ width: w, height: hgt, center: f.center, zoom: f.zoom, theme, route, user: p ? { x: p.x, y: p.y, accuracy_m: p.accuracy } : null, style: 'muted', labels: bigMap });
    };

    // 操作
    // 一時停止（再開）は塗りの主ボタン、終了は輪郭のボタンで「終了」＋小さく「長押し」（§5.9・§5.12 の 64pt）
    const pauseBtn = button({ label: '一時停止', iconName: 'pause.fill', variant: 'primary', size: 'big', onTap: () => c.exec(`call:${id}.pause`) });
    const resumeBtn = button({ label: '再開', iconName: 'play.fill', variant: 'primary', size: 'big', onTap: () => c.exec(`call:${id}.resume`) });
    const endBtn = holdToConfirm({ label: '終了', iconName: 'stop.fill', onConfirm: () => c.exec(`call:${id}.finish`) });
    endBtn.classList.add('p03-end');
    endBtn.setAttribute('aria-label', '終了。長押しで終了します');
    const endLabel = endBtn.querySelector('.label');
    endLabel.replaceWith(h('span', { class: 'label p03-end-label' }, h('span', { class: 'l1' }, '終了'), h('span', { class: 'l2' }, '長押し')));
    // 手動ラップ: 押した所で区切る（1km ごとのスプリットとは別）。走っている間だけ出す
    const lapBtn = button({ label: 'ラップ', iconName: 'flag', variant: 'secondary', size: 'big', a11y: 'ラップ。ここで区切ります', onTap: () => c.exec(`call:${id}.lap`) });
    lapBtn.classList.add('p03-lapbtn');
    const ctl = h('div', { class: 'btn-row p03-ctl' }, lapBtn, pauseBtn, resumeBtn, endBtn);

    // ロック中: 案内は鍵のすぐ下に出し、案内そのものも長押しで解除できる
    const shieldHint = h('button', { class: 'p03-shield-hint', 'aria-label': 'ロック中。長押しで解除' }, icon('lock'), h('span', {}, '長押しで解除'));
    pressable(shieldHint, () => {}, { longPress: () => { if (o().locked) c.exec(`call:${id}.unlock`); }, longMs: 1000 });
    const shield = h('div', { class: 'p03-shield' }, shieldHint);
    const body = h('div', { class: 'p03-live-body' }, lapBand, main, subRow, mapEl);
    const root = h('div', { class: 'p03-live' }, top, body, h('div', { class: 'p03-live-bottom' }, ctl), shield);

    // ラップの帯（4 秒）
    let lapTimer = null;
    const offLap = rt.on(`${id}.lap`, (p) => {
      if (!root.isConnected) return;
      const r = o(), n = p?.n ?? 1, km = (n * Number(rt.settings.autolap_m || 1000)) / 1000;
      lapBand.textContent = `${Number.isInteger(km) ? km : km.toFixed(1)}km　${paceText(p?.s / (Number(rt.settings.autolap_m || 1000) / 1000))}/km`;
      lapBand.classList.add('on');
      clearTimeout(lapTimer); lapTimer = setTimeout(() => lapBand.classList.remove('on'), 4000);
      void r;
    });
    void offLap;
    // 手動ラップの帯: 「ラップ2　6:52・5'31"/km」（ラップの時間を先に。ストップウォッチの作法）
    rt.on(`${id}.manual_lap`, (p) => {
      if (!root.isConnected || !p) return;
      const pace = p.m > 30 ? `・${paceText(p.s / (p.m / 1000))}/km` : '';
      lapBand.textContent = `ラップ${p.n}　${clock(p.s)}${pace}`;
      lapBand.classList.add('on');
      clearTimeout(lapTimer); lapTimer = setTimeout(() => lapBand.classList.remove('on'), 4000);
    });

    let lastState = '';
    function paint(force = false) {
      const r = o();
      const m = val(mainKey);
      mLabel.textContent = m.label; mVal.textContent = m.v; mUnit.textContent = m.unit;
      const others = ['distance', 'pace', 'time', 'hr'].filter((k) => k !== mainKey).slice(0, 3);
      others.forEach((k, i) => { const v = val(k); subs[i].l.textContent = v.label; subs[i].v.textContent = v.v; subs[i].u.textContent = v.unit; });
      const st = r.state;
      const paused = st === 'paused' || (st === 'auto_paused' && !r.waiting);
      if (st !== lastState || force) {
        lastState = st;
        root.classList.toggle('paused', paused);
        pauseBtn.style.display = st === 'recording' || (st === 'auto_paused' && r.waiting) ? '' : 'none';
        resumeBtn.style.display = paused ? '' : 'none';
        lapBtn.style.display = st === 'recording' ? '' : 'none';
      }
      let kind = 'recording', text = `記録中　${clock(r.elapsed_s || 0)}`;
      if (st === 'paused') { kind = 'paused'; text = `一時停止中　${clock(r.elapsed_s || 0)}`; }
      else if (st === 'auto_paused' && r.waiting) { kind = 'listening'; text = '動き出すと記録が始まります'; }
      else if (st === 'auto_paused') { kind = 'p03-stopped'; text = '止まっています・走ると再開'; }
      if (pill._k !== kind) { pill._k = kind; pill.className = `pill ${kind}`; }
      const mi = MAIN.indexOf(mainKey);
      if (dots._i !== mi) { dots._i = mi; [...dots.children].forEach((d, i) => d.classList.toggle('on', i === mi)); }
      if (pill._t !== text) { pill._t = text; pill.querySelector('.txt').textContent = text; }
      const locked = !!r.locked;
      if (root._locked !== locked) {
        root._locked = locked; root.classList.toggle('locked', locked);
        lockBtn.replaceChildren(icon(locked ? 'lock' : 'lock.open'));
        lockBtn.setAttribute('aria-label', locked ? 'ロック中。長押しで解除' : '画面をロック');
      }
      drawMap();
    }
    paint(true);
    c.live(() => paint());
    return root;
  },
});
