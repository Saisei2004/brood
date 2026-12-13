// p05 の描画: 手順を重ねた状態（recipe.compose の結果）を WebGL の 1 回の描画で画素に効かせる。
// 幾何（切り抜き・水平・90°・反転）→ 消去（背景で埋める）→ 背景ぼかし → 露出・色温度・色合い・影・ハイライト・
// コントラスト・彩度 → 部分補正（最大 4、空・人・背景・円・塗り）→ トーンカーブ（256 の表）→ フィルタ → 周辺光量 → 背景の白黒/透明。
// 比較（長押し）の時は元の写真をそのまま出す。範囲の表示（赤い塗り）と人の輪郭の光もここで描く。
import { FILTERS, curveFn } from '../../../ext/p05/recipe.js';

const VS = `attribute vec2 p; varying vec2 vUv; void main(){ vUv = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); gl_Position = vec4(p,0.,1.); }`;
const FS = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tImg, tClean, tBlur, tMaskA, tMaskB, tBrush, tBlurClean, tCurve; uniform float curveOn;
uniform mat3 M; uniform vec2 srcPx; uniform float compare, time;
uniform vec4 g1; // exposure contrast highlights shadows
uniform vec4 g2; // saturation warmth tint vignette
uniform vec2 erase; uniform float bgMode;
uniform vec4 lReg; uniform vec4 lA[4]; uniform vec4 lB[4]; uniform vec3 lShape[4];
uniform vec4 f1; uniform vec4 f2; uniform vec3 fS; uniform vec3 fH; // f1: sat contrast warm fade  f2: mono amount - -
uniform float showReg; uniform vec3 showShape; uniform float glow;
float luma(vec3 c){ return dot(c, vec3(0.2126,0.7152,0.0722)); }
vec3 toLin(vec3 c){ return pow(max(c,0.), vec3(2.2)); }
vec3 toGam(vec3 c){ return pow(max(c,0.), vec3(1.0/2.2)); }
float regionW(float code, vec3 shape, vec2 uv, vec4 mA){
  if (code < 0.5) return mA.r;
  if (code < 1.5) return mA.g;
  if (code < 2.5) return 1.0 - mA.g;
  if (code < 3.5) { vec2 d = (uv - shape.xy) * vec2(srcPx.x/srcPx.y, 1.0); return 1.0 - smoothstep(shape.z*0.7, shape.z, length(d)); }
  return texture2D(tBrush, uv).r;
}
vec3 tone(vec3 c, vec4 a, vec4 b){
  // a: exposure warmth saturation contrast   b: tint shadows highlights -
  vec3 lin = toLin(c);
  lin *= exp2(a.x * 1.25);
  lin *= vec3(1.0 + a.y*0.42, 1.0 + a.y*0.04, 1.0 - a.y*0.46);
  lin.g *= 1.0 - b.x*0.16;
  c = toGam(lin);
  float l = luma(c);
  float sw = 1.0 - smoothstep(0.0, 0.55, l), hw = smoothstep(0.42, 1.0, l);
  c += c * b.y * 0.85 * sw + b.y*0.04*sw;
  c = mix(c, c * (1.0 + b.z*0.55), hw);
  c = (c - 0.45) * (1.0 + a.w * 0.75) + 0.45;
  l = luma(c);
  c = mix(vec3(l), c, 1.0 + a.z);
  return c;
}
void main(){
  vec2 uv = compare > 0.5 ? vUv : (M * vec3(vUv, 1.0)).xy;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { gl_FragColor = vec4(0.,0.,0.,1.); return; }
  vec3 c = texture2D(tImg, uv).rgb;
  if (compare > 0.5) { gl_FragColor = vec4(c, 1.0); return; }
  vec4 mA = texture2D(tMaskA, uv), mB = texture2D(tMaskB, uv);
  float subj = clamp(mA.g * 1.15, 0.0, 1.0);
  float er = clamp((erase.x * mA.b + erase.y * mB.r) * 1.6, 0.0, 1.0);
  c = mix(c, texture2D(tClean, uv).rgb, er);
  if (bgMode > 0.5 && bgMode < 1.5) {
    // 背景のぼかし: 元の写真のぼかし。消した人の所だけ、消した背景のぼかしに替える（ぼけた分だけ広く見る）
    vec3 bl = texture2D(tBlur, uv).rgb;
    if (erase.x + erase.y > 0.5) {
      float we = 0.0; vec2 rr = 26.0 / srcPx;
      for (int k = 0; k < 9; k++) { float a = float(k) * 0.698; vec2 q = uv + (k == 0 ? vec2(0.0) : vec2(cos(a), sin(a)) * rr); vec4 qa = texture2D(tMaskA, q), qb = texture2D(tMaskB, q); we = max(we, erase.x * qa.b + erase.y * qb.r); }
      bl = mix(bl, texture2D(tBlurClean, uv).rgb, clamp(we * 2.0, 0.0, 1.0));
    }
    c = mix(bl, c, subj);
  }
  c = tone(c, vec4(g1.x, g2.y, g2.x, g1.y), vec4(g2.z, g1.w, g1.z, 0.));
  for (int i = 0; i < 4; i++) {
    float code = i == 0 ? lReg.x : i == 1 ? lReg.y : i == 2 ? lReg.z : lReg.w;
    if (code < -0.5) continue;
    float w = regionW(code, lShape[i], uv, mA);
    if (w > 0.002) c = mix(c, tone(c, lA[i], lB[i]), w);
  }
  if (curveOn > 0.5) { c = clamp(c, 0.0, 1.0); c = vec3(texture2D(tCurve, vec2(c.r * 0.996 + 0.002, 0.5)).r, texture2D(tCurve, vec2(c.g * 0.996 + 0.002, 0.5)).r, texture2D(tCurve, vec2(c.b * 0.996 + 0.002, 0.5)).r); }
  if (f2.y > 0.001) {
    vec3 o = c; float l = luma(c);
    vec3 lin = toLin(c); lin *= vec3(1.0 + f1.z*0.4, 1.0, 1.0 - f1.z*0.45); c = toGam(lin);
    c = (c - 0.45) * (1.0 + f1.y) + 0.45;
    c = mix(vec3(luma(c)), c, 1.0 + f1.x);
    c = mix(c, vec3(luma(c)), f2.x);
    c = c * (1.0 - f1.w) + f1.w;
    c += fS * (1.0 - l) + fH * l;
    c = mix(o, c, f2.y);
  }
  vec2 dv = vUv - 0.5; float vd = dot(dv, dv) * 2.0;
  c *= 1.0 - g2.w * 0.75 * vd * vd * 2.0;
  if (bgMode > 1.5 && bgMode < 2.5) c = mix(vec3(luma(c)), c, subj);
  if (bgMode > 2.5) { vec2 q = floor(vUv * vec2(28.0, 28.0 * srcPx.y / srcPx.x)); float ch = mod(q.x + q.y, 2.0) > 0.5 ? 0.82 : 0.66; c = mix(vec3(ch), c, subj); }
  if (showReg > -0.5) {
    // 範囲の表示: 赤みを掛け合わせで重ね、縁に白い点線（写真は見え続ける）
    float w = regionW(showReg, showShape, uv, mA);
    c = mix(c, c * vec3(1.0, 0.62, 0.58), w * 0.75);   // 掛け合わせの薄い赤: 空の雲・濃淡が透けて見える（CRITIQUE-r2 V-32）
    float e = 0.0; vec2 px = 2.5 / srcPx;
    for (int k = 0; k < 8; k++) { float a = float(k) * 0.785398; vec2 q = uv + vec2(cos(a), sin(a)) * px; e += regionW(showReg, showShape, q, texture2D(tMaskA, q)); }
    float edge = clamp(abs(e / 8.0 - w) * 4.0, 0.0, 1.0);
    float dash = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 14.0));
    c = mix(c, vec3(1.0), edge * dash * 0.95);
  }
  if (glow > 0.001) {
    float e = 0.0; vec2 px = 3.0 / srcPx;
    for (int k = 0; k < 8; k++) { float a = float(k) * 0.785398; e += texture2D(tMaskA, uv + vec2(cos(a), sin(a)) * px * 2.0).g; }
    e = e / 8.0; float edge = clamp(abs(e - mA.g) * 3.0, 0.0, 1.0);
    c = mix(c, vec3(1.0), edge * glow * 0.9);
    c = mix(c, c * 0.55, (1.0 - subj) * glow * 0.6);
  }
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const REG = { sky: 0, subject: 1, background: 2, radial: 3, brush: 4 };

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: false });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (o[k] = gl.getUniformLocation(prog, k))) });
  const texNames = ['tImg', 'tClean', 'tBlur', 'tMaskA', 'tMaskB', 'tBrush', 'tBlurClean', 'tCurve'];
  const texs = texNames.map((n, i) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.uniform1i(U[n], i); return t; });
  const upload = (i, src) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, texs[i]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
  let photo = null, ver = -1, curveKey = '';
  const lut = new Uint8Array(256 * 4);
  const setCurve = (points) => {
    const key = points ? JSON.stringify(points) : '';
    if (key === curveKey) return;
    curveKey = key;
    const f = curveFn(points);
    for (let i = 0; i < 256; i++) { const v = Math.round(f(i / 255) * 255); lut.set([v, v, v, 255], i * 4); }
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, texs[7]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
  };
  setCurve(null);
  const brush = document.createElement('canvas');
  return {
    gl,
    setPhoto(p) {
      if (photo === p && ver === p.version) return; // 素材を読み終えたら version が上がるので載せ直す
      photo = p; ver = p.version;
      upload(0, p.image); upload(1, p.clean); upload(2, p.blur); upload(3, p.maskA); upload(4, p.maskB); upload(6, p.blurClean);
      brush.width = Math.round(p.w / 4); brush.height = Math.round(p.h / 4);
      upload(5, brush);
    },
    /** 塗りの範囲（src の uv の点列）を描き直す */
    setBrush(strokes) {
      if (!photo) return;
      const g = brush.getContext('2d'); g.clearRect(0, 0, brush.width, brush.height);
      g.fillStyle = '#fff'; g.filter = 'blur(2px)';
      for (const [x, y, r] of strokes || []) { g.beginPath(); g.arc(x * brush.width, y * brush.height, r * brush.width, 0, Math.PI * 2); g.fill(); }
      upload(5, brush);
    },
    /** 出力の縦横比（幾何の後） */
    outAspect(st, compare) {
      if (!photo) return 1;
      if (compare) return photo.w / photo.h;
      return geometry(photo, st.geom).aspect;
    },
    draw(st, { compare = false, showRegion = null, glow = 0, time = 0 } = {}) {
      if (!photo) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      const geo = geometry(photo, st.geom);
      gl.uniformMatrix3fv(U.M, false, geo.m);
      gl.uniform2f(U.srcPx, photo.w, photo.h);
      gl.uniform1f(U.compare, compare ? 1 : 0);
      gl.uniform1f(U.time, time);
      const n = (v) => v / 100;
      gl.uniform4f(U.g1, n(st.g.exposure), n(st.g.contrast), n(st.g.highlights), n(st.g.shadows));
      gl.uniform4f(U.g2, n(st.g.saturation), n(st.g.warmth), n(st.g.tint), n(st.g.vignette));
      gl.uniform2f(U.erase, st.erase.includes('p1') ? 1 : 0, st.erase.includes('p2') ? 1 : 0);
      gl.uniform1f(U.bgMode, { none: 0, keep: 0, blur: 1, mono: 2, clear: 3 }[st.subject] ?? 0);
      const codes = [-1, -1, -1, -1], A = new Float32Array(16), B = new Float32Array(16), Sh = new Float32Array(12);
      st.locals.forEach((L, i) => {
        codes[i] = REG[L.region] ?? -1;
        const p = L.params || {};
        A.set([n(p.exposure || 0), n(p.warmth || 0), n(p.saturation || 0), n(p.contrast || 0)], i * 4);
        B.set([n(p.tint || 0), n(p.shadows || 0), n(p.highlights || 0), 0], i * 4);
        if (L.shape?.r) Sh.set([L.shape.x, L.shape.y, L.shape.r], i * 3);
      });
      gl.uniform4f(U.lReg, ...codes);
      gl.uniform4fv(U.lA, A); gl.uniform4fv(U.lB, B); gl.uniform3fv(U.lShape, Sh);
      const f = FILTERS.find((x) => x.name === st.filter.name) || FILTERS[0];
      const amt = f.name === 'none' ? 0 : st.filter.amount;
      gl.uniform4f(U.f1, f.sat || 0, f.contrast || 0, f.warm || 0, f.fade || 0);
      gl.uniform4f(U.f2, f.mono || 0, amt, 0, 0);
      gl.uniform3f(U.fS, ...(f.tintS || [0, 0, 0])); gl.uniform3f(U.fH, ...(f.tintH || [0, 0, 0]));
      gl.uniform1f(U.showReg, showRegion ? (REG[showRegion.region] ?? -1) : -1);
      const ss = showRegion?.shape || {}; gl.uniform3f(U.showShape, ss.x || 0, ss.y || 0, ss.r || 0);
      gl.uniform1f(U.glow, glow);
      setCurve(st.curve || null);
      gl.uniform1f(U.curveOn, st.curve ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    /** 画面の点（出力の uv）→ 元の写真の uv（塗り・円の位置に使う） */
    toSource(st, u, v) { if (!photo) return [u, v]; const m = geometry(photo, st.geom).m; return [m[0] * u + m[3] * v + m[6], m[1] * u + m[4] * v + m[7]]; },
    toOutput(st, x, y) {
      if (!photo) return [x, y];
      const m = geometry(photo, st.geom).m;
      // 2x2 の逆
      const a = m[0], b = m[3], c2 = m[1], d = m[4], det = a * d - b * c2;
      const px = x - m[6], py = y - m[7];
      return [(d * px - b * py) / det, (-c2 * px + a * py) / det];
    },
    dispose() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

/** 幾何: 出力の uv → 元の写真の uv の行列（列優先 mat3）と出力の縦横比 */
export function geometry(photo, geom = {}) {
  const w = photo.w, h = photo.h;
  const q = ((geom.quarter || 0) % 4 + 4) % 4;
  const W = q % 2 ? h : w, H = q % 2 ? w : h;
  const th = ((geom.straighten || 0) * Math.PI) / 180;
  const zoom = Math.abs(th) > 1e-4 ? Math.cos(Math.abs(th)) + Math.sin(Math.abs(th)) * Math.max(W / H, H / W) : 1;
  let cw = W, ch = H;
  const ar = parseAspect(geom.aspect, W / H);
  if (ar) { if (W / H > ar) cw = H * ar; else ch = W / ar; }
  // out uv → 中心からの画素（回した座標）
  // p = ((u-0.5)*cw, (v-0.5)*ch) → R(θ) / zoom → 反転 → 90° 戻す → + (w/2, h/2) → / (w, h)
  const c = Math.cos(th), s = Math.sin(th);
  let ax = c * cw / zoom, bx = -s * ch / zoom, ay = s * cw / zoom, by = c * ch / zoom; // [x;y] = [ax bx; ay by][u';v']
  if (geom.flip) { ax = -ax; bx = -bx; }
  // 90° 戻す（q 回 −90°）
  for (let i = 0; i < q; i++) { const nax = ay, nbx = by, nay = -ax, nby = -bx; ax = nax; bx = nbx; ay = nay; by = nby; }
  // u' = u-0.5 → 平行移動を含めて uv へ
  const m00 = ax / w, m01 = bx / w, m10 = ay / h, m11 = by / h;
  const tx = 0.5 - 0.5 * (m00 + m01), ty = 0.5 - 0.5 * (m10 + m11);
  return { m: new Float32Array([m00, m10, 0, m01, m11, 0, tx, ty, 1]), aspect: cw / ch };
}
function parseAspect(a, orig) {
  if (!a || a === 'free') return null;
  if (a === 'orig') return null;
  const m = /^(\d+):(\d+)$/.exec(a); if (!m) return null;
  let r = Number(m[1]) / Number(m[2]);
  if ((orig < 1) !== (r < 1) && r !== 1) r = 1 / r; // 縦の写真なら 4:5 を縦向きに
  return r;
}
