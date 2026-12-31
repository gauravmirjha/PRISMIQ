import { faultShots, pageShots, ticketShots } from "@prismiq/agent-core";
import { deliveryProblems, joinReviews, openTickets, reviewGaps, reviewGroups, siteVersion, type BuiltSite, type SavedReview, type Severity } from "@prismiq/schemas";
import { describe, expect, it } from "vitest";
import { REVIEW } from "./support/design-fixtures";

/** The site of build 99b9b358, where 57 screenshots were taken and only the first 22 were shown. */
const shotsFor = (path: string, count: number) => Array.from({ length: count }, (_, i) => {
  const width = i < count / 2 ? 1440 : 390;
  return { label: `${path} at ${width} px, ${i}% down`, width, key: `${path}-${i}` };
});
const site: BuiltSite = {
  idea: "", notes: [], checks: [], defects: [],
  pages: [["home", "index.html"], ["contact", "contact/index.html"], ["how", "how-we-work/index.html"], ["services", "services/index.html"]].map(([pageId, path]) => ({ pageId: pageId!, name: pageId!, path: path!, key: `v1/${path}` })),
  shots: [...shotsFor("index.html", 16), ...shotsFor("contact/index.html", 9), ...shotsFor("how-we-work/index.html", 16), ...shotsFor("services/index.html", 16)],
};
const fault = (page: string, severity: Severity) => ({ page, part: "shared", where: page, seen: `Wrong on ${page}`, fix: "Fix", severity, evidence: [] as string[] });
const o = { parts: ["shared"], owner: () => "frontend-builder", foundBy: { task: "review", agent: "director" }, evidence: [], at: "1" };

describe("a review of a whole site", () => {
  it("shows every screenshot of every page, and never splits a page", () => {
    const { groups, unseen } = reviewGroups(site, 22);
    expect(groups.map((g) => [g.pages, g.shots.length])).toEqual([[["home"], 16], [["contact"], 9], [["how"], 16], [["services"], 16]]);
    expect(groups.flatMap((g) => g.shots)).toHaveLength(57);
    expect(unseen).toEqual([]);
    expect(reviewGroups(site, 60).groups).toHaveLength(1);
    expect(reviewGroups({ ...site, shots: site.shots!.filter((s) => !s.label.startsWith("services")) }, 22).unseen).toEqual(["services"]);
  });
  it("notices a page or a ticket the reviewer passed over", () => {
    const r = { ...REVIEW, pages: [{ pageId: "home", seen: "x" }], earlier: [{ id: "T1", verdict: "solved" as const, seen: "", screenshots: [] }] };
    expect(reviewGaps(r, { pages: ["home"], tickets: ["T1"] })).toEqual([]);
    expect(reviewGaps(r, { pages: ["home", "how"], tickets: ["T1", "T2"] }).join()).toMatch(/"how" is missing[^]*T2 is missing/);
  });
  it("lets the weakest page decide, and puts the worst faults first", () => {
    const poor = { ...REVIEW, marks: { ...REVIEW.marks, phone: 2 }, faults: [{ ...fault("how", "low"), screenshots: [] }, { ...fault("how", "critical"), screenshots: [] }], looks_generated: { yes: true, because: "Flat" } };
    const all = joinReviews([REVIEW, poor]);
    expect([all.marks.phone, all.marks.craft, all.looks_generated.because, all.faults.map((f) => f.severity)]).toEqual([2, 4, "Flat", ["critical", "low"]]);
  });
});

describe("the gate before delivery", () => {
  const review: SavedReview = { ...REVIEW, pages: site.pages.map((p) => ({ pageId: p.pageId, seen: "" })), site: siteVersion(site) };
  it("opens only for a site that was reviewed as it is now, page by page", () => {
    expect(deliveryProblems({ site, review, tickets: [] })).toEqual({ ready: true, blocks: [], warnings: [] });
    expect(deliveryProblems({ tickets: [] }).ready).toBe(false);
    expect(deliveryProblems({ site, tickets: [] }).blocks).toEqual(["Nobody has reviewed the site"]);
    expect(deliveryProblems({ site, review: { ...review, site: "v0/index.html" }, tickets: [] }).blocks.join()).toMatch(/changed after its last review/);
    expect(deliveryProblems({ site, review: { ...review, pages: review.pages.slice(0, 3) }, tickets: [] }).blocks).toEqual(['The page "services" was not reviewed']);
  });
  it("is held shut by a critical fault until it is closed, whatever its maker says", () => {
    const [critical, high] = openTickets([], [fault("how", "critical"), fault("home", "high")], o);
    for (const status of ["open", "repaired"] as const) expect(deliveryProblems({ site, review, tickets: [{ ...critical!, status }] }).blocks.join()).toMatch(/Critical fault T1/);
    expect(deliveryProblems({ site, review, tickets: [{ ...critical!, status: "closed" }, high!] })).toMatchObject({ ready: true, warnings: [expect.stringMatching(/Serious fault T2/)] });
  });
});

describe("pictures for whoever repairs", () => {
  it("are of the tickets, worst first, each saying which ticket it shows", () => {
    const [low, critical] = openTickets([], [{ ...fault("home", "low"), evidence: ["index.html-0"] }, { ...fault("services", "critical"), evidence: ["services/index.html-9"] }], o);
    expect(ticketShots([low!, critical!], site, "home", 16)).toEqual([
      { key: "services/index.html-9", label: "services/index.html at 390 px, 9% down. Tickets: T2" }, { key: "index.html-0", label: "index.html at 1440 px, 0% down. Tickets: T1" }]);
    // After a repair the old pictures are out of date, so the same page is shown as it is now.
    expect(ticketShots([{ ...critical!, evidence: ["old"] }], site, "home", 2).map((s) => s.key)).toEqual(["services/index.html-0", "services/index.html-1"]);
  });
  it("cover the page and the size where the browser found a fault, and every page for a person's note", () => {
    const shots = site.shots!.map((s) => ({ ...s, path: s.label.split(" at ")[0]! }));
    const found = faultShots(["services/index.html at 360 px: too small to press: Go", "index.html has a script error: x"], shots, 6);
    expect(new Set(found.map((s) => `${s.path} ${s.width}`))).toEqual(new Set(["services/index.html 390", "index.html 1440", "index.html 390"]));
    expect(new Set(pageShots(site, 8).map((s) => s.label.replace(/,.*/, ""))).size).toBe(8);
  });
});
