import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { executeTask, type Services } from "@prismiq/agent-core/worker";
import { json, LocalStorage } from "@prismiq/database";
import { briefSchema, type TaskSpecInput } from "@prismiq/schemas";
import { claimTask, createRun } from "@prismiq/workflow-engine";
import { afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { seedProject, seedResearch, testDatabase, type TestDb } from "./database";
import { designAnswer, REQUIREMENTS, SITE_PLAN, SYNTHESIS } from "./design-fixtures";
import { standInModel } from "./model";

export const brief = briefSchema.parse({ industry: "Ceramics", primaryGoal: "Fill classes", approvalMode: "autonomous", domain: "harbour-pottery.co.uk", language: "en-gb", location: "The Quay, Whitby" });

/** A database, a stand-in model and an approved design, for tests of everything after the design. */
export function buildRuns() {
  const at = { answer: designAnswer } as { answer: (p: string) => unknown; db: TestDb; model: Awaited<ReturnType<typeof standInModel>>; services: Services };
  let dir: string;
  beforeAll(async () => {
    [at.db, at.model, dir] = await Promise.all([testDatabase(), standInModel((p) => at.answer(p)), mkdtemp(path.join(os.tmpdir(), "prismiq-site-"))]);
    at.services = { sql: at.db.service, storage: new LocalStorage(dir), search: null, browser: () => { throw new Error("Not needed"); } };
  });
  afterAll(async () => {
    await Promise.all([at.db?.close(), at.model?.close()]);
    await rm(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    at.answer = designAnswer;
    at.model.prompts.length = at.model.pictures.length = 0;
    for (const [k, v] of Object.entries({ ANTHROPIC_API_KEY: "", GOOGLE_GENERATIVE_AI_API_KEY: "", OPENROUTER_API_KEY: "", CLAUDE_CODE: "", ...at.model.env })) vi.stubEnv(k, v);
    await at.db.service`delete from projects`;
  });
  afterEach(() => vi.unstubAllEnvs());

  async function begin() {
    const { service } = at.db, seed = await seedProject(service, brief);
    const researchRunId = await seedResearch(service, seed, { requirements: REQUIREMENTS, synthesis: SYNTHESIS });
    const [design] = await service`insert into workflow_runs (workspace_id, project_id, brief_id, kind, status, idempotency_key, token_budget, created_by)
      values (${seed.workspaceId}, ${seed.projectId}, ${seed.briefId}, 'design', 'succeeded', 'd', 1000, ${seed.userId}) returning id`;
    const [task] = await service`insert into agent_tasks (workspace_id, project_id, run_id, key, title, kind, status, max_attempts, timeout_ms)
      values (${seed.workspaceId}, ${seed.projectId}, ${design!.id}, 'x', 'x', 'approval', 'succeeded', 1, 1000) returning id`;
    for (const [kind, value] of [["ux", SITE_PLAN.ux], ["direction", SITE_PLAN.direction]] as const) {
      await service`insert into artifacts (workspace_id, project_id, run_id, task_id, kind, content, produced_by)
        values (${seed.workspaceId}, ${seed.projectId}, ${design!.id}, ${task!.id}, ${kind}, ${json(service, value)}, 'test')`;
    }
    return { seed, researchRunId, designRunId: design!.id as string };
  }
  async function go(seed: Awaited<ReturnType<typeof seedProject>>, kind: string, tasks: TaskSpecInput[]) {
    const { runId } = await createRun(at.db.service, { ...seed, kind, idempotencyKey: kind, tokenBudget: 100_000, costBudgetUsd: null, tasks });
    return { runId, log: await drain() };
  }
  /** Does everything that is ready, and says how each task ended. */
  async function drain() {
    const log: string[] = [];
    for (let t; (t = await claimTask(at.db.service, 60_000)); ) log.push(`${t.key}:${await executeTask(at.services, t, 60_000)}`);
    return log;
  }
  return Object.assign(at, { begin, go, drain });
}
