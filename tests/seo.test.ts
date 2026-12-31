import {
  briefSchema, CRAWLERS, contentPlanSchema, contentProblems, inventedFacts, languageClash, languageName, pageHead, placeOf, robotsTxt, seoFileProblems, seoFiles, seoGaps, seoPlanSchema, seoProblems, siteFindings,
  sitemapXml, structuredData, type SiteCheck,
} from "@prismiq/schemas";
import { ResearchBrowser, robotsAllows } from "@prismiq/research-engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONTENT, SEO, SITE_PLAN, UX } from "./support/design-fixtures";
import { html, serve } from "./support/site";

const GIVEN = "A studio with 6 wheels", PLACE = SITE_PLAN.place;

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
    const refuse = robotsTxt(false, PLACE.domain), welcome = robotsTxt(true, PLACE.domain);
    for (const c of CRAWLERS) {
      expect(robotsAllows(refuse, c.agent, "/classes"), c.agent).toBe(c.purpose === "search");
      expect(robotsAllows(welcome, c.agent, "/classes")).toBe(true);
    }
  });
  it("writes page heads that cannot be broken out of and never fills gaps itself", () => {
    const plan = structuredClone(SEO);
    plan.pages[0]!.title = `Pots </title><script>alert("x")</script>`;
    const head = pageHead(plan, "home", "Harbour </script>", PLACE);
    expect(head.match(/<script/g)).toHaveLength(1);
    const data = JSON.parse(/ld\+json">([^]*?)<\/script>/.exec(head)![1]!);
    expect(data["@graph"][1]).toEqual({ "@type": "LocalBusiness", address: PLACE.location, name: "Harbour </script>", url: "https://harbour-pottery.co.uk/" });
    const crumbs = JSON.parse(/ld\+json">([^]*?)<\/script>/.exec(pageHead(SEO, "class", "H", PLACE))![1]!)["@graph"][0].itemListElement;
    expect(crumbs.map((c: { item: string }) => c.item)).toEqual(["/", "/classes/", "/classes/tuesday-throwing/"].map((x) => PLACE.domain + x));
    expect(sitemapXml(SEO, PLACE.domain).match(/<loc>/g)).toHaveLength(4);
  });
});

describe("facts only the client can give", () => {
  const NOWHERE = { domain: "", language: "en", location: "" };
  it("takes a domain in any usual spelling and refuses what cannot be a public site", () => {
    for (const typed of ["harbour-pottery.co.uk", "https://harbour-pottery.co.uk/", "HTTP://Harbour-Pottery.co.uk"]) expect(briefSchema.parse({ domain: typed }).domain).toBe("https://harbour-pottery.co.uk");
    expect(briefSchema.parse({ domain: "https://münchen-keramik.de" }).domain).toMatch(/^https:\/\/xn--/);
    for (const typed of ["your-domain.example", "example.com", "localhost", "192.168.1.1", "harbour", "a.co.uk/shop", "a.co.uk:8080", "user:pw@a.co.uk", "javascript:alert(1)", "ftp://a.co.uk"]) expect(briefSchema.safeParse({ domain: typed }).success, typed).toBe(false);
    // Saved again, it stays the same, and a brief from before these fields still opens.
    const saved = briefSchema.parse({ domain: "a.co.uk", language: "EN-gb" });
    expect(briefSchema.parse(saved)).toEqual(saved);
    expect(placeOf(briefSchema.parse({ industry: "Ceramics" }))).toEqual(NOWHERE);
  });
  it("knows real languages", () => {
    expect(briefSchema.parse({ language: "EN-gb" }).language).toBe("en-GB");
    expect([languageName("de"), languageName("english"), languageName("xx-nonsense!")]).toEqual(["German", undefined, undefined]);
    expect(briefSchema.safeParse({ language: "english" }).success).toBe(false);
    // Words from before languages were noted are taken as they are.
    expect([languageClash(undefined, "de"), languageClash("de", "de")]).toEqual([null, null]);
    expect(languageClash("en", "de")).toMatch(/words are in English, but the brief now asks for German/);
  });
  it("leaves out structured data whose facts nobody gave, and says which", () => {
    const plan = structuredClone(SEO);
    plan.pages[0]!.structuredData = ["WebSite", "Organization", "LocalBusiness", "Service", "Product", "Article", "Event", "Person"];
    const bare = structuredData(plan, "home", "Harbour", NOWHERE);
    expect(bare.graph.map((g) => g["@type"])).toEqual(["Organization", "Service"]);
    expect(JSON.stringify(bare.graph)).not.toMatch(/http|"\[/);
    expect(bare.missing.map((m) => m.type)).toEqual(["WebSite", "LocalBusiness", "Product", "Article", "Event", "Person"]);
    expect(pageHead(plan, "home", "Harbour", NOWHERE)).not.toMatch(/canonical|example/);
    expect(seoFiles(plan, NOWHERE).map((f) => f.path)).toEqual(["robots.txt"]);
    expect(seoFiles(plan, NOWHERE)[0]!.text).not.toMatch(/Sitemap/);
    expect(seoGaps(plan, "Harbour", NOWHERE, (id) => id).join()).toMatch(/no domain[^]*LocalBusiness on "home" \(needs location\)/);
  });
  it("spots prices and email addresses nobody supplied", () => {
    expect(inventedFacts("Only £6 a class, or 45 euros. Write to hello@harbour.co.uk", "A studio with 6 wheels")).toEqual(["the price 6", "the price 45", "the email address hello@harbour.co.uk"]);
    expect(inventedFacts("£6, hello@harbour.co.uk", "A class costs 6 pounds. Hello@Harbour.co.uk")).toEqual([]);
    const bad = structuredClone(CONTENT);
    bad.pages[0]!.sections[0]!.copy = "A class is £6.";
    expect(contentProblems(bad, UX, GIVEN).join()).toMatch(/states the price 6/);
    const plan = structuredClone(SEO);
    plan.pages[1]!.title = "Classes from [price of a class]";
    expect(seoProblems(plan, UX, GIVEN).join()).toMatch(/placeholder\] in its title/);
  });
});

