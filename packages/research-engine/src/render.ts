import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

/** Real graphics hardware where there is some, so 3D pages are judged as a visitor sees them. */
export const GRAPHICS = process.platform === "win32" ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--enable-unsafe-swiftshader"];

const SEEN = `(e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); }`;
/** Controls on screen that a thumb would miss. Links inside a sentence are exempt, as in WCAG. */
export const SMALL_TARGETS = `[...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary")]
  .filter(${SEEN}).filter((e) => !(getComputedStyle(e).display === "inline" && e.parentElement.textContent.trim() !== e.textContent.trim()))
  .map((e) => [e, (e.closest("label") ?? e).getBoundingClientRect().height]).filter(([e, h]) => {
    if (h >= 43.5) return false;
    // A link may be stretched over its whole row or card, so ask what a finger there would press.
    const r = e.getBoundingClientRect(), x = r.left + Math.min(r.width / 2, 40), y = r.top + r.height / 2;
    const hits = (at) => { const t = document.elementFromPoint(x, at); return t && (e.contains(t) || t.contains(e) && t.closest("a, button, label") === e); };
    return y > 24 && y < innerHeight - 24 && !(hits(y - 21) && hits(y + 21));
  })
  .map(([e, h]) => (e.textContent.trim() || e.getAttribute("aria-label") || e.name || e.tagName).slice(0, 30) + " (" + Math.round(h) + " px)")`;
/** Phone numbers on screen that wrap onto a second line. */
export const BROKEN_NUMBERS = `[...document.querySelectorAll('a[href^="tel:"]')].filter(${SEEN})
  .filter((e) => {
    const r = document.createRange();
    r.selectNodeContents(e);
    // A new line starts where a box begins below the middle of the one before it.
    const boxes = [...r.getClientRects()].filter((x) => x.width > 1).sort((p, q) => p.top - q.top);
    return e.textContent.trim().length < 24 && boxes.some((x, i) => i > 0 && x.top > (boxes[i - 1].top + boxes[i - 1].bottom) / 2);
  })
  .map((e) => e.textContent.trim())`;
/** Text cut off or pushed outside the page, by element. */
const CUT_OFF = `[...document.querySelectorAll("main h1, main h2, main h3, main p, main li, main a, main button")].filter(${SEEN}).filter((e) => {
    const r = e.getBoundingClientRect(); return r.right > innerWidth + 2 || r.left < -2; }).map((e) => e.textContent.trim().slice(0, 40)).slice(0, 4)`;
/** Every canvas is really showing, not hidden behind its backup picture. */
const LIVE = `[...document.querySelectorAll("canvas")].every((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))`;
const FIRST_SCREEN = `(action) => { const h = document.querySelector("h1")?.getBoundingClientRect(); const seen = ${SEEN};
  return { heading: Boolean(h && h.top < innerHeight - 40 && seen(document.querySelector("h1"))),
    action: [...document.querySelectorAll("a, button")].some((e) => e.textContent.replace(/\\s+/g, " ").toLowerCase().includes(action.toLowerCase()) && seen(e)) }; }`;

/** Asks again and again from outside. waitForFunction would ask from inside, where the page's own security rules refuse it. */
async function comesAlive(page: Page): Promise<boolean> {
  for (let i = 0; i < 25; i++) {
    if (await page.evaluate(LIVE)) return true;
    await page.waitForTimeout(200);
  }
  return false;
}

export interface RenderReport {
  defects: string[];
  checks: string[];
  shots: { path: string; label: string; width: number; bytes: Uint8Array }[];
}
const SIZES = [[1440, 900], [390, 844], [360, 800], [768, 1024], [1920, 1080]] as const;

