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

/**
 * One complete site. Each master makes one part: pictures, structure, the opening, movement. The
 * opening goes to the master of the kind of design that was chosen. An agent that made none of it
 * judges that early draft before anything is built on it. The builder stitches the parts together,
 * the same agent judges the result, and weak work is improved.
 */
export function planBuild(brief: Brief, options: { researchRunId: string; designRunId: string; seoRunId: string; medium: Medium }): TaskSpecInput[] {
  const { medium, ...input } = options;
  const build = { key: "build", title: "Stitch the parts together and test the site", agentId: "frontend-builder" };
  const improve = { key: "improve", title: "Work through the review", agentId: "frontend-builder" };
  const tasks: TaskSpecInput[] = [
    { key: "pictures", title: "Choose the pictures", kind: "agent", agentId: "picture-master", input, timeoutMs: 900_000 },
    { key: "structure", title: "Design the structure", kind: "agent", agentId: "ui-designer", input, dependsOn: ["pictures"], timeoutMs: 900_000 },
    { key: "opening", title: `Draft the opening: ${MEDIA[medium].toLowerCase()}`, kind: "agent", agentId: genreAgent(medium), input, dependsOn: ["structure"], timeoutMs: BUILD_TIMEOUT },
    { key: "review-opening", title: "Judge the early draft", kind: "agent", agentId: "design-quality-director", input, dependsOn: ["opening"], timeoutMs: 600_000 },
    { key: "fix-opening", title: "Correct the opening", kind: "agent", agentId: genreAgent(medium), input, dependsOn: ["review-opening"], timeoutMs: BUILD_TIMEOUT },
    { key: "motion", title: "Design the movement", kind: "agent", agentId: "motion-master", input, dependsOn: ["structure"], timeoutMs: 900_000 },
    { ...build, kind: "agent", input, dependsOn: ["fix-opening", "motion"], timeoutMs: BUILD_TIMEOUT },
    { key: "review", title: "Judge how it looks", kind: "agent", agentId: "design-quality-director", input, dependsOn: ["build"], timeoutMs: 600_000 },
    { ...improve, kind: "agent", input, dependsOn: ["review"], timeoutMs: BUILD_TIMEOUT },
    { key: "review-r2", title: "Judge it again", kind: "agent", agentId: "design-quality-director", input, dependsOn: ["improve"], timeoutMs: 600_000 },
    { ...improve, key: "improve-r2", title: "Work through the second review", kind: "agent", input, dependsOn: ["review-r2"], timeoutMs: BUILD_TIMEOUT },
  ];
  if (brief.approvalMode !== "autonomous") tasks.push(approval("approve-build", "Approve the site", { ...improve, key: "improve-r2" }, { ...input, firstRevision: 3 }));
  return tasks;
}
/** Writing a whole site, testing it and repairing it takes far longer than other work. */
const BUILD_TIMEOUT = 2_400_000;

/** After "changes requested": redo the work with the note, then ask again. */
export function planRevision(task: TaskRow, note: string): TaskSpecInput[] {
  const { redo, revision, firstRevision, ...context } = task.input as { redo: { key: string; title: string; agentId: string }; revision: number; firstRevision?: number };
  const offset = (firstRevision ?? 1) - 1; // The planned improvements already used the first numbers.
  if (revision > MAX_REVISIONS) {
    throw new ConflictError(`This was already revised ${MAX_REVISIONS} times. Approve it, or cancel the run and change the brief.`);
  }
  const base = redo.key.replace(/-r\d+$/, "");
  const next = { key: `${base}-r${revision + offset}`, title: redo.title, agentId: redo.agentId };
  return [
    { ...next, title: `${redo.title} (revision ${revision})`, kind: "agent", input: { ...context, note }, timeoutMs: ["build", "improve"].includes(base) ? BUILD_TIMEOUT : 360_000 },
    {
      key: `${task.key.replace(/-r\d+$/, "")}-r${revision}`, title: task.title, kind: "approval", agentId: null,
      dependsOn: [next.key], input: { ...context, ...(firstRevision && { firstRevision }), redo: next, revision: revision + 1 },
    },
  ];
}
