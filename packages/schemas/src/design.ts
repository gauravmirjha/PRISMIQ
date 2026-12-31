import { z } from "zod";
import type { DesignTaste } from "./style";

/* ---------------------------------------------------------------- UX */

export const WIREFRAME_LAYOUTS = [
  "statement", "split", "split-reversed", "columns", "grid", "list", "table", "media", "form", "band",
] as const;
export const WIREFRAME_ELEMENTS = [
  "heading", "text", "action", "image", "video", "list", "form", "quote", "figure", "navigation",
] as const;

const id = z.string().regex(/^[a-z0-9-]+$/).describe("Short lowercase id with hyphens");

export const uxSchema = z.object({
  userNeeds: z.array(z.object({ audience: z.string(), need: z.string(), evidence: z.string().describe("The brief, a requirement, or a source ID such as S1") })).min(1),
  sitemap: z.array(z.object({ id, name: z.string(), purpose: z.string(), parentId: z.string().nullable() })).min(1),
  navigation: z.object({ primary: z.array(z.string()).describe("Page ids, in order"), action: z.string().describe("The words on the main button and nothing else, at most 32 characters, such as: Book a class") }),
  flows: z.array(z.object({
    name: z.string(), goal: z.string(),
    steps: z.array(z.object({ pageId: z.string(), does: z.string() })).min(1),
  })).min(1),
  wireframes: z.array(z.object({
    pageId: z.string(),
    sections: z.array(z.object({
      name: z.string(), job: z.string().describe("What this section must do for the visitor"),
      layout: z.enum(WIREFRAME_LAYOUTS), elements: z.array(z.enum(WIREFRAME_ELEMENTS)).min(1),
    })).min(2),
  })).min(1),
  interactions: z.array(z.string()),
  accessibility: z.array(z.string()).min(1),
  acceptance: z.array(z.string()).min(1).describe("Checks that can be answered yes or no"),
  uncertainties: z.array(z.string()),
});
export type Ux = z.infer<typeof uxSchema>;

/** Broken references inside a UX plan, in words the agent can act on. */
export function uxProblems(ux: Ux): string[] {
  const pages = new Set(ux.sitemap.map((p) => p.id));
  const problems: string[] = [];
  if (pages.size !== ux.sitemap.length) problems.push("Two pages share an id");
  const need = (pageId: string, where: string) => {
    if (!pages.has(pageId)) problems.push(`${where} refers to "${pageId}", which is not in the sitemap`);
  };
  for (const p of ux.sitemap) if (p.parentId !== null) need(p.parentId, `The parent of ${p.id}`);
  for (const p of ux.navigation.primary) need(p, "The navigation");
  // Every later step puts these exact words on a button, so a sentence here can never be satisfied.
  if (!ux.navigation.action.trim() || ux.navigation.action.length > 32) problems.push(`navigation.action must be only the words on the main button, 1 to 32 characters. It has ${ux.navigation.action.length}`);
  for (const f of ux.flows) for (const s of f.steps) need(s.pageId, `The flow "${f.name}"`);
  for (const w of ux.wireframes) need(w.pageId, "A wireframe");
  const parents = new Map(ux.sitemap.map((p) => [p.id, p.parentId]));
  for (const p of ux.sitemap) {
    let at = p.parentId;
    for (let i = 0; at !== null && at !== undefined && i <= pages.size; i++) at = parents.get(at) ?? null;
    if (at !== null && at !== undefined) problems.push(`The page "${p.id}" sits inside a loop of parents`);
  }
  if (!ux.sitemap.some((p) => p.parentId === null)) problems.push("No page is at the top level");
  // The opening has to say what this is and offer the main action before anyone scrolls.
  const home = ux.sitemap.find((p) => p.parentId === null)?.id;
  const opening = ux.wireframes.find((w) => w.pageId === home)?.sections[0];
  for (const e of ["heading", "action"] as const) {
    if (opening && !opening.elements.includes(e)) problems.push(`The first section of "${home}" has no ${e}`);
  }
  const drawn = new Set(ux.wireframes.map((w) => w.pageId));
  for (const p of ux.sitemap) if (!drawn.has(p.id)) problems.push(`The page "${p.id}" has no wireframe`);
  return [...new Set(problems)];
}

/* ------------------------------------------------------------ Tokens */