describe("the files a finished site is delivered with", () => {
  const site = (change: (html: string, id: string) => string = (h) => h) => SEO.pages.map((p) => ({ pageId: p.pageId, name: p.pageId, html: change(`<!doctype html><html lang="en-GB"><head>${pageHead(SEO, p.pageId, "Harbour", PLACE)}</head><body></body></html>`, p.pageId) }));
  const files = seoFiles(SEO, PLACE);
  const check = (o: Partial<Parameters<typeof seoFileProblems>[0]> = {}) => seoFileProblems({ plan: SEO, place: PLACE, pages: site(), files, ...o }).join("\n");
  const swap = (path: string, from: string | RegExp, to: string) => files.map((f) => (f.path === path ? { ...f, text: f.text.replace(from, to) } : f));
  it("pass when they agree with the brief and with each other", () => {
    expect(check()).toBe("");
    const bare = { ...PLACE, domain: "", location: "" };
    const pages = SEO.pages.map((p) => ({ pageId: p.pageId, name: p.pageId, html: `<html lang="en-GB"><head>${pageHead(SEO, p.pageId, "Harbour", bare)}</head>` }));
    expect(seoFileProblems({ plan: SEO, place: bare, pages, files: seoFiles(SEO, bare) })).toEqual([]);
  });
  it("are refused when an address, a language or a fact is wrong", () => {
    expect(check({ pages: site((h, id) => (id === "kiln" ? h.replace("kiln-openings/", "") : h)) })).toMatch(/"kiln" names https:\/\/harbour-pottery.co.uk\/ as its address[^]*does not list exactly/);
    expect(check({ pages: site((h) => h.replace(/<link[^>]*>/, "")) })).toMatch(/names no address/);
    expect(check({ pages: site((h) => h.replaceAll("harbour-pottery.co.uk", "your-domain.example")) })).toMatch(/not on the site's domain/);
    expect(check({ pages: site((h) => h.replace("en-GB", "en")) })).toMatch(/does not say it is in en-GB/);
    expect(check({ pages: site((h) => h.replace("The Quay, Whitby", "1 Made-up Street")) })).toMatch(/address that is not the one in the brief/);
    expect(check({ pages: site((h) => h.replace('"address"', '"priceRange": "££", "telephone": "[telephone]", "address"')) })).toMatch(/states "priceRange"[^]*states "telephone"[^]*still has a gap/);
    expect(check({ pages: site((h) => h.replace("<head>", '<head><meta name="robots" content="noindex">')) })).toMatch(/leave it out/);
    expect(check({ pages: site((h) => h.replace('"@context"', "@context")) })).toMatch(/cannot be read/);
  });
  it("are refused when robots.txt or the sitemap is missing or wrong", () => {
    expect(check({ files: [] })).toMatch(/no robots.txt[^]*no sitemap.xml/);
    expect(check({ files: swap("robots.txt", "Allow: /", "Disallow: /") })).toMatch(/keeps out OAI-SearchBot|keeps out/);
    expect(check({ files: swap("robots.txt", "User-agent: GPTBot\n", "") })).toMatch(/choice about training for GPTBot/);
    expect(check({ files: swap("robots.txt", "harbour-pottery.co.uk/sitemap", "other.co.uk/sitemap") })).toMatch(/right sitemap/);
    expect(check({ files: swap("sitemap.xml", "</urlset>", "") })).toMatch(/not well formed/);
    expect(check({ files: swap("sitemap.xml", "/kiln-openings/", "/kiln/") })).toMatch(/does not list exactly/);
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
