// 画面部品 ui.ar_view の「出会い」（§10 P01 出会い・T03 arView）。位置ゲームの時だけ（own.js）。
// 本物は RealityKit の ARView（床の検出 → ノラリを床に置く）。模擬はカメラ映像を手続きで描き（scene.js）、
// その上に地面の座標（m）で置いたノラリ・輪・投げる球を、同じ射影で重ねる。
//   - 上へはじいて投げる（指の速さ＝強さ、横の速さ＝左右）。VoiceOver では球のボタンをダブルタップでまっすぐ投げる
//   - 地面の輪は小さくなっては戻る（遊びの輪だけは繰り返してよい §10）。小さい時に当てるほど捕まえやすい
//   - 当たったら吸い込み → 地面に落ちて揺れる（回数は定義の roll スクリプトが決める）→ 捕まえた / 出てきた / 逃げた
//   - 左上「逃げる」、右上 AR の入り切り（切ると絵の舞台。カメラ不許可・歩いている間も絵の舞台）
// 出来事: ui.stage.appear / throw / missed / escaped / caught / fled / left（定義の状態機械と data.write が受ける）
import { h, pressable } from '../../../../ui/dom.js';
import { ownFor } from '../../../ext/p01/own.js';
import { creatureSVG, artBox, ballSVG, snackSVG, paintScene, paintFlat, grain, project, horizonY, CAM, whenPhoto } from '../../../../render/ext/p01.js';
import { glyph } from './glyphs.js';
import { speciesName } from './game_map.js';

const W = 402, H = 874;
const ZC = 2.4;                      // ノラリまでの奥行き（m）
const REST = { x: W / 2, y: 772 };   // 球の置き場（画面）
const Z0 = 0.8;                      // 球の置き場の奥行き
const BALL_R = 0.075;                 // 球の半径（m）
const RMAX = 0.62, RMIN = 0.16, RING_MS = 2400;
const ease = (k) => 1 - Math.pow(1 - k, 3);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

