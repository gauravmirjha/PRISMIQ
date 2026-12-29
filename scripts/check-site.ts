import { siteFindings } from "@prismiq/schemas";
import { ResearchBrowser } from "@prismiq/research-engine";

// pnpm seo <url>: checks how findable a live site is. No database or model needed.
const url = process.argv[2];
if (!url) throw new Error("Usage: pnpm seo <url>");
const browser = await ResearchBrowser.launch();
try {
  const check = await browser.checkSite(url, AbortSignal.timeout(300_000));
  if (check.problem) console.log(`Could not check ${url}: ${check.problem}`);
  for (const p of check.pages) console.log(`${p.url}\n  ${p.title}\n  ${p.words} words, ${p.wordsWithoutScripts} without scripts; ${p.structuredData.join(", ") || "no structured data"}`);
  console.log(check.crawlers.map((c) => `${c.agent} ${c.allowed ? "allowed" : "BLOCKED"}`).join(", "));
  console.log(`sitemap: ${check.sitemap ?? "none"}; llms.txt: ${check.hasLlmsTxt}; not opened: ${check.skipped.length}`);
  for (const f of siteFindings(check)) console.log(`[${f.level}] ${f.title} (${f.pages.length || "site"}): ${f.detail}`);
} finally {
  await browser.close();
}
