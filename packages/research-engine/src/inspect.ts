import { readFile } from "node:fs/promises";
import path from "node:path";
import { pageFactsSchema, type AccessStatus, type PageFacts } from "@prismiq/schemas";
import { chromium, type Browser, type Page } from "playwright";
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

  /** Null when allowed, otherwise the outcome to record. Unreadable rules count as a no. */
  private async robotsProblem(url: URL): Promise<Pick<Inspection, "status" | "note"> | null> {
    let res;
    try {
      res = await guardedGet(new URL("/robots.txt", url).href, { userAgent: this.userAgent, policy: this.policy });
    } catch (e) {
      if (e instanceof UnsafeAddressError) return { status: "refused_unsafe", note: e.message };
      return { status: "unreachable", note: `Could not read robots.txt: ${message(e)}` };
    }
    if (res.status >= 500) return { status: "unreachable", note: `robots.txt answered with HTTP ${res.status}` };
    if (res.status >= 400) return null; // No rules published.
    return robotsAllows(res.body, RESEARCH_AGENT, url.pathname + url.search)
      ? null
      : { status: "robots_disallowed", note: "The site's robots.txt asks automated visitors not to read this page" };
  }

  async inspect(rawUrl: string, signal: AbortSignal): Promise<Inspection> {
    const result = (status: AccessStatus, note: string, finalUrl: string | null = null): Inspection => ({
      requestedUrl: rawUrl, finalUrl, status, note, retrievedAt: new Date(), facts: null, screenshots: [],
    });
    let url: URL;
    try {
      url = checkUrl(rawUrl);
      await resolvePublic(url.hostname, Number(url.port || (url.protocol === "https:" ? 443 : 80)), this.policy);
    } catch (e) {
      return result(e instanceof UnsafeAddressError ? "refused_unsafe" : "unreachable", message(e));
    }
    const denied = await this.robotsProblem(url);
    if (denied) return result(denied.status, denied.note);

    signal.throwIfAborted();
    const context = await this.browser.newContext({
      viewport: { width: 1440, height: 900 },
      userAgent: this.userAgent,
      acceptDownloads: false,
      serviceWorkers: "block",
      permissions: [],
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
        return result("unreachable", message(e));
      }
      const headers = response?.headers() ?? {};
      const code = response?.status() ?? 0;
      if (headers["x-prismiq-refused"]) return result("refused_unsafe", "The page redirected to an address that is not public");
      if ([401, 402, 403, 407, 429, 451].includes(code) || headers["cf-mitigated"]) {
        return result("access_restricted", `The site does not allow this visit (HTTP ${code})`, page.url());
      }
      if (code >= 400) return result("unreachable", `The site answered with HTTP ${code}`, page.url());
      const landed = new URL(page.url());
      if (landed.origin !== url.origin) {
        const problem = await this.robotsProblem(landed);
        if (problem) return result(problem.status, problem.note, landed.href);
      }

      await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => {});
      await scrollThrough(page);
      const facts = (await page.evaluate(this.script)) as Omit<PageFacts, "horizontalOverflowOnMobile">;
      const shots: Screenshot[] = [await capture(page, "desktop", 900)];
      shots.push(await capture(page, "full-page", Math.min(facts.pageHeight, MAX_CAPTURE_HEIGHT)));
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(400);
      const overflow = await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1");
      shots.push(await capture(page, "mobile", 844));
      return {
        requestedUrl: rawUrl, finalUrl: page.url(), status: "inspected", retrievedAt: new Date(), screenshots: shots,
        note: facts.pageHeight > MAX_CAPTURE_HEIGHT ? `The full-page image stops at ${MAX_CAPTURE_HEIGHT} pixels` : "",
        facts: pageFactsSchema.parse({ ...facts, horizontalOverflowOnMobile: overflow }),
      };
    } catch (e) {
      signal.throwIfAborted();
      throw e;
    } finally {
      signal.removeEventListener("abort", abort);
      await context.close().catch(() => {});
    }
  }
}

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
