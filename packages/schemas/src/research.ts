import { z } from "zod";

export const requirementsSchema = z.object({
  summary: z.string().describe("Two or three sentences restating the project in plain words"),
  audience: z.array(z.object({ group: z.string(), needs: z.array(z.string()) })),
  pages: z.array(z.object({ name: z.string(), purpose: z.string(), mustInclude: z.array(z.string()) })),
  functional: z.array(z.string()),
  constraints: z.array(z.string()),
  researchQuestions: z.array(z.string()).min(1).describe("What reference research should answer"),
  searchQueries: z.array(z.string()).max(6).describe("Web searches that would find useful references"),
  assumptions: z.array(z.string()).describe("Anything inferred that the brief did not state"),
  openQuestions: z.array(z.string()),
});
export type Requirements = z.infer<typeof requirementsSchema>;

export const ACCESS_STATUSES = [
  "inspected",
  "robots_disallowed",
  "access_restricted",
  "unreachable",
  "refused_unsafe",
] as const;
export type AccessStatus = (typeof ACCESS_STATUSES)[number];

/** What the browser measured on the page. Facts only, no interpretation. */
export const pageFactsSchema = z.object({
  title: z.string(),
  description: z.string(),
  language: z.string(),
  headings: z.array(z.object({ level: z.number(), text: z.string() })),
  navigation: z.array(z.string()),
  sections: z.array(
    z.object({ tag: z.string(), heading: z.string(), height: z.number(), images: z.number(), links: z.number() }),
  ),
  actions: z.array(z.string()),
  fonts: z.array(z.object({ family: z.string(), share: z.number() })),
  typeScale: z.array(z.number()),
  colors: z.object({
    text: z.array(z.object({ value: z.string(), share: z.number() })),
    background: z.array(z.object({ value: z.string(), share: z.number() })),
  }),
  media: z.object({ images: z.number(), imagesMissingAlt: z.number(), videos: z.number(), canvases: z.number() }),
  runningAnimations: z.number(),
  pageHeight: z.number(),
  horizontalOverflowOnMobile: z.boolean(),
  textSample: z.string(),
});
export type PageFacts = z.infer<typeof pageFactsSchema>;

const evidenced = {
  sourceIds: z.array(z.string()).min(1).describe("IDs of the sources that show this, e.g. S1"),
  confidence: z.enum(["low", "medium", "high"]),
};

export const researchSynthesisSchema = z.object({
  overview: z.string(),
  patterns: z.array(
    z.object({ name: z.string(), observation: z.string(), whyItMatters: z.string(), ...evidenced }),
  ),
  principles: z.array(z.object({ principle: z.string(), application: z.string(), ...evidenced })),
  conflicts: z.array(z.object({ topic: z.string(), detail: z.string(), sourceIds: z.array(z.string()) })),
  avoid: z.array(z.object({ habit: z.string(), reason: z.string() })),
  uncertainties: z.array(z.string()),
});
export type ResearchSynthesis = z.infer<typeof researchSynthesisSchema>;

/** Citations that point at a source nobody inspected. Any hit rejects the report. */
export function unsupportedCitations(s: ResearchSynthesis, inspected: ReadonlySet<string>): string[] {
  const cited = [...s.patterns, ...s.principles, ...s.conflicts].flatMap((x) => x.sourceIds);
  return [...new Set(cited)].filter((id) => !inspected.has(id));
}
