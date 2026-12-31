import { findKnowledge, planDesign, planRevision, syncSharedKnowledge, DESIGN_RUN, type SharedKnowledge } from "@prismiq/agent-core";
import { executeTask, type Services } from "@prismiq/agent-core/worker";
import { asUser } from "@prismiq/database";
import { briefSchema, type ApprovalMode, type ConceptSet } from "@prismiq/schemas";
import { claimTask, createRun, decideApproval } from "@prismiq/workflow-engine";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { seedProject, seedResearch, testDatabase, type TestDb } from "./support/database";
import { CONCEPTS, designAnswer, KNOWLEDGE, REQUIREMENTS, SYNTHESIS } from "./support/design-fixtures";
import { standInModel } from "./support/model";

let db: TestDb, model: Awaited<ReturnType<typeof standInModel>>, services: Services;
let answer = designAnswer;
beforeAll(async () => {
  [db, model] = await Promise.all([testDatabase(), standInModel((p) => answer(p))]);
  const none = () => { throw new Error("The design agents must not use this"); };
  services = { sql: db.service, storage: { put: none, get: none, remove: none }, search: null, browser: none };
});
afterAll(() => Promise.all([db?.close(), model?.close()]));
beforeEach(async () => {
  answer = designAnswer;
  model.prompts.length = 0;
  for (const [k, v] of Object.entries({ ANTHROPIC_API_KEY: "", GOOGLE_GENERATIVE_AI_API_KEY: "", OPENROUTER_API_KEY: "", ...model.env })) vi.stubEnv(k, v);
  await db.service`delete from knowledge_items`;
  await db.service`delete from projects`;
});
afterEach(() => vi.unstubAllEnvs());

async function begin(approvalMode: ApprovalMode = "milestone") {
  const brief = briefSchema.parse({ industry: "Ceramics", primaryGoal: "Fill evening classes", approvalMode });
  const seed = await seedProject(db.service, brief);
  const researchRunId = await seedResearch(db.service, seed, { requirements: REQUIREMENTS, synthesis: SYNTHESIS });
  const { runId } = await createRun(db.service, {
    ...seed, kind: DESIGN_RUN, idempotencyKey: "d", tokenBudget: 100_000, costBudgetUsd: null, tasks: planDesign(brief, { researchRunId }),
  });
  return { ...seed, runId };
}
async function drain() {
  const log: string[] = [];
  for (let task; (task = await claimTask(db.service, 60_000)); ) log.push(`${task.key}:${await executeTask(services, task, 60_000)}`);
  return log.sort();
}
const status = async (runId: string) => (await db.service`select status from workflow_runs where id = ${runId}`)[0]!.status;
const gate = async () => (await db.service`select id, key from agent_tasks where status = 'waiting_for_approval'`)[0] as { id: string; key: string };
const count = async (kind: string) => (await db.service`select 1 from artifacts where kind = ${kind}`).length;

it("plans pages, proposes three directions, revises them, and waits for a choice", async () => {
  const { runId, userId } = await begin();
  expect(await drain()).toEqual(["concepts:succeeded", "knowledge:succeeded", "ux:succeeded"]);
  expect(await status(runId)).toBe("waiting_for_approval");
  expect(await count("direction")).toBe(0);

  const first = await gate();
  const note = "Mix A with the type from C";
  await decideApproval(db.service, { taskId: first.id, userId, decision: "changes_requested", note }, (t) => planRevision(t, note));
  expect(await drain()).toEqual(["concepts-r1:succeeded"]);
  expect(model.prompts.at(-1)).toContain(note);
  expect(model.prompts.at(-1)).toContain("Kiln log");
  const second = await gate();
  expect(second.key).toBe("choose-direction-r1");
  expect((await db.service`select input from agent_tasks where id = ${second.id}`)[0]!.input).toMatchObject({ choose: "concepts", revision: 2 });

  // An approval whose choice cannot be saved is not recorded at all.
  await expect(decideApproval(db.service, { taskId: second.id, userId, decision: "approved", note: "" }, undefined, async () => {
    throw new Error("Pick one");
  })).rejects.toThrow("Pick one");
  expect((await gate()).id).toBe(second.id);
  await decideApproval(db.service, { taskId: second.id, userId, decision: "approved", note: "", choice: "B" });
  expect(await status(runId)).toBe("succeeded");
  expect((await db.service`select output from agent_tasks where id = ${second.id}`)[0]!.output).toMatchObject({ choice: "B" });
});

it("takes the recommendation, and says so, when nobody is to be asked", async () => {
  const { runId } = await begin("autonomous");
  await drain();
  expect(await status(runId)).toBe("succeeded");
  const [d] = await db.service`select content, produced_by from artifacts where kind = 'direction'`;
  expect(d).toMatchObject({ produced_by: "creative-director@1.5.0", content: { chosenBy: "agent", concept: { key: "A" } } });
});

