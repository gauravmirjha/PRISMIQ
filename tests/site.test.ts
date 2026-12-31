import { assembleSite } from "@prismiq/agent-core/worker";
import { ConfigurationError, readReply, routeModel } from "@prismiq/model-providers";
import { renderSite } from "@prismiq/research-engine";
import { applyChanges, siteBundleSchema, siteProblems, type SiteBundle } from "@prismiq/schemas";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { BUNDLE, SITE_PLAN as plan, UX } from "./support/design-fixtures";

const problems = (fn: (b: SiteBundle) => void) => {
  const b = structuredClone(BUNDLE);
  fn(b);
  return siteProblems(b, plan).join("\n");
};

describe("rules for a generated site", () => {
  it("accepts a sound site and refuses anything that reaches out or invents", () => {
    expect(siteBundleSchema.parse(BUNDLE)).toEqual(BUNDLE);
    expect(siteProblems(BUNDLE, plan)).toEqual([]);
    expect(problems((b) => void (b.header += `<script src="https://x.example"></script>`))).toMatch(/"header" contains a tag/);
    expect(problems((b) => void (b.pages[0]!.main += `<p onclick="x()">Hi</p>`))).toMatch(/inline event handler/);
    expect(problems((b) => void (b.pages[0]!.main += `<img src="/a.png">`))).toMatch(/shows the picture "\/a.png", which does not exist[^]*without an alt text/);
    expect(problems((b) => void (b.scenes = [{ pageId: "home", js: `localStorage.x = 1` }]))).toMatch(/scene for home uses localStorage/);
    expect(problems((b) => void (b.scenes = [{ pageId: "attic", js: "" }]))).toMatch(/not a page/);
    expect(problems((b) => void (b.pages[0]!.main += `<a href="https://x.example">x</a> 4,500 customers`))).toMatch(/links to https:[^]*number 4,500/);
    expect(problems((b) => void (b.js = `fetch("/x")`))).toMatch(/js uses fetch/);
    expect(problems((b) => void (b.css += `.a{background:url(https://x.example/a.png)}`))).toMatch(/css loads a file/);
    expect(problems((b) => void (b.css += `.a{transition:all 1s}`))).toMatch(/no reduced-motion/);
    expect(problems((b) => void (b.pages[1]!.main = "<h2>None</h2>"))).toMatch(/"classes" has 0 h1/);
    expect(problems((b) => void b.pages.pop())).toMatch(/"kiln" must appear exactly once/);
  });
  it("builds complete pages that pass in a real browser with no network", async () => {
    const pages = await assembleSite(BUNDLE, plan);
    expect(pages.map((p) => p.path)).toEqual(["index.html", "classes/index.html", "classes/tuesday-throwing/index.html", "kiln-openings/index.html"]);
    expect(pages[2]!.html).toContain(`href="../../classes/index.html"`);
    expect(pages[1]!.html).toMatch(/href="\.\.\/classes\/index\.html" aria-current="page"/);
    const report = await renderSite(pages, { action: UX.navigation.action, signal: AbortSignal.timeout(60_000) });
    expect(report.defects).toEqual([]);
    expect(new Set(report.shots.map((s) => `${s.path} ${s.width}`)).size).toBe(8);
    expect(report.shots[0]!.label).toBe("index.html at 1440 px, 0% down");
  }, 70_000);
  it("applies exact corrections and never guesses where one belongs", () => {
    const good = applyChanges(BUNDLE, { edits: [{ part: "css", find: "#dce9e4", replace: "#ffcf3a" }], rewrites: [{ part: "scene:home", content: "export {}" }], did: [], solves: [] });
    expect(good.problems).toEqual([]);
    expect(good.bundle.css).toContain("#ffcf3a");
    expect(good.bundle.scenes).toHaveLength(1);
    expect(BUNDLE.css).toContain("#dce9e4");
    const bad = applyChanges(BUNDLE, { edits: [{ part: "css", find: "color", replace: "" }, { part: "main:attic", find: "x", replace: "" }], rewrites: [], did: [], solves: [] });
    expect(bad.problems.join()).toMatch(/occurs \d+ times[^]*no part called "main:attic"/);
  });
  it("puts a 3D scene with physics and a picture into a page that still passes", async () => {
    const b = structuredClone(BUNDLE), pixel = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#884422" } }).webp().toBuffer();
    b.css += `.view{display:block;width:100%;height:320px}img{max-width:100%}`;
    b.pages[0]!.main += `<canvas class="view" id="view" aria-hidden="true"></canvas><img src="picture:clay" alt="Wet clay" width="40" height="20">`;
    b.scenes = [{ pageId: "home", js: `import { ball, finish, solids, stage } from "kit";
      const w = solids(), s = stage(document.getElementById("view"), { view: { at: [0, 1, 0], width: 4, height: 3 }, frame: (_, dt) => w.step(dt) });
      if (s) { w.fixed({ shape: "box", size: [9, 1, 9] }, 0, -0.5, 0); const m = s.add(ball(0.4, finish("clay", "#cc5533")), 0, 2, 0); w.add(m, { shape: "ball", r: 0.4 }); w.grab(s); setTimeout(() => { document.body.dataset.y = m.position.y.toFixed(2); }, 1500); }` }];
    expect(siteProblems(b, plan, ["clay"])).toEqual([]);
    const pages = await assembleSite(b, plan, new Map([["clay", pixel]]));
    expect(pages[0]!.html).toContain("data:image/webp;base64,");
    expect(pages[1]!.html.length).toBeLessThan(pages[0]!.html.length / 2); // Only the page that uses 3D carries it.
    expect((await renderSite([pages[0]!], { action: UX.navigation.action, signal: AbortSignal.timeout(60_000) })).defects).toEqual([]);
  }, 70_000);
  it("sees what a visitor would hit, and blocks a script that was not built here", async () => {
    const b = structuredClone(BUNDLE);
    b.css += `h1{white-space:nowrap;font-size:90px}.go{min-height:20px;color:#5570cc}h2,section p{opacity:0}.on h2,.on section p{opacity:1}`;
    b.js = `document.body.classList.add("on"); new Image().src = "https://x.example/p.gif"; missing();`;
    const [home] = await assembleSite(b, plan);
    const report = await renderSite([{ path: home!.path, html: home!.html.replace("</body>", "<script>document.title='taken'</script></body>") }], { action: "Book a class", signal: AbortSignal.timeout(60_000) });
    const text = report.defects.join("\n");
    expect(text).toMatch(/scrolls sideways/);
    expect(text).toMatch(/too small to press: Book a class/);
    expect(text).toMatch(/color-contrast/);
    expect(text).toMatch(/missing is not defined/);
    expect(text).toMatch(/words can be read when scripts do not run/);
    expect(text).toMatch(/Content Security Policy/i);
  }, 70_000);
});

