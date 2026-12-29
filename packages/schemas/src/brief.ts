import { z } from "zod";

const text = (max: number) => z.string().trim().max(max).default("");
const list = (maxItems: number, maxLen = 300) =>
  z.array(z.string().trim().min(1).max(maxLen)).max(maxItems).default([]);

export const httpUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => {
    try {
      return ["http:", "https:"].includes(new URL(v).protocol);
    } catch {
      return false;
    }
  }, "Enter a full web address, starting with https://");

export const APPROVAL_MODES = ["assisted", "milestone", "autonomous"] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

/** Section 9.1 of the build spec. Everything is optional so partial briefs save. */
export const briefSchema = z.object({
  industry: text(200),
  brandDescription: text(4000),
  targetAudience: text(2000),
  primaryGoal: text(1000),
  conversionGoal: text(1000),
  pages: list(40),
  contentRequirements: text(4000),
  visualDirection: text(3000),
  referenceUrls: z.array(httpUrlSchema).max(8, "Add at most 8 reference sites").default([]),
  competitors: list(20),
  integrations: list(20),
  motionRequirements: text(2000),
  threeDRequirements: text(2000),
  accessibilityRequirements: text(2000),
  responsivePriorities: text(1000),
  performanceConstraints: text(1000),
  technicalConstraints: text(2000),
  approvalMode: z.enum(APPROVAL_MODES).default("milestone"),
});
export type Brief = z.infer<typeof briefSchema>;
export const emptyBrief = (): Brief => briefSchema.parse({});

export const ESSENTIAL_BRIEF_FIELDS = {
  industry: "Industry",
  brandDescription: "What the brand does",
  targetAudience: "Who it is for",
  primaryGoal: "Main goal of the site",
  pages: "Pages needed",
} as const satisfies Partial<Record<keyof Brief, string>>;

/** The essential details still missing, as labels a person can act on. */
export function missingEssentials(brief: Brief): string[] {
  return Object.entries(ESSENTIAL_BRIEF_FIELDS)
    .filter(([field]) => brief[field as keyof typeof ESSENTIAL_BRIEF_FIELDS].length === 0)
    .map(([, label]) => label);
}
