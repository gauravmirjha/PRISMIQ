import { z } from "zod";
import type { Direction, Ux } from "./design";
import type { Place } from "./brief";
import { inventedFacts, type ContentPlan, type SeoPlan } from "./seo";
import { SEVERITIES, serious, VERDICTS, type Ticket } from "./ticket";

/** What the Frontend Builder writes. The code adds the head, fonts and security rules. */
export const siteBundleSchema = z.object({
  idea: z.string().describe("One sentence: what makes this site unlike any other"),
  css: z.string().describe("All styles for every page, without font files or imports"),
  js: z.string().describe("Plain JavaScript for every page, or an empty string"),
  scenes: z.array(z.object({ pageId: z.string(), js: z.string().describe("One ES module for this page. It may import from kit, three, cannon-es and planck") })).describe("Scripts that need 3D, physics, shaders or scroll control. At most one per page. An empty list if none"),
  header: z.string().describe("HTML shown at the top of every page"),
  footer: z.string().describe("HTML shown at the end of every page"),
  pages: z.array(z.object({ pageId: z.string(), main: z.string().describe("HTML inside <main> for this page") })).min(1),
  notes: z.array(z.string()).describe("What the client still has to supply or decide"),
});
export type SiteBundle = z.infer<typeof siteBundleSchema>;

/** Small, exact corrections. Rewriting a whole site to change one line costs more and breaks more. */
const partName = z.string().describe('"css", "js", "header", "footer", "main:<pageId>" or "scene:<pageId>"');
export const siteChangesSchema = z.object({
  edits: z.array(z.object({ part: partName, find: z.string().min(1).describe("Exact text that occurs once in that part"), replace: z.string() })),
  rewrites: z.array(z.object({ part: partName, content: z.string() })).describe("Only for a part that changes almost completely, or a scene that is new"),
  did: z.array(z.string()).describe("What was changed, one line each"),
  solves: z.array(z.string()).describe("The ids of the tickets these changes solve. An empty list if there were no tickets"),
});
export type SiteChanges = z.infer<typeof siteChangesSchema>;

/** Applies corrections to a copy. Anything that cannot be placed exactly is reported, never guessed. */
export function applyChanges(bundle: SiteBundle, changes: SiteChanges): { bundle: SiteBundle; problems: string[] } {
  const b = structuredClone(bundle), problems: string[] = [];
  b.scenes ??= []; // Sites built before scenes existed.
  const slot = (part: string, create = false): { get: () => string; set: (v: string) => void } | null => {
    if (part === "css" || part === "js" || part === "header" || part === "footer") return { get: () => b[part], set: (v) => { b[part] = v; } };
    const [kind, id] = part.split(":");
    if (kind === "main") { const p = b.pages.find((x) => x.pageId === id); return p ? { get: () => p.main, set: (v) => { p.main = v; } } : null; }
    if (kind !== "scene" || !b.pages.some((p) => p.pageId === id)) return null;
    let s = b.scenes.find((x) => x.pageId === id);
    if (!s && create) b.scenes.push((s = { pageId: id!, js: "" }));
    return s ? { get: () => s.js, set: (v) => { s.js = v; } } : null;
  };
  for (const r of changes.rewrites) { const at = slot(r.part, true); if (at) at.set(r.content); else problems.push(`There is no part called "${r.part}"`); }
  for (const e of changes.edits) {
    const at = slot(e.part);
    if (!at) { problems.push(`There is no part called "${e.part}"`); continue; }
    const pieces = at.get().split(e.find);
    if (pieces.length !== 2) problems.push(`In ${e.part}, this text occurs ${pieces.length - 1} times and must occur once: ${e.find.slice(0, 90)}`);
    else at.set(pieces.join(e.replace));
  }
  b.scenes = b.scenes.filter((s) => s.js.trim());
  return { bundle: b, problems };
}

/** A free picture chosen for this site. Pages refer to it as picture:id. */
export interface SitePicture {
  id: string;
  shows: string;
  width: number;
  height: number;
  key: string;
  credit: { title: string; author: string; license: string; page: string };
}

