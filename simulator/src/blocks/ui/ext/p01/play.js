// p01 の遊びの画面部品（位置ゲームの時だけ。dex.js の ui.card・ui.list から呼ぶ）。
//   spinCard   ui.card id: spin  … みちしるべのシート。円盤を横にはじいて回す（「回す」ボタンでも）。出た道具・5 分の待ち
//   hatchCard  ui.card id: hatch … まゆがかえった（T11）。3 回揺れて割れ、ノラリが出る。つよさ・かけら
//   mineCard   ui.card id: mine  … 1 匹のページ。つよさ・捕まえた日と場所・育てる（つよくする・進化）
//   cocoonList ui.list cocoons   … 持ち物のシートのまゆ（進み具合の棒と残りの距離）
// 遊びの決まり（数・確率・書き込み）は src/blocks/ext/p01/game.js。
import { h, pressable, jpDate, hm } from '../../../../ui/dom.js';
import { section, button } from '../../../../ui/kit.js';
import { creatureSVG, ballSVG, snackSVG } from '../../../../render/ext/p01.js';
import * as G from '../../../ext/p01/game.js';

const BIOME = { water: 'みず', green: 'みどり', town: 'まち', night: 'よる' };
const RARE = ['', 'よく見る', 'ときどき', 'めずらしい'];
const KIND = { park: '公園', shrine: '神社', station: '駅', shop: '店', cafe: '店' };
const pad = (n) => String(n).padStart(2, '0');
const fmt = (n) => Number(n).toLocaleString('ja-JP');
const km = (m) => (m >= 1000 ? `${(m / 1000).toFixed(m % 1000 ? 1 : 0)}km` : `${Math.round(m)}m`);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const art = (no, size = 120) => { const d = h('span', { class: 'p01-art', 'aria-hidden': 'true' }); d.innerHTML = creatureSVG(no, { size, ground: false }); return d; };
const mmss = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };

/** ほしつぶ（つよくするのに使う粒）。淡い金の粒 3 つ */
export function dustSVG(size = 40) {
  return `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true"><ellipse cx="20" cy="33" rx="11" ry="2.2" fill="rgba(0,0,0,.12)"/>
  <g stroke="#B8923A" stroke-width="1"><circle cx="14" cy="24" r="6.5" fill="#F3D98A"/><circle cx="25.5" cy="22" r="7.5" fill="#F7E3A2"/><circle cx="19.5" cy="13.5" r="5.5" fill="#F0D27C"/></g>
  <circle cx="23" cy="19" r="2" fill="#FFF8DC"/><circle cx="12.5" cy="22" r="1.5" fill="#FFF8DC"/></svg>`;
}
export function cocoonSVG(size = 40, { crack = false, shadow = true } = {}) {
  return `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true"><defs><radialGradient id="p01cc${size}" cx="38%" cy="32%" r="70%"><stop offset="0" stop-color="#FFF8E8"/><stop offset="1" stop-color="#D9C9A6"/></radialGradient></defs>
  ${shadow ? '<ellipse cx="20" cy="35.5" rx="10" ry="2.4" fill="rgba(0,0,0,.14)"/>' : ''}<path d="M20 5c7 0 11 8 11 16s-5 13-11 13S9 29 9 21 13 5 20 5Z" fill="url(#p01cc${size})" stroke="#B9A57E" stroke-width="1"/>
  <path d="M11 17c5 2 13 2 18 0M10 24c6 2 14 2 20 0" fill="none" stroke="#C5B28A" stroke-width="1.2" stroke-linecap="round"/>
  ${crack ? '<path d="M14 12l3 3-2 3 4 2-1 3 3 2" fill="none" stroke="#8C7A55" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>' : ''}</svg>`;
}
function itemArt(key, size = 40) {
  const d = h('span', { class: 'p01-item-art', 'aria-hidden': 'true' });
  d.innerHTML = key === 'amidama' ? ballSVG({ size }) : key === 'snack' ? snackSVG(size) : cocoonSVG(size);
  return d;
}

