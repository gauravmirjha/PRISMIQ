/** Takes the two pictures shown while the scene loads, or when it cannot run. Build first, run this, build again. */
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
const require = createRequire(path.join(import.meta.dirname, "../../package.json")), { chromium } = require("playwright"), sharp = require("sharp");
const browser = await chromium.launch({ args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
await Promise.all([["still", 1600, 1000, 1], ["still-phone", 390, 844, 2]].map(async ([name, width, height, deviceScaleFactor]) => {
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor, reducedMotion: "reduce" })).newPage();
  await page.goto(pathToFileURL(path.resolve(import.meta.dirname, "../../output/prismiq-website/index.html")).href);
  await page.waitForSelector('#op-canvas[data-rest="yes"]', { timeout: 15000 });
  await page.addStyleTag({ content: ".op-words,.op-tools,.site-header{visibility:hidden!important}" });
  const box = await page.locator("#op-scene").boundingBox();
  const done = await sharp(await page.screenshot({ clip: box, fullPage: true })).webp({ quality: 82 }).toFile(path.join(import.meta.dirname, "photos", `${name}.webp`));
  console.log(name, done.width, done.height, done.size);
}));
await browser.close();
