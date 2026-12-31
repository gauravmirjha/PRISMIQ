import { OPENING_MARK } from "@prismiq/schemas";
import type { Concept, ConceptSet, ContentPlan, KnowledgeSet, Motion, Opening, Requirements, ResearchSynthesis, SeoPlan, SiteBundle, SitePlan, SiteReview, Stitch, Structure, Ux } from "@prismiq/schemas";

// Written by hand for tests, about an invented pottery studio. Not output from any model.
export const REQUIREMENTS: Requirements = {
  summary: "A site where a harbour pottery studio sells kiln openings and fills its evening classes.",
  audience: [{ group: "Local beginners", needs: ["See when a class has room"] }],
  pages: [{ name: "Home", purpose: "Show what is happening this week", mustInclude: ["Next kiln opening"] }],
  functional: ["Book a class"], constraints: [], researchQuestions: ["How do studios show availability?"], searchQueries: [],
  assumptions: ["Classes run weekly"], openQuestions: [],
};
export const SYNTHESIS: ResearchSynthesis = {
  overview: "The studio inspected leads with its timetable and lets the work speak for itself.",
  patterns: [{ name: "Timetable first", observation: "Dates appear before any story.", whyItMatters: "People arrive to book.", sourceIds: ["S1"], confidence: "low" }],
  principles: [{ principle: "Lead with availability", application: "Open with this week's places.", sourceIds: ["S1"], confidence: "medium" }],
  conflicts: [], avoid: [{ habit: "Warm cream and terracotta", reason: "Every pottery site has it." }], uncertainties: ["Only one site was read"],
};
export const UX: Ux = {
  userNeeds: [{ audience: "Beginners", need: "Know which class suits them", evidence: "Requirements" }, { audience: "Collectors", need: "Hear when a kiln opens", evidence: "S1" }],
  sitemap: [
    { id: "home", name: "Home", purpose: "What is happening this week", parentId: null },
    { id: "classes", name: "Classes", purpose: "Choose and book a class", parentId: null },
    { id: "class", name: "One class", purpose: "Everything needed before booking", parentId: "classes" },
    { id: "kiln", name: "Kiln openings", purpose: "Buy from the latest firing", parentId: null },
  ],
  navigation: { primary: ["classes", "kiln"], action: "Book a class" },
  flows: [{ name: "First class", goal: "A beginner books a Tuesday evening", steps: [{ pageId: "home", does: "Sees two places left on Tuesday" }, { pageId: "class", does: "Checks what to bring, then books" }] }],
  wireframes: [
    { pageId: "home", sections: [
      { name: "This week", job: "Show places left, by day", layout: "list", elements: ["heading", "list", "action"] },
      { name: "From the kiln", job: "Show the latest pieces", layout: "grid", elements: ["heading", "image", "text"] },
      { name: "The studio", job: "Say where it is and who teaches", layout: "split", elements: ["heading", "text", "image"] }] },
    { pageId: "classes", sections: [
      { name: "Find a class", job: "Narrow by day and level", layout: "form", elements: ["heading", "form"] },
      { name: "Timetable", job: "Compare every class", layout: "table", elements: ["heading", "list"] }] },
    { pageId: "class", sections: [
      { name: "The class", job: "Answer the first questions", layout: "split-reversed", elements: ["heading", "text", "action", "image"] },
      { name: "What to bring", job: "Remove last doubts", layout: "columns", elements: ["heading", "text"] }] },
    { pageId: "kiln", sections: [
      { name: "Next opening", job: "Give the date", layout: "statement", elements: ["heading", "text", "action"] },
      { name: "The firing", job: "Show each piece", layout: "media", elements: ["image", "text"] },
      { name: "Hear first", job: "Collect an email", layout: "band", elements: ["text", "form"] }] },
  ],
  interactions: ["Choosing a day updates the list without a reload"], accessibility: ["Places left is written, not only coloured"],
  acceptance: ["Can a visitor see this week's places without scrolling?"], uncertainties: ["Whether pieces are sold online"],
};

