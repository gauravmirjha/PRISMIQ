import { z } from "zod";
import { MEDIA, type Medium } from "./design";
import { siteBundleSchema, siteProblems, type SiteBundle, type SitePicture, type SitePlan } from "./site";

/** One master for each kind of design. A project calls in only the one its direction needs. */
export const genreAgent = (medium: Medium) => `genre-${medium}`;
export const GENRE_AGENTS = (Object.keys(MEDIA) as Medium[]).map(genreAgent);
/** These kinds of opening are drawn by a script. The others may be. */
const NEEDS_SCENE: readonly Medium[] = ["scene", "physics", "journey", "shader"];

const slug = z.string().regex(/^[a-z][a-z0-9-]{1,30}$/, "Use lowercase letters, digits and hyphens");

/** What the Picture Master hands over. */
export interface PictureSet { pictures: SitePicture[] }

/** What the Structure Master hands over: the frame every other master works inside. */
export const structureSchema = z.object({
  css: z.string().describe("The shared styles: custom properties, type scale, grid, header, footer, buttons, fields, plates and section grounds"),
  header: z.string().describe("HTML shown at the top of every page, starting with the skip link"),
  footer: z.string().describe("HTML shown at the end of every page"),
  pages: z.array(z.object({
    pageId: z.string(),
    sections: z.array(z.object({
      id: slug.describe("The id of the section element, used once on its page"),
      job: z.string().describe("What a visitor gets from it"),
      ground: z.string().describe("Its background: colour, picture or scene"),
      layout: z.string().describe("Columns, sizes and positions on a computer"),
      phone: z.string().describe("How it is composed on a phone, not only that it stacks"),
      words: z.string().describe("Which approved headings and copy it uses"),
    })).min(1),
  })).min(1),
  opening: z.string().describe("Where the words sit and which area stays clear for the big moment, at 1440 and at 390 px"),
  sample: z.string().describe("The second section of the home page, finished: its complete section element with the approved words. It is judged together with the opening before anything else is built"),
});
export type Structure = z.infer<typeof structureSchema>;

/** What a Genre Master hands over: the first section of the home page, finished. */
export const openingSchema = z.object({
  html: z.string().describe("The whole first section of the home page, and only that section element"),
  css: z.string().describe("Its styles. Every selector begins with the section's id"),
  scene: z.string().describe("One ES module for the home page, or an empty string"),
  still: z.string().describe("What people see without scripts or with reduced motion"),
  forTheStitcher: z.array(z.string()).describe("What the rest of the page has to respect"),
});
export type Opening = z.infer<typeof openingSchema>;

/** What the Motion Master hands over: how everything after the opening responds. */
export const motionSchema = z.object({
  js: z.string().describe("Plain JavaScript that finds elements by data-move, or an empty string"),
  css: z.string().describe("Its styles, with a prefers-reduced-motion version, or an empty string"),
  hooks: z.array(z.object({
    pageId: z.string(), sectionId: z.string(), name: slug.describe("The value of data-move"),
    markup: z.string().describe("The elements and attributes the script expects inside"),
    does: z.string().describe("What moves, when, and what it tells the visitor"),
  })).max(6),
});
export type Motion = z.infer<typeof motionSchema>;
export const NO_MOTION: Motion = { js: "", css: "", hooks: [] };

export interface Team { structure: Structure; opening: Opening; motion: Motion }

/** What the stitcher writes: everything between the masters' parts. */
export const OPENING_MARK = "<!--opening-->";
export const stitchSchema = siteBundleSchema.omit({ header: true, footer: true });
export type Stitch = z.infer<typeof stitchSchema>;

export const homeId = (plan: SitePlan) => plan.ux.sitemap.find((p) => p.parentId === null)!.id;
export const openingId = (plan: SitePlan, s: Structure) => s.pages.find((p) => p.pageId === homeId(plan))?.sections[0]?.id ?? "";

