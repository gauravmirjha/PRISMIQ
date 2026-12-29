import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fontFace } from "@prismiq/agent-core/worker";
import { FONTS, type FontName } from "@prismiq/schemas";
import { bundleScript } from "@prismiq/site-kit/bundle";
import { chromium } from "playwright";
import sharp from "sharp";
import { GRAPHICS } from "@prismiq/research-engine";
import { z } from "zod";

/**
 * Builds the style templates in design-knowledge/styles into single files the studio can show, and
 * photographs each at two sizes. Usage: pnpm styles [name ...]
 */
const ROOT = path.resolve(import.meta.dirname, ".."), FROM = path.join(ROOT, "design-knowledge", "styles"), TO = path.join(ROOT, "apps", "studio", "public", "styles");
const font = z.enum(Object.keys(FONTS) as [FontName, ...FontName[]]);
const all = z.record(z.string(), z.object({ display: font, text: font, wait: z.number().optional() })).parse(JSON.parse(await readFile(path.join(FROM, "styles.json"), "utf8")));
const only = process.argv.slice(2);
const names = Object.keys(all).filter((n) => !only.length || only.includes(n));
const BASE = `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;-webkit-font-smoothing:antialiased;overflow-wrap:break-word}h1,h2,p{margin:0}h1,h2{text-wrap:balance}p{text-wrap:pretty}img{display:block}:focus-visible{outline:3px solid currentColor;outline-offset:4px}@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`;

await Promise.all(names.map(async (name) => {
  const dir = path.join(FROM, name), { display, text } = all[name]!;
  if (!existsSync(path.join(dir, "page.html"))) return; // Made elsewhere: only photograph it.
  const read = (f: string) => readFile(path.join(dir, f), "utf8");
  const [body, css, fonts, js] = await Promise.all([read("page.html"), read("style.css"), Promise.all([...new Set([display, text])].map(fontFace)), existsSync(path.join(dir, "scene.js")) ? read("scene.js").then(bundleScript) : ""]);
  const pictures = await Promise.all([...body.matchAll(/picture:([a-z0-9]+)/g)].map(async ([whole, file]) => [whole, `data:image/webp;base64,${(await readFile(path.join(dir, `${file}.webp`))).toString("base64")}`] as const));
  const hash = js ? `'sha256-${createHash("sha256").update(js).digest("base64")}'` : "'none'";
  const title = /<h1>([\s\S]*?)<\/h1>/.exec(body)![1]!.replace(/<[^>]+>/g, "");
  const html = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';font-src data:;img-src data: blob:;script-src ${hash};base-uri 'none';form-action 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>${fonts.join("")}${BASE}${css}</style></head><body>${pictures.reduce((h, [a, b]) => h.replaceAll(`"${a}"`, `"${b}"`), body)}${js ? `<script>${js}</script>` : ""}</body></html>`;
  await mkdir(path.join(TO, name), { recursive: true });
  await writeFile(path.join(TO, name, "index.html"), html);
  console.log(`${name}: ${Math.round(html.length / 1024)} KB`);
}));

const browser = await chromium.launch({ args: GRAPHICS });
const faults: string[] = [];
const jobs = names.flatMap((name) => ([["wide", 1440, 900], ["phone", 390, 844]] as const).map(([size, width, height]) => ({ name, size, width, height })));
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let job; (job = jobs.shift()); ) {
    const { name, size, width, height } = job, page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: size === "phone" ? 2 : 1 });
    page.on("pageerror", (e) => faults.push(`${name}: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") faults.push(`${name}: ${m.text()}`); });
    await page.goto(new URL(`file:///${path.join(TO, name, "index.html").replaceAll("\\", "/")}`).href);
    await page.evaluate("document.fonts.ready");
    await page.waitForTimeout(all[name]!.wait ?? 1200);
    await sharp(await page.screenshot()).resize({ width: size === "wide" ? 1200 : 420 }).webp({ quality: 80 }).toFile(path.join(TO, name, `${size}.webp`));
    if (await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1")) faults.push(`${name} scrolls sideways at ${width}`);
    // For looking at while designing; not kept in the project.
    await mkdir(path.join(ROOT, ".data", "styles"), { recursive: true });
    await page.screenshot({ path: path.join(ROOT, ".data", "styles", `${name}-${size}.jpg`), type: "jpeg", quality: 85, fullPage: true });
    await page.close();
  }
}));
const sheet = async (size: string, width: number, columns: number) => {
  const page = await browser.newPage({ viewport: { width: columns * (width + 8), height: 300 } });
  const cells = await Promise.all(names.map(async (n) => `<img style="width:${width}px" src="data:image/webp;base64,${(await readFile(path.join(TO, n, `${size}.webp`))).toString("base64")}">`));
  await page.setContent(`<body style="margin:0;background:#777;display:flex;flex-wrap:wrap;gap:8px">${cells.join("")}`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(ROOT, ".data", "styles", `sheet-${size}.jpg`), type: "jpeg", quality: 88, fullPage: true });
};
await Promise.all([sheet("wide", 760, 2), sheet("phone", 300, 4)]);
await browser.close();
if (faults.length) { console.error(faults.join("\n")); process.exitCode = 1; }
