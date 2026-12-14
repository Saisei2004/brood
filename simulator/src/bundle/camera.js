// シミュレーターのカメラ（模擬）。実機では土台が AVCaptureVideoPreviewLayer（Android は CameraX の PreviewView）を
// WebView の「後ろ」に置き、小アプリは透明な画面を上に重ねる。ここでも同じ重ね方で、後ろに絵で描いた場面を置く。
//   場面 … 4 人の人物（線画の記号。実在の人の顔ではない）。集まってくる・まばたきする・合図で笑う
//   顔の判定 … 撮った瞬間の各人の状態をそのまま返す（実機は Core Image の CIDetector［hasSmile・eyeBlink］と
//              Vision の顔の向き、Android は ML Kit の smilingProbability・eyeOpenProbability）
const PEOPLE = [
  { x: 0.2, y: 0.46, hue: 18, tall: 1.0 }, { x: 0.4, y: 0.43, hue: 205, tall: 1.08 },
  { x: 0.6, y: 0.44, hue: 140, tall: 1.04 }, { x: 0.8, y: 0.47, hue: 280, tall: 0.96 },
];

export class SimCamera {
  constructor(host) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'sim-camera';
    host.prepend(this.canvas);
    this.t0 = performance.now();
    this.people = PEOPLE.map((p, i) => ({ ...p, arrive: 1200 + i * 900, blinkAt: 0, smile: 0.25 + Math.random() * 0.2, look: true, from: i % 2 ? 1.3 : -0.3 }));
    this.cheerUntil = 0;
    this.shots = new Map();
    this.raf = requestAnimationFrame(this.draw);
  }
  /** 掛け声が聞こえたら笑う（「チーズ」「笑って」など） */
  cue() { this.cheerUntil = performance.now() + 4000; }
  state(now = performance.now()) {
    const t = now - this.t0;
    return this.people.map((p) => {
      const k = Math.min(1, Math.max(0, t / p.arrive));
      const x = p.from + (p.x - p.from) * (1 - (1 - k) ** 3);
      // まばたき: 各人が 1.6〜3.6 秒ごとに 180ms 目を閉じる
      if (now > p.blinkAt + 180 && Math.random() < 0.012) p.blinkAt = now;
      const eyes = now - p.blinkAt < 180 ? 0.05 : 0.95;
      const target = now < this.cheerUntil ? 0.92 : 0.3;
      p.smile += (target - p.smile) * 0.06 + (Math.random() - 0.5) * 0.02;
      // 1 人はときどき横を向く
      if (Math.random() < 0.004) p.look = !p.look || Math.random() < 0.7;
      return { x, y: p.y, hue: p.hue, tall: p.tall, arrived: k >= 1, eyes, smile: Math.max(0, Math.min(1, p.smile)), look: p === this.people[2] ? p.look : true };
    });
  }
  draw = () => {
    const c = this.canvas, w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
    if (!w) { this.raf = requestAnimationFrame(this.draw); return; }
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.last = this.state();
    paint(g, w, h, this.last);
    this.raf = requestAnimationFrame(this.draw);
  };
  capture() {
    const id = `shot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const st = this.last || this.state();
    const off = document.createElement('canvas'); off.width = 720; off.height = 960;
    paint(off.getContext('2d'), 720, 960, st);
    const src = off.toDataURL('image/jpeg', 0.82);
    const faces = st.filter((p) => p.x > 0.05 && p.x < 0.95).map((p) => {
      // 撮った絵（720×960）での頭の位置: 中心 (x, y - 0.09·tall)、半径 横 0.085·tall・縦 0.064·tall
      const rx = 0.085 * p.tall, ry = 0.064 * p.tall, cy = p.y - 0.09 * p.tall;
      return { box: { x: +(p.x - rx).toFixed(3), y: +(cy - ry).toFixed(3), w: +(rx * 2).toFixed(3), h: +(ry * 2).toFixed(3) },
        smile: +p.smile.toFixed(2), leftEyeOpen: p.eyes, rightEyeOpen: p.eyes, lookingAtCamera: p.look };
    }).sort((a, b) => a.box.x - b.box.x);
    this.shots.set(src.length + ':' + src.slice(-64), faces);
    return { src, faces, id };
  }
  facesOf(src) { return this.shots.get(src.length + ':' + src.slice(-64)) || null; }
  dispose() { cancelAnimationFrame(this.raf); this.canvas.remove(); }
}

function paint(g, w, h, people) {
  // 公園の場面（記号の絵）
  const sky = g.createLinearGradient(0, 0, 0, h * 0.6); sky.addColorStop(0, '#9CC7E8'); sky.addColorStop(1, '#DCEBF2');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  g.fillStyle = '#8DBF7A'; g.fillRect(0, h * 0.58, w, h * 0.42);
  g.fillStyle = '#6FA35F';
  for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(w * (i / 5), h * 0.58, w * 0.16, h * 0.06, 0, Math.PI, 0); g.fill(); }
  for (const p of people) {
    const s = Math.min(w, h * 0.75) * p.tall, cx = p.x * w, cy = p.y * h;
    // 体
    g.fillStyle = `hsl(${p.hue} 45% 52%)`;
    g.beginPath(); g.roundRect(cx - s * 0.12, cy - s * 0.04, s * 0.24, s * 0.36, s * 0.08); g.fill();
    // 頭（記号）
    const hx = p.look ? cx : cx + s * 0.02, hy = cy - s * 0.12, r = s * 0.085;
    g.fillStyle = '#F2D2B6'; g.beginPath(); g.arc(hx, hy, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = `hsl(${p.hue} 25% 25%)`; g.beginPath(); g.arc(hx, hy - r * 0.25, r, Math.PI * 1.05, Math.PI * 1.95); g.fill();
    g.strokeStyle = '#3B2A20'; g.lineWidth = Math.max(1.5, s * 0.008); g.lineCap = 'round';
    const ex = p.look ? 0 : r * 0.35;
    for (const sx of [-1, 1]) {
      g.beginPath();
      if (p.eyes > 0.5) { g.fillStyle = '#3B2A20'; g.arc(hx + sx * r * 0.38 + ex, hy + r * 0.05, r * 0.09, 0, Math.PI * 2); g.fill(); }
      else { g.moveTo(hx + sx * r * 0.38 - r * 0.12 + ex, hy + r * 0.08); g.lineTo(hx + sx * r * 0.38 + r * 0.12 + ex, hy + r * 0.08); g.stroke(); }
    }
    g.beginPath(); const m = p.smile; g.arc(hx + ex, hy + r * (0.32 - m * 0.12), r * (0.18 + m * 0.18), Math.PI * (0.15 + (1 - m) * 0.3), Math.PI * (0.85 - (1 - m) * 0.3)); g.stroke();
  }
}