/** Opens generated pages in a browser with no network, and reports what a visitor would hit. */
export async function renderSite(files: { path: string; html: string }[], options: { action: string; signal: AbortSignal }): Promise<RenderReport> {
  const pages = new Map(files.map((f) => [`/${f.path}`, f.html]));
  const browser = await chromium.launch({ args: GRAPHICS });
  const abort = () => void browser.close().catch(() => {});
  options.signal.addEventListener("abort", abort, { once: true });
  const defects = new Set<string>();
  const shots: RenderReport["shots"] = [];
  try {
    const jobs = files.flatMap((f) => SIZES.map(([width, height]) => ({ ...f, width, height })));
    await Promise.all(Array.from({ length: 3 }, async () => {
      for (let job; (job = jobs.shift()); ) {
        const { path, width, height } = job;
        const at = `${path} at ${width} px`;
        const context = await browser.newContext({ viewport: { width, height } });
        // Served from memory. Any other request is refused and reported.
        await context.route("**/*", (route) => {
          const url = new URL(route.request().url());
          const body = url.host === "site.invalid" ? pages.get(url.pathname) : undefined;
          if (body !== undefined) return route.fulfill({ contentType: "text/html; charset=utf-8", body });
          if (!url.pathname.endsWith("favicon.ico")) defects.add(`${path} asks for ${url.href.slice(0, 80)}, which is not part of the site`);
          return route.abort();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(20_000);
        page.on("pageerror", (e) => defects.add(`${path} has a script error: ${e.message.slice(0, 160)}`));
        // A scene that catches its own failure only warns, and shows its backup picture as if nothing happened.
        page.on("console", (m) => (m.type() === "error" || (m.type() === "warning" && /\b\w*Error\b|did not start/.test(m.text()))) && defects.add(`${path} logs an error: ${m.text().slice(0, 160)}`));
        page.on("dialog", (d) => void d.dismiss().catch(() => {}));
        try {
          await page.goto(`http://site.invalid/${path}`, { waitUntil: "load" });
          await page.evaluate("document.fonts.ready");
          await page.waitForTimeout(700);
          if ((width === 1440 || width === 390) && !(await comesAlive(page))) defects.add(`${at}: a canvas never becomes visible, so its scene did not start`);
          const first = (await page.evaluate(`(${FIRST_SCREEN})(${JSON.stringify(options.action)})`)) as { heading: boolean; action: boolean };
          if (!first.heading) defects.add(`${at}: the main heading is not on the first screen`);
          if (path === "index.html" && !first.action) defects.add(`${at}: "${options.action}" is not on the first screen`);
          const total = (await page.evaluate("document.documentElement.scrollHeight - innerHeight")) as number;
          const stops = width === 1440 || width === 390 ? Math.min(8, Math.ceil(total / height) + 1) : 4;
          for (let i = 0; i < stops; i++) {
            await page.evaluate(`scrollTo({ top: ${Math.round((total * i) / Math.max(1, stops - 1))}, behavior: "instant" })`);
            await page.waitForTimeout(350);
            if (await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1")) defects.add(`${at}: the page scrolls sideways`);
            for (const t of (await page.evaluate(CUT_OFF)) as string[]) defects.add(`${at}: "${t}" runs off the screen`);
            if (width < 768) for (const t of (await page.evaluate(SMALL_TARGETS)) as string[]) defects.add(`${at}: too small to press: ${t}`);
            if (width === 1440 || width === 390) {
              // What a visitor sees at each stop. Long pages that move with the scroll cannot be judged from one tall picture.
              await page.waitForTimeout(450);
              shots.push({ path, width, label: `${path} at ${width} px, ${total > 0 ? Math.round((100 * i) / Math.max(1, stops - 1)) : 0}% down`, bytes: await page.screenshot({ type: "jpeg", quality: 78 }) });
            }
            for (const t of (await page.evaluate(BROKEN_NUMBERS)) as string[]) defects.add(`${at}: the phone number ${t} breaks onto two lines`);
            if ((width === 1440 || width === 390) && (i === 0 || i === stops - 1 || i % 3 === 0)) {
              for (const v of (await new AxeBuilder({ page }).analyze()).violations) {
                const node = v.nodes[0]!;
                defects.add(`${path} accessibility, ${v.id}: ${v.help} (${node.target.join(" ")}${node.any[0]?.message ? `: ${node.any[0].message.slice(0, 160)}` : ""})`);
              }
            }
          }
        } catch (e) {
          options.signal.throwIfAborted();
          defects.add(`${at} could not be opened: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 160)}`);
        } finally {
          await context.close().catch(() => {});
        }
      }
    }));
    // The words must be there before any script runs, and with movement switched off.
    await Promise.all(files.map(async (f) => {
      const read = async (scripts: boolean) => {
        const context = await browser.newContext({ javaScriptEnabled: scripts, reducedMotion: "reduce" });
        await context.route("**/*", (r) => (new URL(r.request().url()).pathname === `/${f.path}` ? r.fulfill({ contentType: "text/html; charset=utf-8", body: f.html }) : r.abort()));
        const page = await context.newPage();
        await page.goto(`http://site.invalid/${f.path}`);
        const words = (await page.evaluate("[...document.querySelectorAll('main h1, main h2, main h3, main p, main li')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((e) => e.innerText).join(' ').split(/\\s+/).length")) as number;
        await context.close();
        return words;
      };
      const [full, plain] = await Promise.all([read(true), read(false)]);
      if (plain < full * 0.9) defects.add(`${f.path}: only ${plain} of ${full} words can be read when scripts do not run`);
    }));
  } finally {
    options.signal.removeEventListener("abort", abort);
    await browser.close().catch(() => {});
  }
  return {
    defects: [...defects].sort(),
    checks: [`${files.length} pages at ${SIZES.map(([w]) => w).join(", ")} px`, "sideways scrolling and cut-off text", "accessibility rules (axe)", "tap targets and phone numbers", "script errors and outside requests", "words without scripts"],
    shots: shots.sort((a, b) => Number(b.path === "index.html") - Number(a.path === "index.html") || a.path.localeCompare(b.path) || b.width - a.width),
  };
}