/** Each script keeps its names to itself, so two masters can both have a variable called "box". */
const sealed = (js: string) => (js.trim() ? `(() => {\n${js.trim()}\n})();` : "");
const join = (...parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join("\n");

/** Puts the parts together by code, so nobody retypes another master's work. Later styles win. */
export function stitch(plan: SitePlan, team: Team, rest: Stitch): SiteBundle {
  const home = homeId(plan), { structure, opening, motion } = team;
  return {
    ...rest, header: structure.header, footer: structure.footer,
    css: join(structure.css, rest.css, opening.css, motion.css),
    js: join(sealed(rest.js), sealed(motion.js)),
    scenes: [...(rest.scenes ?? []).filter((s) => s.pageId !== home || !opening.scene.trim()), ...(opening.scene.trim() ? [{ pageId: home, js: opening.scene }] : [])],
    // A function, because "$&" in the markup would otherwise be read as a pattern.
    pages: rest.pages.map((p) => (p.pageId === home ? { ...p, main: p.main.replace(OPENING_MARK, () => opening.html) } : p)),
  };
}

/** The masters' parts on otherwise empty pages, so each can be tested before the rest exists. */
export function draft(plan: SitePlan, structure: Structure, opening?: Opening): SiteBundle {
  const stand: Opening = { html: `<section id="${openingId(plan, structure)}"><h1>Opening</h1><p>${plan.ux.navigation.action}</p></section>`, css: "", scene: "", still: "", forTheStitcher: [] };
  return stitch(plan, { structure, opening: opening ?? stand, motion: NO_MOTION }, {
    idea: "", css: "", js: "", scenes: [], notes: [],
    // Structures made before there was a sample have none.
    pages: plan.ux.sitemap.map((p) => ({ pageId: p.id, main: p.id === homeId(plan) ? `${OPENING_MARK}\n${structure.sample ?? ""}` : "<h1>Page</h1>" })),
  });
}

const hasId = (html: string, id: string) => new RegExp(`\\sid\\s*=\\s*["']${id}["']`).test(html);
const hasMove = (html: string, name: string) => new RegExp(`\\sdata-move\\s*=\\s*["']${name}["']`).test(html);

export function structureProblems(s: Structure, plan: SitePlan, pictures: readonly string[]): string[] {
  const out: string[] = [], planned = plan.ux.sitemap.map((p) => p.id);
  for (const id of planned) if (s.pages.filter((p) => p.pageId === id).length !== 1) out.push(`The page "${id}" must be laid out exactly once`);
  for (const p of s.pages) {
    if (!planned.includes(p.pageId)) out.push(`"${p.pageId}" is not in the page plan`);
    if (new Set(p.sections.map((x) => x.id)).size !== p.sections.length) out.push(`Two sections of "${p.pageId}" share an id`);
  }
  const second = s.pages.find((p) => p.pageId === homeId(plan))?.sections[1]?.id;
  if (second && !hasId(s.sample, second)) out.push(`The sample must be the section with id="${second}"`);
  return out.length ? out : siteProblems(draft(plan, s), plan, pictures);
}

export function openingProblems(o: Opening, plan: SitePlan, s: Structure, medium: Medium, pictures: readonly string[]): string[] {
  const out: string[] = [], id = openingId(plan, s);
  if (!hasId(o.html, id)) out.push(`The opening must be the section with id="${id}"`);
  if (NEEDS_SCENE.includes(medium) && !o.scene.trim()) out.push(`The direction is "${MEDIA[medium]}", so the opening needs a scene`);
  if (o.scene.trim() && !/<canvas\b/i.test(o.html)) out.push("There is a scene but no canvas for it");
  return [...out, ...siteProblems(draft(plan, s, o), plan, pictures)];
}

export function motionProblems(m: Motion, plan: SitePlan, s: Structure, pictures: readonly string[]): string[] {
  const out: string[] = [];
  for (const h of m.hooks) {
    const page = s.pages.find((p) => p.pageId === h.pageId);
    if (!page?.sections.some((x) => x.id === h.sectionId)) out.push(`"${h.name}" belongs to ${h.pageId}/${h.sectionId}, which is not in the structure`);
    else if (h.pageId === homeId(plan) && h.sectionId === openingId(plan, s)) out.push(`"${h.name}" is in the opening, which belongs to the Genre Master`);
    if (!(m.js + m.css).includes(h.name)) out.push(`Nothing in the js or css uses "${h.name}"`);
  }
  if (new Set(m.hooks.map((h) => h.name)).size !== m.hooks.length) out.push("Two movements share a name");
  if ((m.js.trim() || m.css.trim()) && !m.hooks.length) out.push("There is movement, but no hook says where it belongs");
  const b = draft(plan, s);
  return [...out, ...siteProblems({ ...b, js: m.js, css: join(b.css, m.css) }, plan, pictures)];
}

/** Every part a fault can belong to: the opening, one section, or what all pages share. */
export const partsOf = (plan: SitePlan, s: Structure) => ["opening", "shared", ...s.pages.flatMap((p) => p.sections.map((x) => `${p.pageId}/${x.id}`)).filter((x) => x !== `${homeId(plan)}/${openingId(plan, s)}`)];

/** The opening as a site of one page, so exact edits work on it like on any other part. */
export const openingAsSite = (home: string, o: Opening): SiteBundle => ({
  idea: "", css: o.css, js: "", scenes: o.scene.trim() ? [{ pageId: home, js: o.scene }] : [], header: "", footer: "", pages: [{ pageId: home, main: o.html }], notes: [],
});
export const openingFromSite = (o: Opening, b: SiteBundle): Opening => ({ ...o, html: b.pages[0]!.main, css: b.css, scene: b.scenes[0]?.js ?? "" });

/** What only shows once the parts are joined: a missing seam. The site's own rules are checked as well. */
export function stitchProblems(rest: Stitch, plan: SitePlan, team: Team): string[] {
  const out: string[] = [], home = homeId(plan), first = openingId(plan, team.structure);
  const mainOf = (id: string) => rest.pages.find((p) => p.pageId === id)?.main ?? "";
  if (mainOf(home).split(OPENING_MARK).length !== 2) out.push(`The home page must contain ${OPENING_MARK} exactly once, where the finished opening goes`);
  if (hasId(mainOf(home), first)) out.push(`The opening "${first}" is already made. Do not write it again`);
  if (team.opening.scene.trim() && rest.scenes?.some((s) => s.pageId === home)) out.push("The home page already has its scene from the Genre Master");
  for (const p of team.structure.pages) for (const s of p.sections) {
    if (!(p.pageId === home && s.id === first) && !hasId(mainOf(p.pageId), s.id)) out.push(`The section "${s.id}" is missing from "${p.pageId}"`);
  }
  for (const h of team.motion.hooks) if (!hasMove(mainOf(h.pageId), h.name)) out.push(`"${h.pageId}" has no element with data-move="${h.name}", so that movement cannot work`);
  return out;
}
