import { renderSite } from "@prismiq/research-engine";
import { expect, it } from "vitest";

const page = (script: string) => ({ path: "index.html", html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><meta name="viewport" content="width=device-width"><title>Prism</title></head><body><main><h1>Prism</h1><p><a href="#" style="display:inline-block;padding:16px">Book a class</a></p><canvas aria-hidden="true" width="100" height="100" style="opacity:0"></canvas></main><script>${script}</script></body></html>` });
const look = async (script: string) => (await renderSite([page(script)], { action: "Book a class", signal: AbortSignal.timeout(60_000) })).defects.join("\n");

it("notices a scene that failed and hid behind its backup picture", async () => {
  const [caught, silent, works] = await Promise.all([
    look(`(async () => sheets.map(String))().catch((e) => console.warn("The live prism did not start:", e)); const sheets = [];`),
    look("void 0"),
    look(`document.querySelector("canvas").style.opacity = 1`),
  ]);
  expect(caught).toMatch(/logs an error: The live prism did not start/);
  expect(silent).toMatch(/a canvas never becomes visible/);
  expect(works).toBe("");
}, 90_000);
