import { readFile } from "node:fs/promises";
import path from "node:path";
import { CRAWLERS, pageFactsSchema, type AccessStatus, type PageFacts, type PageSeo, type SiteCheck } from "@prismiq/schemas";
import { chromium, type Browser, type Page, type Response } from "playwright";
import { checkUrl, guardedGet, resolvePublic, startGuardProxy, UnsafeAddressError, type NetworkPolicy } from "./network";
import { robotsAllows } from "./robots";

export const RESEARCH_AGENT = "PrismiqResearch";
const MAX_CAPTURE_HEIGHT = 6000;

export interface Screenshot {
  label: "desktop" | "full-page" | "mobile";
  width: number;
  height: number;
  bytes: Uint8Array;
}
export interface Inspection {
  requestedUrl: string;
  finalUrl: string | null;
  status: AccessStatus;
  note: string;
  retrievedAt: Date;
  facts: PageFacts | null;
  screenshots: Screenshot[];
}

const message = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0]! : String(e));

/** One locked-down browser for research. It never signs in or works around a block. */
export class ResearchBrowser {
  private readonly browser: Browser;
  private readonly closeProxy: () => Promise<void>;
  private readonly policy: NetworkPolicy;
  private readonly userAgent: string;
  private readonly script: string;

  private constructor(browser: Browser, closeProxy: () => Promise<void>, policy: NetworkPolicy, script: string) {
    this.browser = browser;
    this.closeProxy = closeProxy;
    this.policy = policy;
    this.script = script;
    this.userAgent = `Mozilla/5.0 (compatible; ${RESEARCH_AGENT}/0.1) Chrome/${browser.version()}`;
  }

  static async launch(policy: NetworkPolicy = {}): Promise<ResearchBrowser> {
    const script = await readFile(path.join(import.meta.dirname, "extract-page.js"), "utf8");
    const proxy = await startGuardProxy(policy);
    try {
      const browser = await chromium.launch({
        // "<-loopback>" removes Chromium's habit of skipping the proxy for localhost.
        proxy: { server: proxy.url, bypass: "<-loopback>" },
        args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
      });
      return new ResearchBrowser(browser, proxy.close, policy, script);
    } catch (e) {
      await proxy.close();
      throw e;
    }
  }

  async close(): Promise<void> {
    await this.browser.close();
    await this.closeProxy();
  }

  get connected(): boolean {
    return this.browser.isConnected();
  }

  /** The site's rules, and the outcome to record when they keep us out. Unreadable rules count as a no. */
  private async robots(url: URL): Promise<{ body: string | null; problem: Pick<Inspection, "status" | "note"> | null }> {
    let res;
    try {
      res = await guardedGet(new URL("/robots.txt", url).href, { userAgent: this.userAgent, policy: this.policy });
    } catch (e) {
      const unsafe = e instanceof UnsafeAddressError;
      return { body: null, problem: unsafe ? { status: "refused_unsafe", note: e.message } : { status: "unreachable", note: `Could not read robots.txt: ${message(e)}` } };
    }
    if (res.status >= 500) return { body: null, problem: { status: "unreachable", note: `robots.txt answered with HTTP ${res.status}` } };
    if (res.status >= 400) return { body: null, problem: null }; // No rules published.
    return {
      body: res.body,
      problem: robotsAllows(res.body, RESEARCH_AGENT, url.pathname + url.search)
        ? null
        : { status: "robots_disallowed", note: "The site's robots.txt asks automated visitors not to read this page" },
    };
  }

