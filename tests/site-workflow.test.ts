import { BUILD_RUN, planBuild, planSeo, planSiteCheck, SEO_RUN, SITE_CHECK_RUN } from "@prismiq/agent-core";
import { executeTask, type Services } from "@prismiq/agent-core/worker";
import { json, LocalStorage } from "@prismiq/database";
import type { ResearchBrowser } from "@prismiq/research-engine";
import { briefSchema, type BuiltSite, type TaskSpecInput } from "@prismiq/schemas";
import { claimTask, createRun } from "@prismiq/workflow-engine";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedProject, seedResearch, testDatabase, type TestDb } from "./support/database";
import { BUNDLE, designAnswer, REQUIREMENTS, REVIEW, SITE_PLAN, SYNTHESIS } from "./support/design-fixtures";
import { standInModel } from "./support/model";

describe("content, search and build runs", () => {
  let db: TestDb, model: Awaited<ReturnType<typeof standInModel>>, services: Services, dir: string;
  let answer = designAnswer;
  beforeAll(async () => {
    [db, model, dir] = await Promise.all([testDatabase(), standInModel((p) => answer(p)), mkdtemp(path.join(os.tmpdir(), "prismiq-site-"))]);
    services = { sql: db.service, storage: new LocalStorage(dir), search: null, browser: () => { throw new Error("Not needed"); } };
  });
  afterAll(async () => {
    await Promise.all([db?.close(), model?.close()]);
    await rm(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    answer = designAnswer;
    model.prompts.length = 0;
    for (const [k, v] of Object.entries({ ANTHROPIC_API_KEY: "", GOOGLE_GENERATIVE_AI_API_KEY: "", OPENROUTER_API_KEY: "", CLAUDE_CODE: "", ...model.env })) vi.stubEnv(k, v);
    await db.service`delete from projects`;
  });
  afterEach(() => vi.unstubAllEnvs());

  const brief = briefSchema.parse({ industry: "Ceramics", primaryGoal: "Fill classes", approvalMode: "autonomous" });
  async function begin() {
    const seed = await seedProject(db.service, brief);
    const researchRunId = await seedResearch(db.service, seed, { requirements: REQUIREMENTS, synthesis: SYNTHESIS });
    const [design] = await db.service`insert into workflow_runs (workspace_id, project_id, brief_id, kind, status, idempotency_key, token_budget, created_by)
      values (${seed.workspaceId}, ${seed.projectId}, ${seed.briefId}, 'design', 'succeeded', 'd', 1000, ${seed.userId}) returning id`;
    const [task] = await db.service`insert into agent_tasks (workspace_id, project_id, run_id, key, title, kind, status, max_attempts, timeout_ms)
      values (${seed.workspaceId}, ${seed.projectId}, ${design!.id}, 'x', 'x', 'approval', 'succeeded', 1, 1000) returning id`;
    for (const [kind, value] of [["ux", SITE_PLAN.ux], ["direction", SITE_PLAN.direction]] as const) {
      await db.service`insert into artifacts (workspace_id, project_id, run_id, task_id, kind, content, produced_by)
        values (${seed.workspaceId}, ${seed.projectId}, ${design!.id}, ${task!.id}, ${kind}, ${json(db.service, value)}, 'test')`;
    }
    return { seed, researchRunId, designRunId: design!.id as string };
  }
  async function go(seed: Awaited<ReturnType<typeof seedProject>>, kind: string, tasks: TaskSpecInput[]) {
    const { runId } = await createRun(db.service, { ...seed, kind, idempotencyKey: kind, tokenBudget: 100_000, costBudgetUsd: null, tasks });
    const log: string[] = [];
    for (let t; (t = await claimTask(db.service, 60_000)); ) log.push(`${t.key}:${await executeTask(services, t, 60_000)}`);
    return { runId, log };
  }

  it("goes from page plan to a stored, tested site, repairing what the browser finds", async () => {
    const { seed, ...from } = await begin();
    const seo = await go(seed, SEO_RUN, planSeo(brief, from));
    expect(seo.log).toEqual(["content:succeeded", "seo:succeeded"]);
    let builds = 0;
    const faulty = structuredClone(BUNDLE);
    faulty.js = "missing();";
    let looks = 0;
    answer = (p) => {
      if (p.startsWith("Build the complete")) { builds++; return faulty; }
      // First what the browser found, then what the reviewing agent saw.
      if (p.startsWith("Correct the site") && p.includes("missing is not defined")) return { edits: [{ part: "js", find: "missing();", replace: "void 0;" }], rewrites: [], did: ["Removed the call"] };
      if (p.startsWith("Correct the site")) return { edits: [{ part: "css", find: "#dce9e4", replace: "#ffd84a" }], rewrites: [], did: ["A real colour"] };
      if (p.startsWith("Review the site") && ++looks === 1) return { ...REVIEW, looks_generated: { yes: true, because: "Pale and flat" }, faults: [{ where: "home at 1440 px", seen: "Pale ground", fix: "Use #ffd84a", weight: "must" }] };
      return designAnswer(p);
    };
    const built = await go(seed, BUILD_RUN, planBuild(brief, { ...from, seoRunId: seo.runId }));
    expect(built.log).toEqual(["build:succeeded", "review:succeeded", "improve:succeeded", "review-r2:succeeded", "improve-r2:succeeded"]);
    expect([builds, looks]).toEqual([1, 2]);
    expect(model.prompts.filter((p) => p.startsWith("Correct the site"))).toHaveLength(2); // The second review passed, so nothing more was asked.
    const [a] = await db.service<{ content: BuiltSite }[]>`select content from artifacts where kind = 'site' order by created_at desc`;
    expect(a!.content.defects).toEqual([]);
    expect(new TextDecoder().decode(await services.storage.get(a!.content.pages[1]!.key))).toContain("<h1>Find a class</h1>");
    expect(new TextDecoder().decode(await services.storage.get(a!.content.pages[0]!.key))).toContain("#ffd84a");
  }, 120_000);

  it("refuses work from another project, and reports a site it cannot read", async () => {
    const mine = await begin(), theirs = await begin();
    const stolen = await go(mine.seed, SEO_RUN, planSeo(brief, { researchRunId: mine.researchRunId, designRunId: theirs.designRunId }));
    expect(stolen.log).toEqual(["content:failed"]);
    services = { ...services, browser: async () => ({ checkSite: async (url: string) => ({ url, problem: "The site answered with HTTP 500", pages: [] }) }) as unknown as ResearchBrowser };
    const check = await go(theirs.seed, SITE_CHECK_RUN, planSiteCheck("https://a.example/"));
    expect(check.log).toEqual(["site-check:failed"]);
    expect(model.prompts).toHaveLength(0);
  });
});