// ---------- みちしるべ ----------
export function spinCard(item, c) {
  const rt = c.rt, db = rt.db;
  const stop = c.scope?.row || {};
  const el = h('div', { class: 'p01-stopcard' });
  el.append(h('p', { class: 'p01-stop-sub' }, `${KIND[stop.kind] || '場所'}のみちしるべ・回すと道具が出ます`));
  // 円盤（8 つの扇。アクセントの濃淡 2 段だけ）
  const disc = h('div', { class: 'p01-disc', role: 'img', 'aria-label': '円盤。横にはじくと回ります' });
  const wedges = Array.from({ length: 8 }, (_, i) => {
    const a0 = (i * 45 - 90) * Math.PI / 180, a1 = ((i + 1) * 45 - 90) * Math.PI / 180;
    return `<path class="${i % 2 ? 'w1' : 'w2'}" d="M0 0L${(92 * Math.cos(a0)).toFixed(2)} ${(92 * Math.sin(a0)).toFixed(2)}A92 92 0 0 1 ${(92 * Math.cos(a1)).toFixed(2)} ${(92 * Math.sin(a1)).toFixed(2)}Z"/>`;
  }).join('');
  const rot = h('div', { class: 'p01-disc-rot' });
  // 淡い扇に出る道具の絵（あみだま 3・おやつ 1）。何が出るかの手がかり
  const marks = [0, 2, 4, 6].map((i) => {
    const a = ((i * 45 + 22.5) - 90) * Math.PI / 180, x = 63 * Math.cos(a), y = 63 * Math.sin(a);
    return `<g transform="translate(${(x - 13).toFixed(1)} ${(y - 13).toFixed(1)})">${i === 4 ? snackSVG(26) : ballSVG({ size: 26 })}</g>`;
  }).join('');
  rot.innerHTML = `<svg viewBox="-100 -100 200 200" aria-hidden="true"><circle r="98" class="rim"/>${wedges}${marks}<circle r="30" class="hub"/></svg>`;
  const center = h('div', { class: 'p01-disc-center' });
  disc.append(rot, center);
  const got = h('div', { class: 'p01-got', role: 'status', 'aria-live': 'polite' });
  const btn = button({ label: '回す', variant: 'primary', block: true, onTap: () => doSpin(900) });
  const foot = h('p', { class: 'p01-stop-foot' }, `同じ場所は${G.SPIN_WAIT_MS / 60000}分ごとに回せます`);
  const btnBox = h('div', { class: 'p01-stop-btn' }, btn);
  el.append(disc, got, btnBox, foot);

  let ang = 0, dragX = null, dragSum = 0, spinning = false, result = null;
  const setRot = () => { rot.style.transform = `rotate(${ang.toFixed(1)}deg)`; };
  // 横にはじく: 押してから 50pt 以上動かして離したら回る（向きは動かした向き）
  disc.addEventListener('pointerdown', (e) => { if (spinning || wait() > 0) return; dragX = e.clientX; dragSum = 0; disc.setPointerCapture?.(e.pointerId); });
  disc.addEventListener('pointermove', (e) => { if (dragX == null) return; const d = e.clientX - dragX; dragX = e.clientX; dragSum += d; ang += d * 0.8; setRot(); });
  const up = () => { if (dragX == null) return; dragX = null; if (Math.abs(dragSum) >= 50) doSpin(dragSum * 3); };
  disc.addEventListener('pointerup', up); disc.addEventListener('pointercancel', up);

  const wait = () => G.spinWait(db, stop.name, rt.now());
  function doSpin(v) {
    if (spinning || wait() > 0) return;
    spinning = true;
    result = G.spin(db, stop, rt.now());
    c.exec('haptic:success');
    const turns = reduced() ? 0 : Math.sign(v || 1) * (540 + Math.min(720, Math.abs(v)));
    const from = ang, t0 = performance.now(), dur = reduced() ? 0 : 1100;
    const step = () => {
      const k = dur ? Math.min(1, (performance.now() - t0) / dur) : 1;
      ang = from + turns * (1 - Math.pow(1 - k, 3)); setRot();
      if (k < 1) requestAnimationFrame(step); else { spinning = false; showGot(); paint(); }
    };
    requestAnimationFrame(step);
  }
  function showGot() {
    got.replaceChildren();
    if (!result) return;
    if (result.full) { got.append(h('p', { class: 'p01-got-note' }, `持ち物がいっぱいです（${G.BAG_MAX}個まで）`)); return; }
    const box = h('div', { class: 'p01-got-row' });
    result.got.forEach((g, i) => box.append(h('div', { class: 'p01-got-item', style: { '--i': i }, 'aria-label': `${G.LOOT_NAME[g.key]}${g.n}個` },
      itemArt(g.key, 44), h('span', { class: 'nm' }, G.LOOT_NAME[g.key]), h('span', { class: 'n num' }, `×${g.n}`))));
    got.append(box);
  }
  let lastTxt = '';
  function paint() {
    const w = wait();
    disc.classList.toggle('cool', w > 0 && !spinning);
    const txt = spinning ? '' : w > 0 ? mmss(w) : '';
    if (txt !== lastTxt) {
      lastTxt = txt;
      center.replaceChildren(...(txt ? [h('span', { class: 'lb' }, 'あと'), h('span', { class: 'v num' }, txt)] : []));
      disc.setAttribute('aria-label', w > 0 ? `円盤。あと${txt}で回せます` : '円盤。横にはじくと回ります');
    }
    // 待っている間と回した後はボタンを隠す（待ち時間は円盤の中、出た道具はその下）
    btnBox.style.display = w > 0 || spinning || result ? 'none' : '';
    foot.style.display = result && !result.full ? 'none' : '';
  }
  paint();
  c.live(() => { if (!spinning) paint(); });
  return el;
}