const items = [
  { title: "Tuesday throwing", detail: "Six wheels, two places left" }, { title: "Hand building", detail: "Saturday mornings, no experience needed" },
  { title: "Glaze night", detail: "Bring a bisque piece, leave with colour" }, { title: "Kiln opening", detail: "The first Sunday of every month" },
];
const shared = { audienceFit: "Beginners who want to book and collectors who want to look.", threeD: "None. The real pieces are better than a model of one.", evidence: [{ sourceId: "S1", takeaway: "Dates come before the story" }] };
export const CONCEPTS: ConceptSet = {
  concepts: [
    { ...shared, key: "A", name: "Kiln log", shows: "Which classes and pieces there are this week", moment: { what: "The log fills in as classes sell out", without: "This week's places, in order, with a button" }, scores: { clear: 5, fitting: 4, distinctive: 3, buildable: 5 }, thesis: "The site is the studio's logbook, open at this week's page.", brandFit: "The studio already runs on a paper log by the kiln.",
      medium: "tool", composition: "index", layoutPrinciples: ["Every page opens with a dated list", "Pictures sit beside entries, never above them"],
      imagery: "Plain daylight photographs of single pieces on the workbench", motion: "Entries mark themselves full as places go",
      opening: { headline: "What the kiln is doing this week", support: "Classes, firings and openings at the harbour, written up every Monday.", action: "Book a class", items },
      sections: [{ name: "The firing record", idea: "Temperature and hours beside each piece" }, { name: "Who is teaching", idea: "Initials, as in the log" }], risks: ["Reads as plain if the photographs are weak"],
      tokens: { color: { canvas: "#dce9e4", surface: "#eef5f2", ink: "#10261f", inkSoft: "#3f5a51", accent: "#1b3fae", accentInk: "#ffffff", line: "#9db8ae" },
        type: { display: "Bricolage Grotesque", text: "Hanken Grotesk", displayWeight: 600, displayTracking: -0.03, displayLeading: 1, baseSize: 17, ratio: 1.33 },
        space: { unit: 6, section: 96 }, grid: { columns: 12, maxWidth: 1280, gutter: 24 }, shape: { radius: 0, border: 1, shadow: "none" }, motion: { energy: "restrained", duration: 220, easing: "ease-out" } } },
    { ...shared, key: "B", name: "Harbour signal", shows: "Which classes and pieces there are this week", moment: { what: "A departure board that changes over", without: "One large line saying what is free" }, scores: { clear: 4, fitting: 3, distinctive: 4, buildable: 4 }, thesis: "Class times shouted like ferry departures.", brandFit: "The studio stands on the quay and people walk past it.",
      medium: "type", composition: "poster", layoutPrinciples: ["One message to a screen", "Type runs to the edges"],
      imagery: "Hands and wet clay, very close, high contrast", motion: "Headlines change over like a departure board",
      opening: { headline: "Two wheels free on Tuesday", support: "Evening throwing on the quay. Come as you are, wear something old.", action: "Book a class", items },
      sections: [{ name: "Departures", idea: "The week as a board of times" }, { name: "Find the door", idea: "A map drawn from the ferry steps" }], risks: ["Loud for collectors looking at quiet work", "Needs short copy, always"],
      tokens: { color: { canvas: "#14213d", surface: "#1f2f52", ink: "#f4f6fb", inkSoft: "#b9c4dd", accent: "#ffc21a", accentInk: "#14213d", line: "#42557f" },
        type: { display: "Big Shoulders", text: "Archivo", displayWeight: 850, displayTracking: -0.01, displayLeading: 0.88, baseSize: 18, ratio: 1.5 },
        space: { unit: 8, section: 140 }, grid: { columns: 6, maxWidth: 1600, gutter: 32 }, shape: { radius: 0, border: 4, shadow: "hard" }, motion: { energy: "expressive", duration: 480, easing: "spring" } } },
    { ...shared, key: "C", name: "One shelf", shows: "Which classes and pieces there are this week", moment: { what: "One bowl turning slowly in side light", without: "A still photograph and two plain captions" }, scores: { clear: 2, fitting: 4, distinctive: 4, buildable: 3 }, thesis: "A single pot on a single shelf, with everything else in the margins.", brandFit: "The work is quiet, and so is the room it is made in.",
      medium: "photograph", composition: "stage", layoutPrinciples: ["One object to a screen", "Captions around the piece, never over it"],
      imagery: "One glazed bowl on a pale shelf, soft side light", motion: "None beyond a slow change between pieces",
      opening: { headline: "Pots made slowly, beside the sea", support: "See the latest firing, or come and make something yourself.", action: "Book a class", items },
      sections: [{ name: "The shelf", idea: "Walk along one long shelf of pieces" }, { name: "Make one", idea: "Classes shown by what you would take home" }], risks: ["Classes could be missed", "Depends on one excellent photograph"],
      tokens: { color: { canvas: "#f3f3f5", surface: "#ffffff", ink: "#25222b", inkSoft: "#5d5868", accent: "#5b2a4e", accentInk: "#ffffff", line: "#cfccd6" },
        type: { display: "Newsreader", text: "Instrument Sans", displayWeight: 350, displayTracking: -0.02, displayLeading: 1.06, baseSize: 17, ratio: 1.4 },
        space: { unit: 8, section: 190 }, grid: { columns: 12, maxWidth: 1200, gutter: 40 }, shape: { radius: 14, border: 0, shadow: "soft" }, motion: { energy: "still", duration: 0, easing: "linear" } } },
  ] satisfies Concept[],
  recommendation: { key: "A", reason: "It puts this week's places first, which is why most people come." },
};
export const KNOWLEDGE: KnowledgeSet = {
  items: [{ title: "Put availability before the story", category: "ux", content: "When people come to book, open with what is free and when. Explain the business afterwards.", whenToUse: "Classes, appointments, tables and tours", industries: ["ceramics", "education"], tags: ["booking"], sourceIds: ["S1"], confidence: "low" }],
};
export const CONTENT: ContentPlan = {
  voice: { sounds: ["Plain", "Warm"], avoids: ["Selling"] },
  pages: [
    { pageId: "home", question: "What is on this week?", answer: "Evening classes and kiln openings by the harbour.", headline: "What the kiln is doing this week", sections: [{ heading: "Places left", copy: "Tuesday throwing has places. A class costs [price of a class]." }] },
    { pageId: "classes", question: "Which class suits a beginner?", answer: "Hand building needs no experience.", headline: "Find a class", sections: [{ heading: "Timetable", copy: "Classes run in the evening and on Saturday." }] },
    { pageId: "class", question: "What do I bring?", answer: "Old clothes and short nails.", headline: "Tuesday throwing", sections: [{ heading: "What to bring", copy: "Wear something old." }] },
    { pageId: "kiln", question: "When does the kiln open?", answer: "On the first Sunday of every month.", headline: "Kiln openings", sections: [{ heading: "The firing", copy: "Each piece is shown with its story." }] },
  ],
  factsNeeded: [{ fact: "price of a class", pageId: "home", why: "People decide on it" }], uncertainties: [],
};
export const SEO: SeoPlan = {
  summary: "People nearby look for evening pottery classes.",
  pages: [
    { pageId: "home", slug: "/", intent: "find", searches: ["pottery studio by the harbour"], title: "Pottery classes by the harbour", description: "See which classes have places this week.", structuredData: ["WebSite", "LocalBusiness"], linksTo: ["classes", "kiln"] },
    { pageId: "classes", slug: "/classes", intent: "compare", searches: ["evening pottery class"], title: "Evening pottery classes", description: "Compare every class by day and level.", structuredData: ["BreadcrumbList"], linksTo: ["class"] },
    { pageId: "class", slug: "/classes/tuesday-throwing", intent: "act", searches: ["learn to throw pots"], title: "Tuesday throwing class", description: "What you do, what you bring, how to book.", structuredData: ["Event", "BreadcrumbList"], linksTo: ["home"] },
    { pageId: "kiln", slug: "/kiln-openings", intent: "find", searches: ["buy handmade pots"], title: "Kiln openings", description: "The next opening and the latest firing.", structuredData: [], linksTo: ["home"] },
  ],
  aiAnswers: [{ question: "What should I wear to a pottery class?", pageId: "class", whyUs: "Taught every week" }],
  training: { allow: false, reason: "The photographs are the studio's own work." }, offSite: [], measures: ["Enquiries from search"], uncertainties: [],
};
const nav = `<a class="skip" href="#main">Skip to the main part</a><header><nav aria-label="Main"><a href="/">Harbour pottery</a><a href="/classes">Classes</a><a href="/kiln-openings">Kiln</a></nav></header>`;
export const BUNDLE: SiteBundle = {
  idea: "The studio's logbook, open at this week.", header: nav, footer: `<footer><p>By the harbour. <a href="/classes">See every class</a> before you come.</p></footer>`,
  css: `*{box-sizing:border-box}body{margin:0;background:#dce9e4;color:#10261f;font:400 17px/1.55 "Hanken Grotesk Variable",sans-serif}h1,h2{font-family:"Bricolage Grotesque Variable",sans-serif;line-height:1.05;overflow-wrap:break-word}h1{font-size:clamp(34px,7vw,72px);margin:0 0 20px}main,footer,nav{padding:20px}nav{display:flex;flex-wrap:wrap;gap:8px 20px}nav a,.go{display:inline-flex;align-items:center;min-height:44px;color:inherit}.go{background:#1b3fae;color:#fff;padding:0 20px;text-decoration:none}.skip{position:absolute;left:-999px}.skip:focus{left:8px;top:8px;background:#fff;z-index:1}`,
  js: `document.querySelector(".go")?.addEventListener("click", () => document.body.classList.add("asked"));`,
  pages: CONTENT.pages.map((p) => ({ pageId: p.pageId, main: `<h1>${p.headline}</h1><p>${p.answer}</p><p><a class="go" href="/classes">Book a class</a></p>${p.sections.map((s) => `<section><h2>${s.heading}</h2><p>${s.copy}</p></section>`).join("")}` })),
  scenes: [], notes: ["The price of a class"],
};
/* The same site as BUNDLE, as the masters hand it over in parts. */
const part = (id: string) => ({ id, job: "Answers one question", ground: "Pale green", layout: "One wide column", phone: "The same column, tighter", words: "The approved copy" });
const partId = (heading: string) => heading.toLowerCase().replace(/[^a-z]+/g, "-");
export const STRUCTURE: Structure = {
  css: BUNDLE.css, header: BUNDLE.header, footer: BUNDLE.footer, opening: "Words on the left, the log on the right",
  sample: `<section id="places-left"><h2>Places left</h2><p>Tuesday throwing has places.</p></section>`,
  pages: CONTENT.pages.map((p) => ({ pageId: p.pageId, sections: [...(p.pageId === "home" ? [part("this-week")] : []), ...p.sections.map((s) => part(partId(s.heading)))] })),
};
export const OPENING: Opening = {
  html: `<section id="this-week"><h1>${CONTENT.pages[0]!.headline}</h1><p>${CONTENT.pages[0]!.answer}</p><p><a class="go" href="/classes">Book a class</a></p></section>`,
  css: "#this-week{padding-bottom:40px}", scene: "", still: "The same words", forTheStitcher: ["Keep the pale ground"],
};
export const MOTION: Motion = {
  js: `const row = document.querySelector('[data-move="places"]'); row?.addEventListener("click", () => row.classList.toggle("open"));`, css: "",
  hooks: [{ pageId: "home", sectionId: "places-left", name: "places", markup: "One element around the list", does: "Opens where it was touched" }],
};
export const STITCH: Stitch = {
  idea: BUNDLE.idea, css: "", js: BUNDLE.js, scenes: [], notes: BUNDLE.notes,
  pages: CONTENT.pages.map((p) => ({ pageId: p.pageId, main: `${p.pageId === "home" ? OPENING_MARK : `<h1>${p.headline}</h1><p>${p.answer}</p>`}${p.sections.map((s) => `<section id="${partId(s.heading)}"><h2>${s.heading}</h2><p${p.pageId === "home" ? ' data-move="places"' : ""}>${s.copy}</p></section>`).join("")}` })),
};
export const REVIEW: SiteReview = {
  first_impression: "A working log that opens at this week.", marks: { relevance: 4, idea: 4, craft: 4, type: 4, composition: 4, picture: 4, phone: 4 },
  looks_generated: { yes: false, because: "It is built from the studio's own log" }, faults: [], earlier: [], keep: ["The dated list"],
  pages: UX.sitemap.map((p) => ({ pageId: p.id, seen: "It opens on its own subject" })),
};

export const SITE_PLAN: SitePlan = {
  name: "Harbour pottery", ux: UX, content: CONTENT, seo: SEO, supplied: "", place: { domain: "https://harbour-pottery.co.uk", language: "en-GB", location: "The Quay, Whitby" },
  direction: { concept: CONCEPTS.concepts[0]!, chosenBy: "person", reason: "" },
};
/** Every agent's prepared answer, picked by the first words of the prompt. */
export const designAnswer = (prompt: string): unknown =>
  prompt.startsWith("Plan the pages") ? UX : prompt.startsWith("Propose three") ? CONCEPTS : prompt.startsWith("Extract reusable") ? KNOWLEDGE
    : prompt.startsWith("Write the words") ? CONTENT : prompt.startsWith("Plan how each page") ? SEO : prompt.startsWith("Design the structure") ? STRUCTURE
      : prompt.startsWith("Make the opening") ? OPENING
        : prompt.startsWith("Design the movement") ? MOTION : prompt.startsWith("Stitch the site") ? STITCH
      : prompt.startsWith("Decide which free pictures") ? { pictures: [] } : /^Review the (site|opening)/.test(prompt) ? REVIEW : undefined;