/** Open-licensed families the studio hosts, so a preview shows the real typeface. */
export const FONTS = {
  "Fraunces": "expressive old-style serif", "Newsreader": "quiet text serif", "Literata": "sturdy book serif",
  "Playfair Display": "high-contrast display serif", "Instrument Sans": "crisp neutral sans", "Hanken Grotesk": "warm neutral sans",
  "Public Sans": "plain civic sans", "Inter Tight": "tight interface sans", "Archivo": "sturdy grotesque",
  "Bricolage Grotesque": "characterful grotesque", "Space Grotesk": "technical grotesque", "Syne": "wide art-gallery sans",
  "Big Shoulders": "tall condensed poster sans", "Anybody": "elastic display sans",
  "Geologica": "solid geometric sans, exact at any weight", "Funnel Display": "soft technical sans with odd joints", "Radio Canada Big": "confident broadcast sans",
  "Familjen Grotesk": "gentle sans with quirks", "Gabarito": "friendly rounded sans", "Hubot Sans": "engineered sans",
} as const;
export type FontName = keyof typeof FONTS;
const font = z.enum(Object.keys(FONTS) as [FontName, ...FontName[]]);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe("Six-digit hex colour");

export const designTokensSchema = z.object({
  color: z.object({
    canvas: hex.describe("Page background"), surface: hex.describe("Raised or alternate background"), ink: hex.describe("Main text"),
    inkSoft: hex.describe("Secondary text"), accent: hex, accentInk: hex.describe("Text on the accent"), line: hex,
  }),
  type: z.object({
    display: font, text: font,
    displayWeight: z.number().int().min(300).max(900), displayTracking: z.number().min(-0.06).max(0.06).describe("In em"),
    displayLeading: z.number().min(0.85).max(1.3), baseSize: z.number().min(17).max(21), ratio: z.number().min(1.15).max(1.7).describe("Type scale step"),
  }),
  space: z.object({ unit: z.union([z.literal(4), z.literal(6), z.literal(8)]), section: z.number().min(48).max(220).describe("Space between sections, in px") }),
  grid: z.object({ columns: z.number().int().min(4).max(16), maxWidth: z.number().int().min(960).max(1920), gutter: z.number().int().min(12).max(64) }),
  shape: z.object({ radius: z.number().min(0).max(40), border: z.number().min(0).max(6), shadow: z.enum(["none", "soft", "hard"]) }),
  motion: z.object({ energy: z.enum(["still", "restrained", "expressive"]), duration: z.number().int().min(0).max(1200), easing: z.enum(["linear", "ease-out", "ease-in-out", "spring"]) }),
});
export type DesignTokens = z.infer<typeof designTokensSchema>;

/** Fixed for every project; section 12.4 of the specification. */
export const BREAKPOINTS = { small: 360, mobile: 390, tablet: 768, laptop: 1280, desktop: 1440 } as const;

type Rgb = [number, number, number];
const rgb = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
const linear = (h: string) => rgb(h).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as Rgb;

/** WCAG 2 contrast ratio. */
export function contrast(a: string, b: string): number {
  const [x, y] = [a, b].map((h) => {
    const [r, g, bl] = linear(h);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  }).sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

function oklab(h: string): Rgb {
  const [r, g, b] = linear(h);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7825177662 * m - 0.808675766 * s,
  ];
}
/** Perceived difference between two colours: about 0.02 is just visible, 1 is black to white. */
export const colorDistance = (a: string, b: string): number => Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]!));

export function tokenProblems(t: DesignTokens): string[] {
  const c = t.color;
  const pairs: [string, string, string][] = [
    ["ink on canvas", c.ink, c.canvas], ["ink on surface", c.ink, c.surface], ["inkSoft on canvas", c.inkSoft, c.canvas],
    ["inkSoft on surface", c.inkSoft, c.surface], ["accentInk on accent", c.accentInk, c.accent],
  ];
  return pairs.flatMap(([name, a, b]) => {
    const ratio = contrast(a, b);
    // Round down, so 4.49 is never reported as 4.5.
    return ratio < 4.5 ? [`${name} has a contrast of ${(Math.floor(ratio * 10) / 10).toFixed(1)}, and text needs 4.5`] : [];
  });
}

/* ---------------------------------------------------------- Concepts */

export const COMPOSITIONS = {
  statement: "One very large headline carries the opening; everything else is small",
  split: "Words and picture share the opening side by side",
  poster: "Words sit on a full-width picture or colour field",
  editorial: "Narrow text columns beside a wide headline, like a printed feature",
  index: "The opening is a working list of what is inside",
  stage: "The product or object stands alone in the centre, with captions around it",
} as const;
export type Composition = keyof typeof COMPOSITIONS;
const composition = z.enum(Object.keys(COMPOSITIONS) as [Composition, ...Composition[]]);

