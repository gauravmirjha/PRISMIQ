export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far x is between a and b, from 0 to 1. */
export const part = (x: number, a: number, b: number) => clamp((x - a) / (b - a));
export const ease = (t: number) => t * t * (3 - 2 * t);
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Repeatable random numbers, so a layout made with them is the same on every visit. */
export function random(seed = 1) {
  let s = (seed * 48271) % 2147483647 || 1;
  return (a = 0, b = 1) => a + ((s = (s * 48271) % 2147483647) / 2147483647) * (b - a);
}

/** Runs only while the element is on screen and the tab is open. With reduced motion it draws single frames when asked. */
export function loop(el: Element, frame: (seconds: number, dt: number) => boolean | void) {
  let raf = 0, last = 0, time = 0, seen = false, once = true;
  const still = calm();
  const tick = (now: number) => {
    raf = 0;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60);
    last = now;
    if (!still) time += dt;
    const asleep = frame(time, still ? 0 : dt) === false;
    once = false;
    if (!still && !asleep) wake(); else last = 0;
  };
  const wake = () => { if (!raf && (seen || once) && !document.hidden) raf = requestAnimationFrame(tick); };
  new IntersectionObserver(([e]) => { seen = e!.isIntersecting; if (seen) wake(); else last = 0; }, { rootMargin: "80px" }).observe(el);
  document.addEventListener("visibilitychange", wake);
  wake();
  return { wake };
}

/**
 * Ties a tall section to a number from 0 to 1. Put a sticky, screen-high child inside the section.
 * The number follows the scroll with a little weight. With reduced motion it follows exactly.
 */
export function scrub(section: HTMLElement, run: (p: number) => void, weight = 9) {
  let p = -1, raf = 0, last = 0;
  const target = () => clamp((scrollY - (section.getBoundingClientRect().top + scrollY)) / Math.max(1, section.offsetHeight - innerHeight));
  const tick = (now: number) => {
    raf = 0;
    const to = target(), dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60);
    last = now;
    p = p < 0 || calm() ? to : p + (to - p) * (1 - Math.exp(-dt * weight));
    if (Math.abs(to - p) < 0.0001) p = to;
    run(p);
    if (p !== to) wake(); else last = 0;
  };
  const wake = () => { raf ||= requestAnimationFrame(tick); };
  addEventListener("scroll", wake, { passive: true });
  addEventListener("resize", wake);
  wake();
  return { get value() { return Math.max(0, p); } };
}

/** Shows each child in its own slice of a scrub: data-in and data-out hold the two ends. */
export function windows(items: Iterable<HTMLElement>, p: number, fade = 0.015) {
  for (const el of items) {
    const a = Number(el.dataset.in ?? 0), b = Number(el.dataset.out ?? 1);
    const o = Math.min(a <= 0 ? 1 : part(p, a - fade, a), b >= 1 ? 1 : 1 - part(p, b, b + fade));
    el.style.opacity = String(o);
    el.style.visibility = o > 0.001 ? "visible" : "hidden";
  }
}

/** The pointer as -1..1 across an element, smoothed by whoever reads it. */
export function pointer(el: HTMLElement) {
  const at = { x: 0, y: 0, inside: false };
  el.addEventListener("pointermove", (e) => { const r = el.getBoundingClientRect(); at.x = ((e.clientX - r.left) / r.width) * 2 - 1; at.y = 1 - ((e.clientY - r.top) / r.height) * 2; at.inside = true; }, { passive: true });
  el.addEventListener("pointerleave", () => { at.inside = false; });
  return at;
}
