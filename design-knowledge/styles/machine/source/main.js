import { createScene } from "./scene.js";
import { createBoard } from "./board.js";
const $ = (s) => document.querySelector(s), root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const top = $("#top"), ride = $(".ride"), stops = [...document.querySelectorAll(".stop")].map((el) => ({ el, a: +el.dataset.in, b: +el.dataset.out, tone: el.dataset.tone }));

/* Header: out of the way going down, back when you turn round */
let was = 0;
addEventListener("scroll", () => { const y = scrollY, past = y > ride.offsetTop + ride.offsetHeight - 100 || !root.classList.contains("live") && y > 20; if (Math.abs(y - was) > 6) { top.classList.toggle("away", y > was && y > 300); was = y; } top.classList.toggle("solid", past); if (past) top.classList.remove("pale"); }, { passive: true });

/* The machine */
async function machine() {
  if (calm.matches) return;
  await Promise.race([document.fonts.load("700 40px Big"), new Promise((r) => setTimeout(r, 1500))]);
  let s; try { s = createScene($("#machine")); } catch { return; } // No 3D here: the still scenes stay.
  root.classList.add("live");
  const big = $("#big"), stage = $(".stage"); big.hidden = false;
  let p = 0, press = 0, pv = 0, down = 0, dpr = Math.min(devicePixelRatio || 1, 1.75), dirty = true, raf = 0, slow = 0, n = 0, before = 0, auto = 0;
  const past = $(".past");
  const target = () => clamp((scrollY - ride.offsetTop) / (ride.offsetHeight - innerHeight));
  const size = () => { s.size(stage.clientWidth, stage.clientHeight, dpr); dirty = true; wake(); };
  function copy(p) {
    const gone = scrollY > ride.offsetTop + ride.offsetHeight - innerHeight + 2, lift = gone ? ride.offsetTop + ride.offsetHeight - innerHeight - scrollY : 0;
    for (const c of stops) {
      const o = Math.min(c.a ? clamp((p - c.a + 0.014) / 0.014) : 1, clamp((c.b + 0.014 - p) / 0.014));
      c.el.style.opacity = o; c.el.style.transform = `translateY(${lift + (1 - o) * (p < c.a ? 14 : -14)}px)`; c.el.classList.toggle("on", o > 0.5);
    }
    past.classList.toggle("on", !gone && p > 0.07 && p < 0.94);
    if (!top.classList.contains("solid")) top.classList.toggle("pale", p > 0.33 && p < 0.455);
  }
  function frame(t) {
    raf = 0; const dt = Math.min(0.05, (t - before) / 1000 || 0.016), first = !before; before = t;
    if (auto) { const y = auto.from + (auto.to - auto.from) * clamp((t - auto.t) / auto.ms); scrollTo(0, y); if (y >= auto.to - 1) auto = 0; }
    const to = target(); p += (to - p) * (1 - Math.exp(-dt * 9)); if (Math.abs(to - p) < 0.00004) p = to;
    pv += ((down - press) * 420 - pv * 26) * dt; press = clamp(press + pv * dt, -0.12, 1.05);
    s.draw(p, press); copy(p);
    const q = s.spot(), d = q.r * 2; big.style.cssText = `width:${d}px;height:${d}px;transform:translate(${q.x - q.r}px,${q.y - q.r}px);visibility:${p < 0.07 ? "visible" : "hidden"}`;
    // A slow computer gets fewer pixels, never a different design.
    if (!first && ++n > 6 && n < 90) { slow += dt > 0.034 ? 1 : 0; if (slow > 14 && dpr > 0.7) { dpr = Math.max(0.7, dpr * 0.72); slow = 0; n = 0; size(); } }
    if (auto || p !== to || Math.abs(pv) > 0.01 || Math.abs(down - press) > 0.002) wake(); else before = 0;
    dirty = false;
  }
  const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };
  const stop = () => { auto = 0; };
  // Every stop stays readable to a screen reader. Tabbing to a link in one brings the ride to it.
  $(".stops").addEventListener("focusin", (e) => { const c = stops.find((x) => x.el.contains(e.target)); if (c && !c.el.classList.contains("on")) { auto = 0; scrollTo(0, ride.offsetTop + (ride.offsetHeight - innerHeight) * (c.a ? Math.min(0.99, (c.a + Math.min(c.b, 1)) / 2) : 0)); wake(); } });
  for (const e of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(e, (v) => { if (v.target !== big) stop(); }, { passive: true });
  addEventListener("scroll", wake, { passive: true }); addEventListener("resize", size);
  big.addEventListener("pointerdown", () => { down = 1; wake(); }); addEventListener("pointerup", () => { down = 0; wake(); }); addEventListener("pointercancel", () => { down = 0; wake(); });
  big.addEventListener("click", () => { down = 1; wake(); setTimeout(() => { down = 0; wake(); }, 140); const end = ride.offsetTop + (ride.offsetHeight - innerHeight) * 0.985; auto = { from: scrollY, to: end, t: performance.now() + 260, ms: 30000 }; });
  window.__machine = { s, get p() { return p; }, get auto() { return Boolean(auto); }, get dpr() { return dpr; } };
  size(); copy(0);
}
machine();

/* The board */
const count = $("#count"), sure = (n, c) => { const mid = c[4] + c[5] + c[6]; count.textContent = n < 30 ? `${n} ${n === 1 ? "ball" : "balls"}. Too few to say anything.` : `${n} balls. ${Math.round(mid / n * 100)} in every 100 fell in the middle three slots. The maths says about 66.`; };
const board = createBoard($("#board"), (_, c) => { const n = c.reduce((a, b) => a + b, 0); if (n < 5 || n % 10 === 0) sure(n, c); });
const drop = (n) => { if (calm.matches) { const r = board.settle(n); sure(r.total, r.counts); } else board.drop(n); };
$("#drop").addEventListener("click", () => drop(100)); $("#one").addEventListener("click", () => drop(1));
window.__board = board;

/* The form */
const form = $("#form"), now = $("#now"), done = $("#done");
const weeks = { 1: "Bare outlines. Ugly on purpose, so we talk about what it asks and not about colours.", 2: "It works, and it looks terrible. You can already type in it and see where it goes.", 3: "It checks what you type and tells you what is missing. The last week is for polish and testing.", 4: "Finished and live. This is the one to fill in." };
for (const r of document.querySelectorAll('[name="week"]')) r.addEventListener("change", () => { form.dataset.week = r.value; now.textContent = weeks[r.value]; });
form.addEventListener("submit", (e) => {
  e.preventDefault(); let first = null; done.textContent = "";
  const say = { what: (v) => v.trim() ? "" : "One sentence is enough.", name: (v) => v.trim() ? "" : "So we know who to write back to.", mail: (v) => /^\S+@\S+\.\S+$/.test(v.trim()) ? "" : "Check the address. It should look like name@example.com." };
  for (const [id, f] of Object.entries(say)) { const i = $(`#${id}`), m = f(i.value); $(`#${id}-e`).textContent = m; i.classList.toggle("bad", Boolean(m)); i.setAttribute("aria-invalid", String(Boolean(m))); if (m) first ??= i; }
  if (first) first.focus(); else done.textContent = "This is a design preview, so nothing was sent. What you wrote is still here. To reach us now, email hello@ractrotech.com.";
});