// ---------- まゆがかえった ----------
export function hatchCard(item, c) {
  const rt = c.rt, db = rt.db;
  const id = c.scope?.row?.id;
  let co = id ? db.get('cocoons', id) : null;
  rt._p01hatch ||= new Map();
  let res = rt._p01hatch.get(id);
  if (!res && co && co.hatched_no == null && Number(co.progress_m) >= Number(co.goal_m)) {
    let first = false;
    res = G.hatch(db, co, {});
    if (res) { try { first = db.all('SELECT COUNT(*) AS n FROM creatures WHERE species_no = ?', [res.sp.no], 'creatures')[0].n === 1; } catch { /* */ } res.first = first; res.goal = co.goal_m; rt._p01hatch.set(id, res); }
  }
  const el = h('div', { class: 'p01-caught p01-hatch' });
  if (!res) {
    const sh = h('span', { class: 'p01-hatch-cocoon' }); sh.innerHTML = cocoonSVG(160);
    el.append(h('div', { class: 'p01-hatch-wait' }, sh, h('p', {}, co ? `あと${km(Math.max(0, co.goal_m - co.progress_m))}歩くとかえります` : 'まゆが見つかりません')));
    return el;
  }
  const sp = res.sp, cr = res.creature;
  const stage = h('div', { class: 'p01-turn p01-hatch-stage', role: 'img', 'aria-label': `${G.LOOT_NAME.cocoon}から${sp.name}がかえりました` });
  const shell = h('span', { class: 'p01-hatch-cocoon' }); shell.innerHTML = cocoonSVG(170, { shadow: false });
  const fig = art(sp.no, 216);
  stage.append(h('span', { class: 'p01-floor', 'aria-hidden': 'true' }), fig, shell);
  el.append(stage);
  el.append(h('p', { class: 'p01-hatch-note', role: 'status' }, `${km(res.goal)}歩いたまゆがかえります`));
  const info = h('div', { class: 'p01-hatch-info' });
  info.append(h('div', { class: 'p01-caught-name' }, h('h1', {}, sp.name),
    h('div', { class: 'sub' }, h('span', { class: 'num' }, `No.${pad(sp.no)}`), h('span', {}, BIOME[sp.biome] || ''), h('span', {}, RARE[sp.rarity] || ''))));
  if (res.first) info.append(h('div', { class: 'p01-new', role: 'status' }, 'ノラリ帳に新しく載りました'));
  const rows = [
    ['つよさ', h('span', { class: 'num' }, String(cr.power), h('span', { class: 'p01-of' }, ` / ${sp.power_max}`))],
    ['まゆ', `${km(res.goal)}歩いてかえりました`],
    [`${sp.name}のかけら`, h('span', { class: 'num' }, `+${res.shards}`)],
  ];
  info.append(section(h('div', { class: 'inset', role: 'list' }, ...rows.map(([k, v]) => h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, k)), h('span', { class: 'value' }, v))))));
  el.append(info);
  // 演出: 3 回揺れて割れる（揺れに合わせて振動）→ ノラリ。動きを減らす設定では最初から結果
  if (reduced() || rt._p01hatchShown?.has(id)) el.classList.add('open');
  else {
    (rt._p01hatchShown ||= new Set()).add(id);
    el.classList.add('shake');
    [450, 1050, 1650].forEach((ms) => setTimeout(() => c.exec('haptic:success'), ms));
    setTimeout(() => { shell.innerHTML = cocoonSVG(170, { crack: true, shadow: false }); }, 1750);
    setTimeout(() => { el.classList.remove('shake'); el.classList.add('open'); }, 2100);
  }
  return el;
}

