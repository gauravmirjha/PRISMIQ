import { z } from "zod";
import { languageName, type Place } from "./brief";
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
/** The language is noted by code when the words are saved, because the brief may name another one later. */
export type ContentPlan = z.infer<typeof contentPlanSchema> & { language?: string };

/** Why these words cannot be used for this brief any more, or null. Marking a site with a language it is not in misleads everyone. */
export const languageClash = (written: string | undefined, wanted: string): string | null =>
  !written || written === wanted ? null : `The words are in ${languageName(written)}, but the brief now asks for ${languageName(wanted)}. Make the content and search plan again, or change the language in the brief back`;

const PLACEHOLDER = /\[([^\]\n]{2,80})\]/g;
const numbers = (s: string) => s.match(/\d+(?:[.,:]\d+)*/g) ?? [];
const AMOUNT = "(\\d+(?:[.,]\\d+)*)", MONEY = "USD|EUR|GBP|INR|AUD|CAD";
const PRICE = new RegExp(`(?:[£$€¥₹]|\\b(?:${MONEY}|Rs\\.?))\\s*${AMOUNT}|${AMOUNT}\\s*(?:[£€¥₹]|(?:${MONEY}|euros?|pounds?|dollars?|rupees?)\\b)`, "gi");
const pricesIn = (s: string) => [...s.matchAll(PRICE)].map((m) => (m[1] ?? m[2])!);
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Prices and email addresses the client never gave. When the client spoke of no price at all, every price is made up. */
export function inventedFacts(text: string, supplied: string): string[] {
  const given = supplied.toLowerCase(), known = new Set(pricesIn(supplied).length || /\b(price|cost|fee|charge|tariff)/i.test(supplied) ? numbers(supplied) : []);
  return [...new Set([
    ...pricesIn(text).filter((p) => !known.has(p)).map((p) => `the price ${p}`),
    ...(text.match(EMAIL) ?? []).filter((e) => !given.includes(e.toLowerCase())).map((e) => `the email address ${e}`),
  ])];
}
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
        ...inventedFacts(copy, supplied).map((f) => `"${p.pageId}" states ${f}, which the client did not give; use a [placeholder]`),
        ...[...copy.matchAll(PLACEHOLDER)].map((m) => m[1]!.trim()).filter((f) => !listed.includes(f.toLowerCase())).map((f) => `[${f}] on "${p.pageId}" is not listed in factsNeeded`),
      ];
    }),
  ])];
}

/* -------------------------------------------------------- SEO plan */

/**
 * Types that suit ordinary sites, each with what it cannot do without. FAQPage and HowTo are left out: they earn nothing now.
 * The brief can supply a domain and a location. Nobody supplies the others yet, so those types are never written.
 */
export const STRUCTURED_DATA = {
  WebSite: ["domain"], Organization: [], LocalBusiness: ["location"], Service: [], BreadcrumbList: ["domain"],
  Product: ["price"], Article: ["author", "date"], Event: ["start date", "place"], Person: ["name"],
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
    if (/\[[^\]\n]{2,80}\]/.test(`${p.title} ${p.description}`)) problems.push(`"${p.pageId}" has a [placeholder] in its title or description. Search results would show it, so write it without that fact`);
    for (const f of inventedFacts(`${p.title} ${p.description}`, supplied)) problems.push(`"${p.pageId}" states ${f}, which the client did not give`);
  }
  for (const a of plan.aiAnswers) if (!ids.includes(a.pageId)) problems.push(`An AI question points to "${a.pageId}", which is not a page`);
  return [...new Set(problems)];
}

/* ------------------------------------------------- Files for a build */

/** The address a page is served at. Each page is a folder with an index.html, and servers send "/classes" on to "/classes/". */
export const pageUrl = (domain: string, slug: string) => domain + (slug === "/" ? "/" : `${slug}/`);