/** What an independent critic says after looking at the screenshots. */
const mark = z.number().int().min(1).max(5);
export const siteReviewSchema = z.object({
  first_impression: z.string().describe("Two honest sentences, as a design director seeing it for the first time"),
  pages: z.array(z.object({ pageId: z.string(), seen: z.string().describe("What you saw on this page, in one sentence") })).describe("One line for every page you were shown, so none is passed over"),
  marks: z.object({ relevance: mark.describe("Does the picture show what this business does and what its words say, or could it stand on any site?"), idea: mark, craft: mark, type: mark, composition: mark, picture: mark, phone: mark }).describe("3 is acceptable, 4 is good enough to show a client, 5 is rare"),
  looks_generated: z.object({ yes: z.boolean(), because: z.string() }),
  faults: z.array(z.object({
    page: z.string().describe("The id of the page where it is seen best"),
    where: z.string().describe("Page, size and place, such as: home at 390 px, second screen"),
    part: z.string().describe("The part it belongs to, copied exactly from the list of parts"),
    seen: z.string().describe("What is visibly wrong"), fix: z.string().describe("The exact change that would solve it"),
    severity: z.enum(SEVERITIES).describe("critical: cannot be used. high: broken, unreadable or looks generated. medium: noticeable. low: polish"),
    screenshots: z.array(z.number().int()).describe("The numbers of the screenshots that show it"),
  })).max(12),
  earlier: z.array(z.object({
    id: z.string(), verdict: z.enum(VERDICTS).describe("solved: you looked at the place and the fault is gone. still_there: you can still see it. cannot_tell: the screenshots do not show it clearly"),
    seen: z.string().describe("What you see there now"), screenshots: z.array(z.number().int()).describe("The numbers of the screenshots you judged it by"),
  })).describe("One answer for every earlier ticket you were given. An empty list if there were none"),
  keep: z.array(z.string()).describe("What works and must not be lost"),
});
export type SiteReview = z.infer<typeof siteReviewSchema>;
/** The review as it is kept. "site" is the version that was looked at, so a later change is never taken for reviewed. */
export type SavedReview = SiteReview & { site: string };
/** Tells what a visitor sees in one version of a site from another. Every attempt stores its files under a name of its own. */
export const siteVersion = (site: Pick<BuiltSite, "pages" | "looks">) => site.looks ?? site.pages[0]?.key ?? "";

type Shot = NonNullable<BuiltSite["shots"]>[number];
/** The screenshots of one page. A label starts with the page's file, as the test browser wrote it. */
export const shotsOf = <T extends { label: string }>(shots: readonly T[], path: string) => shots.filter((s) => s.label.startsWith(`${path} at `));

/**
 * Splits the screenshots so that every page is looked at, and each page is seen whole.
 * One model call can only take so many pictures; pages that do not fit get a call of their own.
 */
export function reviewGroups(site: Pick<BuiltSite, "pages" | "shots">, max: number): { groups: { pages: string[]; shots: Shot[] }[]; unseen: string[] } {
  const groups: { pages: string[]; shots: Shot[] }[] = [], unseen: string[] = [];
  for (const p of site.pages) {
    const shots = shotsOf(site.shots ?? [], p.path), last = groups.at(-1);
    if (!shots.length) unseen.push(p.pageId);
    else if (last && last.shots.length + shots.length <= max) { last.pages.push(p.pageId); last.shots.push(...shots); }
    else groups.push({ pages: [p.pageId], shots });
  }
  return { groups, unseen };
}

/** What a reviewer passed over: a page, or a ticket it was asked about. */
export const reviewGaps = (r: SiteReview, asked: { pages: readonly string[]; tickets: readonly string[] }): string[] => [
  ...asked.pages.filter((id) => !r.pages.some((p) => p.pageId === id)).map((id) => `The page "${id}" is missing from "pages". Look at its screenshots and say what you saw`),
  ...asked.tickets.filter((id) => !r.earlier.some((t) => t.id === id)).map((id) => `The ticket ${id} is missing from "earlier". Look for it and give a verdict`),
];

/** One review out of several. The weakest page decides each mark, so a good home page cannot hide a poor one. */
export function joinReviews(parts: readonly SiteReview[]): SiteReview {
  const [first] = parts;
  if (!first) throw new Error("There is no review to join");
  const names = Object.keys(first.marks) as (keyof SiteReview["marks"])[];
  return {
    first_impression: parts.map((p) => p.first_impression).join(" "), pages: parts.flatMap((p) => p.pages),
    marks: Object.fromEntries(names.map((n) => [n, Math.min(...parts.map((p) => p.marks[n]))])) as SiteReview["marks"],
    looks_generated: parts.find((p) => p.looks_generated.yes)?.looks_generated ?? first.looks_generated,
    faults: parts.flatMap((p) => p.faults).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)),
    earlier: parts.flatMap((p) => p.earlier), keep: [...new Set(parts.flatMap((p) => p.keep))],
  };
}

