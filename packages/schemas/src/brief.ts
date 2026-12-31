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

/** Names that are kept free for examples, or that only work inside one building. */
const NOT_REAL = /(^|\.)(example|test|invalid|localhost|local|internal|lan)$|(^|\.)example\.(com|net|org)$|^your-?domain\./;
/** "harbour.com" or "https://www.harbour.com/" as the one address every page is built on. Null when it cannot be a public site. */
export function siteOrigin(typed: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
    const real = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+([a-z]{2,}|xn--[a-z0-9-]+)$/.test(u.hostname) && !NOT_REAL.test(u.hostname);
    return real && !u.port && !u.username && u.pathname === "/" && !u.search && !u.hash ? `https://${u.hostname}` : null;
  } catch {
    return null;
  }
}
const domainSchema = z.string().trim().max(300).default("").transform((typed, ctx) => {
  const origin = typed ? siteOrigin(typed) : "";
  if (origin === null) ctx.addIssue({ code: "custom", message: "Enter only the real domain, such as www.harbour-pottery.co.uk, without a page after it" });
  return origin ?? "";
});

const languageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
/** "de" as "German", or undefined when there is no such language. */
export function languageName(tag: string): string | undefined {
  try {
    return /^[a-z]{2,3}(-|$)/i.test(tag) ? languageNames.of(tag) : undefined;
  } catch {
    return undefined;
  }
}
const languageSchema = z.string().trim().max(35).default("en").transform((typed, ctx) => {
  if (!typed) return "en";
  if (!languageName(typed)) {
    ctx.addIssue({ code: "custom", message: "Enter a language code, such as en, en-GB, de or ar" });
    return typed;
  }
  return Intl.getCanonicalLocales(typed)[0]!;
});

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
  /** Where the site will live, what language it is in, and where the business is. Only facts from the client. */
  domain: domainSchema,
  language: languageSchema,
  location: text(300),
  approvalMode: z.enum(APPROVAL_MODES).default("milestone"),
});
export type Brief = z.infer<typeof briefSchema>;
export const emptyBrief = (): Brief => briefSchema.parse({});

/** What a page head and the search files are made from. An empty domain or location means nobody gave one. */
export interface Place { domain: string; language: string; location: string }
export const placeOf = ({ domain, language, location }: Brief): Place => ({ domain, language, location });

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
