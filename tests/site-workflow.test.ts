import { BUILD_RUN, planBuild, planSeo, planSiteCheck, SEO_RUN, SITE_CHECK_RUN } from "@prismiq/agent-core";
import type { ResearchBrowser } from "@prismiq/research-engine";
import type { BuiltSite, TicketSet } from "@prismiq/schemas";
import { describe, expect, it } from "vitest";
import { brief, buildRuns } from "./support/build-run";
import { designAnswer, REVIEW, STITCH } from "./support/design-fixtures";

describe("content, search and build runs", () => {
  const at = buildRuns();

  it("goes from page plan to a stored, tested site, repairing what the browser finds", async () => {
    const { seed, ...from } = await at.begin();
    const seo = await at.go(seed, SEO_RUN, planSeo(brief, from));
    expect(seo.log).toEqual(["content:succeeded", "seo:succeeded"]);
    let builds = 0;
    const faulty = structuredClone(STITCH);
    faulty.js = "missing();";
    let looks = 0;
    at.answer = (p) => {
      if (p.startsWith("Stitch the site")) { builds++; return faulty; }
      // First what the browser found, then what the reviewing agent saw.
      if (p.startsWith("Correct the site") && p.includes("missing is not defined")) return { edits: [{ part: "js", find: "missing();", replace: "void 0;" }], rewrites: [], did: ["Removed the call"], solves: [] };
      if (p.startsWith("Correct the site")) return { edits: [{ part: "css", find: "#dce9e4", replace: "#ffd84a" }], rewrites: [], did: ["A real colour"], solves: ["T1"] };
      if (p.startsWith("Review the site") && ++looks === 1) return { ...REVIEW, looks_generated: { yes: true, because: "Pale and flat" }, faults: [{ page: "home", where: "home at 1440 px", seen: "Pale ground", part: "shared", fix: "Use #ffd84a", severity: "high", screenshots: [1] }] };
      if (p.startsWith("Review the site")) return { ...REVIEW, earlier: [{ id: "T1", verdict: "solved", seen: "A strong yellow ground", screenshots: [1] }] };
      return designAnswer(p);
    };
    const built = await at.go(seed, BUILD_RUN, planBuild(brief, { ...from, seoRunId: seo.runId, medium: "tool" }));
    expect(built.log).toEqual(["pictures:succeeded", "structure:succeeded", "opening:succeeded", "review-opening:succeeded", "fix-opening:succeeded", "motion:succeeded", "build:succeeded", "review:succeeded", "improve:succeeded", "review-r2:succeeded", "improve-r2:succeeded", "review-r3:succeeded", "finish:succeeded", "gate:succeeded"]);
    // The second look passed and nothing changed after it, so the third review had nothing to do.
    expect([builds, looks]).toEqual([1, 2]);
    // The opening went to the master of the chosen kind of design, and no other genre was called in.
    const makers = await at.db.service`select key, agent_id from agent_tasks where run_id = ${built.runId} and key in ('opening', 'motion', 'structure') order by key`;
    expect(makers.map((m) => m.agent_id)).toEqual(["motion-master", "genre-tool", "ui-designer"]);
    expect(at.model.prompts.filter((p) => p.startsWith("Correct the site"))).toHaveLength(2); // The second review passed, so nothing more was asked.
    // The second look, not the repair, is what closed the ticket.
    const [t] = await at.db.service<{ content: TicketSet }[]>`select content from artifacts where kind = 'tickets' order by created_at desc limit 1`;
    expect(t!.content.tickets.map((x) => x.history.map((h) => h.status))).toEqual([["open", "repaired", "closed"]]);
    // A repair is sent what it needs, not the whole studio again.
    expect(at.model.prompts.findLast((p) => p.startsWith("Correct the site"))).not.toMatch(/<craft_example|<page_plan/);
    const [a] = await at.db.service<{ content: BuiltSite }[]>`select content from artifacts where kind = 'site' order by created_at desc`;
    expect(a!.content.defects).toEqual([]);
    // The site carries its own search files, made from the brief, and the gate has read them back.
    const text = async (key: string) => new TextDecoder().decode(await at.services.storage.get(key)), file = (path: string) => text(a!.content.files!.find((f) => f.path === path)!.key);
    expect(await file("robots.txt")).toContain("Sitemap: https://harbour-pottery.co.uk/sitemap.xml");
    expect(await file("sitemap.xml")).toContain("<loc>https://harbour-pottery.co.uk/classes/tuesday-throwing/</loc>");
    const first = await text(a!.content.pages[0]!.key);
    expect([/<html lang="en-GB">/, /<link rel="canonical" href="https:\/\/harbour-pottery\.co\.uk\/">/, /"address": "The Quay, Whitby"/].map((p) => p.test(first))).toEqual([true, true, true]);
    expect(first).not.toMatch(/your-domain|\[address\]/);
    expect(new TextDecoder().decode(await at.services.storage.get(a!.content.pages[1]!.key))).toContain("<h1>Find a class</h1>");
    expect(new TextDecoder().decode(await at.services.storage.get(a!.content.pages[0]!.key))).toContain("#ffd84a");
  }, 120_000);

  it("refuses work from another project, and reports a site it cannot read", async () => {
    const mine = await at.begin(), theirs = await at.begin();
    const stolen = await at.go(mine.seed, SEO_RUN, planSeo(brief, { researchRunId: mine.researchRunId, designRunId: theirs.designRunId }));
    expect(stolen.log).toEqual(["content:failed"]);
    at.services = { ...at.services, browser: async () => ({ checkSite: async (url: string) => ({ url, problem: "The site answered with HTTP 500", pages: [] }) }) as unknown as ResearchBrowser };
    const check = await at.go(theirs.seed, SITE_CHECK_RUN, planSiteCheck("https://a.example/"));
    expect(check.log).toEqual(["site-check:failed"]);
    expect(at.model.prompts).toHaveLength(0);
  });
});
