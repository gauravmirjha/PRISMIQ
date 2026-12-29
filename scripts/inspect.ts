import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ResearchBrowser } from "@prismiq/research-engine";

// pnpm inspect <folder> <url...>: runs the research browser by hand, no database needed.
const [out, ...urls] = process.argv.slice(2);
if (!out || !urls.length) throw new Error("Usage: pnpm inspect <folder> <url> [more urls]");
await mkdir(out, { recursive: true });
const browser = await ResearchBrowser.launch();
try {
  for (const [i, url] of urls.entries()) {
    const { screenshots, ...rest } = await browser.inspect(url, AbortSignal.timeout(90_000));
    await writeFile(path.join(out, `${i + 1}.json`), JSON.stringify(rest, null, 2));
    for (const s of screenshots) await writeFile(path.join(out, `${i + 1}-${s.label}.jpg`), s.bytes);
    console.log(`${url}: ${rest.status} ${rest.note}`);
  }
} finally {
  await browser.close();
}
