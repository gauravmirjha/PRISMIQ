import { motionProblems, NO_MOTION, openingProblems, OPENING_MARK, siteProblems, stitch, stitchProblems, structureProblems, type Team } from "@prismiq/schemas";
import { describe, expect, it } from "vitest";
import { MOTION, OPENING, SITE_PLAN as PLAN, STITCH, STRUCTURE } from "./support/design-fixtures";

const team: Team = { structure: STRUCTURE, opening: OPENING, motion: MOTION };

describe("the masters' parts", () => {
  it("are accepted when they fit, and join into a site that passes its own rules", () => {
    expect(structureProblems(STRUCTURE, PLAN, [])).toEqual([]);
    expect(openingProblems(OPENING, PLAN, STRUCTURE, "tool", [])).toEqual([]);
    expect(motionProblems(MOTION, PLAN, STRUCTURE, [])).toEqual([]);
    expect(stitchProblems(STITCH, PLAN, team)).toEqual([]);
    expect(siteProblems(stitch(PLAN, team, STITCH), PLAN)).toEqual([]);
  });
  it("are joined exactly as they were made", () => {
    const odd = { ...OPENING, html: OPENING.html.replace("<p>", "<p>$& $1 "), scene: "const a = 1;" };
    const site = stitch(PLAN, { ...team, opening: odd }, STITCH);
    const home = site.pages.find((p) => p.pageId === "home")!.main;
    expect(home).toContain(odd.html);
    expect(home).not.toContain(OPENING_MARK);
    expect(site.header).toBe(STRUCTURE.header);
    expect(site.scenes).toEqual([{ pageId: "home", js: "const a = 1;" }]);
    // Two scripts may use the same names.
    const twice = stitch(PLAN, { ...team, motion: { ...MOTION, js: "const box = 1;" } }, { ...STITCH, js: "const box = 2;" });
    expect(() => new Function(twice.js)).not.toThrow();
  });
  it("are sent back when they leave their place", () => {
    const wrong = openingProblems({ ...OPENING, html: "<div><h1>Hello</h1></div>" }, PLAN, STRUCTURE, "scene", []).join("\n");
    expect(wrong).toMatch(/id="this-week"/);
    expect(wrong).toMatch(/needs a scene/);
    expect(wrong).toMatch(/never offers the main action/);
    const hook = { ...MOTION.hooks[0]!, sectionId: "this-week" };
    expect(motionProblems({ ...MOTION, hooks: [hook] }, PLAN, STRUCTURE, []).join()).toMatch(/belongs to the Genre Master/);
    expect(motionProblems({ ...MOTION, js: "fetch('/x')" }, PLAN, STRUCTURE, []).join()).toMatch(/fetch/);
    expect(motionProblems(NO_MOTION, PLAN, STRUCTURE, [])).toEqual([]);
    expect(structureProblems({ ...STRUCTURE, pages: STRUCTURE.pages.slice(1) }, PLAN, []).join()).toMatch(/"home" must be laid out/);
  });
  it("show a missing seam before the pages are opened", () => {
    const pages = STITCH.pages.map((p) => ({ ...p, main: p.main.replace(OPENING_MARK, "").replace(' data-move="places"', "").replace('id="timetable"', "") }));
    const found = stitchProblems({ ...STITCH, pages, scenes: [{ pageId: "home", js: "1" }] }, PLAN, { ...team, opening: { ...OPENING, scene: "1" } }).join("\n");
    for (const what of [/exactly once/, /already has its scene/, /"timetable" is missing from "classes"/, /data-move="places"/]) expect(found).toMatch(what);
  });
});
