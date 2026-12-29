// Run in this folder: node build.mjs. Writes the page the studio shows, then photograph it with: pnpm styles machine
import { createRequire } from "node:module"; import { readFile, writeFile } from "node:fs/promises"; import { existsSync } from "node:fs"; import { createHash } from "node:crypto";
const { build, transform } = createRequire(new URL("../../../../packages/site-kit/package.json", import.meta.url))("esbuild");
const js = (await build({ entryPoints: ["main.js"], bundle: true, minify: true, format: "iife", target: "es2022", write: false, legalComments: "none" })).outputFiles[0].text.replace(/<\/script/gi, "<\\/script").trim();
const font = (await readFile("../../../../packages/agent-core/node_modules/@fontsource-variable/radio-canada-big/files/radio-canada-big-latin-wght-normal.woff2")).toString("base64");
const css = (await transform((await readFile("page.css", "utf8")).replace("FONT", `data:font/woff2;base64,${font}`), { loader: "css", minify: true })).code.trim();
let html = await readFile("page.html", "utf8"); const hash = createHash("sha256").update(js).digest("base64");
const alts = ["A big red push button in a steel ring on a white panel", "A tablet on a yellow wall, half drawn as outlines and half finished", "A yellow wheel that lets one ball through at a time", "A green cabinet of small white drawers, one of them open", "A counting machine whose number wheels read PAID", "A brass bell just struck by the red ball", "The whole machine on a painted wall"];
for (let i = 0; i < 7; i++) html = html.replace(`<!--P${i}-->`, existsSync(`posters/${i}.webp`) ? `<img src="data:image/webp;base64,${(await readFile(`posters/${i}.webp`)).toString("base64")}" width="900" height="900" alt="${alts[i]}">` : "");
html = html.replace("<!--CSP-->", () => `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">`).replace("/*CSS*/", () => css).replace("/*JS*/", () => js);
await writeFile("../../../../apps/studio/public/styles/machine/index.html", html); console.log((html.length / 1024).toFixed(0), "KB");