export const reviewPasses = (r: SiteReview) => !r.looks_generated.yes && Object.values(r.marks).every((m) => m >= 4) && !r.faults.some((f) => serious(f.severity));

/** Whether a site may be handed to the client. "blocks" must be empty; "warnings" are for a person to weigh. */
export interface Delivery { ready: boolean; blocks: string[]; warnings: string[] }

/** What must be true before a site is delivered, judged only from what was recorded. */
export function deliveryProblems({ site, review, tickets }: { site?: BuiltSite; review?: SavedReview; tickets: readonly Ticket[] }): Delivery {
  if (!site?.pages.length) return { ready: false, blocks: ["There is no finished site"], warnings: [] };
  const blocks: string[] = [], left = tickets.filter((t) => t.status !== "closed");
  if (!review) blocks.push("Nobody has reviewed the site");
  else if (review.site !== siteVersion(site)) blocks.push("The site was changed after its last review");
  else for (const p of site.pages) if (!review.pages.some((x) => x.pageId === p.pageId)) blocks.push(`The page "${p.name}" was not reviewed`);
  for (const t of left) if (t.severity === "critical") blocks.push(`Critical fault ${t.id} is not solved. ${t.where}: ${t.seen}`);
  const high = left.filter((t) => t.severity === "high"), rest = left.length - high.length - left.filter((t) => t.severity === "critical").length;
  const warnings = [
    ...high.map((t) => `Serious fault ${t.id} is not solved. ${t.where}: ${t.seen}`),
    ...(rest ? [`${rest} smaller ${rest === 1 ? "fault is" : "faults are"} not solved`] : []),
    ...(site.defects.length ? [`The test browser still finds ${site.defects.length} ${site.defects.length === 1 ? "fault" : "faults"}`] : []),
  ];
  return { ready: !blocks.length, blocks, warnings };
}

export interface SitePlan {
  name: string;
  ux: Ux;
  direction: Direction;
  content: ContentPlan;
  seo: SeoPlan;
  /** Everything the client told us, for checking numbers. */
  supplied: string;
  /** The domain, language and location of the newest brief. */
  place: Place;
}
/** The "site" artifact. Pages are kept in file storage. */
export interface BuiltSite {
  idea: string;
  notes: string[];
  pages: { pageId: string; name: string; path: string; key: string }[];
  defects: string[];
  checks: string[];
  /** Absent on sites built before pictures and screenshots were kept. */
  shots?: { label: string; width: number; key: string }[];
  pictures?: SitePicture[];
  /** robots.txt and sitemap.xml, once the site is finished, and what they and the page heads were made from. */
  files?: { path: string; key: string }[];
  place?: Place;
  /** The version this one looks exactly like. Finishing changes only what search engines read. */
  looks?: string;
}

export const pagePath = (slug: string) => (slug === "/" ? "index.html" : `${slug.slice(1)}/index.html`);

