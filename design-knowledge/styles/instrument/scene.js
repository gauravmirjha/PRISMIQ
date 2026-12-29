import { loop, mix, part, random } from "kit";
const c = document.getElementById("trace"), g = c.getContext("2d"), wear = document.getElementById("wear"), days = document.getElementById("days"), advice = document.getElementById("advice");
let shown = 0.34, W = 0, H = 0, k = 1;
const noise = Array.from({ length: 512 }, ((r) => () => r(-1, 1))(random(9)));
// Motor current: a clean 50 Hz wave, plus the bearing's own knock, which grows with wear.
const current = (x, w) => Math.sin(x) * 0.62 + Math.sin(x * 5.13 + 1) * 0.16 * w + Math.pow(Math.max(0, Math.sin(x * 0.37)), 18) * Math.sin(x * 11) * 0.75 * w * w + noise[Math.abs(Math.floor(x * 14)) % 512] * 0.13 * w * w;
const size = () => { k = Math.min(devicePixelRatio || 1, 2); W = c.clientWidth; H = c.clientHeight; c.width = W * k; c.height = H * k; };
const run = loop(c, (t, dt) => {
  const to = wear.value / 100; shown += (to - shown) * (dt ? Math.min(1, dt * 7) : 1);
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H); g.strokeStyle = "#25335f"; g.lineWidth = 1; g.beginPath(); for (let x = 0; x < W; x += W / 24) { g.moveTo(x, 0); g.lineTo(x, H); } for (let y = 0; y <= H; y += H / 6) { g.moveTo(0, y); g.lineTo(W, y); } g.stroke();
  const line = (w, colour, width) => { g.strokeStyle = colour; g.lineWidth = width; g.lineJoin = "round"; g.beginPath(); for (let x = 0; x <= W; x += 1.5) { const y = H / 2 - current(x / Math.min(46, W / 14) + t * 2.4, w) * H * 0.42; if (x) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); };
  line(0, "#5f74b8", 2); line(shown, shown > 0.78 ? "#ff6a55" : shown > 0.5 ? "#ffb300" : "#7be0ae", 4);
});
const read = () => { const w = wear.value / 100, d = Math.max(0, Math.round(mix(94, 0, part(Math.pow(w, 0.92), 0.02, 0.93)))); days.value = d; advice.textContent = d === 0 ? "days left. It is failing now." : d < 10 ? "days of running left. Send someone this week." : d < 40 ? "days of running left. Order the part today." : "days of running left. Service it with the others in May."; run.wake(); };
new ResizeObserver(() => { size(); run.wake(); }).observe(c); size(); wear.addEventListener("input", read); read();