ownFor('ui.ar_view', {
  render(item, c) {
    const rt = c.rt;
    const row = pickRow(c);
    const no = Number(row?.no ?? 1);
    const name = row?.name || speciesName(rt, no);
    const rarity = Number(row?.rarity ?? 1);
    const box = artBox(no);
    const hM = 0.9 * (box.h / 150), halfW = 0.45 * (box.w / 150);     // ノラリの高さ・半幅（m）
    const S = 1.2;                                                       // 絵の 200 単位 = 1.2m
    const walking = Number(rt.ref('pos.speed') ?? 0) > 1.0;
    const camOk = rt.perm?.camera !== false && rt.perm?.camera !== 'denied';
    let ar = !!(rt.settings?.ar ?? true) && camOk && !walking;
    const biome = row?.biome || rt.ref('world.biome') || 'town';

    const el = h('div', { class: 'p01-ar', role: 'application', 'aria-label': `${name}に出会いました。下の球を上へはじいて投げます` });
    const bg = h('canvas', { class: 'p01-ar-bg', width: W * 2, height: H * 2, 'aria-hidden': 'true' });
    const g = bg.getContext('2d');
    const stage = h('div', { class: 'p01-ar-stage', 'aria-hidden': 'true' });
    // 輪・影（地面）
    const ground = svgEl(`<svg class="p01-ring" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <ellipse class="shadow" /><ellipse class="r-max" /><ellipse class="r-now" /><g class="dots"></g></svg>`);
    const crt = h('div', { class: 'p01-creature' });
    crt.innerHTML = creatureSVG(no, { size: 200, ground: false });
    const snackEl = h('div', { class: 'p01-snack-drop', style: { display: 'none' } });
    snackEl.innerHTML = snackSVG(40);
    const praise = h('div', { class: 'p01-praise', role: 'status', 'aria-live': 'polite' });
    stage.append(ground, crt, snackEl, praise);
    const flying = h('div', { class: 'p01-ball fly', style: { display: 'none' } });
    flying.innerHTML = ballSVG({ size: 100 });
    stage.append(flying);

    // 上: 逃げる・名前・AR
    const run = h('button', { class: 'p01-ar-btn glass clear', 'aria-label': '逃げる。地図に戻ります' }, glyph('run', { size: 20 }), h('span', {}, '逃げる'));
    pressable(run, () => { if (busy()) return; leave(); });
    const plate = h('div', { class: 'p01-plate glass clear', role: 'heading', 'aria-level': '1' },
      h('span', { class: 'nm' }, name), h('span', { class: 'pw num' }, `つよさ ${row?.power ?? '—'}`));
    const arBtn = h('button', { class: 'p01-ar-btn icon glass clear', role: 'switch' }, glyph('ar', { size: 22 }), h('span', { class: 'p01-ar-state' }, 'AR'));
    pressable(arBtn, () => {
      if (!camOk) { rt.effect({ type: 'toast', text: 'カメラが許可されていないため、AR は使えません' }); return; }
      if (walking) { rt.effect({ type: 'toast', text: '歩いている間は AR を切っています' }); return; }
      ar = !ar; c.exec('toggle:settings.ar'); paintBg(); syncAr();
    });
    const top = h('div', { class: 'p01-ar-top' }, run, plate, arBtn);
    const note = h('div', { class: 'p01-ar-note glass clear', role: 'status', style: { display: 'none' } });
    const coach = h('div', { class: 'p01-coach', role: 'status', 'aria-live': 'polite' });

    // 下: おやつ・球・残り
    const ballBtn = h('button', { class: 'p01-ball rest', 'aria-label': 'あみだまを投げる。上へはじくか、ダブルタップでまっすぐ投げます' });
    ballBtn.innerHTML = ballSVG({ size: 100 });
    const left = h('span', { class: 'p01-left num' });
    const snackArt = h('span', { class: 'p01-snack-art', 'aria-hidden': 'true' });
    snackArt.innerHTML = snackSVG(34);
    const snackBtn = h('button', { class: 'p01-ar-btn round glass clear', 'aria-label': 'おやつをあげる' }, snackArt, h('span', { class: 'ct num' }));
    pressable(snackBtn, () => giveSnack());
    const bottom = h('div', { class: 'p01-ar-bottom' }, snackBtn, h('div', { class: 'p01-ball-slot' }, ballBtn, left), h('div', { class: 'p01-ar-spacer' }));
    const fled = h('div', { class: 'p01-fled', style: { display: 'none' } });
    // 初めての人への案内（TipKit 型）: 球の上に「上へはじいて投げます」と指の動き。1 回投げられたら、または 2 回閉じたら出さない
    const tipSt = tipState(rt);
    const tipX = h('button', { class: 'p01-tip-x', 'aria-label': '案内を閉じる' }, glyph('xmark', { size: 14 }));
    const tip = h('div', { class: 'p01-tip glass clear', role: 'note', style: { display: 'none' } }, h('span', { class: 'tx' }, '上へはじいて投げます'), tipX);
    const flick = h('div', { class: 'p01-flick', 'aria-hidden': 'true', style: { display: 'none' } }, h('i'), h('i'), h('i'));
    let tipClosed = false;
    pressable(tipX, () => { tipClosed = true; tipSt.closed++; saveTip(tipSt); });
    el.append(bg, stage, top, note, coach, tip, flick, bottom, fled);

    // ---- 背景（カメラ映像 or 絵の舞台）
    let bgImg = null;
    const hour = Number(rt.ref('pos.hour') ?? 7);
    function paintBg() { bgImg = ar ? paintScene({ biome, hour }) : paintFlat({ biome, theme: c.view.theme }); }
    // 写真の素材が読み込まれたら描き直す（最初の 1 回だけ手続きの絵になることがある）
    whenPhoto({ biome, hour }, () => paintBg());
    function syncAr() {
      el.classList.toggle('flat', !ar);
      // 絵の舞台は明るい地なので、ガラスを「映像の上」用（clear）から普通のガラスへ
      for (const b of [run, plate, arBtn, note, snackBtn]) b.classList.toggle('clear', ar);
      arBtn.setAttribute('aria-checked', String(ar));
      arBtn.setAttribute('aria-label', ar ? 'AR を切る' : 'AR を使う');
      arBtn.classList.toggle('off', !ar);
      const n = !camOk ? 'カメラを使わずに遊んでいます' : walking ? '立ち止まってから投げてください' : '';
      note.style.display = n ? '' : 'none'; note.textContent = n;
    }
    paintBg(); syncAr();

    // ---- 持ち物
    const item0 = (key) => { try { return rt.db.all('SELECT * FROM items WHERE key = ?', [key], 'items')[0] || null; } catch { return null; } };
    const use = (key) => { const it = item0(key); if (!it || it.count <= 0) return false; rt.db.update('items', it.id, { count: it.count - 1 }); return true; };
    function syncItems() {
      const b = item0('amidama'), s = item0('snack');
      const nb = b?.count ?? 0, ns = s?.count ?? 0;
      left.textContent = `あみだま ${nb}`;
      ballBtn.classList.toggle('empty', nb <= 0);
      snackBtn.querySelector('.ct').textContent = String(ns);
      snackBtn.disabled = ns <= 0 || snack;
      snackBtn.classList.toggle('on', snack);
    }

    // ---- 状態
    let phase = 'scan', t0 = performance.now(), phaseT = t0, sway = { x: 0, y: 0 };
    let encId = null, throwSeq = 0, snack = false, wob = null, hop = 0, ringK = 0;
    const ball = { X: 0, Y: 0, Z: Z0, vx: 0, vy: 0, vz: 0, rot: 0, hit: false, q: 0, ring: 1, id: '' };
    const busy = () => phase === 'fly' || phase === 'absorb' || phase === 'drop' || phase === 'wobble' || phase === 'caught';
    const setPhase = (p) => { phase = p; phaseT = performance.now(); el.dataset.phase = p; };
    setPhase(ar ? 'scan' : 'appear');
    syncItems();
    // 前の出会いが残っていれば片付ける
    if (rt.ref('encounter.state') && rt.ref('encounter.state') !== 'idle') c.exec('call:encounter.reset');

    function appear() {
      setPhase('appear');
      c.act(item, null, 'appear', { species_no: no, spawn: String(row?.key ?? ''), mode: ar ? 'ar' : 'flat' });
      try { encId = rt.db.all('SELECT max(id) AS id FROM encounters', [], 'encounters')[0]?.id ?? null; } catch { encId = null; }
    }
    function leave() { c.act(item, null, 'left', { species_no: no }); }

    function giveSnack() {
      if (busy() || snack || phase === 'fled') return;
      if (!use('snack')) return;
      snack = true; syncItems();
      snackEl.style.display = ''; snackEl.dataset.t = String(performance.now());
      say('おやつをあげました。次の 1 回は捕まえやすくなります');
    }
    let sayT = 0;
    function say(t, ms = 1600) { praise.textContent = t; praise.classList.add('on'); sayT = performance.now() + ms; }

    // ---- 投げる（はじく）
    let drag = null;
    ballBtn.addEventListener('pointerdown', (e) => {
      if (phase !== 'aim' || ballBtn.classList.contains('empty')) return;
      e.preventDefault();
      ballBtn.setPointerCapture?.(e.pointerId);
      const r = el.getBoundingClientRect(), k = r.width / W;
      drag = { k, ox: r.left, oy: r.top, start: { x: REST.x, y: REST.y, t: performance.now() }, pts: [{ x: REST.x, y: REST.y, t: performance.now() }], x: REST.x, y: REST.y, sx: (e.clientX - r.left) / k, sy: (e.clientY - r.top) / k };
      ballBtn.classList.add('held');
    });
    ballBtn.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const x = REST.x + ((e.clientX - drag.ox) / drag.k - drag.sx), y = REST.y + ((e.clientY - drag.oy) / drag.k - drag.sy);
      drag.x = x; drag.y = y;
      drag.pts.push({ x, y, t: performance.now() });
      if (drag.pts.length > 12) drag.pts.shift();
      ballBtn.style.transform = `translate(${x - REST.x}px, ${y - REST.y}px)`;
    });
    const release = (e) => {
      if (!drag) return;
      const d = drag; drag = null;
      ballBtn.classList.remove('held');
      const now = performance.now();
      const pts = d.pts.filter((p) => now - p.t < 110);
      const a = pts[0] || d.pts.at(-1), b = d.pts.at(-1);
      const dt = Math.max(16, b.t - a.t);
      let vy = -(b.y - a.y) / dt, vx = (b.x - a.x) / dt;        // px/ms（上が正）
      const f0 = d.start, all = Math.max(16, b.t - f0.t), len = f0.y - b.y;
      if (all < 900) { vy = Math.max(vy, len / all); vx = (b.x - f0.x) / all; }
      // 強さ＝はじく速さ。長くはじいた時は長さも足す（指が遅い端末・読み上げ時の代わり）
      const power = Math.max(vy, len / 260);
      if (len > 60 && power > 0.45) { if (!tipSt.done) { tipSt.done = true; saveTip(tipSt); } launch(b.x, b.y, vx, power); }
      else { ballBtn.style.transform = ''; if (Math.hypot(b.x - REST.x, b.y - REST.y) < 8) say('球を上へはじいて投げます', 1400); }
    };
    ballBtn.addEventListener('pointerup', release);
    ballBtn.addEventListener('pointercancel', release);
    ballBtn.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && phase === 'aim') { e.preventDefault(); launch(REST.x, REST.y, 0, 1.55); } });
    ballBtn.addEventListener('dblclick', () => { if (phase === 'aim' && !drag) launch(REST.x, REST.y, 0, 1.55); });

    function launch(sx, sy, vxs, vys) {
      if (!use('amidama')) { say('あみだまがありません'); ballBtn.style.transform = ''; return; }
      syncItems();
      const sp = clamp(vys, 0.5, 3.4);
      ball.Z = Z0;
      ball.X = ((sx - W / 2) * Z0) / CAM.f;
      ball.Y = CAM.eye - ((REST.y - horizonY(H)) * Z0) / CAM.f;     // 高さは置き場から（指を離した高さによらない）
      ball.vz = 1.8 + sp * 1.6; ball.vy = 1.4 + sp * 0.5; ball.vx = clamp(vxs, -2, 2) * 0.9;
      ball.rot = 0; ball.hit = false; ball.q = 0; ball.id = `t${Date.now().toString(36)}${++throwSeq}`;
      ballBtn.style.transform = ''; ballBtn.style.visibility = 'hidden';
      flying.style.display = '';
      setPhase('fly');
      c.exec('sound:throw');
    }
    function report(hit) {
      const v = { id: ball.id, encounter_id: encId, hit, ring: Math.round(ball.ring * 100) / 100, quality: Math.round(ball.q * 100) / 100, rarity, snack, seed: ((encId ?? 1) * 7919 + throwSeq * 104729) | 0 };
      c.act(item, null, 'throw', v);
      if (hit) snack = false;
      syncItems();
    }

    // ---- 揺れの回数（定義の roll。答えが遅い時は同じ式をここで）
    let rollWait = null;
    function outcome() {
      if (rt.ref('roll.throw') === ball.id) return { caught: !!rt.ref('roll.caught'), wobbles: Number(rt.ref('roll.wobbles') ?? 0), flee: !!rt.ref('roll.flee') };
      if (performance.now() - rollWait > 900) return localRoll(rt, rt.ref('ui.stage.value'));
      return null;
    }

    // ---- 毎フレーム
    const proj = (X, Y, Z) => { const p = project(X, Y, Z, W, H); return { x: p.x + sway.x, y: p.y + sway.y, s: p.s }; };
    c.live(() => {
      const now = performance.now(), T = (now - t0) / 1000, pt = now - phaseT;
      // 手ぶれ（AR の時だけ、ゆっくり小さく）
      sway = ar ? { x: Math.sin(T * 0.7) * 5 + Math.sin(T * 1.9) * 1.5, y: Math.sin(T * 0.53 + 1) * 4 } : { x: 0, y: 0 };
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, bg.width, bg.height);
      if (bgImg) g.drawImage(bgImg, ar ? (sway.x - 30) * 2 : 0, ar ? (sway.y - 30) * 2 : 0);
      if (ar) { g.setTransform(2, 0, 0, 2, 0, 0); grain(g, W, H, T); }

      // 床を探す → 出る
      let show = 0;
      if (phase === 'scan') {
        coach.textContent = '端末をゆっくり動かしてください';
        coach.style.opacity = '1';
        drawDots(Math.min(1, pt / 900));
        if (pt > 1700) appear();
      } else { if (coach.style.opacity !== '0') coach.style.opacity = '0'; drawDots(phase === 'appear' ? Math.max(0, 1 - pt / 400) : 0); }
      if (phase === 'appear') { show = ease(Math.min(1, pt / 420)); if (pt > 480) setPhase('aim'); }
      else if (phase !== 'scan') show = 1;

      // ノラリ（地面に立つ）
      if (phase === 'aim') { const cyc = (T % 3.6); hop = cyc > 3.1 ? Math.sin(((cyc - 3.1) / 0.5) * Math.PI) * 0.07 : 0; } else hop = 0;
      const base = proj(0, 0, ZC);
      const px = (S * base.s) / 1.0 * (200 / 200);
      let cs = show, cOp = show, cY = hop;
      if (phase === 'absorb') { const k = Math.min(1, pt / 380); cs = 1 - ease(k); cOp = 1 - k; }
      if (phase === 'drop' || phase === 'wobble' || phase === 'caught') { cs = 0; cOp = 0; }
      if (phase === 'break') { const k = Math.min(1, pt / 380); cs = ease(k); cOp = k; }
      if (phase === 'fled') { const k = Math.min(1, pt / 600); cs = 1 + k * 0.15; cOp = 1 - k; cY = k * 0.3; }
      const top = proj(0, cY, ZC);
      const size = px;
      crt.style.width = crt.style.height = `${size}px`;
      crt.style.opacity = String(cOp);
      const ox = phase === 'absorb' ? (proj(ball.X, ball.Y, ball.Z).x - top.x) * ease(Math.min(1, pt / 380)) : 0;
      const oy = phase === 'absorb' ? (proj(ball.X, ball.Y, ball.Z).y - top.y) * ease(Math.min(1, pt / 380)) * 0.6 : 0;
      crt.style.transform = `translate(${top.x - size / 2 + ox}px, ${top.y - size * 0.93 + oy}px) scale(${cs})`;
      crt.style.transformOrigin = '50% 93%';
      // 影と輪
      const shadowK = cOp * (1 - cY * 2);
      setEllipse(ground.querySelector('.shadow'), groundEllipse(0, ZC, halfW * 0.9), shadowK * 0.9);
      const showRing = phase === 'aim' || phase === 'fly';
      ringK = ((now - t0) % RING_MS) / RING_MS;
      const rNow = RMAX - (RMAX - RMIN) * ringK;
      setEllipse(ground.querySelector('.r-max'), groundEllipse(0, ZC, RMAX), showRing ? 1 : 0);
      const rn = ground.querySelector('.r-now');
      setEllipse(rn, groundEllipse(0, ZC, rNow), showRing ? 1 : 0);
      rn.setAttribute('class', `r-now k${rarity}`);
      // おやつ
      if (snackEl.style.display === '') {
        const k = (now - Number(snackEl.dataset.t)) / 1000;
        const p = proj(-halfW * 0.2, 0, ZC - 0.35);
        snackEl.style.transform = `translate(${p.x - 20}px, ${p.y - 34 - Math.max(0, 1 - k * 3) * 60}px)`;
        snackEl.style.opacity = String(k < 1.6 ? 1 : Math.max(0, 1 - (k - 1.6) / 0.4));
        if (k > 2.0) snackEl.style.display = 'none';
      }

      // 飛ぶ球
      if (phase === 'fly') {
        const dt = 1 / 60;
        for (let i = 0; i < 2; i++) {
          const pz = ball.Z;
          ball.vy -= 9.8 * dt / 2; ball.X += ball.vx * dt / 2; ball.Y += ball.vy * dt / 2; ball.Z += ball.vz * dt / 2;
          ball.rot += 9;
          if (!ball.hit && pz < ZC - 0.15 && ball.Z >= ZC - 0.15) {
            const inX = Math.abs(ball.X) < halfW + BALL_R, inY = ball.Y > 0 && ball.Y < hM + hop + BALL_R;
            ball.ring = (rNow - RMIN) / (RMAX - RMIN);
            if (inX && inY) {
              ball.hit = true;
              ball.q = clamp(1 - Math.abs(ball.X) / (halfW + BALL_R), 0, 1);
              report(true);
              rollWait = performance.now();
              const good = ball.q > 0.7 && ball.ring < 0.35 ? 'とても良い投げ' : ball.q > 0.45 ? '良い投げ' : '';
              if (good) say(good, 1100);
              setPhase('absorb');
              break;
            }
          }
          if (ball.Y <= BALL_R && ball.Z > 1.0) { ball.vy = Math.abs(ball.vy) * 0.35; ball.vz *= 0.5; ball.Y = BALL_R; if (!ball.missT) ball.missT = now; }
        }
        if (phase === 'fly' && (ball.Z > ZC + 3 || (ball.missT && now - ball.missT > 450) || ball.Y < -1)) {
          ball.missT = 0; report(false); setPhase('miss');
        }
      }
      if (phase === 'absorb') { if (pt > 420) { setPhase('drop'); ball.dropFrom = ball.Y; } }
      if (phase === 'drop') {
        const k = Math.min(1, pt / 320);
        ball.Y = BALL_R + (ball.dropFrom - BALL_R) * (1 - k * k); ball.Z = ZC - 0.15; ball.rot = 0;
        if (k >= 1) { setPhase('wobble'); wob = null; }
      }
      if (phase === 'wobble') {
        if (!wob) { const o = outcome(); if (o) wob = { ...o, start: now }; }
        if (wob) {
          const n = wob.caught ? 3 : wob.wobbles, per = 820, e = now - wob.start - 250;
          const i = Math.floor(e / per), f = (e % per) / per;
          ball.rot = e > 0 && i < n && f < 0.55 ? Math.sin((f / 0.55) * Math.PI * 2) * 18 * (i % 2 ? -1 : 1) : 0;
          if (e > n * per + 250) {
            if (wob.caught) { setPhase('caught'); say('捕まえました', 1800); el.classList.add('done'); }
            else setPhase('break');
          }
        }
      }
      if (phase === 'caught' && pt > 1100 && !el._sent) {
        el._sent = true;
        c.act(item, null, 'caught', { species_no: no, name, power: Number(row?.power ?? 100), place: rt.ref('near.place') || '', x: row?.x ?? null, y: row?.y ?? null, encounter_id: encId });
      }
      if (phase === 'break' && pt > 450) {
        if (wob?.flee) { setPhase('fled'); (rt._p01gone ||= new Set()).add(String(row?.key ?? '')); c.act(item, null, 'fled', { species_no: no }); showFled(); }
        else { c.act(item, null, 'escaped', {}); restBall(); say('出てきてしまいました', 1300); }
      }
      if (phase === 'miss' && pt > 250) { c.act(item, null, 'missed', {}); restBall(); }

      // 球の表示
      if (phase === 'fly' || phase === 'absorb' || phase === 'drop' || phase === 'wobble' || phase === 'caught' || phase === 'miss') {
        const p = proj(ball.X, ball.Y, ball.Z), d = (BALL_R * 2 * p.s) * 1.0;
        flying.style.display = phase === 'miss' && pt > 200 ? 'none' : '';
        flying.style.width = flying.style.height = `${d}px`;
        flying.style.transform = `translate(${p.x - d / 2}px, ${p.y - d / 2}px) rotate(${ball.rot}deg)`;
        flying.style.opacity = phase === 'miss' ? String(Math.max(0, 1 - pt / 200)) : '1';
        flying.classList.toggle('locked', phase === 'caught');
      } else flying.style.display = 'none';
      if (phase === 'break') flying.style.display = 'none';
      if (now > sayT && praise.classList.contains('on')) praise.classList.remove('on');
      const tipOn = phase === 'aim' && !drag && !tipClosed && !tipSt.done && tipSt.closed < 2 && !ballBtn.classList.contains('empty');
      if ((tip.style.display !== 'none') !== tipOn) { tip.style.display = tipOn ? '' : 'none'; flick.style.display = tipOn ? '' : 'none'; }
      if (praise.classList.contains('on')) { const p = proj(0, hM + 0.25, ZC); praise.style.transform = `translate(${p.x}px, ${p.y}px)`; }
    });

    function restBall() { setPhase('aim'); ballBtn.style.visibility = ''; ballBtn.style.transform = ''; ballBtn.classList.remove('rise'); void ballBtn.offsetWidth; ballBtn.classList.add('rise'); }
    function showFled() {
      fled.style.display = '';
      fled.replaceChildren(
        h('div', { class: 'p01-fled-card glass' },
          h('div', { class: 'tt' }, `${name}は逃げてしまいました`),
          h('div', { class: 'st' }, 'また近くで出会えるかもしれません'),
        ),
      );
      const back = h('button', { class: 'btn primary big' }, '地図に戻る');
      pressable(back, () => leave());
      fled.firstChild.append(back);
      bottom.style.visibility = 'hidden';
    }
    function drawDots(k) {
      const gEl = ground.querySelector('.dots');
      if (!k) { if (gEl.childElementCount) gEl.replaceChildren(); return; }
      if (!gEl.childElementCount) {
        let s = '';
        for (let i = -4; i <= 4; i++) for (let j = 0; j < 7; j++) {
          const p = project(i * 0.28, 0, 1.4 + j * 0.32, W, H);
          s += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${Math.max(0.8, p.s / 260).toFixed(2)}" style="--d:${((Math.abs(i) + j) * 40)}ms"/>`;
        }
        gEl.innerHTML = s;
      }
      gEl.style.opacity = String(k);
      gEl.setAttribute('transform', `translate(${sway.x} ${sway.y})`);
    }
    function groundEllipse(X, Z, r) {
      const a = proj(X, 0, Z - r), b = proj(X, 0, Z + r), m = proj(X, 0, Z);
      return { cx: m.x, cy: (a.y + b.y) / 2, rx: (r * m.s), ry: Math.abs(a.y - b.y) / 2 };
    }
    return el;
  },
});

