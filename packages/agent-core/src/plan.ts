import { genreAgent, MEDIA, type Brief, type DesignTaste, type Medium, type TaskSpecInput } from "@prismiq/schemas";
import { ConflictError, type TaskRow } from "@prismiq/workflow-engine";

export const RESEARCH_RUN = "research";
export const DESIGN_RUN = "design";
export const SITE_CHECK_RUN = "site-check";
export const SEO_RUN = "seo";
export const BUILD_RUN = "build";
export const MAX_REVISIONS = 3;

export class PlanError extends Error {}

const approval = (key: string, title: string, redo: { key: string; title: string; agentId: string }, extra: Record<string, unknown> = {}): TaskSpecInput => ({
  key, title, kind: "approval", agentId: null, dependsOn: [redo.key], input: { ...extra, redo, revision: 1 },
});

/**
 * The research task graph for a brief. References named by the client do not wait
 * for the model, so real evidence arrives even while requirements are blocked.
 */
export function planResearch(brief: Brief, options: { searchConfigured: boolean }): TaskSpecInput[] {
  if (!brief.referenceUrls.length && !options.searchConfigured) {
    throw new PlanError("Add at least one reference site to the brief. Web search is not set up, so there is nothing to research yet.");
  }
  const tasks: TaskSpecInput[] = [];
  const requirements = { key: "requirements", title: "Turn the brief into requirements", agentId: "orchestrator" };
  tasks.push({ ...requirements, kind: "agent" });
  let ready = requirements.key;
  if (brief.approvalMode === "assisted") {
    tasks.push(approval("approve-requirements", "Approve the requirements", requirements));
    ready = "approve-requirements";
  }
  const evidence: string[] = [];
  if (brief.referenceUrls.length) {
    evidence.push("references");
    tasks.push({
      key: "references", title: "Inspect the sites in the brief", kind: "agent", agentId: "browser-research",
      input: { urls: brief.referenceUrls, origin: "brief" }, timeoutMs: 420_000,
    });
  }
  if (options.searchConfigured) {
    evidence.push("discovered-references");
    tasks.push(
      { key: "discovery", title: "Search for more references", kind: "agent", agentId: "research", dependsOn: [ready] },
      {
        key: "discovered-references", title: "Inspect the sites found by search", kind: "agent",
        agentId: "browser-research", dependsOn: ["discovery"], input: { urlsFrom: "discovery", origin: "search" },
        timeoutMs: 420_000,
      },
    );
  }
  const synthesis = { key: "synthesis", title: "Compare the evidence", agentId: "research" };
  tasks.push({ ...synthesis, kind: "agent", dependsOn: [ready, ...evidence], timeoutMs: 300_000 });
  if (brief.approvalMode !== "autonomous") {
    tasks.push(approval("approve-research", "Approve the research", synthesis));
  }
  return tasks;
}

/**
 * The design task graph: structure first, then three directions to choose from.
 * It builds on one approved research run and on the brief that run used.
 */
export function planDesign(brief: Brief, options: { researchRunId: string; taste?: DesignTaste }): TaskSpecInput[] {
  const input = { researchRunId: options.researchRunId, ...(options.taste && { taste: options.taste }) };
  const ux = { key: "ux", title: "Plan pages and wireframes", agentId: "ux-architect" };
  const concepts = { key: "concepts", title: "Propose three directions", agentId: "creative-director" };
  const tasks: TaskSpecInput[] = [{ ...ux, kind: "agent", input, timeoutMs: 360_000 }];
  let ready = ux.key;
  if (brief.approvalMode === "assisted") {
    tasks.push(approval("approve-ux", "Approve the page plan", ux, input));
    ready = "approve-ux";
  }
  tasks.push(
    { ...concepts, kind: "agent", input, dependsOn: [ready], timeoutMs: 360_000 },
    { key: "knowledge", title: "Collect reusable lessons", kind: "agent", agentId: "design-intelligence", input, timeoutMs: 300_000 },
  );
  if (brief.approvalMode !== "autonomous") {
    tasks.push(approval("choose-direction", "Choose a direction", concepts, { ...input, choose: "concepts" }));
  }
  return tasks;
}

/** Measures a live site. It needs no model, so it works before any key is set. */
export const planSiteCheck = (url: string): TaskSpecInput[] => [
  { key: "site-check", title: "Check the live site", kind: "agent", agentId: "seo-specialist", input: { url }, timeoutMs: 420_000 },
];

