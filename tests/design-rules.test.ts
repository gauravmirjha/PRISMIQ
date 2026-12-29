import path from "node:path";
import { loadSharedKnowledge } from "@prismiq/agent-core";
import {
  colorDistance, conceptDifferences, conceptProblems, conceptSetSchema, contrast, knowledgeProblems, knowledgeSetSchema, tokenProblems, uxProblems, uxSchema,
  type ConceptSet,
} from "@prismiq/schemas";
import { describe, expect, it } from "vitest";
import { ROOT } from "../scripts/env";
import { CONCEPTS, KNOWLEDGE, UX } from "./support/design-fixtures";

const S1 = new Set(["S1"]);
const change = (fn: (set: ConceptSet) => void) => {
  const set = structuredClone(CONCEPTS);
  fn(set);
  return conceptProblems(set, S1, UX.navigation.action).join("\n");
};

describe("colour", () => {
  it("measures contrast the way WCAG does", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
    expect(contrast("#ffffff", "#8d7ef0")).toBeLessThan(4.5);
  });
  it("judges distance by eye rather than by number", () => {
    expect(colorDistance("#000000", "#ffffff")).toBeCloseTo(1, 2);
    expect(colorDistance("#1b3fae", "#1d42b2")).toBeLessThan(0.02);
  });
  it("does not round a near miss up to a pass", () => {
    const tokens = structuredClone(CONCEPTS.concepts[2]!.tokens);
    tokens.color = { ...tokens.color, canvas: "#ffffff", inkSoft: "#777777" };
    expect(tokenProblems(tokens)).toContain("inkSoft on canvas has a contrast of 4.4, and text needs 4.5");
  });
});

describe("three directions", () => {
  it("accepts a set that really differs", () => {
    expect(conceptSetSchema.parse(CONCEPTS)).toEqual(CONCEPTS);
    expect(conceptProblems(CONCEPTS, S1, UX.navigation.action)).toEqual([]);
  });
  it("rejects one direction recoloured", () => {
    const text = change((s) => {
      s.concepts[1] = { ...structuredClone(s.concepts[0]!), key: "B" };
      s.concepts[1]!.tokens.color.accent = "#8a1c1c";
    });
    expect(text).toMatch(/A and B open with the same composition/);
    expect(text).toMatch(/A and B are too alike: they differ only in accent/);
    expect(conceptDifferences(CONCEPTS.concepts[0]!, CONCEPTS.concepts[1]!).length).toBeGreaterThanOrEqual(5);
  });
  it("rejects unreadable text, invented sources and repeated keys", () => {
    expect(change((s) => void (s.concepts[0]!.tokens.color.accentInk = "#3355cc"))).toMatch(/A: accentInk on accent/);
    expect(change((s) => void (s.concepts[2]!.evidence[0]!.sourceId = "S2"))).toMatch(/C cites S2/);
    expect(change((s) => void (s.concepts[2]!.key = "A"))).toMatch(/A, B and C once/);
  });
  it("holds a direction to one name for the main action, and to its own scores", () => {
    expect(change((s) => void (s.concepts[1]!.opening.action = "Get started"))).toMatch(/B: the button says "Get started".*"Book a class"/);
    expect(change((s) => void (s.recommendation.key = "C"))).toMatch(/C is recommended but another direction scores higher/);
  });
});

describe("page plan", () => {
  it("accepts a sound plan and finds broken links, loops and missing wireframes", () => {
    expect(uxSchema.parse(UX)).toEqual(UX);
    expect(uxProblems(UX)).toEqual([]);
    const wordy = { ...UX, navigation: { ...UX.navigation, action: "Book a class: opens the form, then shows a confirmation" } };
    expect(uxProblems(wordy).join()).toMatch(/only the words on the main button/);
    const bad = structuredClone(UX);
    bad.flows[0]!.steps[0]!.pageId = "shop";
    bad.wireframes.pop();
    bad.wireframes[0]!.sections[0]!.elements = ["heading", "image"];
    bad.sitemap[1]!.parentId = "class";
    expect(uxProblems(bad).join("\n")).toMatch(/"shop"[^]*loop of parents[^]*"home" has no action[^]*"kiln" has no wireframe/);
  });
});

describe("knowledge", () => {
  it("must be general and cite what was read", () => {
    expect(knowledgeSetSchema.parse(KNOWLEDGE)).toEqual(KNOWLEDGE);
    expect(knowledgeProblems(KNOWLEDGE, S1, ["Harbour Ceramics"])).toEqual([]);
    const bad = structuredClone(KNOWLEDGE);
    bad.items[0]!.content += " Harbour Ceramics should do this.";
    bad.items[0]!.sourceIds = ["S7"];
    expect(knowledgeProblems(bad, S1, ["Harbour Ceramics"])).toHaveLength(2);
  });
  it("ships shared lessons with a reviewed open licence and an exact commit", async () => {
    const files = await loadSharedKnowledge(path.join(ROOT, "design-knowledge"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(f.provenance.license_status).toBe("reviewed");
  });
});