describe("using the Claude Code program", () => {
  const usage = { input_tokens: 2, output_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 10 };
  it("reads answers and explains problems", () => {
    expect(readReply(`note\n${JSON.stringify({ structured_output: { a: 1 }, usage })}`, "")).toEqual({ value: { a: 1 }, usage: { inputTokens: 112, outputTokens: 5, thinkingTokens: 0, restarts: 0 } });
    expect(readReply(JSON.stringify({ structured_output: 1, num_turns: 3, usage: { ...usage, output_tokens_details: { thinking_tokens: 4 } } }), "").usage).toMatchObject({ thinkingTokens: 4, restarts: 1 });
    expect(() => readReply("", "boom")).toThrow(/no usable answer. boom/);
    expect(() => readReply(JSON.stringify({ is_error: true, result: "Not logged in. Please run /login" }), "")).toThrow(ConfigurationError);
    expect(() => readReply(JSON.stringify({ is_error: true, result: "You've hit your session limit" }), "")).toThrow(/usage limit/);
  });
  it("is used only when asked for, and never before a key", () => {
    expect(() => routeModel("reasoning", {})).toThrow(ConfigurationError);
    expect(routeModel("reasoning", { CLAUDE_CODE: "1" }).provider).toBe("claude-code");
    expect(routeModel("reasoning", { CLAUDE_CODE: "1", ANTHROPIC_API_KEY: "k" }).provider).toBe("anthropic");
  });
});
