/**
 * Puts PRISMIQ's own website together. The words and the lower pages are what the agents made
 * (first-build.json). The home opening and the three designs below it were then remade by hand, and the drawing of the prism on How it works became the same glass.
 *   pnpm tsx sites/prismiq/build.ts [output folder]
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { assembleSite } from "../../packages/agent-core/src/site";
import { briefSchema, placeOf, seoFiles } from "../../packages/schemas/src/index";

const here = import.meta.dirname, out = path.resolve(process.argv[2] ?? path.join(here, "../../output/prismiq-website"));
const read = (f: string) => readFile(path.join(here, f), "utf8");
const from = createRequire(path.join(here, "../../packages/agent-core/package.json"));
const made = JSON.parse(await read("first-build.json"));

const font = async (name: string) => {
  const slug = name.toLowerCase().replaceAll(" ", "-"), bytes = await readFile(from.resolve(`@fontsource-variable/${slug}/files/${slug}-latin-wght-normal.woff2`));
  return `@font-face{font-family:"${name} Variable";src:url(data:font/woff2;base64,${bytes.toString("base64")}) format("woff2");font-weight:100 900;font-display:swap}`;
};
const change = (text: string, pattern: RegExp, to: string) => {
  if (!pattern.test(text)) throw new Error(`Nothing matches ${pattern}`);
  return text.replace(pattern, () => to);
};

const b = made.bundle;
// The first opening and its styles go; everything the agents wrote for the other sections stays.
b.css = b.css.slice(0, b.css.indexOf("#opening { margin-top")) + b.css.slice(b.css.indexOf("/* 1. Route:"));
b.css += `\n${await read("home.css")}`;
const home = b.pages.find((p: { pageId: string }) => p.pageId === "home");
home.main = change(home.main, /<section[^>]*id="opening"[\s\S]*?<\/section>/, await read("opening.html"));
home.main = change(home.main, /<section[^>]*id="three-ways"[\s\S]*?<\/section>/, `<style>${await font("Big Shoulders")}${await font("Newsreader")}</style>\n${await read("three-ways.html")}`);
home.main = change(home.main, /ground-paper" id="route"/, `ground-chalk" id="route"`);

const how = b.pages.find((p: { pageId: string }) => p.pageId === "how-it-works");
how.main = change(how.main, /ground-deep" id="the-name"/, `ground-wall" id="the-name"`);
how.main = change(how.main, /ground-wall" id="your-turn"/, `ground-paper" id="your-turn"`);
how.main = change(how.main, /viewBox="0 0 720 620" preserveAspectRatio="xMidYMax slice"/, `viewBox="0 0 900 620"`);
how.main = change(how.main, / data-move="bend">\s*<svg class="nm-wide"[\s\S]*?<\/svg>\s*<svg class="nm-tall"[\s\S]*?<\/svg>/, `>
      <picture class="nm-glass"><source media="(max-width: 799px)" srcset="picture:still-phone"><img src="picture:still" width="1600" height="1000" alt="" loading="lazy"></picture>`);
how.main = change(how.main, /It separates what was already in the beam\./, "It separates what was already in the beam. Real glass spreads the colours less than you see here. We widened them so they are easy to see.");
b.scenes = [{ pageId: "home", js: await read("scene.js") }];

const pictures = new Map<string, Uint8Array>();
for (const id of ["room", "chair", "still", "still-phone"]) pictures.set(id, await readFile(path.join(here, "photos", `${id}.webp`)).catch(() => new Uint8Array()));
// PRISMIQ has no domain yet. Add "domain" to the brief in first-build.json when it has one.
const place = placeOf(briefSchema.parse(made.brief));
for (const page of await assembleSite(b, { name: made.name, place, brief: made.brief, ux: made.ux, direction: made.direction, content: made.content, seo: made.seo } as never, pictures)) {
  const to = path.join(out, page.path);
  await mkdir(path.dirname(to), { recursive: true });
  await writeFile(to, page.html);
  console.log(page.path, `${Math.round(page.html.length / 1024)} KB`);
}
for (const f of seoFiles(made.seo, place)) await writeFile(path.join(out, f.path), f.text);
