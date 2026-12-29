/* A ball board with real collisions: fixed steps, so the same start always gives the same fall. */
export function createBoard(canvas, onCount) {
  const ROWS = 10, BINS = ROWS + 1, STEP = 1 / 480, G = 900, GAP = 46, PEG = 8, R = 9, TOP = 96, ROW = 40, DRAG = 0.99, BOUNCE = 0.25, EVERY = 0.1;
  const W = BINS * GAP + 40, FLOOR = TOP + ROWS * ROW + 270, x0 = 20 + GAP / 2, binTop = TOP + ROWS * ROW + 6;
  const LEFT = x0 - GAP / 2, RIGHT = x0 + (BINS - 0.5) * GAP;
  const pegs = [], balls = [], counts = new Array(BINS).fill(0);
  for (let r = 0; r < ROWS; r++) for (let i = -9; i <= r + 9; i++) { const x = W / 2 + (i - r / 2) * GAP; if (x > LEFT + 2 && x < RIGHT - 2) pegs.push([x, TOP + r * ROW]); }
  let seed = 11, waiting = 0, clock = 0, last = 0, raf = 0, total = 0, seen = false;
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const g = canvas.getContext("2d");
  const hit = (b, nx, ny, depth, e) => { b.x += nx * depth; b.y += ny * depth; const v = b.vx * nx + b.vy * ny; if (v < 0) { const k = (1 + (v < -40 ? e : 0)) * v; b.vx -= k * nx; b.vy -= k * ny; } };
  function step() {
    clock += STEP;
    if (waiting && clock > EVERY) { clock = 0; waiting--; total++; balls.push({ x: W / 2 + (rnd() - 0.5) * 5, y: -10, vx: (rnd() - 0.5) * 16, vy: 60, bin: -1, still: 0 }); }
    for (const b of balls) {
      if (b.still > 90) continue;
      b.vy += G * STEP; b.vx *= DRAG; b.vy *= DRAG; b.x += b.vx * STEP; b.y += b.vy * STEP;
      if (b.y < binTop + 10) { // among the pegs
        const row = Math.round((b.y - TOP) / ROW);
        for (let r = Math.max(0, row - 1); r <= Math.min(ROWS - 1, row + 1); r++) for (let k = Math.round((b.x - W / 2) / GAP + r / 2), i = k - 1; i <= k + 1; i++) {
          const px = W / 2 + (i - r / 2) * GAP, py = TOP + r * ROW, dx = b.x - px, dy = b.y - py, d = Math.hypot(dx, dy);
          if (d < PEG + R && d > 0) { hit(b, dx / d, dy / d, PEG + R - d, BOUNCE); b.vx += (rnd() - 0.5) * 14; }
        }
        if (b.x < LEFT + R) hit(b, 1, 0, LEFT + R - b.x, 0.3); if (b.x > RIGHT - R) hit(b, -1, 0, b.x - RIGHT + R, 0.3);
      } else { // between two dividers
        if (b.bin < 0) { b.bin = Math.max(0, Math.min(BINS - 1, Math.round((b.x - x0) / GAP))); counts[b.bin]++; onCount(total, counts); }
        const l = x0 + (b.bin - 0.5) * GAP + 1.5 + R, r = l + GAP - 3 - 2 * R;
        if (b.x < l) hit(b, 1, 0, l - b.x, 0.2); if (b.x > r) hit(b, -1, 0, b.x - r, 0.2);
        if (b.y > FLOOR - R) hit(b, 0, -1, b.y - (FLOOR - R), 0.2);
      }
      const moved = Math.abs(b.vx) + Math.abs(b.vy); b.still = b.bin >= 0 && moved < 14 ? b.still + 1 : 0;
    }
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i], b = balls[j]; if ((a.still > 90 && b.still > 90) || (a.bin >= 0 && b.bin >= 0 && a.bin !== b.bin)) continue;
      const dx = b.x - a.x, dy = b.y - a.y; if (dx > 2 * R || dx < -2 * R || dy > 2 * R || dy < -2 * R) continue;
      const d = Math.hypot(dx, dy); if (d >= 2 * R || d === 0) continue;
      const nx = dx / d, ny = dy / d, over = 2 * R - d, fa = a.still > 90 ? 0 : 1, fb = b.still > 90 ? 0 : 1, m = fa + fb || 1;
      a.x -= nx * over * fa / m; a.y -= ny * over * fa / m; b.x += nx * over * fb / m; b.y += ny * over * fb / m;
      const v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; if (v < 0) { const k = (1 + (v < -60 ? 0.2 : 0)) * v / m; a.vx += k * nx * fa; a.vy += k * ny * fa; b.vx -= k * nx * fb; b.vy -= k * ny * fb; }
    }
  }
  let sprite, peg, k = 1, ox = 0, oy = 0;
  const orb = (r, stops) => { const c = document.createElement("canvas"), s = Math.ceil(r * 2 * k) + 2; c.width = c.height = s; const q = c.getContext("2d"), m = s / 2, f = q.createRadialGradient(m - r * k * 0.32, m - r * k * 0.38, 0, m, m, r * k); stops.forEach(([o, v]) => f.addColorStop(o, v)); q.fillStyle = f; q.beginPath(); q.arc(m, m, r * k, 0, 7); q.fill(); return c; };
  function size() {
    const box = canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); canvas.width = box.width * dpr; canvas.height = box.height * dpr;
    k = Math.min(canvas.width / W, canvas.height / (FLOOR + 6)); ox = (canvas.width - W * k) / 2; oy = canvas.height - (FLOOR + 0) * k;
    sprite = orb(R, [[0, "#fff"], [0.18, "#DCE3E0"], [0.6, "#8B9693"], [1, "#36423D"]]); peg = orb(PEG, [[0, "#FFF3C4"], [0.35, "#F0C445"], [1, "#8A6510"]]); draw();
  }
  const choose = (n, r) => { let v = 1; for (let i = 0; i < r; i++) v = v * (n - i) / (i + 1); return v; };
  function draw() {
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.setTransform(k, 0, 0, k, ox, oy);
    g.fillStyle = "rgba(0,0,0,.26)"; for (const [x, y] of pegs) { g.beginPath(); g.ellipse(x + 7, y + 10, PEG, PEG, 0, 0, 7); g.fill(); }
    for (const b of balls) if (b.bin < 0) { g.beginPath(); g.arc(b.x + 9, b.y + 13, R, 0, 7); g.fill(); }
    for (const [x, y] of pegs) g.drawImage(peg, x - PEG, y - PEG, PEG * 2, PEG * 2);
    g.fillStyle = "#F6F6F0"; for (let i = 0; i <= BINS; i++) g.fillRect(x0 + (i - 0.5) * GAP - 1.5, binTop, 3, FLOOR - binTop);
    for (const b of balls) g.drawImage(sprite, b.x - R, b.y - R, R * 2, R * 2);
    // Where the maths says this many balls should stand, using how full a slot really gets.
    const n = Math.max(100, total); g.strokeStyle = "#F0C445"; g.lineWidth = 3; g.setLineDash([9, 7]); g.beginPath();
    for (let i = 0; i < BINS; i++) { const y = FLOOR - Math.max(0, expected(i, n)); g.lineTo(x0 + i * GAP, y); } g.stroke(); g.setLineDash([]);
  }
  const perBall = 8.3; // measured: how much one ball adds to a pile
  const expected = (i, n) => (n * choose(ROWS, i) / 2 ** ROWS) * perBall;
  let carry = 0;
  function frame(t) { raf = 0; const dt = Math.min(0.034, (t - last) / 1000 || 0.016); last = t; carry += dt; while (carry >= STEP) { step(); carry -= STEP; } draw(); if (seen && (waiting || balls.some((b) => b.still <= 90))) raf = requestAnimationFrame(frame); }
  const wake = () => { if (!raf && seen) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe(canvas);
  addEventListener("resize", size); size();
  return {
    drop(n) { if (total + waiting + n > 130) { balls.length = 0; counts.fill(0); total = 0; waiting = 0; } waiting += n; wake(); },
    /** For tests and for people who switched movement off: run without drawing. */
    settle(n) { this.drop(n); for (let i = 0; i < 480 * 40 && (waiting || balls.some((b) => b.still <= 90)); i++) step(); draw(); return { total, counts: [...counts] }; },
    get balls() { return balls; }, get counts() { return [...counts]; }, get total() { return total; },
  };
}
