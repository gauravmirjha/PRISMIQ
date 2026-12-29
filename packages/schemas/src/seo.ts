import { z } from "zod";
import type { Ux } from "./design";

/* --------------------------------------------------------- Crawlers */

/**
 * Who reads a public site, and why. Each operator says these are separate choices:
 * being found in AI answers does not require allowing training.
 */
export const CRAWLERS = [
  { agent: "Googlebot", owner: "Google", purpose: "search", does: "Google Search, including its AI answers" },
  { agent: "Bingbot", owner: "Microsoft", purpose: "search", does: "Bing search" },
  { agent: "OAI-SearchBot", owner: "OpenAI", purpose: "search", does: "Being shown in ChatGPT search answers" },
  { agent: "Claude-SearchBot", owner: "Anthropic", purpose: "search", does: "Being found by Claude's web search" },
  { agent: "PerplexityBot", owner: "Perplexity", purpose: "search", does: "Being shown and linked in Perplexity" },
  { agent: "GPTBot", owner: "OpenAI", purpose: "training", does: "Training OpenAI's models" },
  { agent: "ClaudeBot", owner: "Anthropic", purpose: "training", does: "Training Anthropic's models" },
  { agent: "Google-Extended", owner: "Google", purpose: "training", does: "Training Gemini. No effect on Google Search" },
] as const;

/* ------------------------------------------------------- Site check */

export const pageSeoSchema = z.object({
  url: z.string(), title: z.string(), description: z.string(), canonical: z.string(), robots: z.string(), language: z.string(),
  h1: z.array(z.string()), words: z.number(), wordsWithoutScripts: z.number().nullable().describe("Null when it could not be read"),
  images: z.number(), imagesMissingAlt: z.number(),
  structuredData: z.array(z.string()), brokenStructuredData: z.number(), hasViewport: z.boolean(),
});
export type PageSeo = z.infer<typeof pageSeoSchema>;

export interface SiteCheck {
  url: string;
  checkedAt: string;
  /** Why nothing could be read, or empty. */
  problem: string;
  pages: PageSeo[];
  /** Same-site pages found but not opened, and pages that failed. */
  skipped: { url: string; reason: string }[];
  crawlers: { agent: string; allowed: boolean }[];
  hasRobots: boolean;
  /** Addresses listed in the sitemap; null when there is none. */
  sitemap: number | null;
  hasLlmsTxt: boolean;
}

export interface Finding {
  level: "fix" | "improve" | "know";
  title: string;
  detail: string;
  pages: string[];
}

const RETIRED = ["FAQPage", "HowTo"];
const VAGUE = /^(home|homepage|untitled|index|welcome|new page|page \d+)$/i;