function tipState(rt) {
  if (rt._p01tip) return rt._p01tip;
  let v = { closed: 0, done: false };
  try { const j = JSON.parse(localStorage.getItem('p01.throwTip') || 'null'); if (j) v = { ...v, ...j }; } catch { /* 保存できない環境 */ }
  // 台本・撮影は毎回「初めて」から（前の撮影の記憶を持ち越さない）
  if (typeof window !== 'undefined' && window.__playwright) v = { closed: 0, done: false };
  return (rt._p01tip = v);
}
function saveTip(v) { try { localStorage.setItem('p01.throwTip', JSON.stringify(v)); } catch { /* */ } }

function setEllipse(e, { cx, cy, rx, ry }, op) {
  e.setAttribute('cx', cx.toFixed(1)); e.setAttribute('cy', cy.toFixed(1));
  e.setAttribute('rx', Math.max(0, rx).toFixed(1)); e.setAttribute('ry', Math.max(0, ry).toFixed(1));
  e.style.opacity = String(op);
}
function svgEl(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }

/** 画面に入った時の相手。地図から押した行（scope.row）か、無ければ一番近いノラリ */
function pickRow(c) {
  const r = c.scope?.row;
  if (r && r.no) return r;
  const vis = c.rt.ref('world.visible') || [];
  return vis[0] || { no: 13, rarity: 1, power: 120, key: 'demo', biome: 'town' };
}

let ROLL = null;
function localRoll(rt, v) {
  if (!ROLL) { try { ROLL = new Function(`${rt.def.scripts.catch_roll};return run;`)(); } catch { ROLL = () => ({ caught: false, wobbles: 1, flee: false }); } }
  try { return ROLL({ ui: v }) || { caught: false, wobbles: 0, flee: false }; } catch { return { caught: false, wobbles: 1, flee: false }; }
}