/** Words first, then how each page is found. Both follow the approved page plan. */
export function planSeo(brief: Brief, options: { researchRunId: string; designRunId: string }): TaskSpecInput[] {
  const input = { ...options };
  const content = { key: "content", title: "Write the words for each page", agentId: "content-strategist" };
  const seo = { key: "seo", title: "Plan how each page is found", agentId: "seo-specialist" };
  const tasks: TaskSpecInput[] = [{ ...content, kind: "agent", input, timeoutMs: 360_000 }];
  let ready = content.key;
  if (brief.approvalMode === "assisted") {
    tasks.push(approval("approve-content", "Approve the words", content, input));
    ready = "approve-content";
  }
  tasks.push({ ...seo, kind: "agent", input, dependsOn: [ready], timeoutMs: 360_000 });
  if (brief.approvalMode !== "autonomous") tasks.push(approval("approve-seo", "Approve the content and search plan", seo, input));
  return tasks;
}

/** Writing a whole site, testing it and repairing it takes far longer than other work. */
const BUILD_TIMEOUT = 2_400_000;
const REVIEW_TIMEOUT = 900_000;
const numbered = (base: string, n: number) => (n === 1 ? base : `${base}-r${n}`);
const highest = (keys: readonly string[], base: string) => Math.max(0, ...keys.map((k) => (k === base ? 1 : k.startsWith(`${base}-r`) ? Number(k.slice(base.length + 2)) || 0 : 0)));

/** A repair is never the last word: every round ends with another look. */
const repairRound = (n: number, input: Record<string, unknown>, dependsOn: string[] = [], title = "Work through the review"): TaskSpecInput[] => [
  { key: numbered("improve", n), title, kind: "agent", agentId: "frontend-builder", input, dependsOn, timeoutMs: BUILD_TIMEOUT },
  { key: numbered("review", n + 1), title: "Judge it again", kind: "agent", agentId: "design-quality-director", input: { ...input, note: undefined }, dependsOn: [numbered("improve", n)], timeoutMs: REVIEW_TIMEOUT },
];
/** Code writes the page heads and the search files, then the gate reads them back. Neither asks a model. */
const closing = (n: number, input: Record<string, unknown>, after: string[] = []): TaskSpecInput[] => [
  { key: numbered("finish", n), title: "Write the page heads, robots.txt and sitemap", kind: "agent", agentId: "frontend-builder", input, dependsOn: after },
  { key: numbered("gate", n), title: "Check that it can be delivered", kind: "agent", agentId: "design-quality-director", input, dependsOn: [numbered("finish", n)] },
];
/** The number the next repair round gets. Runs planned earlier numbered their tasks a little differently. */
const nextRound = (keys: readonly string[]) => Math.max(highest(keys, "improve") + 1, highest(keys, "review"));

/**
 * One complete site. Each master makes one part: pictures, structure, the opening, movement. The
 * opening goes to the master of the kind of design that was chosen. An agent that made none of it
 * judges that early draft before anything is built on it. The builder stitches the parts together,
 * the same agent judges every page, and weak work is improved and judged again. A gate has the last word.
 * Rounds that are not needed cost nothing: a repair without tickets and a review without changes do no work.
 */
export function planBuild(brief: Brief, options: { researchRunId: string; designRunId: string; seoRunId: string; medium: Medium }): TaskSpecInput[] {
  const { medium, ...input } = options;
  const director = { kind: "agent", agentId: "design-quality-director", input, timeoutMs: REVIEW_TIMEOUT } as const;
  const tasks: TaskSpecInput[] = [
    { key: "pictures", title: "Choose the pictures", kind: "agent", agentId: "picture-master", input, timeoutMs: 900_000 },
    { key: "structure", title: "Design the structure", kind: "agent", agentId: "ui-designer", input, dependsOn: ["pictures"], timeoutMs: 900_000 },
    { key: "opening", title: `Draft the opening: ${MEDIA[medium].toLowerCase()}`, kind: "agent", agentId: genreAgent(medium), input, dependsOn: ["structure"], timeoutMs: BUILD_TIMEOUT },
    { ...director, key: "review-opening", title: "Judge the early draft", dependsOn: ["opening"] },
    { key: "fix-opening", title: "Correct the opening", kind: "agent", agentId: genreAgent(medium), input, dependsOn: ["review-opening"], timeoutMs: BUILD_TIMEOUT },
    { key: "motion", title: "Design the movement", kind: "agent", agentId: "motion-master", input, dependsOn: ["structure"], timeoutMs: 900_000 },
    { key: "build", title: "Stitch the parts together and test the site", kind: "agent", agentId: "frontend-builder", input, dependsOn: ["fix-opening", "motion"], timeoutMs: BUILD_TIMEOUT },
    { ...director, key: "review", title: "Judge every page", dependsOn: ["build"] },
    ...repairRound(1, input, ["review"]),
    ...repairRound(2, input, ["review-r2"], "Work through the second review"),
    ...closing(1, input, ["review-r3"]),
  ];
  if (brief.approvalMode !== "autonomous") tasks.push(approveBuild(1, input, "gate"));
  return tasks;
}
const approveBuild = (revision: number, input: Record<string, unknown>, after: string): TaskSpecInput => ({
  key: numbered("approve-build", revision), title: "Approve the site", kind: "approval", agentId: null, dependsOn: [after],
  input: { ...input, redo: { key: "improve", title: "Work through the review", agentId: "frontend-builder" }, revision },
});
/** Approving this task is what delivers a site, so the gate is asked once more at that moment. */
export const deliversSite = (task: Pick<TaskRow, "key">) => /^approve-build(-r\d+)?$/.test(task.key);

