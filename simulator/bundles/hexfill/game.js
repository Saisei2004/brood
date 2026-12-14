// 蜜詰め（brood-bundle/1 の見本・ゲーム）
// 半径 4 の六角の盤（61 マス）に、下の 3 つの欠片をはめる。3 方向のどれかで一列そろうと消えて点になる。
// 置ける場所が無くなったら終わり。最高点は brood.kv（端末の中）に残す。共有で開いた人は自分の端末の localStorage に残る。
(async () => {
  const R = 4;
  const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const key = (q, r) => `${q},${r}`;
  const cells = [];
  for (let q = -R; q <= R; q++) for (let r = Math.max(-R, -q - R); r <= Math.min(R, -q + R); r++) cells.push([q, r]);
  const inBoard = new Set(cells.map(([q, r]) => key(q, r)));
  // 一列: q 一定・r 一定・s(=-q-r) 一定
  const lines = [];
  for (let i = -R; i <= R; i++) {
    lines.push(cells.filter(([q]) => q === i), cells.filter(([, r]) => r === i), cells.filter(([q, r]) => -q - r === i));
  }
  // 欠片（回さない）。色は蜜の濃さ違い
  const SHAPES = [
    [[0, 0]],
    [[0, 0], [1, 0]], [[0, 0], [0, 1]], [[0, 0], [1, -1]],
    [[0, 0], [1, 0], [2, 0]], [[0, 0], [0, 1], [0, 2]], [[0, 0], [1, -1], [2, -2]],
    [[0, 0], [1, 0], [0, 1]], [[0, 0], [1, -1], [1, 0]],
    [[0, 0], [1, 0], [1, 1]], [[0, 0], [0, 1], [-1, 2]], [[0, 0], [1, -1], [2, -1]],
    [[0, 0], [1, 0], [2, 0], [3, 0]], [[0, 0], [0, 1], [0, 2], [0, 3]],
    [[0, 0], [1, 0], [0, 1], [1, 1]], [[0, 0], [1, -1], [1, 0], [2, -1]],
  ];
  const HUES = ['#E59A1E', '#D9822B', '#C9A227', '#B86B25', '#E0B04A', '#CF8F3A'];

  const $ = (s) => document.querySelector(s);
  const info = await brood.ready();
  const setTheme = (t) => { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light'; draw(); trayDraw(); };
  brood.on('theme', setTheme);

  let board = new Map();   // key -> color
  let tray = [];           // {shape, color, used}
  let score = 0, best = Number(await brood.kv.get('best').catch(() => 0)) || 0;
  let drag = null;         // {i, x, y, at:[q,r]|null}
  let flash = [];          // 消えるマス {q, r, color, t0}
  $('#best').textContent = best;

  // ---------- 形 ----------
  const canvas = $('#board'), ctx = canvas.getContext('2d');
  let size = 20, ox = 0, oy = 0, dpr = 1;
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const toXY = (q, r, s = size, x0 = ox, y0 = oy) => [x0 + s * Math.sqrt(3) * (q + r / 2), y0 + s * 1.5 * r];
  function toQR(x, y) {
    const qf = ((x - ox) * Math.sqrt(3) / 3 - (y - oy) / 3) / size, rf = (y - oy) * 2 / 3 / size;
    let q = Math.round(qf), r = Math.round(rf); const s = Math.round(-qf - rf);
    const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s + qf + rf);
    if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
    return [q, r];
  }
  function hexPath(c, x, y, s, k = 0.9) {
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 180 * (60 * i - 90);
      const px = x + s * k * Math.cos(a), py = y + s * k * Math.sin(a);
      i ? c.lineTo(px, py) : c.moveTo(px, py);
    }
    c.closePath();
  }
  function cellFill(c, x, y, s, color, alpha = 1) {
    c.save(); c.globalAlpha = alpha;
    hexPath(c, x, y, s);
    const g = c.createLinearGradient(x, y - s, x, y + s);
    g.addColorStop(0, shade(color, 0.18)); g.addColorStop(1, color);
    c.fillStyle = g; c.fill();
    hexPath(c, x, y - s * 0.12, s, 0.55);
    c.fillStyle = 'rgba(255,255,255,0.16)'; c.fill();
    c.restore();
  }
  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16), f = (v) => Math.round(v + (255 - v) * k);
    return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
  }

  function resize() {
    dpr = Math.min(3, devicePixelRatio || 1);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    size = Math.min(w / (Math.sqrt(3) * (2 * R + 1) + 0.6), h / (1.5 * 2 * R + 2.2));
    ox = w / 2; oy = h / 2;
    draw(); trayDraw();
  }

  // ---------- 決まり ----------
  const fits = (shape, q, r) => shape.every(([dq, dr]) => inBoard.has(key(q + dq, r + dr)) && !board.has(key(q + dq, r + dr)));
  const anyFit = (shape) => cells.some(([q, r]) => fits(shape, q, r));
  function deal() {
    tray = [0, 1, 2].map(() => ({ shape: SHAPES[Math.floor(Math.random() * SHAPES.length)], color: HUES[Math.floor(Math.random() * HUES.length)], used: false }));
    trayDraw();
  }
  function place(i, q, r) {
    const p = tray[i];
    for (const [dq, dr] of p.shape) board.set(key(q + dq, r + dr), p.color);
    p.used = true;
    let gained = p.shape.length;
    const full = lines.filter((ln) => ln.every(([a, b]) => board.has(key(a, b))));
    if (full.length) {
      const gone = new Map();
      for (const ln of full) for (const [a, b] of ln) gone.set(key(a, b), [a, b]);
      const t0 = performance.now();
      for (const [k, [a, b]] of gone) { flash.push({ q: a, r: b, color: board.get(k), t0 }); board.delete(k); }
      gained += gone.size * 2 * full.length;
      brood.ui.haptic(full.length > 1 ? 'heavy' : 'medium');
    } else brood.ui.haptic('light');
    addScore(gained);
    if (tray.every((x) => x.used)) deal();
    trayDraw();
    if (!tray.some((x) => !x.used && anyFit(x.shape))) setTimeout(gameOver, 450);
  }
  function addScore(n) {
    score += n;
    const o = $('#score'); o.textContent = score; o.classList.remove('bump'); void o.offsetWidth; o.classList.add('bump');
    if (score > best) { best = score; $('#best').textContent = best; brood.kv.set('best', best).catch(() => {}); }
  }
  function gameOver() {
    $('#final').textContent = `${score} 点${score >= best && score > 0 ? '・最高点' : ''}`;
    $('#over').hidden = false;
  }
  function restart() { board = new Map(); score = 0; $('#score').textContent = '0'; $('#over').hidden = true; deal(); draw(); }

  // ---------- 描く ----------
  function draw() {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const empty = css('--cell'), line = css('--cell-line');
    let ghost = null, ok = false;
    if (drag?.at) { ghost = tray[drag.i]; ok = fits(ghost.shape, ...drag.at); }
    const ghostSet = new Set(ghost ? ghost.shape.map(([dq, dr]) => key(drag.at[0] + dq, drag.at[1] + dr)) : []);
    // 置くとそろう列を先に光らせる
    const willClear = new Set();
    if (ghost && ok) for (const ln of lines) if (ln.every(([a, b]) => board.has(key(a, b)) || ghostSet.has(key(a, b)))) for (const [a, b] of ln) willClear.add(key(a, b));
    for (const [q, r] of cells) {
      const [x, y] = toXY(q, r), k = key(q, r);
      if (board.has(k)) { cellFill(ctx, x, y, size, board.get(k), willClear.has(k) ? 0.55 : 1); continue; }
      hexPath(ctx, x, y, size); ctx.fillStyle = empty; ctx.fill(); ctx.strokeStyle = line; ctx.lineWidth = 1; ctx.stroke();
      if (ghostSet.has(k) && ok) cellFill(ctx, x, y, size, ghost.color, 0.45);
    }
    const now = performance.now();
    flash = flash.filter((f) => now - f.t0 < 420);
    for (const f of flash) {
      const t = (now - f.t0) / 420, [x, y] = toXY(f.q, f.r);
      cellFill(ctx, x, y, size * (1 + t * 0.35), f.color, 1 - t);
    }
    // 持っている欠片は指の少し上に
    if (drag) { const p = tray[drag.i]; drawPiece(ctx, p, drag.x, drag.y - size * 3.2, size * 0.92, 0.95); }
    if (flash.length) requestAnimationFrame(draw);
  }
  function drawPiece(c, p, cx, cy, s, alpha = 1) {
    const pts = p.shape.map(([q, r]) => toXY(q, r, s, 0, 0));
    const mx = (Math.min(...pts.map((v) => v[0])) + Math.max(...pts.map((v) => v[0]))) / 2, my = (Math.min(...pts.map((v) => v[1])) + Math.max(...pts.map((v) => v[1]))) / 2;
    for (const [x, y] of pts) cellFill(c, cx + x - mx, cy + y - my, s, p.color, alpha);
    return [mx, my];
  }
  const trayCanvases = [0, 1, 2].map((i) => { const c = document.createElement('canvas'); c.dataset.i = i; $('#tray').append(c); return c; });
  function trayDraw() {
    trayCanvases.forEach((c, i) => {
      const p = tray[i]; if (!p) return;
      const w = c.clientWidth, h = c.clientHeight;
      c.width = w * dpr; c.height = h * dpr;
      const t = c.getContext('2d'); t.setTransform(dpr, 0, 0, dpr, 0, 0); t.clearRect(0, 0, w, h);
      c.classList.toggle('used', p.used);
      c.classList.toggle('nofit', !p.used && !anyFit(p.shape));
      c.setAttribute('aria-label', `${p.shape.length} マスの欠片`);
      if (!p.used && !(drag && drag.i === i)) drawPiece(t, p, w / 2, h / 2, Math.min(size * 0.62, 16));
    });
  }

  // ---------- 指 ----------
  const boardPos = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  function anchorFor(x, y) {
    const p = tray[drag.i];
    const pts = p.shape.map(([q, r]) => toXY(q, r, size, 0, 0));
    const mx = (Math.min(...pts.map((v) => v[0])) + Math.max(...pts.map((v) => v[0]))) / 2, my = (Math.min(...pts.map((v) => v[1])) + Math.max(...pts.map((v) => v[1]))) / 2;
    // 欠片の最初のマス（0,0）が盤のどこに来るか
    return toQR(x - mx, y - size * 3.2 - my);
  }
  $('#tray').addEventListener('pointerdown', (e) => {
    const c = e.target.closest('canvas'); if (!c) return;
    const i = Number(c.dataset.i); if (tray[i].used) return;
    e.preventDefault();
    const [x, y] = boardPos(e);
    drag = { i, x, y, at: null };
    drag.at = anchorFor(x, y);
    trayDraw(); draw();
  });
  addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [x, y] = boardPos(e);
    drag.x = x; drag.y = y; drag.at = anchorFor(x, y);
    draw();
  });
  addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.at && fits(tray[d.i].shape, ...d.at)) place(d.i, ...d.at);
    trayDraw(); draw();
  });
  addEventListener('pointercancel', () => { drag = null; trayDraw(); draw(); });
  $('#restart').addEventListener('click', restart);
  $('#again').addEventListener('click', restart);
  addEventListener('resize', resize);

  setTheme(info.theme);
  deal();
  resize();
})();