  /** Opens one page under every safety rule and hands it over, or says why it could not. */
  private async visit<T>(
    rawUrl: string, signal: AbortSignal, scripts: boolean, read: (page: Page, response: Response | null) => Promise<T>,
  ): Promise<{ value: T } | { status: AccessStatus; note: string; finalUrl: string | null }> {
    const failed = (status: AccessStatus, note: string, finalUrl: string | null = null) => ({ status, note, finalUrl });
    let url: URL;
    try {
      url = checkUrl(rawUrl);
      await resolvePublic(url.hostname, Number(url.port || (url.protocol === "https:" ? 443 : 80)), this.policy);
    } catch (e) {
      return failed(e instanceof UnsafeAddressError ? "refused_unsafe" : "unreachable", message(e));
    }
    const denied = (await this.robots(url)).problem;
    if (denied) return failed(denied.status, denied.note);

    signal.throwIfAborted();
    const context = await this.browser.newContext({
      viewport: { width: 1440, height: 900 },
      userAgent: this.userAgent,
      acceptDownloads: false,
      serviceWorkers: "block",
      permissions: [],
      javaScriptEnabled: scripts,
    });
    const abort = () => void context.close().catch(() => {});
    signal.addEventListener("abort", abort, { once: true });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      page.on("dialog", (d) => void d.dismiss().catch(() => {}));
      let response;
      try {
        response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 30_000 });
      } catch (e) {
        signal.throwIfAborted();
        return failed("unreachable", message(e));
      }
      const headers = response?.headers() ?? {};
      const code = response?.status() ?? 0;
      if (headers["x-prismiq-refused"]) return failed("refused_unsafe", "The page redirected to an address that is not public");
      if ([401, 402, 403, 407, 429, 451].includes(code) || headers["cf-mitigated"]) {
        return failed("access_restricted", `The site does not allow this visit (HTTP ${code})`, page.url());
      }
      if (code >= 400) return failed("unreachable", `The site answered with HTTP ${code}`, page.url());
      const landed = new URL(page.url());
      if (landed.origin !== url.origin) {
        const { problem } = await this.robots(landed);
        if (problem) return failed(problem.status, problem.note, landed.href);
      }
      await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => {});
      return { value: await read(page, response) };
    } catch (e) {
      signal.throwIfAborted();
      throw e;
    } finally {
      signal.removeEventListener("abort", abort);
      await context.close().catch(() => {});
    }
  }

  async inspect(rawUrl: string, signal: AbortSignal): Promise<Inspection> {
    const visited = await this.visit(rawUrl, signal, true, async (page) => {
      await scrollThrough(page);
      const facts = (await page.evaluate(this.script)) as Omit<PageFacts, "horizontalOverflowOnMobile">;
      const screenshots: Screenshot[] = [await capture(page, "desktop", 900)];
      screenshots.push(await capture(page, "full-page", Math.min(facts.pageHeight, MAX_CAPTURE_HEIGHT)));
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(400);
      const overflow = await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1");
      screenshots.push(await capture(page, "mobile", 844));
      return {
        finalUrl: page.url(), screenshots,
        note: facts.pageHeight > MAX_CAPTURE_HEIGHT ? `The full-page image stops at ${MAX_CAPTURE_HEIGHT} pixels` : "",
        facts: pageFactsSchema.parse({ ...facts, horizontalOverflowOnMobile: overflow }),
      };
    });
    const base = { requestedUrl: rawUrl, retrievedAt: new Date() };
    return "value" in visited
      ? { ...base, status: "inspected", ...visited.value }
      : { ...base, ...visited, facts: null, screenshots: [] };
  }

  /** Reads how findable a site is: the given page and a few it links to, with and without scripts. */
  async checkSite(rawUrl: string, signal: AbortSignal, maxPages = 6): Promise<SiteCheck> {
    const check: SiteCheck = {
      url: rawUrl, checkedAt: new Date().toISOString(), problem: "", pages: [], skipped: [], crawlers: [], hasRobots: false, sitemap: null, hasLlmsTxt: false,
    };
    const seen = new Set<string>();
    let queue = [rawUrl];
    let home: URL | null = null;
    for (let target; check.pages.length < maxPages && (target = queue.shift()); ) {
      if (seen.has(target)) continue;
      seen.add(target);
      const full = await this.visit(target, signal, true, async (page, response) => ({
        ...((await page.evaluate(READ_SEO)) as SeoReading), url: page.url(), header: response?.headers()["x-robots-tag"] ?? "",
      }));
      if (!("value" in full)) {
        if (!home) return { ...check, problem: full.note };
        check.skipped.push({ url: target, reason: full.note });
        continue;
      }
      const { links, header, ...page } = full.value;
      if (home && (new URL(page.url).origin !== home.origin || check.pages.some((p) => p.url === page.url))) continue;
      const plain = await this.visit(target, signal, false, async (p) => ((await p.evaluate(READ_SEO)) as SeoReading).words);
      check.pages.push({ ...page, robots: [page.robots, header].filter(Boolean).join(", "), wordsWithoutScripts: "value" in plain ? plain.value : null });
      if (!home) {
        home = new URL(page.url);
        seen.add(home.href);
        queue = links;
      }
    }
    check.skipped.push(...queue.filter((u) => !seen.has(u)).slice(0, 40).map((url) => ({ url, reason: "Not opened: this check reads a few pages" })));
    if (home) await this.readSiteFiles(home, check);
    return check;
  }

  private async readSiteFiles(home: URL, check: SiteCheck): Promise<void> {
    const get = (at: string) => guardedGet(at, { userAgent: this.userAgent, policy: this.policy, maxBytes: 3_000_000 }).catch(() => null);
    const rules = (await this.robots(home)).body;
    check.hasRobots = rules !== null;
    check.crawlers = CRAWLERS.map(({ agent }) => ({ agent, allowed: rules === null || robotsAllows(rules, agent, home.pathname) }));
    const listed = /^\s*sitemap\s*:\s*(\S+)/im.exec(rules ?? "")?.[1];
    const sitemap = await get(listed && URL.canParse(listed) ? listed : new URL("/sitemap.xml", home).href);
    if (sitemap?.status === 200 && /<(urlset|sitemapindex)[\s>]/.test(sitemap.body)) check.sitemap = (sitemap.body.match(/<loc>/g) ?? []).length;
    const llms = await get(new URL("/llms.txt", home).href);
    check.hasLlmsTxt = llms?.status === 200 && llms.body.trim() !== "" && !/^\s*</.test(llms.body);
  }
}