it("asks about the page plan first when set to ask at every step", async () => {
  await begin("assisted");
  expect(await drain()).toEqual(["knowledge:succeeded", "ux:succeeded"]);
  expect((await gate()).key).toBe("approve-ux");
});

it("sends look-alike directions back with the reasons, once, before giving up on the attempt", async () => {
  const alike: ConceptSet = structuredClone(CONCEPTS);
  alike.concepts[1] = { ...structuredClone(alike.concepts[0]!), key: "B" };
  let tries = 0;
  answer = (p) => (p.startsWith("Propose three") && ++tries === 1 ? alike : designAnswer(p));
  await begin();
  expect(await drain()).toContain("concepts:succeeded");
  expect(tries).toBe(2);
  const retry = model.prompts.findLast((p) => p.startsWith("Propose three"))!;
  expect(retry).toContain("A and B open with the same composition");

  await db.service`delete from projects`;
  answer = (p) => (p.startsWith("Propose three") ? alike : designAnswer(p));
  await begin();
  expect(await drain()).toContain("concepts:retrying");
  expect(await count("concepts")).toBe(0);
});

it("tells the Creative Director what other projects chose, but not other workspaces", async () => {
  const mine = await begin("autonomous");
  await drain();
  await db.service`update projects set name = 'First' where id = ${mine.projectId}`;
  const recent = async () => /<recently_used>\n([^]*?)\n<\/recently_used>/.exec(model.prompts.findLast((p) => p.startsWith("Propose three"))!)![1]!;
  expect(await recent()).toBe("[]");
  await begin("autonomous"); // Another person's workspace.
  await drain();
  expect(await recent()).toBe("[]");
});

it("offers only approved lessons, never another workspace's, and lets only editors approve", async () => {
  const { userId, workspaceId, runId } = await begin();
  await drain();
  const stranger = await seedProject(db.service);
  const find = (ws: string) => findKnowledge(db.service, { workspaceId: ws, industry: "Ceramics studio", categories: ["ux", "layout"], text: "booking availability classes" });
  const [k] = await db.service`select id, status, produced_by, sources from knowledge_items where run_id = ${runId}`;
  expect(k).toMatchObject({ status: "candidate", produced_by: "design-intelligence@1.1.0", sources: [{ url: "https://studio.example/" }] });
  expect(await find(workspaceId)).toEqual([]);

  const review = (user: string) => asUser(user, (tx) => tx`update knowledge_items set status = 'approved', reviewed_by = ${user}, reviewed_at = now()
    where id = ${k!.id} returning id`, db.app);
  expect(await review(stranger.userId)).toHaveLength(0);
  await expect(asUser(userId, (tx) => tx`update knowledge_items set content = 'x' where id = ${k!.id}`, db.app)).rejects.toThrow(/permission denied/);
  await expect(asUser(userId, (tx) => tx`update knowledge_items set status = 'approved', reviewed_by = ${stranger.userId} where id = ${k!.id}`, db.app)).rejects.toThrow(/row-level security/);
  expect(await review(userId)).toHaveLength(1);
  expect((await find(workspaceId)).map((x) => x.title)).toEqual([KNOWLEDGE.items[0]!.title]);
  expect(await find(stranger.workspaceId)).toEqual([]);
});

it("publishes, updates and withdraws shared lessons without repeating itself", async () => {
  const file = (content: string, slug = "lesson"): SharedKnowledge => ({
    provenance: { kind: "repository", source_url: "https://github.com/a/b", owner: "A", commit: "0".repeat(40), license: "MIT", license_status: "reviewed", files_read: ["x"], retrieved_at: "2026-12-29", method: "read" },
    items: [{ slug, version: 1, category: "layout", title: "Lesson", content, whenToUse: "Always", tags: [] }],
  });
  expect(await syncSharedKnowledge(db.service, [file("one")])).toBe(1);
  expect(await syncSharedKnowledge(db.service, [file("one")])).toBe(0);
  expect(await syncSharedKnowledge(db.service, [file("two")])).toBe(1);
  expect(await syncSharedKnowledge(db.service, [file("two", "other")])).toBe(2);
  const { userId, workspaceId } = await seedProject(db.service);
  expect(await findKnowledge(db.service, { workspaceId, industry: "", categories: ["layout"], text: "" })).toHaveLength(1);
  // Shared lessons belong to everyone, so nobody can change them from the studio.
  expect(await asUser(userId, (tx) => tx`update knowledge_items set status = 'rejected', reviewed_by = ${userId} returning id`, db.app)).toHaveLength(0);
});