export function robotsTxt(allowTraining: boolean, domain: string): string {
  const training = CRAWLERS.filter((c) => c.purpose === "training").map((c) => `User-agent: ${c.agent}`);
  return [
    "# Search engines and AI search may read everything", "User-agent: *", "Allow: /", "",
    ...(allowTraining ? [] : ["# Please do not train AI models on this site", ...training, "Disallow: /", ""]),
    ...(domain ? [`Sitemap: ${domain}/sitemap.xml`, ""] : []),
  ].join("\n");
}

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const unxml = (s: string) => s.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
export const sitemapXml = (plan: SeoPlan, domain: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${plan.pages.map((p) => `  <url><loc>${xml(pageUrl(domain, p.slug))}</loc></url>`).join("\n")}\n</urlset>\n`;

/** The files a site carries for search engines. A sitemap needs full addresses, so without a domain there is none. */
export const seoFiles = (plan: SeoPlan, place: Place): { path: string; text: string }[] => [
  { path: "robots.txt", text: robotsTxt(plan.training.allow, place.domain) },
  ...(place.domain ? [{ path: "sitemap.xml", text: sitemapXml(plan, place.domain) }] : []),
];

/**
 * Structured data for one page, from facts the client gave and nothing else. A type that needs a fact
 * nobody supplied is left out and named in "missing": search engines are never told something made up.
 */
export function structuredData(plan: SeoPlan, pageId: string, businessName: string, place: Place): { graph: Record<string, unknown>[]; missing: { type: StructuredDataType; needs: string[] }[] } {
  const p = plan.pages.find((x) => x.pageId === pageId)!, { domain, location } = place, graph: Record<string, unknown>[] = [], missing: { type: StructuredDataType; needs: string[] }[] = [];
  const given = new Set([...(domain ? ["domain"] : []), ...(location ? ["location"] : [])]), site = domain && { url: pageUrl(domain, "/") };
  for (const type of new Set(p.structuredData)) {
    const needs = STRUCTURED_DATA[type].filter((n) => !given.has(n));
    if (needs.length) { missing.push({ type, needs }); continue; }
    if (type === "BreadcrumbList") {
      const parts = p.slug.split("/").filter(Boolean), slugs = ["/", ...parts.map((_, i) => `/${parts.slice(0, i + 1).join("/")}`)];
      const trail = slugs.flatMap((slug) => plan.pages.find((x) => x.slug === slug) ?? []); // A step without a page of its own is no step.
      if (trail.length > 1) graph.push({ "@type": type, itemListElement: trail.map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.title, item: pageUrl(domain, x.slug) })) });
    } else if (type === "Service") {
      graph.push({ "@type": type, name: p.title, ...(domain && { url: pageUrl(domain, p.slug) }), provider: { "@type": "Organization", name: businessName, ...site } });
    } else graph.push({ "@type": type, name: businessName, ...site, ...(type === "LocalBusiness" && { address: location }) });
  }
  return { graph, missing };
}

/** The head of one page. Without a domain there is no canonical address, because a wrong one is worse than none. */
export function pageHead(plan: SeoPlan, pageId: string, businessName: string, place: Place): string {
  const p = plan.pages.find((x) => x.pageId === pageId)!, { graph } = structuredData(plan, pageId, businessName, place);
  return [
    `<title>${xml(p.title)}</title>`, `<meta name="description" content="${xml(p.description)}">`,
    ...(place.domain ? [`<link rel="canonical" href="${xml(pageUrl(place.domain, p.slug))}">`] : []),
    ...(graph.length ? [`<script type="application/ld+json">\n${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }, null, 2).replaceAll("<", "\\u003c")}\n</script>`] : []),
  ].join("\n");
}

/* ------------------------------------------- Checking finished files */

/** Facts search engines would show as true. No agent may supply them, so finding one means it was made up. */
const NEVER_GIVEN = /^(offers|price|pricerange|lowprice|highprice|aggregaterating|review|ratingvalue|reviewcount|telephone|email|openinghours|openinghoursspecification|geo|author|datepublished|startdate|sameas)$/i;

function* entries(value: unknown): Generator<[string, unknown]> {
  if (Array.isArray(value)) for (const v of value) yield* entries(v);
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { yield [k, v]; yield* entries(v); }
}
/** The rules robots.txt gives one crawler: its own group if it has one, otherwise the group for everyone. */
function rulesFor(robots: string, agent: string): string[] {
  const groups: { agents: string[]; rules: string[] }[] = [];
  for (const line of robots.split(/\r?\n/)) {
    const [, field, value] = /^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*$/i.exec(line) ?? [], last = groups.at(-1);
    if (!field) continue;
    if (field.toLowerCase() !== "user-agent") last?.rules.push(`${field.toLowerCase()} ${value}`);
    else if (last && !last.rules.length) last.agents.push(value!.toLowerCase());
    else groups.push({ agents: [value!.toLowerCase()], rules: [] });
  }
  return (groups.find((g) => g.agents.includes(agent.toLowerCase())) ?? groups.find((g) => g.agents.includes("*")))?.rules ?? [];
}

/** Reads the finished files as a search engine would, and compares them with what the client gave. */
export function seoFileProblems(o: { plan: SeoPlan; place: Place; pages: { pageId: string; name: string; html: string }[]; files: { path: string; text: string }[] }): string[] {
  const { plan, place } = o, out: string[] = [], canonicals: string[] = [], titles: string[] = [];
  for (const p of o.pages) {
    const at = `"${p.name}"`, slug = plan.pages.find((x) => x.pageId === p.pageId)?.slug, head = p.html.slice(0, p.html.indexOf("</head>")).replace(/<style>[\s\S]*?<\/style>/g, "");
    const all = (pattern: RegExp) => [...head.matchAll(pattern)].map((m) => unxml(m[1]!));
    if (slug === undefined) { out.push(`${at} is not in the search plan`); continue; }
    if (/<html\b[^>]*\blang="([^"]*)"/.exec(p.html)?.[1] !== place.language) out.push(`${at} does not say it is in ${place.language}`);
    const title = all(/<title>([^<]*)<\/title>/g), description = all(/<meta name="description" content="([^"]*)">/g), canonical = all(/<link rel="canonical" href="([^"]*)">/g);
    if (title.length !== 1 || !title[0]!.trim()) out.push(`${at} needs one title and has ${title.length}`);
    if (description.length !== 1 || !description[0]!.trim()) out.push(`${at} needs one description and has ${description.length}`);
    if (/<meta name="robots"[^>]*noindex/i.test(head)) out.push(`${at} asks search engines to leave it out`);
    const right = place.domain ? [pageUrl(place.domain, slug)] : [];
    if (canonical.join() !== right.join()) out.push(place.domain ? `${at} names ${canonical.join(" and ") || "no address"} as its address. It should be ${right[0]}` : `${at} names an address, but the brief has no domain`);
    titles.push(...title); canonicals.push(...canonical);
    if (/\sitem(scope|prop|type)\b/i.test(p.html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ""))) out.push(`${at} has structured data that was not made from the brief`);
    for (const [, code] of p.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      let data: unknown;
      try { data = JSON.parse(code!); } catch { out.push(`The structured data of ${at} cannot be read`); continue; }
      for (const [key, value] of entries(data)) {
        if (NEVER_GIVEN.test(key)) out.push(`The structured data of ${at} states "${key}", which nobody supplied`);
        if (key === "address" && (value !== place.location || !value)) out.push(`The structured data of ${at} has an address that is not the one in the brief`);
        if ((key === "url" || key === "item") && !(place.domain && String(value).startsWith(`${place.domain}/`))) out.push(`The structured data of ${at} points to ${String(value)}, which is not on the site's domain`);
        if (typeof value === "string" && /^\[.*\]$/.test(value.trim())) out.push(`The structured data of ${at} still has a gap: ${value}`);
      }
    }
  }
  if (new Set(titles).size !== titles.length) out.push("Two pages have the same title");
  const file = (path: string) => o.files.find((f) => f.path === path)?.text, robots = file("robots.txt"), sitemap = file("sitemap.xml");
  if (robots === undefined) out.push("There is no robots.txt");
  else {
    for (const c of CRAWLERS) {
      const shut = rulesFor(robots, c.agent).includes("disallow /");
      if (c.purpose === "search" && shut) out.push(`robots.txt keeps out ${c.agent}, so the site cannot be found there`);
      if (c.purpose === "training" && shut === plan.training.allow) out.push(`robots.txt does not follow the choice about training for ${c.agent}`);
    }
    const named = [...robots.matchAll(/^Sitemap:\s*(\S+)/gim)].map((m) => m[1]);
    if (named.join() !== (place.domain ? `${place.domain}/sitemap.xml` : "")) out.push("robots.txt does not name the right sitemap");
  }
  if (!place.domain) {
    if (sitemap !== undefined) out.push("There is a sitemap, but the brief has no domain");
  } else if (sitemap === undefined) out.push("There is no sitemap.xml");
  else {
    const listed = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => unxml(m[1]!));
    if (!/^<\?xml [^>]*\?>\s*<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">(\s*<url><loc>[^<]*<\/loc><\/url>)+\s*<\/urlset>\s*$/.test(sitemap)) out.push("sitemap.xml is not well formed");
    if ([...listed].sort().join("\n") !== [...canonicals].sort().join("\n")) out.push("sitemap.xml does not list exactly the addresses of the pages");
  }
  return [...new Set(out)];
}

/** What a person should know about the search files: what is missing because nobody gave it. */
export function seoGaps(plan: SeoPlan, businessName: string, place: Place, pageName: (id: string) => string): string[] {
  const left = plan.pages.flatMap((p) => structuredData(plan, p.pageId, businessName, place).missing.map((m) => `${m.type} on "${pageName(p.pageId)}" (needs ${m.needs.join(" and ")})`));
  const latin = new Intl.Locale(place.language).maximize().script === "Latn";
  return [
    ...(place.domain ? [] : ["The brief has no domain, so the pages have no canonical address and there is no sitemap. Add the domain to the brief"]),
    ...(left.length ? [`Left out of the structured data because nobody supplied the facts: ${left.join(", ")}`] : []),
    ...(latin ? [] : [`The typefaces hold Latin letters only, so ${languageName(place.language)} is shown in the visitor's own typeface`]),
  ];
}