/** What the big moment is made of. The builder can make every one of these. */
export const MEDIA = {
  type: "Type and flat colour", photograph: "A photograph", prints: "Old engravings, cut out", tool: "A small working tool",
  shader: "Light and material drawn by a shader", scene: "A 3D scene", physics: "3D objects with real physics", journey: "A 3D scene that scrolling travels through",
} as const;
export type Medium = keyof typeof MEDIA;
const THREE_D: readonly Medium[] = ["scene", "physics", "journey"];

/** Where the directions ignore what the client asked for. */
export function tasteProblems(set: ConceptSet, taste: DesignTaste): string[] {
  const out: string[] = [], count = (ok: (c: Concept) => boolean) => set.concepts.filter(ok).length;
  const pick = set.concepts.find((c) => c.key === set.recommendation.key);
  const is3d = (c: Concept) => THREE_D.includes(c.medium);
  if (taste.depth === "3d" && !count(is3d)) out.push("The client likes 3D: at least one direction must use the medium scene, journey or physics");
  if (taste.depth === "physics" && !count((c) => c.medium === "physics")) out.push("The client likes real physics: at least one direction must use the medium physics");
  if (taste.depth === "flat" && count(is3d)) out.push("The client wants it flat: no direction may use the medium scene, journey or physics");
  if (taste.pictures === "photo" && pick && pick.medium !== "photograph" && !/photo/i.test(pick.imagery)) out.push("The client wants photographs: the recommended direction must be built on them");
  if (taste.pictures === "none" && count((c) => c.medium === "photograph" || c.medium === "prints")) out.push("The client wants type and colour only: no direction may use photographs or prints");
  if (taste.movement === "still") for (const c of set.concepts) if (c.tokens.motion.energy !== "still" || c.medium === "physics" || c.medium === "journey") out.push(`${c.key}: the client wants it still, so motion.energy must be still and nothing may move by itself`);
  if (taste.depth === "open" && !taste.like.length && new Set(set.concepts.map((c) => c.medium)).size < 3) out.push("The three directions need three different mediums");
  return out;
}

const score = z.number().int().min(1).max(5);
export const totalScore = (c: { scores: Record<string, number> }) => Object.values(c.scores).reduce((a, b) => a + b, 0);

export const conceptSchema = z.object({
  key: z.enum(["A", "B", "C"]),
  name: z.string().describe("Two or three words"),
  thesis: z.string().describe("Finishes the sentence: it is the site where ..."),
  shows: z.string().describe("What a stranger learns about what this business does from the first screen alone, with the headline covered up"),
  moment: z.object({
    what: z.string().describe("The one thing people would describe to a friend"),
    without: z.string().describe("What still persuades them if that effect is hidden or fails to load"),
  }),
  audienceFit: z.string(),
  brandFit: z.string(),
  medium: z.enum(Object.keys(MEDIA) as [Medium, ...Medium[]]).describe("What fills the first screen"),
  composition,
  layoutPrinciples: z.array(z.string()).min(2),
  imagery: z.string(),
  motion: z.string(),
  threeD: z.string().describe("What 3D would add, or why there is none"),
  tokens: designTokensSchema,
  opening: z.object({
    headline: z.string().max(90), support: z.string().max(260), action: z.string().max(32),
    items: z.array(z.object({ title: z.string().max(48), detail: z.string().max(120) })).min(3).max(5).describe("Real contents of the site, not invented results or quotes"),
  }),
  sections: z.array(z.object({ name: z.string(), idea: z.string() })).min(2),
  risks: z.array(z.string()).min(1),
  scores: z.object({ clear: score, fitting: score, distinctive: score, buildable: score }).describe("Marked strictly: 3 is good, 5 is rare"),
  evidence: z.array(z.object({ sourceId: z.string(), takeaway: z.string() })).min(1),
});
export type Concept = z.infer<typeof conceptSchema>;

export const conceptSetSchema = z.object({
  concepts: z.array(conceptSchema).length(3),
  recommendation: z.object({ key: z.enum(["A", "B", "C"]), reason: z.string() }),
});
export type ConceptSet = z.infer<typeof conceptSetSchema>;

