import { mkdir, readFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";

// pnpm shoot <folder>: renders a finished design at the five required sizes and several
// scroll depths, then checks overflow, accessibility, reduced motion and browser errors.
const dir = path.resolve(process.argv[2] ?? "");
const out = path.join(dir, "qa");
await mkdir(out, { recursive: true });
const types: Record<string, string> = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const file = path.join(dir, decodeURIComponent(new URL(req.url!, "http://x").pathname).replace(/\/$/, "/index.html"));
  if (!file.startsWith(dir + path.sep)) return void res.writeHead(403).end();
  readFile(file).then(
    (body) => res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" }).end(body),
    () => res.writeHead(path.basename(file) === "favicon.ico" ? 204 : 404).end(),
  );
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const sizes = [[1440, 900], [1280, 800], [768, 1024], [390, 844], [360, 800]] as const;
const browser = await chromium.launch();
let failed = 0;
const report = (ok: boolean, what: string) => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
};
await Promise.all(
  [...sizes.map((s) => [...s, false] as const), [1440, 900, true] as const].map(async ([width, height, still]) => {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: still ? "reduce" : "no-preference" });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    await page.evaluate("document.fonts.ready");
    const name = `${width}x${height}${still ? "-reduced" : ""}`;
    const total = (await page.evaluate("document.documentElement.scrollHeight - innerHeight")) as number;
    const overflow: number[] = [];
    const violations = new Map<string, string>();
    for (let i = 0; i <= 10; i++) {
      await page.evaluate(`scrollTo({ top: ${Math.round((total * i) / 10)}, behavior: "instant" })`);
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(out, `${name}-${String(i).padStart(2, "0")}.jpg`), type: "jpeg", quality: 80 });
      if (!(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"))) overflow.push(i);
      if (i % 5 === 0) {
        for (const v of (await new AxeBuilder({ page }).analyze()).violations) {
          violations.set(v.id, `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
        }
      }
    }
    report(overflow.length === 0, `${name} never scrolls sideways`);
    report(violations.size === 0, `${name} accessibility ${[...violations.values()].join("; ")}`);
    report(errors.length === 0, `${name} no browser errors ${errors.join("; ")}`);
    await context.close();
  }),
);
await browser.close();
server.close();
process.exitCode = failed ? 1 : 0;
