import {
  CRAWLERS, contentPlanSchema, contentProblems, pageHead, robotsTxt, seoPlanSchema, seoProblems, siteFindings, sitemapXml, type SiteCheck,
} from "@prismiq/schemas";
import { ResearchBrowser, robotsAllows } from "@prismiq/research-engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONTENT, SEO, UX } from "./support/design-fixtures";
import { html, serve } from "./support/site";

const GIVEN = "A studio with 6 wheels";

describe("the words", () => {
  it("accepts honest copy and refuses invented numbers, hidden gaps and missing pages", () => {
    expect(contentPlanSchema.parse(CONTENT)).toEqual(CONTENT);
    expect(contentProblems(CONTENT, UX, GIVEN)).toEqual([]);
    const bad = structuredClone(CONTENT);
    bad.pages[0]!.sections[0]!.copy = "6 wheels, 450 happy students, 4.9 stars. Call [phone number].";
    bad.pages.pop();
    const text = contentProblems(bad, UX, GIVEN).join("\n");
    expect(text).toMatch(/number 450/);
    expect(text).toMatch(/number 4\.9/);
    expect(text).not.toMatch(/number 6,/);
    expect(text).toMatch(/\[phone number\] on "home" is not listed/);
    expect(text).toMatch(/"kiln" has no words/);
  });
});

describe("the search plan", () => {
  it("accepts a sound plan and finds repeats, orphans and dead ends", () => {
    expect(seoPlanSchema.parse(SEO)).toEqual(SEO);
    expect(seoProblems(SEO, UX, GIVEN)).toEqual([]);
    const bad = structuredClone(SEO);
    bad.pages[1]!.title = bad.pages[0]!.title;
    bad.pages[0]!.linksTo = ["classes", "shop"];
    bad.pages[3]!.description = "Over 900 pots sold";
    const text = seoProblems(bad, UX, GIVEN).join("\n");
    expect(text).toMatch(/"classes" repeats the title of "home"/);
    expect(text).toMatch(/links to "shop"/);
    expect(text).toMatch(/No page links to "kiln"/);
    expect(text).toMatch(/number 900/);
    expect(seoPlanSchema.safeParse({ ...SEO, pages: [{ ...SEO.pages[0], structuredData: ["FAQPage"] }] }).success).toBe(false);
  });
  it("writes a robots.txt that keeps search and refuses training", () => {
    const refuse = robotsTxt(false), welcome = robotsTxt(true);
    for (const c of CRAWLERS) {
      expect(robotsAllows(refuse, c.agent, "/classes"), c.agent).toBe(c.purpose === "search");
      expect(robotsAllows(welcome, c.agent, "/classes")).toBe(true);
    }
  });
  it("writes page heads that cannot be broken out of and never fills gaps itself", () => {
    const plan = structuredClone(SEO);
    plan.pages[0]!.title = `Pots </title><script>alert("x")</script>`;
    const head = pageHead(plan, "home", "Harbour </script>");
    expect(head.match(/<script/g)).toHaveLength(1);
    const data = JSON.parse(/ld\+json">([^]*?)<\/script>/.exec(head)![1]!);
    expect(data["@graph"][1]).toMatchObject({ "@type": "LocalBusiness", address: "[address]", name: "Harbour </script>" });
    const crumbs = JSON.parse(/ld\+json">([^]*?)<\/script>/.exec(pageHead(SEO, "class", "H"))![1]!)["@graph"][1].itemListElement;
    expect(crumbs.map((c: { item: string }) => new URL(c.item).pathname)).toEqual(["/", "/classes", "/classes/tuesday-throwing"]);
    expect(sitemapXml(SEO).match(/<loc>/g)).toHaveLength(4);
  });
});

describe("checking a live site", () => {
  let site: Awaited<ReturnType<typeof serve>>, browser: ResearchBrowser;
  const words = "word ".repeat(80);
  beforeAll(async () => {
    site = await serve({
      "/robots.txt": (_, res) => void res.end("User-agent: OAI-SearchBot\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /secret"),
      "/sitemap.xml": (_, res) => void res.end(`<?xml version="1.0"?><urlset><url><loc>a</loc></url><url><loc>b</loc></url></urlset>`),
      "/llms.txt": html("<!doctype html>Not found page"),
      "/": html(`<!doctype html><html lang="en"><title>Home</title><meta name="viewport" content="width=device-width"><nav><a href="/app">App</a><a href="/secret">Secret</a><a href="/gone">Gone</a><a href="/file.pdf">PDF</a><a href="https://elsewhere.example/">Out</a></nav><h1>Hi</h1><p>${words}</p><img src="data:,"><script type="application/ld+json">{"@type":"FAQPage"}</script><script type="application/ld+json">{bad</script>`),
      "/app": (_, res) => void res.writeHead(200, { "content-type": "text/html", "x-robots-tag": "noindex" }).end(`<!doctype html><title>App</title><div id="r"></div><script>document.getElementById("r").innerHTML="<h1>App</h1><p>${words}</p>"</script>`),
    });
    browser = await ResearchBrowser.launch({ allow: new Set([`127.0.0.1:${site.port}`]) });
  });
  afterAll(() => Promise.all([browser?.close(), site?.close()]));

  it("measures pages with and without scripts, and honours robots.txt", async () => {
    const check = await browser.checkSite(site.url, AbortSignal.timeout(60_000));
    expect(check.problem).toBe("");
    expect(check.pages.map((p) => new URL(p.url).pathname)).toEqual(["/", "/app"]);
    expect(check.pages[0]!.wordsWithoutScripts).toBe(check.pages[0]!.words);
    expect(check.pages[1]).toMatchObject({ wordsWithoutScripts: 0, robots: "noindex", h1: ["App"] });
    expect(check.skipped.map((s) => new URL(s.url).pathname)).toEqual(["/secret", "/gone"]);
    expect(site.hits).not.toContain("/secret");
    expect(check).toMatchObject({ sitemap: 2, hasLlmsTxt: false, hasRobots: true });
    const found = siteFindings(check).map((f) => `${f.level}: ${f.title}`);
    expect(found).toEqual(expect.arrayContaining([
      "fix: OAI-SearchBot is shut out", "fix: Words appear only after scripts run", "fix: Hidden from search", "fix: Broken structured data",
      "improve: Title says too little", "improve: Pictures without a description", "know: Markup that no longer earns a special result",
    ]));
    expect(found.join()).not.toMatch(/GPTBot/);
  }, 60_000);
  it("says why a site could not be read, and never counts a failed reading as zero", async () => {
    expect((await browser.checkSite("http://127.0.0.1:1/", AbortSignal.timeout(20_000))).problem).toMatch(/not allowed|not a public/);
    const page = { url: "https://a.example/", title: "A", description: "B", canonical: "", robots: "", language: "en", h1: ["A"], words: 300, wordsWithoutScripts: null, images: 0, imagesMissingAlt: 0, structuredData: [], brokenStructuredData: 0, hasViewport: true };
    const check: SiteCheck = { url: page.url, checkedAt: "", problem: "", pages: [page], skipped: [], crawlers: [], hasRobots: true, sitemap: 1, hasLlmsTxt: false };
    expect(siteFindings(check).filter((f) => f.level === "fix")).toEqual([]);
  });
});
