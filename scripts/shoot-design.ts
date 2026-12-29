import { mkdir, readFile, stat } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { BROKEN_NUMBERS, SMALL_TARGETS } from "@prismiq/research-engine";

// pnpm shoot <folder or one HTML file> [where to save] [widths, such as 360,390]: renders a finished design at every required
// size and several scroll depths, then checks overflow, accessibility, tap targets, phone numbers,
// first-load weight, reduced motion and browser errors.
const target = path.resolve(process.argv[2] ?? "");
const single = (await stat(target)).isFile();
const dir = single ? path.dirname(target) : target;
const out = path.resolve(process.argv[3] ?? path.join(dir, "qa"));
await mkdir(out, { recursive: true });
const types: Record<string, string> = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const file = path.join(dir, decodeURIComponent(new URL(req.url!, "http://x").pathname).replace(/\/$/, "/index.html"));
  // A single file is served alone, never the folder it happens to sit in.
  if (!file.startsWith(dir + path.sep) || (single && file !== target)) return void res.writeHead(403).end();
  readFile(file).then(
    (body) => res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" }).end(body),
    () => res.writeHead(path.basename(file) === "favicon.ico" ? 204 : 404).end(),
  );
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${single ? encodeURIComponent(path.basename(target)) : ""}`;
const sizes = [[1920, 1080], [1440, 900], [1280, 800], [768, 1024], [390, 844], [360, 800]] as const;
const browser = await chromium.launch();
let failed = 0;
const report = (ok: boolean, what: string) => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
};
const only = process.argv[4]?.split(",").map(Number);
const queue = [...sizes.map((s) => [...s, false] as const), [1440, 900, true] as const].filter(([w]) => !only || only.includes(w));
// Three at a time: a page with live 3D is drawn by the processor here, and more would only starve each other.
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let next; (next = queue.shift()); ) {
      const [width, height, still] = next;
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: still ? "reduce" : "no-preference" });
      const page = await context.newPage();
      const errors: string[] = [];
      let bytes = 0;
      page.on("response", (r) => void r.body().then((b) => (bytes += b.length), () => {}));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(url);
      await page.evaluate("document.fonts.ready");
      const name = `${width}x${height}${still ? "-reduced" : ""}`;
      await page.waitForLoadState("networkidle").catch(() => {});
      const firstLoad = bytes / 1e6;
      const total = (await page.evaluate("document.documentElement.scrollHeight - innerHeight")) as number;
      const overflow: number[] = [];
      const slow: number[] = [];
      const violations = new Map<string, string>();
      const small = new Set<string>();
      const broken = new Set<string>();
      for (let i = 0; i <= 10; i++) {
        await page.evaluate(`scrollTo({ top: ${Math.round((total * i) / 10)}, behavior: "instant" })`);
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(out, `${name}-${String(i).padStart(2, "0")}.jpg`), type: "jpeg", quality: 80, timeout: 15_000 })
          .catch(() => slow.push(i));
        if (!(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"))) overflow.push(i);
        if (width < 768) for (const s of (await page.evaluate(SMALL_TARGETS)) as string[]) small.add(s);
        for (const s of (await page.evaluate(BROKEN_NUMBERS)) as string[]) broken.add(s);
        if (i % 5 === 0) {
          for (const v of (await new AxeBuilder({ page }).analyze()).violations) {
            violations.set(v.id, `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
          }
        }
      }
      report(slow.length === 0, `${name} draws in time without a graphics card ${slow.length ? `(not at stops ${slow.join(", ")})` : ""}`);
      report(overflow.length === 0, `${name} never scrolls sideways`);
      report(violations.size === 0, `${name} accessibility ${[...violations.values()].join("; ")}`);
      const limit = width < 768 ? 1 : 2;
      report(firstLoad <= limit, `${name} loads ${firstLoad.toFixed(1)} MB before the first scroll, limit ${limit} MB`);
      if (width < 768) report(small.size === 0, `${name} targets at least 44 px high ${[...small].slice(0, 6).join("; ")}`);
      report(broken.size === 0, `${name} phone numbers stay on one line ${[...broken].join("; ")}`);
      report(errors.length === 0, `${name} no browser errors ${errors.join("; ")}`);
      await context.close();
    }
  }),
);
await browser.close();
server.close();
process.exitCode = failed ? 1 : 0;