/** What to do about a site, most important first. Measured facts only: no invented score. */
export function siteFindings(c: SiteCheck): Finding[] {
  if (c.problem) return [];
  const out: Finding[] = [];
  const add = (level: Finding["level"], title: string, detail: string, pages: PageSeo[] | null) => {
    if (pages === null || pages.length) out.push({ level, title, detail, pages: (pages ?? []).map((p) => p.url) });
  };
  const which = (f: (p: PageSeo) => boolean) => c.pages.filter(f);
  const repeated = (key: "title" | "description") => which((p) => p[key] !== "" && c.pages.some((o) => o !== p && o[key] === p[key]));

  for (const bot of c.crawlers.filter((x) => !x.allowed)) {
    const known = CRAWLERS.find((k) => k.agent === bot.agent)!;
    if (known.purpose === "search") add("fix", `${bot.agent} is shut out`, `robots.txt blocks it, so you lose this: ${known.does}.`, null);
  }
  add("fix", "Hidden from search", "These pages carry a noindex rule. Remove it if they should be found.", which((p) => /noindex|none/i.test(p.robots)));
  add("fix", "Kept out of AI answers", "A nosnippet rule stops the text being used in search previews and Google's AI answers.", which((p) => /nosnippet|max-snippet\s*:\s*0\b/i.test(p.robots)));
  add("fix", "Words appear only after scripts run", "Google runs scripts, but not every search or AI crawler does. Send the words in the first HTML.", which((p) => p.words >= 50 && p.wordsWithoutScripts !== null && p.wordsWithoutScripts < p.words / 2));
  add("fix", "Broken structured data", "This JSON-LD cannot be read, so it is ignored.", which((p) => p.brokenStructuredData > 0));
  add("fix", "No page title", "Give each page a title that says what is on it.", which((p) => !p.title));
  add("improve", "Title says too little", "Name the subject, and the place if customers are local.", which((p) => VAGUE.test(p.title)));
  add("improve", "Same title on several pages", "People and search engines cannot tell these pages apart.", repeated("title"));
  add("improve", "No description", "Without one, search engines choose the preview text themselves.", which((p) => !p.description));
  add("improve", "Same description on several pages", "Describe what each page alone offers.", repeated("description"));
  add("improve", "No main heading", "Add one h1 that says what the page is about.", which((p) => !p.h1.length));
  add("improve", "Pictures without a description", "Add alt text to pictures that carry meaning, and empty alt text to decoration.", which((p) => p.imagesMissingAlt > 0));
  add("improve", "Language not stated", "Set the lang attribute on the page.", which((p) => !p.language));
  add("improve", "Not set up for phones", "The viewport setting is missing.", which((p) => !p.hasViewport));
  if (c.sitemap === null) add("improve", "No sitemap", "A sitemap.xml helps search engines find every page, above all on a new or large site.", null);
  add("know", "Markup that no longer earns a special result", "Google stopped showing FAQ results in May 2026 and how-to results in 2023. The words are still useful to readers.", which((p) => p.structuredData.some((t) => RETIRED.includes(t))));
  if (!c.pages.some((p) => p.structuredData.length)) add("know", "No structured data", "It can earn richer search results for some subjects. Google says its AI answers do not need it.", null);
  if (c.hasLlmsTxt) add("know", "There is an llms.txt file", "It does no harm, but Google says its search ignores the file.", null);
  const order = { fix: 0, improve: 1, know: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

/* ---------------------------------------------------- Content plan */

const fact = z.object({
  fact: z.string().describe("The exact missing detail, such as: price of a first visit"),
  pageId: z.string(), why: z.string(),
});
export const contentPlanSchema = z.object({
  voice: z.object({ sounds: z.array(z.string()).min(2).max(5), avoids: z.array(z.string()).min(1).max(6) }),
  pages: z.array(z.object({
    pageId: z.string(),
    question: z.string().describe("The main question a visitor brings to this page, in their words"),
    answer: z.string().max(400).describe("A plain answer in one to three sentences that makes sense on its own"),
    headline: z.string().max(110),
    sections: z.array(z.object({ heading: z.string().max(110), copy: z.string().max(1500) })).min(1),
  })).min(1),
  factsNeeded: z.array(fact).describe("Everything only the client can supply"),
  uncertainties: z.array(z.string()),
});
export type ContentPlan = z.infer<typeof contentPlanSchema>;

const PLACEHOLDER = /\[([^\]\n]{2,80})\]/g;
const numbers = (s: string) => s.match(/\d+(?:[.,:]\d+)*/g) ?? [];
const copyOf = (p: ContentPlan["pages"][number]) => [p.answer, p.headline, ...p.sections.flatMap((s) => [s.heading, s.copy])].join("\n");

function coverage(ux: Ux, pageIds: string[], what: string): string[] {
  const known = new Set(ux.sitemap.map((p) => p.id));
  return [
    ...ux.sitemap.filter((p) => !pageIds.includes(p.id)).map((p) => `The page "${p.id}" has no ${what}`),
    ...pageIds.filter((id) => !known.has(id)).map((id) => `"${id}" is not in the page plan`),
    ...pageIds.filter((id, i) => pageIds.indexOf(id) !== i).map((id) => `The page "${id}" appears twice`),
  ];
}

/** Copy may only state numbers the client gave. Missing facts stay visible as [placeholders]. */
export function contentProblems(plan: ContentPlan, ux: Ux, supplied: string): string[] {
  const allowed = new Set(numbers(supplied));
  const listed = plan.factsNeeded.map((f) => f.fact.trim().toLowerCase());
  return [...new Set([
    ...coverage(ux, plan.pages.map((p) => p.pageId), "words"),
    ...plan.pages.flatMap((p) => {
      const copy = copyOf(p);
      return [
        ...numbers(copy.replace(PLACEHOLDER, "")).filter((n) => !allowed.has(n)).map((n) => `"${p.pageId}" states the number ${n}, which the client did not give; use a [placeholder]`),
        ...[...copy.matchAll(PLACEHOLDER)].map((m) => m[1]!.trim()).filter((f) => !listed.includes(f.toLowerCase())).map((f) => `[${f}] on "${p.pageId}" is not listed in factsNeeded`),
      ];
    }),
  ])];
}

/* -------------------------------------------------------- SEO plan */

/** Types that suit ordinary sites. FAQPage and HowTo are left out: they earn nothing now. */
export const STRUCTURED_DATA = {
  WebSite: [], Organization: [], LocalBusiness: ["address"], Service: ["provider"], Product: ["offers"], Article: ["author", "datePublished"],
  Event: ["startDate", "location"], Person: [], BreadcrumbList: [],
} as const satisfies Record<string, readonly string[]>;
export type StructuredDataType = keyof typeof STRUCTURED_DATA;

export const seoPlanSchema = z.object({
  summary: z.string().describe("How this site can be found, in two or three plain sentences"),
  pages: z.array(z.object({
    pageId: z.string(),
    slug: z.string().regex(/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/).describe("Such as / or /classes/evening"),
    intent: z.enum(["learn", "compare", "act", "find"]).describe("What the person searching wants to do"),
    searches: z.array(z.string()).min(1).max(6).describe("How people might phrase it. Guesses, never with volumes"),
    title: z.string().min(1), description: z.string().min(1),
    structuredData: z.array(z.enum(Object.keys(STRUCTURED_DATA) as [StructuredDataType, ...StructuredDataType[]])),
    linksTo: z.array(z.string()).describe("Page ids this page links to in its text"),
  })).min(1),
  aiAnswers: z.array(z.object({
    question: z.string().describe("Something a person would ask an AI assistant"),
    pageId: z.string(), whyUs: z.string().describe("What first-hand knowledge makes this page worth citing"),
  })).min(1).max(12),
  training: z.object({ allow: z.boolean(), reason: z.string() }).describe("Whether AI companies may train on the site. Separate from being found"),
  offSite: z.array(z.object({ action: z.string(), why: z.string() })).max(8),
  measures: z.array(z.string()).min(1),
  uncertainties: z.array(z.string()),
});
export type SeoPlan = z.infer<typeof seoPlanSchema>;

export function seoProblems(plan: SeoPlan, ux: Ux, supplied: string): string[] {
  const ids = plan.pages.map((p) => p.pageId);
  const problems = coverage(ux, ids, "search plan");
  const home = ux.sitemap.find((p) => p.parentId === null)?.id;
  for (const key of ["slug", "title", "description"] as const) {
    const values = plan.pages.map((p) => p[key].trim().toLowerCase());
    values.forEach((v, i) => values.indexOf(v) !== i && problems.push(`"${ids[i]}" repeats the ${key} of "${ids[values.indexOf(v)]}"`));
  }
  const allowed = new Set(numbers(supplied));
  for (const p of plan.pages) {
    if ((p.pageId === home) !== (p.slug === "/")) problems.push(p.pageId === home ? `The home page "${home}" must be at /` : `"${p.pageId}" cannot be at /`);
    for (const l of p.linksTo) if (!ids.includes(l) || l === p.pageId) problems.push(`"${p.pageId}" links to "${l}", which is not another page`);
    if (p.pageId !== home && !plan.pages.some((o) => o.linksTo.includes(p.pageId))) problems.push(`No page links to "${p.pageId}"`);
    for (const n of numbers(`${p.title} ${p.description}`)) if (!allowed.has(n)) problems.push(`"${p.pageId}" states the number ${n}, which the client did not give`);
  }
  for (const a of plan.aiAnswers) if (!ids.includes(a.pageId)) problems.push(`An AI question points to "${a.pageId}", which is not a page`);
  return [...new Set(problems)];
}

/* ------------------------------------------------- Files for a build */

export const SITE = "https://your-domain.example";

export function robotsTxt(allowTraining: boolean): string {
  const training = CRAWLERS.filter((c) => c.purpose === "training").map((c) => `User-agent: ${c.agent}`);
  return [
    "# Search engines and AI search may read everything", "User-agent: *", "Allow: /", "",
    ...(allowTraining ? [] : ["# Please do not train AI models on this site", ...training, "Disallow: /", ""]),
    `Sitemap: ${SITE}/sitemap.xml`, "",
  ].join("\n");
}

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const sitemapXml = (plan: SeoPlan) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${plan.pages.map((p) => `  <url><loc>${xml(SITE + p.slug)}</loc></url>`).join("\n")}\n</urlset>\n`;

/** The head of one page. Details nobody has given stay in [brackets]. */
export function pageHead(plan: SeoPlan, pageId: string, businessName: string): string {
  const p = plan.pages.find((x) => x.pageId === pageId)!;
  const url = SITE + p.slug;
  const parts = p.slug.split("/").filter(Boolean);
  const graph = p.structuredData.map((type) => {
    const crumbs = parts.map((_, i) => `/${parts.slice(0, i + 1).join("/")}`);
    if (type === "BreadcrumbList") {
      return { "@type": type, itemListElement: ["/", ...crumbs].map((slug, i) => ({
        "@type": "ListItem", position: i + 1, name: plan.pages.find((x) => x.slug === slug)?.title ?? `[name of ${slug}]`, item: SITE + slug,
      })) };
    }
    const named = ["WebSite", "Organization", "LocalBusiness"].includes(type);
    return {
      "@type": type, [type === "Article" ? "headline" : "name"]: named ? businessName : p.title, url: named ? `${SITE}/` : url,
      ...Object.fromEntries(STRUCTURED_DATA[type].map((k) => [k, `[${k}]`])),
    };
  });
  return [
    `<title>${xml(p.title)}</title>`, `<meta name="description" content="${xml(p.description)}">`, `<link rel="canonical" href="${xml(url)}">`,
    ...(graph.length ? [`<script type="application/ld+json">\n${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }, null, 2).replaceAll("<", "\\u003c")}\n</script>`] : []),
  ].join("\n");
}
