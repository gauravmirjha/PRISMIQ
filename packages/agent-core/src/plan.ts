import type { Brief, TaskSpecInput } from "@prismiq/schemas";
import { ConflictError, type TaskRow } from "@prismiq/workflow-engine";

export const RESEARCH_RUN = "research";
export const MAX_REVISIONS = 3;

export class PlanError extends Error {}

const approval = (key: string, title: string, redo: { key: string; title: string; agentId: string }): TaskSpecInput => ({
  key, title, kind: "approval", agentId: null, dependsOn: [redo.key], input: { redo, revision: 1 },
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

/** After "changes requested": redo the work with the note, then ask again. */
export function planRevision(task: TaskRow, note: string): TaskSpecInput[] {
  const { redo, revision } = task.input as { redo: { key: string; title: string; agentId: string }; revision: number };
  if (revision > MAX_REVISIONS) {
    throw new ConflictError(`This was already revised ${MAX_REVISIONS} times. Approve it, or cancel the run and change the brief.`);
  }
  const base = redo.key.replace(/-r\d+$/, "");
  const next = { key: `${base}-r${revision}`, title: redo.title, agentId: redo.agentId };
  return [
    { ...next, title: `${redo.title} (revision ${revision})`, kind: "agent", input: { note } },
    {
      key: `${task.key.replace(/-r\d+$/, "")}-r${revision}`, title: task.title, kind: "approval", agentId: null,
      dependsOn: [next.key], input: { redo: next, revision: revision + 1 },
    },
  ];
}
