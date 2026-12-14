// スクワットの姿勢フィクスチャ（横向き・体の左側面をカメラへ向ける・床置き端末で撮影）。
// 依存なし。乱数は seed による決定的な PRNG のみ（Math.random は使わない）。
// 座標: x,y は映像（縦長 9:19.5）の幅・高さに対する 0..1。x は右、y は下。c は確信度 0..1。

export const KEYPOINTS = ['nose','l_eye','r_eye','l_ear','r_ear','l_shoulder','r_shoulder','l_elbow','r_elbow','l_wrist','r_wrist','l_hip','r_hip','l_knee','r_knee','l_ankle','r_ankle'];

const ASPECT = 9 / 19.5;          // 幅 / 高さ
const BODY_H = 0.62;              // 直立時の身長（画面の高さに対する比）
const CX = 0.635;                 // 足首の x（0..1）
const FLOOR_Y = 0.86;             // 直立時の床（かかと接地）の y
const FACING = -1;                // 画面左を向く（左側面がカメラ側）

// 身長 1 に対する部位の長さ（剛体の連鎖）
const L = {
  ankleH: 0.039, shank: 0.246, thigh: 0.245, torso: 0.288,
  upperArm: 0.186, foreArm: 0.146, neck: 0.112,
};

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(rnd) {
  let u = 0, v = 0;
  while (u === 0) u = rnd();
  v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rad = (d) => d * Math.PI / 180;
const easeInOut = (u) => (1 - Math.cos(Math.PI * clamp(u, 0, 1))) / 2;
const easeOutCubic = (u) => 1 - Math.pow(1 - clamp(u, 0, 1), 3);

// 体のローカル座標（身長 1、X は右、Y は上、足首の真下の床が原点付近）で関節を作る順運動学。
// p: { knee:膝の内角°, shankTilt:下腿の前傾°, trunk:体幹の前傾°, arm:腕の挙上°(下=0,前=90), elbow:肘の曲げ°,
//      neck:首の前傾°, pitch:顔の下向き°, hipDX, hipDY, leftLeg?, rightLeg?, armR? }
function legFK(ankle, knee, shankTilt, f) {
  const a = rad(shankTilt);
  const k = { x: ankle.x + f * L.shank * Math.sin(a), y: ankle.y + L.shank * Math.cos(a) };
  const b = rad(180 - knee - shankTilt);              // 大腿の鉛直からの後傾
  const h = { x: k.x - f * L.thigh * Math.sin(b), y: k.y + L.thigh * Math.cos(b) };
  return { ankle, knee: k, hip: h };
}
// 股関節から下へ（歩行で足を浮かせる脚）
function legFromHip(hip, thighFwd, kneeFlex, f) {
  const a = rad(thighFwd);
  const k = { x: hip.x + f * L.thigh * Math.sin(a), y: hip.y - L.thigh * Math.cos(a) };
  const s = rad(thighFwd - kneeFlex);
  const an = { x: k.x + f * L.shank * Math.sin(s), y: k.y - L.shank * Math.cos(s) };
  return { hip, knee: k, ankle: an };
}
function upper(hip, p, f, armDeg, elbowDeg) {
  const g = rad(p.trunk);
  const sh = { x: hip.x + f * L.torso * Math.sin(g), y: hip.y + L.torso * Math.cos(g) };
  const e1 = rad(armDeg);
  const el = { x: sh.x + f * L.upperArm * Math.sin(e1), y: sh.y - L.upperArm * Math.cos(e1) };
  const e2 = rad(armDeg + elbowDeg);
  const wr = { x: el.x + f * L.foreArm * Math.sin(e2), y: el.y - L.foreArm * Math.cos(e2) };
  // 頭: 首は体幹より立てる。耳は肩の上、鼻は耳の前方。
  const n = rad(p.neck);
  const ear = { x: sh.x + f * L.neck * Math.sin(n) + (-f) * 0.008, y: sh.y + L.neck * Math.cos(n) };
  const pt = rad(p.pitch);
  const fwd = { x: f * Math.cos(pt), y: -Math.sin(pt) };
  const up = { x: f * Math.sin(pt), y: Math.cos(pt) };
  const at = (a, b) => ({ x: ear.x + fwd.x * a + up.x * b, y: ear.y + fwd.y * a + up.y * b });
  return {
    shoulder: sh, elbow: el, wrist: wr, ear,
    nose: at(0.090, -0.012), eye: at(0.066, 0.011),
    eyeFar: at(0.064, 0.012), earFar: at(0.004, 0.0),
  };
}

function poseAt(p) {
  const f = FACING;
  const ankleN = { x: 0, y: L.ankleH + (p.liftN || 0) };
  const ankleF = { x: 0, y: L.ankleH + (p.liftF || 0) };
  let near, far;
  if (p.gait) {
    const hip = { x: p.hipDX || 0, y: L.ankleH + L.shank + L.thigh - (p.bob || 0) };
    near = legFromHip(hip, p.thighN, p.flexN, f);
    far = legFromHip(hip, p.thighF, p.flexF, f);
  } else {
    near = legFK(ankleN, p.knee, p.shankTilt, f);
    far = legFK(ankleF, p.knee + (p.kneeFarD || 0), p.shankTilt, f);
    near.hip.x += p.hipDX || 0; far.hip.x += p.hipDX || 0;
    near.hip.y += p.hipDY || 0; far.hip.y += p.hipDY || 0;
  }
  const upN = upper(near.hip, p, f, p.arm, p.elbow);
  const upF = upper(far.hip, p, f, p.armF ?? p.arm, p.elbow);
  return { near, far, upN, upF };
}

// 体ローカル → 画面 0..1
function toScreen(pt, scale, floorY, cx) {
  const s = BODY_H * scale;
  return { x: cx + (pt.x * s) / ASPECT, y: floorY - pt.y * s };
}

// squat_start: スクワットを始める秒（既定 8。秒読み 5 秒の土台に合わせるなら 10.5）
// walk_out_at: その秒で回をやめ、画面の右へ歩いて出ていく（枠外の試験用。null なら出ない）
export function generateSquatFixture({ seed = 7, fps = 30, squat_start = 8, walk_out_at = null } = {}) {
  const rnd = mulberry32((seed * 2654435761) >>> 0);
  const duration_s = Math.ceil(squat_start + 32);
  const n = Math.round(duration_s * fps) + 1;

  // ---- 回の計画（8〜38 秒に 13 回）----
  const SQ0 = squat_start, SQ1 = squat_start + 30, NREP = 13;
  const durs = [];
  for (let i = 0; i < NREP; i++) durs.push(2.0 + 0.4 * rnd());
  let sum = durs.reduce((a, b) => a + b, 0);
  const minPause = 0.06 * NREP;
  if (sum + minPause > SQ1 - SQ0) { const k = (SQ1 - SQ0 - minPause) / sum; for (let i = 0; i < NREP; i++) durs[i] *= k; sum *= k; }
  const pauseTotal = SQ1 - SQ0 - sum;
  const pw = []; for (let i = 0; i < NREP; i++) pw.push(0.6 + 0.8 * rnd());
  const pws = pw.reduce((a, b) => a + b, 0);
  const reps = [];
  let tc = SQ0;
  for (let i = 0; i < NREP; i++) {
    const d = durs[i];
    const shallow = i === 4, kneeFwd = i === 8;
    const descFrac = 0.56 + 0.05 * rnd();
    const r = {
      t_start: tc, t_bottom: tc + d * descFrac, t_end: tc + d,
      kneeBottom: shallow ? 123 + 4 * rnd() : 77 + 15 * rnd(),
      shankBottom: shallow ? 13 + 2 * rnd() : kneeFwd ? 36 + 1 * rnd() : 20 + 5 * rnd(),
      trunkBottom: shallow ? 20 + 4 * rnd() : kneeFwd ? 35 + 2 * rnd() : 37 + 7 * rnd(),
      armBottom: kneeFwd ? 70 + 3 * rnd() : 86 + 6 * rnd(),
      shallow, kneeFwd,
    };
    reps.push(r);
    tc = r.t_end + pauseTotal * pw[i] / pws;
  }
  if (walk_out_at != null) { for (let i = reps.length - 1; i >= 0; i--) if (reps[i].t_end > walk_out_at) reps.splice(i, 1); }
  const outAt = walk_out_at ?? Infinity;

  // ---- ノイズ（AR(1) で少し時間相関を持たせる）----
  const noiseState = {};
  for (const k of KEYPOINTS) noiseState[k] = { x: 0, y: 0, c: 0 };
  const pxX = 1 / 402, pxY = 1 / 874;

  const frames = [];
  for (let i = 0; i < n; i++) {
    const t = i / fps;
    let p, scale = 1, floorY = FLOOR_Y, cx = CX;
    const breath = Math.sin(2 * Math.PI * t / 4.2);
    const sway = Math.sin(2 * Math.PI * t / 6.3 + 0.7);
    const standBase = {
      knee: 176 + 1.2 * sway, shankTilt: 2.0 + 0.6 * sway, trunk: 3.5 + 0.8 * breath,
      arm: 7 + 1.5 * breath, elbow: 9, neck: 6 + 0.6 * breath, pitch: 4,
      hipDX: 0.002 * sway, hipDY: 0.0015 * breath,
    };
    if (t < 4.5) {
      // カメラから離れる方向に下がってくる（後ろ歩き・足踏み）。
      const u = t / 4.5;
      const m = easeInOut((t - 0.5) / 3.8);
      scale = lerp(1.48, 1.0, m);
      floorY = lerp(1.17, FLOOR_Y, m);
      cx = lerp(0.59, CX, m);
      const amp = clamp((4.25 - t) / 1.4, 0, 1);       // 最後は止まって直立
      const ph = 2 * Math.PI * t / 1.15;
      const sN = Math.max(0, Math.sin(ph)), sF = Math.max(0, Math.sin(ph + Math.PI));
      p = {
        gait: true,
        thighN: (16 * sN - 4) * amp + 1.5, flexN: (34 * sN + 3) * amp + 4,
        thighF: (16 * sF - 4) * amp + 1.5, flexF: (34 * sF + 3) * amp + 4,
        bob: 0.012 * amp * Math.abs(Math.cos(ph)),
        trunk: 5 + 2 * amp, arm: 8 + 12 * amp * Math.sin(ph), armF: 8 - 12 * amp * Math.sin(ph),
        elbow: 14 + 6 * amp, neck: 7, pitch: 5 + 3 * amp,
        hipDX: 0.004 * amp * Math.sin(ph * 2),
      };
      void u;
    } else if (t < SQ0 || t >= SQ1 || t >= outAt) {
      p = { ...standBase };
      // 秒読み直前に腕を前へ上げ、終了後に下ろす
      if (t >= SQ0 - 0.55 && t < SQ0) { const a = easeInOut((t - (SQ0 - 0.55)) / 0.5); p.arm = lerp(p.arm, 84, a); p.elbow = lerp(9, 6, a); }
      if (t >= outAt) { const a = easeInOut((t - outAt) / 1.6); cx = lerp(CX, 1.45, a); p.arm = 8; p.elbow = 12; }
      else if (t >= SQ1) { const a = easeInOut((t - SQ1 - 0.15) / 0.6); p.arm = lerp(84, p.arm, a); p.elbow = lerp(6, 9, a); }
    } else {
      // スクワット中
      let e = 0, r = null;
      for (const rr of reps) if (t >= rr.t_start && t < rr.t_end) { r = rr; break; }
      if (r) {
        e = t < r.t_bottom ? easeInOut((t - r.t_start) / (r.t_bottom - r.t_start))
          : 1 - easeInOut((t - r.t_bottom) / (r.t_end - r.t_bottom));
      }
      const kb = r ? r.kneeBottom : 90, sb = r ? r.shankBottom : 22, tb = r ? r.trunkBottom : 40, ab = r ? r.armBottom : 88;
      p = {
        knee: lerp(176, kb, e), shankTilt: lerp(2, sb, e), trunk: lerp(4, tb, e),
        arm: lerp(84, ab, e), elbow: lerp(6, 3, e),
        neck: lerp(6, tb * 0.55, e), pitch: lerp(4, 8 - tb * 0.25 + 10, e) ,
        hipDX: 0.0015 * sway, hipDY: 0.001 * breath, kneeFarD: 1.5 * e,
      };
    }
    const pose = poseAt(p);
    const S = (pt) => toScreen(pt, scale, floorY, cx);
    // 奥（右）側: わずかに小さく、上・後ろへずれる
    const farShift = (q) => ({ x: q.x + (-FACING) * 0.0045 * scale / ASPECT * 0.66, y: q.y - 0.0022 * scale });
    const F = (pt) => {
      const q = S(pt);
      const c0 = S({ x: 0, y: 0.45 });
      return farShift({ x: c0.x + (q.x - c0.x) * 0.975, y: c0.y + (q.y - c0.y) * 0.975 });
    };
    const raw = {
      nose: S(pose.upN.nose), l_eye: S(pose.upN.eye), r_eye: F(pose.upF.eyeFar),
      l_ear: S(pose.upN.ear), r_ear: F(pose.upF.earFar),
      l_shoulder: S(pose.upN.shoulder), r_shoulder: F(pose.upF.shoulder),
      l_elbow: S(pose.upN.elbow), r_elbow: F(pose.upF.elbow),
      l_wrist: S(pose.upN.wrist), r_wrist: F(pose.upF.wrist),
      l_hip: S(pose.near.hip), r_hip: F(pose.far.hip),
      l_knee: S(pose.near.knee), r_knee: F(pose.far.knee),
      l_ankle: S(pose.near.ankle), r_ankle: F(pose.far.ankle),
    };
    const kp = {};
    for (const k of KEYPOINTS) {
      const far = k.startsWith('r_');
      const ns = noiseState[k];
      const amp = far ? 1.8 : 1.0;
      ns.x = 0.7 * ns.x + 0.3 * gauss(rnd) * 1.6 * amp;
      ns.y = 0.7 * ns.y + 0.3 * gauss(rnd) * 1.6 * amp;
      ns.c = 0.8 * ns.c + 0.2 * gauss(rnd);
      const w = 0.6 * amp;
      let x = raw[k].x + (ns.x + gauss(rnd) * w) * pxX;
      let y = raw[k].y + (ns.y + gauss(rnd) * w) * pxY;
      let base = far ? 0.6 : 0.9;
      if (k === 'r_eye') base = 0.42;
      if (k === 'r_ear') base = 0.3;
      if (k === 'nose') base = 0.88;
      let c = base + ns.c * (far ? 0.05 : 0.03);
      // 枠外・端は確信度を落とす
      if (y > 1.0) c = 0.06 + 0.1 * rnd();
      else if (y > 0.965) c *= lerp(1, 0.4, (y - 0.965) / 0.035);
      if (x < 0 || x > 1) c = 0.05;
      kp[k] = { x: +x.toFixed(5), y: +y.toFixed(5), c: +clamp(c, 0, 1).toFixed(3) };
    }
    const brightness = +(0.56 + 0.012 * Math.sin(t * 0.9) + 0.004 * gauss(rnd) - (t < 4.5 ? 0.03 * (1 - t / 4.5) : 0)).toFixed(4);
    frames.push({ t: +t.toFixed(4), people: [{ id: 'p1', kp }], brightness });
  }

  const labelReps = reps.map((r) => ({
    t_start: +r.t_start.toFixed(3), t_bottom: +r.t_bottom.toFixed(3), t_end: +r.t_end.toFixed(3),
    depth: r.shallow ? 'shallow' : 'full', knee_forward: r.kneeFwd, counted: !r.shallow,
  }));
  return {
    fps, duration_s, frames,
    labels: {
      reps: labelReps,
      count: labelReps.filter((r) => r.counted).length,
      in_frame_at: 4.5,
      squat_start_at: SQ0,
      out_at: walk_out_at,
    },
  };
}

// t 秒の姿勢。フレーム間は線形補間、範囲外は端のフレーム（最後は静止姿勢）。
export function sampleFixture(fx, t) {
  const fr = fx.frames;
  if (!fr.length) return null;
  const pos = clamp(t, 0, fr[fr.length - 1].t) * fx.fps;
  const i0 = Math.min(fr.length - 1, Math.floor(pos));
  const i1 = Math.min(fr.length - 1, i0 + 1);
  const a = pos - i0;
  const A = fr[i0], B = fr[i1];
  if (i0 === i1 || a < 1e-6) {
    return { t, people: A.people.map((p) => ({ id: p.id, kp: cloneKp(p.kp) })), brightness: A.brightness };
  }
  const people = A.people.map((pa, j) => {
    const pb = B.people[j] || pa;
    const kp = {};
    for (const k of Object.keys(pa.kp)) {
      const ka = pa.kp[k], kb = pb.kp[k] || ka;
      kp[k] = { x: lerp(ka.x, kb.x, a), y: lerp(ka.y, kb.y, a), c: lerp(ka.c, kb.c, a) };
    }
    return { id: pa.id, kp };
  });
  return { t, people, brightness: lerp(A.brightness, B.brightness, a) };
}
function cloneKp(kp) {
  const o = {};
  for (const k of Object.keys(kp)) o[k] = { ...kp[k] };
  return o;
}
