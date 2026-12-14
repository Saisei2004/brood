// p04 姿勢トレ: 腕立て伏せ・プランクの模擬の骨格（録画はスクワット 1 本だけなので、床の種目は映像の中の人物をここで動かす）。
// 端末は床に置き、体の左側面がカメラへ向く。前カメラの映像は鏡に映すので、録画の座標では頭が右（画面では左。右端の深さの目盛りと重ならない）。座標は映像の幅・高さに対する 0..1（x は右、y は下）。
// 動きは「セットが始まった時」（sets.active_since）から決まる。2 セット目以降も同じように動く。
//   腕立て伏せ: 1 回 2.4 秒。4 回目は浅い（胸をもう少し下ろして）、7 回目からお尻が落ちる（腰の落ち）
//   プランク: 肘をついて保持。1 セット目の 14〜18 秒にお尻が上がる（時計が止まる → 指摘 → 戻すと動き出す）
const ASPECT = 9 / 19.5;
const S = 0.40;                       // 身長（画面の高さに対する比）。床に寝た体が幅に収まる大きさ
const L = { shank: 0.246 * S, thigh: 0.245 * S, torso: 0.288 * S, upper: 0.186 * S, fore: 0.146 * S, neck: 0.112 * S };
const FLOOR = 0.74;                   // 床の y（画面の下寄り。足首・手が置かれる）
const XA = 0.405;                     // 足首の x（高さの単位。画面の右寄り）
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (u) => (1 - Math.cos(Math.PI * clamp(u, 0, 1))) / 2;

// 高さの単位（X 右、Y 上・床が 0）→ 映像の 0..1
const toFrame = (p, c = 0.92) => ({ x: 1 - p.X / ASPECT, y: FLOOR - p.Y, c });
const add = (a, b, k = 1) => ({ X: a.X + b.X * k, Y: a.Y + b.Y * k });
const lerp = (a, b, u) => ({ X: a.X + (b.X - a.X) * u, Y: a.Y + (b.Y - a.Y) * u });
const len = (a) => Math.hypot(a.X, a.Y);
const unit = (a) => { const l = len(a) || 1; return { X: a.X / l, Y: a.Y / l }; };

/** 体（足首を支点にまっすぐ）。shY = 肩の高さ、bend = 腰の上下（+ で上がる・- で落ちる。高さの単位） */
function body(shY, bend, shift = 0) {
  const ankle = { X: XA + shift, Y: 0.045 };
  const Lb = L.shank + L.thigh + L.torso;
  const dy = shY - ankle.Y;
  const sh = { X: ankle.X - Math.sqrt(Math.max(0, Lb * Lb - dy * dy)), Y: shY };
  const dir = unit({ X: sh.X - ankle.X, Y: sh.Y - ankle.Y });
  const nrm = { X: -dir.Y, Y: dir.X };   // 体の線に直角（上向き）
  const hip = add(lerp(ankle, sh, (L.shank + L.thigh) / Lb), nrm, bend * (nrm.Y >= 0 ? 1 : -1));
  const knee = add(lerp(ankle, hip, L.shank / (L.shank + L.thigh)), nrm, bend * 0.25 * (nrm.Y >= 0 ? 1 : -1));
  // 頭: 体の線の延長で少し持ち上げ、顔は床へ向ける（鼻は耳より左下）
  const ear = add(add(sh, dir, L.neck * 0.92), { X: 0, Y: 0.012 });
  const nose = add(ear, { X: -0.028, Y: -0.026 });
  const eye = add(ear, { X: -0.020, Y: -0.010 });
  return { sh, hip, knee, ankle, ear, nose, eye, dir };
}

