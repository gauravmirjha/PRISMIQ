import {
  BraveSearch, checkUrl, guardedGet, isPublicAddress, ResearchBrowser, resolvePublic, robotsAllows, UnsafeAddressError,
} from "@prismiq/research-engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { html, PAGE, serve } from "./support/site";

const never = new AbortController().signal;

describe("network rules", () => {
  it("tells public addresses from private ones", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
      "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "2002:7f00:1::", "64:ff9b::7f00:1", "2001:db8::1", "nonsense"]) {
      expect([ip, isPublicAddress(ip)]).toEqual([ip, false]);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "2001:4860:4860::8888"]) {
      expect([ip, isPublicAddress(ip)]).toEqual([ip, true]);
    }
  });
  it("refuses other schemes, sign-ins, ports and disguised local addresses", async () => {
    expect(() => checkUrl("file:///c:/x")).toThrow(UnsafeAddressError);
    expect(() => checkUrl("https://user:pw@example.com")).toThrow(UnsafeAddressError);
    await expect(resolvePublic("8.8.8.8", 22)).rejects.toThrow(/Port 22/);
    await expect(resolvePublic("localhost", 80)).rejects.toThrow(UnsafeAddressError);
    // URL parsing normalises these to 127.0.0.1.
    for (const raw of ["http://2130706433/", "http://0x7f.1/", "http://[::1]/"]) {
      await expect(resolvePublic(new URL(raw).hostname, 80)).rejects.toThrow(UnsafeAddressError);
    }
  });
});

describe("robots.txt", () => {
  it("follows the most specific group and the longest rule", () => {
    const txt = "User-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.pdf$\n\nUser-agent: Other\nUser-agent: PrismiqResearch\nDisallow: /art # note";
    expect(robotsAllows(txt, "PrismiqResearch", "/private")).toBe(true);
    expect(robotsAllows(txt, "PrismiqResearch", "/art/1")).toBe(false);
    expect(robotsAllows(txt, "Someone", "/private/x")).toBe(false);
    expect(robotsAllows(txt, "Someone", "/private/open/x")).toBe(true);
    expect(robotsAllows(txt, "Someone", "/a/b.pdf")).toBe(false);
    expect(robotsAllows(txt, "Someone", "/a/b.pdf?x")).toBe(true);
    expect(robotsAllows("User-agent: *\nDisallow: /", "Someone", "/")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow:", "Someone", "/")).toBe(true);
    expect(robotsAllows("", "Someone", "/")).toBe(true);
  });
});

describe("browser inspection", () => {
  let site: Awaited<ReturnType<typeof serve>>;
  let secret: Awaited<ReturnType<typeof serve>>;
  let browser: ResearchBrowser;
  beforeAll(async () => {
    secret = await serve({ "/": html("internal") });
    site = await serve({
      "/robots.txt": (_, res) => void res.end("User-agent: *\nDisallow: /hidden"),
      "/": html(PAGE),
      "/hidden": html(PAGE),
      "/login": html("Sign in", 401),
      "/to-private": (_, res) => void res.writeHead(302, { location: `${secret.url}/` }).end(),
      "/embeds-private": html(`<title>x</title><main><h1>Hi</h1></main><img src="${secret.url}/"><script>fetch("${secret.url}/",{mode:"no-cors"}).catch(()=>{});new WebSocket("ws://127.0.0.1:${secret.port}/")</script>`),
    });
    browser = await ResearchBrowser.launch({ allow: new Set([`127.0.0.1:${site.port}`]) });
  });
  afterAll(async () => {
    await browser?.close();
    await Promise.all([site?.close(), secret?.close()]);
  });

  it("measures the page and captures three real images", async () => {
    const r = await browser.inspect(`${site.url}/`, never);
    expect(r.status).toBe("inspected");
    expect(r.facts).toMatchObject({
      title: "Kiln & Co", description: "Stoneware", language: "en", navigation: ["Shop", "About"],
      actions: ["Book a visit"], horizontalOverflowOnMobile: true, media: { images: 1, imagesMissingAlt: 1 },
    });
    expect(r.facts!.fonts[0]!.family).toBe("Inter Tight");
    expect(r.facts!.typeScale[0]).toBe(64);
    expect(r.facts!.sections.map((s) => s.heading)).toEqual(["Made by hand", "The studio"]);
    expect(r.screenshots.map((s) => s.label)).toEqual(["desktop", "full-page", "mobile"]);
    for (const s of r.screenshots) {
      expect([...s.bytes.slice(0, 2)]).toEqual([0xff, 0xd8]);
      expect(s.bytes.length).toBeGreaterThan(2000);
    }
  });
  it("respects robots.txt without opening the page", async () => {
    expect((await browser.inspect(`${site.url}/hidden`, never)).status).toBe("robots_disallowed");
    expect(site.hits).not.toContain("/hidden");
  });
  it("reports sign-in walls and missing pages, with no facts", async () => {
    expect(await browser.inspect(`${site.url}/login`, never)).toMatchObject({ status: "access_restricted", facts: null });
    expect(await browser.inspect(`${site.url}/nope`, never)).toMatchObject({ status: "unreachable", facts: null });
  });
  it("cannot be led to a private address by a redirect or anything on the page", async () => {
    expect(await browser.inspect(`${site.url}/to-private`, never)).toMatchObject({ status: "refused_unsafe", facts: null });
    expect((await browser.inspect(`${site.url}/embeds-private`, never)).status).toBe("inspected");
    expect((await browser.inspect(`${secret.url}/`, never)).status).toBe("refused_unsafe");
    await expect(guardedGet(`${site.url}/to-private`, { userAgent: "t", policy: { allow: new Set([`127.0.0.1:${site.port}`]) } }))
      .rejects.toThrow(UnsafeAddressError);
    expect(secret.hits).toEqual([]);
  });
  it("stops when cancelled", async () => {
    const c = new AbortController();
    setTimeout(() => c.abort(new Error("stop")), 300);
    await expect(browser.inspect(`${site.url}/`, c.signal)).rejects.toThrow("stop");
  });
});

it("reads Brave Search results and marks rate limits as worth retrying", async () => {
  let limited = false;
  const api = await serve({
    "/s": (req, res) => {
      if (limited) return void res.writeHead(429).end();
      expect(req.headers["x-subscription-token"]).toBe("key");
      expect(new URL(req.url!, "http://x").searchParams.get("q")).toBe("ceramics & clay");
      res.end(JSON.stringify({ web: { results: [{ url: "https://a.test/", title: "A", extra: 1 }] } }));
    },
  });
  const brave = new BraveSearch("key", `${api.url}/s`);
  expect(await brave.search("ceramics & clay", 5, never)).toEqual([{ url: "https://a.test/", title: "A" }]);
  limited = true;
  await expect(brave.search("x", 5, never)).rejects.toMatchObject({ retryable: true });
  await api.close();
});