// ---------- 1 匹のページ（育てる） ----------
export function mineCard(item, c) {
  const rt = c.rt, db = rt.db;
  const wrap = h('div', { class: 'p01-mine' });
  const id = c.scope?.row?.id;
  let flash = null;
  const draw = () => {
    const cr = id ? db.get('creatures', id) : null;
    wrap.replaceChildren();
    if (!cr) { wrap.append(h('p', { class: 'p01-empty-row' }, 'このノラリはいません')); return; }
    const s = G.growthState(db, cr), sp = s.sp;
    // 進化で名前が変わったら、画面の題名も合わせる（題名は開いた時の行から作られるため）
    if (c.scope?.row && c.scope.row.name !== cr.name) {
      c.scope.row.name = cr.name;
      const lt = wrap.closest('.screen')?.querySelector('.large-title');
      if (lt && lt.firstChild?.nodeType === 3) lt.firstChild.textContent = cr.name;
    }
    const figBox = h('div', { class: 'p01-species-art' }, h('span', { class: 'p01-floor', 'aria-hidden': 'true' }), art(cr.species_no, 200));
    if (flash === 'evolve' && !reduced()) figBox.classList.add('p01-evolved');
    wrap.append(figBox);
    wrap.append(h('div', { class: 'p01-species-meta' }, h('span', { class: 'num' }, `No.${pad(sp.no)}`), h('span', {}, BIOME[sp.biome] || ''), cr.buddy ? h('span', { class: 'p01-buddy' }, 'おとも') : null));
    // つよさ（このページの一番）。上限までの棒
    const pct = Math.max(0, Math.min(1, s.power / Math.max(1, s.max)));
    const gain = flash?.gain ? h('span', { class: 'p01-gain num', 'aria-hidden': 'true' }, `+${flash.gain}`) : null;
    wrap.append(h('div', { class: 'p01-power' },
      h('div', { class: 'lb' }, 'つよさ'),
      h('div', { class: 'vv' }, h('span', { class: 'v num' }, String(s.power)), h('span', { class: 'of num' }, `/ ${s.max}`), gain),
      h('div', { class: 'p01-power-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(s.max), 'aria-valuenow': String(s.power), 'aria-label': `つよさ${s.power}、上限${s.max}` }, h('i', { style: { width: `${pct * 100}%` } }))));
    // 育てる
    const fam = G.family(db, sp.no)[0]?.name || sp.name;
    const growBtn = actionBtn('つよくする',
      s.grow.full ? '上限に達しています' : s.grow.shardsShort ? `かけらがあと${s.grow.shardsShort}個` : s.grow.dustShort ? `ほしつぶがあと${fmt(s.grow.dustShort)}` : `かけら${G.GROW.shards}・ほしつぶ${G.GROW.dust}`,
      !(s.grow.full || s.grow.shardsShort || s.grow.dustShort),
      () => { const r = G.grow(db, cr); if (r.ok) { flash = { gain: r.gain }; c.exec('haptic:success'); draw(); } });
    const evoBtn = s.evolve ? actionBtn(`${s.to.name}に進化`, s.evolve.short ? `かけらがあと${s.evolve.short}個` : `かけら${s.evolve.cost}`, !s.evolve.short,
      () => {
        const r = G.evolve(db, cr);
        if (!r.ok) return;
        flash = 'evolve'; c.exec('haptic:success'); draw();
        rt.effect({ type: 'toast', text: `${r.to.name}に進化しました`, icon: 'checkmark.circle', undo: () => { r.undo(); flash = null; draw(); } });
      }) : null;
    wrap.append(section(h('div', { class: 'p01-grow' }, growBtn, evoBtn || h('div', { class: 'p01-grow-none' }, 'これ以上は進化しません')),
      { header: '育てる', footer: `${fam}のかけら${s.shards}個・ほしつぶ${fmt(s.dust)}。かけらは捕まえる・まゆがかえると増えます` }));
    const t = cr.created_at ? new Date(cr.created_at) : null;
    const rows = [['捕まえた日', t ? `${jpDate(t)} ${hm(t)}` : '—'], ['場所', cr.place || '—']];
    wrap.append(section(h('div', { class: 'inset', role: 'list' }, ...rows.map(([k, v]) => h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, k)), h('span', { class: 'value' }, v))))));
    flash = null;
  };
  draw();
  return wrap;
}
function actionBtn(title, sub, enabled, onTap) {
  const b = h('button', { class: `p01-act ${enabled ? '' : 'off'}`, 'aria-disabled': enabled ? null : 'true', 'aria-label': `${title}、${sub}` },
    h('span', { class: 'tt' }, title), h('span', { class: 'st num' }, sub));
  pressable(b, () => { if (enabled) onTap(); });
  return b;
}

// ---------- 持ち物のまゆ ----------
export function cocoonList(item, c) {
  const rt = c.rt;
  const wrap = h('div', { class: 'p01-list' });
  const draw = () => {
    const rows = rt.db.select(item.source, rt.ctx(c.scope)) || [];
    wrap.replaceChildren();
    if (!rows.length) { wrap.append(section(h('div', { class: 'p01-empty-row' }, item.empty || ''), { header: item.title })); return; }
    const box = h('div', { class: 'inset', role: 'list' });
    for (const r of rows) {
      const g = Number(r.goal_m), p = Math.min(g, Number(r.progress_m || 0)), left = g - p;
      const th = h('span', { class: 'lead thumb p01-item' }); th.innerHTML = cocoonSVG(40);
      const el = h('div', { class: 'row media', role: 'listitem', 'aria-label': `${km(g)}のまゆ、${left > 0 ? `あと${km(left)}` : 'もうすぐかえります'}` },
        th, h('span', { class: 'main' }, h('span', { class: 'title' }, `${km(g)}のまゆ`),
          h('span', { class: 'p01-cbar', 'aria-hidden': 'true' }, h('i', { style: { width: `${(p / g) * 100}%` } }))),
        h('span', { class: 'value num' }, left > 0 ? `あと${km(left)}` : 'かえる'));
      el.style.setProperty('--sep-left', '88px');
      box.append(el);
    }
    wrap.append(section(box, { header: item.title, footer: '歩いた距離で進みます。乗り物の間は進みません' }));
  };
  draw(); c.onData(draw);
  return wrap;
}