type SeoReading = Omit<PageSeo, "wordsWithoutScripts" | "url"> & { links: string[] };
const READ_SEO = `(() => {
  const one = (s, a) => (document.querySelector(s)?.getAttribute(a) ?? "").trim();
  const types = new Set(); let broken = 0;
  const walk = (n) => { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === "object") { [n["@type"]].flat().filter((t) => typeof t === "string").forEach((t) => types.add(t.slice(0, 60))); Object.values(n).forEach(walk); } };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) { try { walk(JSON.parse(s.textContent)); } catch { broken++; } }
  const images = [...document.images];
  const links = [...document.querySelectorAll("nav a[href], header a[href], main a[href], a[href]")].map((a) => a.href.split("#")[0])
    .filter((h) => h.startsWith(location.origin + "/") && !/\\.(pdf|jpe?g|png|webp|svg|zip|xml|txt|mp4)$/i.test(h) && h !== location.href.split("#")[0]);
  return {
    title: document.title.trim().slice(0, 500), description: one('meta[name="description" i]', "content").slice(0, 1000), canonical: one('link[rel="canonical" i]', "href").slice(0, 500),
    robots: one('meta[name="robots" i]', "content").slice(0, 200), language: document.documentElement.lang.trim().slice(0, 20),
    h1: [...document.querySelectorAll("h1")].map((h) => h.textContent.trim().replace(/\\s+/g, " ").slice(0, 200)).filter(Boolean).slice(0, 5),
    words: (document.body?.innerText.match(/\\S+/g) ?? []).length, images: images.length, imagesMissingAlt: images.filter((i) => !i.hasAttribute("alt")).length,
    structuredData: [...types].slice(0, 30), brokenStructuredData: broken, hasViewport: Boolean(document.querySelector('meta[name="viewport" i]')),
    links: [...new Set(links)].slice(0, 60),
  };
})()`;

/** Lets lazy images load, within a fixed limit, then returns to the top. */
async function scrollThrough(page: Page): Promise<void> {
  for (let y = 0; y < MAX_CAPTURE_HEIGHT; y += 800) {
    const more = await page.evaluate(`(scrollTo(0, ${y}), ${y} + innerHeight < document.documentElement.scrollHeight)`);
    await page.waitForTimeout(120);
    if (!more) break;
  }
  await page.evaluate("scrollTo(0, 0)");
  await page.waitForTimeout(300);
}

async function capture(page: Page, label: Screenshot["label"], height: number): Promise<Screenshot> {
  const width = page.viewportSize()!.width;
  const full = label === "full-page";
  const bytes = await page.screenshot({
    type: "jpeg", quality: 82, animations: "disabled",
    ...(full ? { fullPage: true, clip: { x: 0, y: 0, width, height } } : {}),
  });
  return { label, width, height, bytes };
}