const visibleText = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&#?\w+;/g, " ");
const numbers = (s: string) => s.match(/\d+(?:[.,:]\d+)*/g) ?? [];
const FORBIDDEN_HTML: [RegExp, string][] = [
  [/<(script|style|iframe|object|embed|base|meta|link|title|html|head|body|main)\b/i, "contains a tag the code adds itself or does not allow"],
  [/<(video|audio|source|picture)\b/i, "uses a media tag that is not available; use img with picture:<id>, canvas or inline SVG"],
  [/\son[a-z]+\s*=/i, "has an inline event handler; attach it in js"],
  [/javascript:/i, "has a javascript: address"],
  [/\sitem(scope|prop|type)\b/i, "has structured data in the HTML; the code writes it from the brief"],
];
const FORBIDDEN_JS = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|eval|Function|localStorage|sessionStorage|indexedDB)\b|\bdocument\.(cookie|write)|\bimport\s*\(/;

/** Everything that can be judged without opening the pages. */
export function siteProblems(b: SiteBundle, plan: SitePlan, pictures: readonly string[] = []): string[] {
  const out: string[] = [], have = new Set(pictures), scenes = b.scenes ?? [];
  const ids = b.pages.map((p) => p.pageId);
  for (const p of plan.ux.sitemap) if (ids.filter((i) => i === p.id).length !== 1) out.push(`The page "${p.id}" must appear exactly once`);
  for (const i of ids) if (!plan.ux.sitemap.some((p) => p.id === i)) out.push(`"${i}" is not in the page plan`);

  const slugs = new Set(plan.seo.pages.map((p) => p.slug));
  const allowed = new Set(numbers(plan.supplied + JSON.stringify(plan.content)));
  const digits = (s: string) => s.replace(/\D/g, ""), told = plan.supplied.toLowerCase(), toldDigits = digits(told);
  /** An email address or phone number from the brief, or a gap that is still marked as one. */
  const given = (to: string) => /\[|%5b/i.test(to) || (to.includes("@") ? told.includes(decodeURIComponent(to).toLowerCase()) : digits(to).length > 4 && toldDigits.includes(digits(to).slice(-9)));
  const parts: [string, string][] = [["header", b.header], ["footer", b.footer], ...b.pages.map((p): [string, string] => [p.pageId, p.main])];
  for (const [where, html] of parts) {
    for (const [pattern, why] of FORBIDDEN_HTML) if (pattern.test(html)) out.push(`"${where}" ${why}`);
    for (const [, href] of html.matchAll(/\bhref\s*=\s*["']([^"']*)["']/gi)) {
      if (!/^(#|tel:|mailto:)/.test(href!) && !slugs.has(href!.split("#")[0]!)) out.push(`"${where}" links to ${href}, which is not a page. Use the exact addresses from the search plan`);
    }
    for (const f of inventedFacts(visibleText(html), plan.supplied)) out.push(`"${where}" shows ${f}, which the client did not give`);
    for (const [, to] of html.matchAll(/\bhref\s*=\s*["'](?:mailto:|tel:)([^"'?]*)/gi)) if (!given(to!)) out.push(`"${where}" links to ${to}, which the client did not give`);
    for (const n of numbers(visibleText(html))) if (!allowed.has(n) && n.length > 1) out.push(`"${where}" shows the number ${n}, which is not in the approved words`);
  }
  for (const [where, html] of parts) for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    const src = /\bsrc\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? "";
    if (!src.startsWith("picture:") || !have.has(src.slice(8))) out.push(`"${where}" shows the picture "${src}", which does not exist. ${have.size ? `Available: ${[...have].map((h) => `picture:${h}`).join(", ")}` : "There are none, so use a scene, a drawing or type"}`);
    if (!/\balt\s*=/.test(tag)) out.push(`"${where}" has a picture without an alt text`);
  }
  for (const s of scenes) if (!ids.includes(s.pageId)) out.push(`A scene belongs to "${s.pageId}", which is not a page`);
  if (new Set(scenes.map((s) => s.pageId)).size !== scenes.length) out.push("A page has two scenes; join them into one");
  for (const p of b.pages) {
    const count = (p.main.match(/<h1\b/gi) ?? []).length;
    if (count !== 1) out.push(`"${p.pageId}" has ${count} h1 headings and needs one`);
  }
  const home = plan.ux.sitemap.find((p) => p.parentId === null)?.id;
  const action = plan.ux.navigation.action.toLowerCase();
  const opening = b.pages.find((p) => p.pageId === home)?.main ?? "";
  if (!visibleText(opening).replace(/\s+/g, " ").toLowerCase().includes(action)) out.push(`The home page never offers the main action, "${plan.ux.navigation.action}"`);

  if (/@import|@font-face/i.test(b.css)) out.push("The css imports files or fonts; the code adds the fonts");
  if (/url\(\s*["']?(?!#|data:image\/svg|picture:)/i.test(b.css)) out.push("The css loads a file; only picture:<id> and inline SVG data are available");
  if (/<\/(style|script)/i.test(b.css + b.js + scenes.map((s) => s.js).join(""))) out.push("The css or js closes its own tag");
  const { display, text } = plan.direction.concept.tokens.type;
  for (const f of new Set([display, text])) if (!b.css.includes(`${f} Variable`)) out.push(`The css never uses the approved typeface "${f} Variable"`);
  for (const [m] of b.css.matchAll(/picture:([a-z0-9-]+)/g)) if (!have.has(m.slice(8))) out.push(`The css uses ${m}, which does not exist`);
  for (const [name, code] of [["js", b.js], ...scenes.map((s) => [`scene for ${s.pageId}`, s.js])] as [string, string][]) {
    const banned = FORBIDDEN_JS.exec(code);
    if (banned) out.push(`The ${name} uses ${banned[0]}, which is not allowed`);
  }
  if (/@keyframes|transition|animation/.test(b.css) || /requestAnimationFrame|\.animate\(/.test(b.js)) {
    if (!/prefers-reduced-motion/.test(b.css + b.js)) out.push("There is movement but no reduced-motion version");
  }
  return [...new Set(out)];
}