/** 2 本の骨（肩→肘→手首）。手首は床に固定、肘は足の側へ曲がる */
function arm(sh, wr) {
  const d = Math.hypot(sh.X - wr.X, sh.Y - wr.Y);
  const a = L.upper, b = L.fore;
  const dd = clamp(d, Math.abs(a - b) + 1e-4, a + b - 1e-4);
  const ang = Math.acos(clamp((a * a + dd * dd - b * b) / (2 * a * dd), -1, 1));
  const base = Math.atan2(wr.Y - sh.Y, wr.X - sh.X);
  const th = base + ang;               // 右回り側（足の側）へ肘を出す
  return { el: { X: sh.X + a * Math.cos(th), Y: sh.Y + a * Math.sin(th) }, wr };
}

function pack(b, el, wr, conf = 0.92) {
  const far = (p) => ({ X: p.X + 0.012, Y: p.Y + 0.004 });
  const kp = {};
  const set = (k, p, c) => { kp[k] = toFrame(p, c); };
  set('nose', b.nose, 0.9); set('l_eye', b.eye, 0.85); set('r_eye', far(b.eye), 0.5); set('l_ear', b.ear, 0.85); set('r_ear', far(b.ear), 0.4);
  set('l_shoulder', b.sh, conf); set('r_shoulder', far(b.sh), 0.55);
  set('l_elbow', el, conf); set('r_elbow', far(el), 0.5);
  set('l_wrist', wr, conf); set('r_wrist', far(wr), 0.5);
  set('l_hip', b.hip, conf); set('r_hip', far(b.hip), 0.5);
  set('l_knee', b.knee, conf); set('r_knee', far(b.knee), 0.5);
  set('l_ankle', b.ankle, conf); set('r_ankle', far(b.ankle), 0.5);
  return kp;
}

const WY = 0.045;                     // 手首の高さ（手のひらが床に着く。指先が床に刺さらない）
const TOP_SH = WY + (L.upper + L.fore) * 0.995;   // 腕を伸ばした時の肩の高さ
const WRIST_X = body(TOP_SH, 0).sh.X + 0.004;      // 手は肩の真下

/** 腕立て伏せ。t = セット開始からの ms（null なら構えたまま） */
export function pushupPose(t) {
  let depth = 0, sag = 0, breath = 0;
  if (t != null && t > 400) {
    const P = 2400, k = Math.floor((t - 400) / P), u = ((t - 400) % P) / P;
    const rep = k + 1;
    // 下ろす 0〜0.45、下 0.45〜0.55、上げる 0.55〜0.92、上 0.92〜1
    const d = u < 0.45 ? ease(u / 0.45) : u < 0.55 ? 1 : u < 0.92 ? 1 - ease((u - 0.55) / 0.37) : 0;
    const full = rep === 4 ? 0.5 : 1 - 0.05 * (1 + Math.sin(rep * 2.3)) - (rep >= 8 ? 0.04 * (rep - 7) : 0);   // 4 回目は浅い。ほかも回ごとに少し違い、終盤は浅くなる
    depth = d * full;
    if (rep >= 7) sag = d * 0.052;                     // 7 回目からお尻が落ちる
  } else if (t != null) breath = 0;
  else breath = 0;
  const shY = TOP_SH - depth * 0.062 + breath;
  const b = body(shY, -sag);
  const wr = { X: WRIST_X, Y: WY };
  const { el } = arm(b.sh, wr);
  return pack(b, el, wr);
}

/** プランク（肘をつく）。t = セット開始からの ms、setNo = 何セット目か */
export function plankPose(t, setNo = 1) {
  let lift = 0;
  const s = t == null ? 0 : t / 1000;
  if (t != null && setNo === 1) lift = s < 14 ? 0 : s < 15.2 ? ease((s - 14) / 1.2) : s < 17 ? 1 : s < 18.2 ? 1 - ease((s - 17) / 1.2) : 0;
  const breath = Math.sin(s * 2 * Math.PI / 3.6) * 0.0025;
  const shY = 0.02 + L.upper * 0.97;
  const b = body(shY, lift * 0.07 + breath, 0.02);   // 肘をつくと体が長く伸びるので、頭が切れないよう少し右へ
  const el = { X: b.sh.X + 0.006, Y: 0.03 };
  const wr = { X: el.X - L.fore, Y: 0.028 };
  return pack(b, el, wr);
}