/** The ways two concepts differ that a person would notice at a glance. */
export function conceptDifferences(a: Concept, b: Concept): string[] {
  const [x, y] = [a.tokens, b.tokens];
  const checks: [string, boolean][] = [
    ["composition", a.composition !== b.composition],
    ["display typeface", x.type.display !== y.type.display],
    ["background", colorDistance(x.color.canvas, y.color.canvas) > 0.08],
    ["accent", colorDistance(x.color.accent, y.color.accent) > 0.12],
    ["scale", Math.abs(x.type.ratio - y.type.ratio) >= 0.1 || Math.abs(x.type.displayWeight - y.type.displayWeight) >= 200],
    ["density", Math.abs(x.space.section - y.space.section) >= 32],
    ["shape", Math.abs(x.shape.radius - y.shape.radius) >= 8 || Math.abs(x.shape.border - y.shape.border) >= 2],
    ["motion", x.motion.energy !== y.motion.energy],
  ];
  return checks.filter(([, differs]) => differs).map(([name]) => name);
}

export const MIN_DIFFERENCES = 5;

export function conceptProblems(set: ConceptSet, inspected: ReadonlySet<string>, action: string): string[] {
  const problems: string[] = [];
  const best = Math.max(...set.concepts.map(totalScore));
  const pick = set.concepts.find((c) => c.key === set.recommendation.key);
  if (pick && totalScore(pick) < best) problems.push(`${pick.key} is recommended but another direction scores higher; change the scores or the recommendation`);
  if (new Set(set.concepts.map((c) => c.key)).size !== 3) problems.push("Use each of the keys A, B and C once");
  for (const c of set.concepts) {
    for (const p of tokenProblems(c.tokens)) problems.push(`${c.key}: ${p}`);
    if (c.opening.action.trim().toLowerCase() !== action.trim().toLowerCase()) problems.push(`${c.key}: the button says "${c.opening.action}", but the page plan calls the main action "${action}"`);
    for (const e of c.evidence) if (!inspected.has(e.sourceId)) problems.push(`${c.key} cites ${e.sourceId}, which was not inspected`);
  }
  set.concepts.forEach((a, i) => {
    for (const b of set.concepts.slice(i + 1)) {
      const d = conceptDifferences(a, b);
      if (a.composition === b.composition) problems.push(`${a.key} and ${b.key} open with the same composition`);
      if (a.tokens.type.display === b.tokens.type.display) problems.push(`${a.key} and ${b.key} use the same display typeface`);
      if (d.length < MIN_DIFFERENCES) {
        problems.push(`${a.key} and ${b.key} are too alike: they differ only in ${d.join(", ") || "nothing"}, and need ${MIN_DIFFERENCES} differences`);
      }
    }
  });
  return [...new Set(problems)];
}

/** The direction a project goes forward with. */
export interface Direction {
  concept: Concept;
  chosenBy: "person" | "agent";
  reason: string;
}

/* --------------------------------------------------------- Knowledge */

export const KNOWLEDGE_CATEGORIES = [
  "layout", "typography", "color", "ux", "component", "motion", "3d", "accessibility", "performance", "principle", "content", "seo",
] as const;
export const knowledgeItemSchema = z.object({
  title: z.string().max(120),
  category: z.enum(KNOWLEDGE_CATEGORIES),
  content: z.string().max(1200).describe("The reusable lesson, true beyond this project"),
  whenToUse: z.string().max(400),
  industries: z.array(z.string()).max(8),
  tags: z.array(z.string()).max(8),
  sourceIds: z.array(z.string()).min(1),
  confidence: z.enum(["low", "medium", "high"]),
});
export const knowledgeSetSchema = z.object({ items: z.array(knowledgeItemSchema).min(1).max(8) });
export type KnowledgeSet = z.infer<typeof knowledgeSetSchema>;

export function knowledgeProblems(set: KnowledgeSet, inspected: ReadonlySet<string>, privateNames: readonly string[]): string[] {
  const names = privateNames.map((n) => n.trim().toLowerCase()).filter((n) => n.length > 2);
  return set.items.flatMap((k) => {
    const text = [k.title, k.content, k.whenToUse, ...k.tags].join(" ").toLowerCase();
    return [
      ...k.sourceIds.filter((s) => !inspected.has(s)).map((s) => `"${k.title}" cites ${s}, which was not inspected`),
      ...names.filter((n) => text.includes(n)).map((n) => `"${k.title}" names this project ("${n}"); keep it general`),
    ];
  });
}
