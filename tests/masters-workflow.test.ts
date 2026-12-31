import { planBuild, planSeo, runRecord, SEO_RUN } from "@prismiq/agent-core";
import type { BuiltSite, Opening, TicketSet } from "@prismiq/schemas";
import { describe, expect, it } from "vitest";
import { brief, buildRuns } from "./support/build-run";
import { designAnswer, OPENING, REVIEW, STRUCTURE } from "./support/design-fixtures";

describe("the early draft", () => {
  const at = buildRuns();
  const fault = (part: string, severity: string) => ({ page: "home", screenshots: [1], where: "home at 390 px", part, seen: `Wrong in ${part}`, fix: "Make it larger", severity });

  it("is judged before anything is built on it, and only its own tickets go back to its master", async () => {
    const { seed, ...from } = await at.begin();
    const seo = await at.go(seed, SEO_RUN, planSeo(brief, from));
    const plan = planBuild(brief, { ...from, seoRunId: seo.runId, medium: "tool" });
    const early = plan.slice(0, plan.findIndex((t) => t.key === "build") + 1);
    at.answer = (p) => p.startsWith("Review the opening") ? { ...REVIEW, marks: { ...REVIEW.marks, idea: 2 }, faults: [fault("opening", "high"), fault("home/places-left", "medium"), fault("nowhere", "low")] }
      : p.startsWith("Correct the opening") ? { edits: [{ part: "main:home", find: "<h1>", replace: '<h1 class="big">' }], rewrites: [], did: ["Larger"], solves: ["T1", "T2"] } : designAnswer(p);
    const { runId, log } = await at.go(seed, "build", early);
    expect(log).toEqual(["pictures", "structure", "opening", "review-opening", "fix-opening", "motion", "build"].map((k) => `${k}:succeeded`));

    const saved = await at.db.service<{ kind: string; content: unknown }[]>`select kind, content from artifacts where run_id = ${runId} order by created_at`;
    const last = (kind: string) => saved.findLast((a) => a.kind === kind)!.content;
    expect((last("opening") as Opening).html).toContain('class="big"');
    // The draft is a page a person can open, and it shows the section after the opening as well.
    const draft = last("draft") as BuiltSite, page = new TextDecoder().decode(await at.services.storage.get(draft.pages[0]!.key));
    expect([draft.pages.length, page.includes('class="big"'), page.includes('id="places-left"')]).toEqual([1, true, true]);

    // The master cannot close another agent's ticket, and the maker's word is not the end of any of them.
    const { tickets } = saved.filter((a) => a.kind === "tickets")[1]!.content as TicketSet;
    expect(tickets.map((t) => [t.id, t.part, t.owner, t.status])).toEqual([
      ["T1", "opening", "genre-tool", "repaired"], ["T2", "home/places-left", "frontend-builder", "open"], ["T3", "shared", "frontend-builder", "open"]]);
    expect(tickets[0]!.evidence.length).toBeGreaterThan(0);
    const stitching = at.model.prompts.find((p) => p.startsWith("Stitch the site"))!.split("<tickets>")[1]!;
    expect([/T1/, /T2/, /T3/].map((t) => t.test(stitching))).toEqual([false, true, true]);
    // An opening is only ever made inside the structure it belongs to.
    expect(at.model.prompts.find((p) => p.startsWith("Make the opening"))).toContain(STRUCTURE.opening);

    // Nobody but its master has touched the opening, and only the builder's own tickets count as its work.
    expect((last("tickets") as TicketSet).tickets.map((t) => t.history.at(-1)!.by.split("@")[0])).toEqual(["genre-tool", "frontend-builder", "frontend-builder"]);

    const record = await runRecord(at.db.service, [seo.runId, runId]);
    expect(record.minutesToFirstReview).toBeGreaterThanOrEqual(0);
    const passed = record.handoffs.find((h) => h.from.task === "fix-opening" && h.to.task === "build")!;
    expect(passed).toMatchObject({ status: "succeeded", projectId: seed.projectId, decisions: expect.arrayContaining(["Keep the pale ground"]), from: { agent: expect.stringMatching(/^genre-tool@/) } });
    expect(passed.artifacts.map((a) => a.kind).sort()).toEqual(["draft", "opening", "tickets"]);
    expect(passed.acceptance.length).toBeGreaterThan(0);
  }, 120_000);

  it("keeps the version before a correction that breaks a rule, and leaves a good draft alone", async () => {
    const { seed, ...from } = await at.begin();
    const seo = await at.go(seed, SEO_RUN, planSeo(brief, from));
    const early = planBuild(brief, { ...from, seoRunId: seo.runId, medium: "tool" }).slice(0, 5).filter((t) => t.key !== "motion");
    at.answer = (p) => p.startsWith("Review the opening") ? { ...REVIEW, faults: [fault("opening", "critical")] }
      : p.startsWith("Correct the opening") ? { edits: [], rewrites: [{ part: "main:home", content: "<section><p>No heading</p></section>" }], did: [], solves: ["T1"] } : designAnswer(p);
    const broken = await at.go(seed, "broken", early);
    const left = await at.db.service<{ kind: string; content: Opening & TicketSet }[]>`select kind, content from artifacts where run_id = ${broken.runId} order by created_at`;
    expect(left.filter((a) => a.kind === "opening").map((a) => a.content.html)).toEqual([OPENING.html]);
    expect(left.findLast((a) => a.kind === "tickets")!.content.tickets[0]!.status).toBe("open");

    at.answer = designAnswer;
    at.model.prompts.length = 0;
    await at.go(seed, "good", early);
    expect(at.model.prompts.some((p) => p.startsWith("Correct the opening"))).toBe(false);
  }, 120_000);
});