/** A site the gate refused gets one more repair and one more look before the gate is asked again. */
export function planRepair(task: Pick<TaskRow, "key" | "status" | "input">, keys: readonly string[]): TaskSpecInput[] {
  if (!/^gate(-r\d+)?$/.test(task.key) || task.status !== "blocked") return [];
  const n = nextRound(keys), [finish] = closing(highest(keys, "finish") + 1, task.input, [numbered("review", n + 1)]);
  return [...repairRound(n, task.input), finish!];
}
/** After the domain or the location changed in the brief: new page heads and search files, checked again. No model is asked. */
export const planNewPlace = (input: Record<string, unknown>, keys: readonly string[]): TaskSpecInput[] => closing(Math.max(highest(keys, "finish"), highest(keys, "gate")) + 1, input);
/** What a build that was planned before the gate existed still needs: a look at its last state, and the gate. */
export function planClosing(input: Record<string, unknown>, keys: readonly string[]): TaskSpecInput[] {
  if (highest(keys, "gate") || !keys.includes("build")) return [];
  const last = Math.max(highest(keys, "improve"), highest(keys, "review")), review = numbered("review", last + 1);
  return [
    { key: review, title: "Judge it again", kind: "agent", agentId: "design-quality-director", input, dependsOn: [numbered(highest(keys, "improve") === last ? "improve" : "review", last)], timeoutMs: REVIEW_TIMEOUT },
    ...closing(1, input, [review]),
  ];
}

/**
 * After "changes requested": redo the work with the note, then ask again. The limit keeps a project from
 * going round in circles. It does not count while a site may not be approved, or there would be no way on.
 */
export function planRevision(task: TaskRow, note: string, keys: readonly string[] = [], mayGoOn = false): TaskSpecInput[] {
  const { redo, revision, ...context } = task.input as { redo: { key: string; title: string; agentId: string }; revision: number };
  if (revision > MAX_REVISIONS && !mayGoOn) {
    throw new ConflictError(`This was already revised ${MAX_REVISIONS} times. Approve it, or cancel the run and change the brief.`);
  }
  if (deliversSite(task)) {
    const n = nextRound(keys), gate = Math.max(highest(keys, "finish"), highest(keys, "gate")) + 1;
    return [
      ...repairRound(n, { ...context, note }, [], `Do what the note asks (revision ${revision})`),
      ...repairRound(n + 1, context, [numbered("review", n + 1)]),
      ...closing(gate, context, [numbered("review", n + 2)]),
      approveBuild(highest(keys, "approve-build") + 1, context, numbered("gate", gate)),
    ].map((t) => (t.kind === "approval" ? { ...t, input: { ...t.input, revision: revision + 1 } } : t));
  }
  const base = redo.key.replace(/-r\d+$/, "");
  const next = { key: `${base}-r${revision}`, title: redo.title, agentId: redo.agentId };
  return [
    { ...next, title: `${redo.title} (revision ${revision})`, kind: "agent", input: { ...context, note }, timeoutMs: 360_000 },
    {
      key: `${task.key.replace(/-r\d+$/, "")}-r${revision}`, title: task.title, kind: "approval", agentId: null,
      dependsOn: [next.key], input: { ...context, redo: next, revision: revision + 1 },
    },
  ];
}
