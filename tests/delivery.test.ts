import { BUILD_RUN, checkDelivery, planBuild, planClosing, planNewPlace, planRepair, planRevision, planSeo, SEO_RUN } from "@prismiq/agent-core";
import { json } from "@prismiq/database";
import { ModelError } from "@prismiq/model-providers";
import { executeTask } from "@prismiq/agent-core/worker";
import type { BuiltSite, Delivery, SiteReview, TicketSet } from "@prismiq/schemas";
import { blockTask, claimTask, extendRun, reapExpired, recordUsage, resumeRun } from "@prismiq/workflow-engine";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { brief, buildRuns } from "./support/build-run";
import { designAnswer, REVIEW } from "./support/design-fixtures";

const at = buildRuns();
const critical = { page: "kiln", where: "kiln at 390 px", part: "kiln/the-firing", seen: "The words cannot be read", fix: "Use dark ink", severity: "critical", screenshots: [1] };
const answerFor = (p: string, verdict: SiteReview["earlier"][number]["verdict"]) => ({ ...REVIEW, earlier: [...new Set(p.match(/"id": "T\d+"/g) ?? [])].map((m) => ({ id: /T\d+/.exec(m)![0], verdict, seen: "Looked again", screenshots: [1] })) });
const latest = async <T>(runId: string, kind: string) => (await at.db.service<{ content: T }[]>`select content from artifacts where run_id = ${runId} and kind = ${kind} order by created_at desc limit 1`)[0]!.content;
const statusOf = async (runId: string) => (await at.db.service`select status from workflow_runs where id = ${runId}`)[0]!.status;

describe("delivery", () => {
  it("stops at a critical fault nobody confirmed as solved, and goes on from there when it is resumed", async () => {
    const { seed, ...from } = await at.begin();
    const seo = await at.go(seed, SEO_RUN, planSeo(brief, from));
    let found = false, honest = false;
    at.answer = (p) => {
      if (p.startsWith("Correct the site")) return { edits: [{ part: "css", find: "padding-bottom:40px", replace: "padding-bottom:44px" }], rewrites: [], did: ["Darker"], solves: ["T1"] };
      if (!p.startsWith("Review the site")) return designAnswer(p);
      if (!found) { found = true; return { ...REVIEW, faults: [critical] }; }
      // The reviewer says nothing about the ticket, although the builder claims it is solved.
      return honest ? answerFor(p, "solved") : REVIEW;
    };
    const plan = planBuild(brief, { ...from, seoRunId: seo.runId, medium: "tool" });
    // One round is enough to show it, so the second is left out here.
    const short = plan.filter((t) => !["improve-r2", "review-r3"].includes(t.key)).map((t) => (t.key === "finish" ? { ...t, dependsOn: ["review-r2"] } : t));
    const { runId, log } = await at.go(seed, BUILD_RUN, short);
    expect(log.slice(-4)).toEqual(["improve:succeeded", "review-r2:succeeded", "finish:succeeded", "gate:blocked"]);
    expect(await statusOf(runId)).toBe("blocked");
    const { tickets } = await latest<TicketSet>(runId, "tickets");
    expect(tickets.map((t) => [t.status, t.page, t.history.map((h) => h.status)])).toEqual([["open", "kiln", ["open", "repaired", "open"]]]);
    // It was asked a second time before its silence was accepted as "not solved".
    expect(at.model.prompts.filter((p) => p.startsWith("Review the site") && p.includes("left_out"))).toHaveLength(1);
    // The builder was shown the fault: the pictures it was seen in, with its ticket on the label.
    const i = at.model.prompts.findIndex((p) => p.startsWith("Correct the site"));
    expect(at.model.pictures[i]).toEqual([expect.stringMatching(/^Screenshot: .* px, .*Tickets: T1$/)]);

    honest = true;
    const before = (await at.db.service`select id from agent_tasks where run_id = ${runId} and status = 'succeeded'`).length;
    expect(await resumeRun(at.db.service, runId, { before: planRepair })).toBe(1);
    expect(await at.drain()).toEqual(["improve-r2:succeeded", "review-r3:succeeded", "finish-r2:succeeded", "gate:succeeded"]);
    expect(await statusOf(runId)).toBe("succeeded");
    expect(before).toBe(short.length - 1); // Nothing that was finished was done again.
    expect((await latest<TicketSet>(runId, "tickets")).tickets[0]!.status).toBe("closed");
    expect(await latest<Delivery>(runId, "delivery")).toMatchObject({ ready: true, blocks: [] });

    // The client buys another domain afterwards. The old files may not go out any more, and new ones cost no model call.
    const asked = at.model.prompts.length, read = (key: string) => at.services.storage.get(key);
    await at.db.service`insert into project_briefs (workspace_id, project_id, version, content, created_by)
      values (${seed.workspaceId}, ${seed.projectId}, 2, ${json(at.db.service, { ...brief, domain: "https://whitby-pots.co.uk" })}, ${seed.userId})`;
    expect((await checkDelivery(at.db.service, read, runId)).blocks.join()).toMatch(/The domain or the location in the brief changed/);
    await extendRun(at.db.service, runId, (keys) => planNewPlace(plan[0]!.input!, keys));
    expect(await at.drain()).toEqual(["finish-r3:succeeded", "gate-r3:succeeded"]);
    expect(at.model.prompts).toHaveLength(asked);
    const site = await latest<BuiltSite>(runId, "site");
    expect(new TextDecoder().decode(await read(site.pages[1]!.key))).toContain('<link rel="canonical" href="https://whitby-pots.co.uk/classes/">');
    // A file that was changed after it was made is caught, because the gate reads what is really stored.
    await at.services.storage.put(site.files![0]!.key, new TextEncoder().encode("User-agent: *\nDisallow: /"));
    expect((await checkDelivery(at.db.service, read, runId)).blocks.join()).toMatch(/robots.txt keeps out/);
    // Another language in the brief does not turn English words into German ones.
    await at.db.service`insert into project_briefs (workspace_id, project_id, version, content, created_by)
      values (${seed.workspaceId}, ${seed.projectId}, 3, ${json(at.db.service, { ...brief, domain: "https://whitby-pots.co.uk", language: "de" })}, ${seed.userId})`;
    expect((await checkDelivery(at.db.service, read, runId)).blocks).toEqual([expect.stringMatching(/words are in British English, but the brief now asks for German/)]);
  }, 180_000);
});

describe("the order of repairs and reviews", () => {
  const options = { researchRunId: "r", designRunId: "d", seoRunId: "s", medium: "tool" } as const;
  /** Every task that changes the site, and whether a review comes after it before the gate. */
  const reviewed = (tasks: { key: string; dependsOn?: string[] }[]) => tasks.filter((t) => /^(build|improve)/.test(t.key)).every((t) => tasks.some((r) => r.key.startsWith("review") && r.dependsOn?.includes(t.key)));
  it("puts a review after every repair, and the gate after the last review", () => {
    for (const approvalMode of ["autonomous", "milestone"] as const) {
      const tasks = planBuild({ ...brief, approvalMode }, options), keys = tasks.map((t) => t.key);
      expect(reviewed(tasks)).toBe(true);
      expect(tasks.find((t) => t.key === "gate")!.dependsOn).toEqual(["finish"]);
      expect(tasks.find((t) => t.key === "finish")!.dependsOn).toEqual([keys.filter((k) => k.startsWith("review-r")).at(-1)]);
    }
    const tasks = planBuild({ ...brief, approvalMode: "milestone" }, options), last = tasks.at(-1)!;
    expect([last.key, last.dependsOn]).toEqual(["approve-build", ["gate"]]);
    const keys = tasks.map((t) => t.key);
    const again = planRevision({ key: "approve-build", input: last.input } as never, "Warmer", keys);
    expect(again.map((t) => t.key)).toEqual(["improve-r3", "review-r4", "improve-r4", "review-r5", "finish-r2", "gate-r2", "approve-build-r2"]);
    expect([reviewed(again), again[0]!.input!.note, again[2]!.input!.note]).toEqual([true, "Warmer", undefined]);
    // The limit on revisions must not lock somebody in with a site they may not approve.
    const third = { key: "approve-build-r4", input: { ...last.input, revision: 4 } } as never;
    expect(() => planRevision(third, "x", keys)).toThrow(/3 times/);
    expect(planRevision(third, "x", keys, true).length).toBe(7);
  });
  it("adds the missing review and gate to a build that was planned before they existed", () => {
    const old = ["pictures", "build", "review", "improve", "review-r2", "improve-r2"];
    expect(planClosing({}, old).map((t) => [t.key, t.dependsOn])).toEqual([["review-r3", ["improve-r2"]], ["finish", ["review-r3"]], ["gate", ["finish"]]]);
    expect(planClosing({}, planBuild(brief, options).map((t) => t.key))).toEqual([]);
  });
});

describe("a stopped task", () => {
  const schema = z.object({ word: z.string() });
  const start = async () => {
    const { seed } = await at.begin();
    return { seed, run: (await at.go(seed, "none", [{ key: "wait", title: "Wait", kind: "approval", agentId: null, dependsOn: [] }])).runId };
  };
  const agentTask = { key: "work", title: "Work", kind: "agent" as const, agentId: "frontend-builder", dependsOn: [], timeoutMs: 5_000 };
  const run = async (handler: Parameters<typeof executeTask>[3] extends infer R ? (R extends (k: string) => infer H ? H : never) : never) => {
    await at.db.service`update agent_tasks set run_after = now()`;
    const task = (await claimTask(at.db.service, 60_000))!;
    return executeTask(at.services, task, 60_000, () => handler);
  };

  it("goes on from its last answer after a crash, a time limit or a used-up budget", async () => {
    const { run: runId } = await start();
    await extendRun(at.db.service, runId, () => [agentTask]);
    at.answer = (p) => ({ word: p });
    const work = (stop?: () => Promise<unknown>) => async (tools: Parameters<Parameters<typeof run>[0]>[0]) => {
      const first = await tools.generate("coding", "first", schema);
      await stop?.();
      return { output: { both: [first.word, (await tools.generate("coding", "second", schema)).word] } };
    };
    // A crash: the worker is gone and its lease runs out.
    const crashed = (await claimTask(at.db.service, 60_000))!;
    void executeTask(at.services, crashed, 60_000, () => work(() => new Promise(() => {})));
    for (let i = 0; at.model.prompts.length < 1 && i < 100; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 300));
    await at.db.service`update agent_tasks set lease_expires_at = now() - interval '1 second' where status = 'running'`;
    expect(await reapExpired(at.db.service)).toBe(1);
    expect(at.model.prompts).toEqual(["first"]);
    // A used-up budget: the first answer is there already, the second may not be asked for.
    await at.db.service`update workflow_runs set token_budget = 10 where id = ${runId}`;
    expect(await run(work())).toBe("blocked");
    expect(at.model.prompts).toEqual(["first"]);
    // A higher limit in .env lets the same run go on. A lower one never takes anything away.
    await resumeRun(at.db.service, runId, { tokenBudget: 5 });
    expect(await run(work())).toBe("blocked");
    await resumeRun(at.db.service, runId, { tokenBudget: 100_000 });
    expect(await run(work())).toBe("succeeded");
    expect(at.model.prompts).toEqual(["first", "second"]);
    const [done] = await at.db.service`select output from agent_tasks where key = 'work'`;
    expect(done!.output).toEqual({ both: ["first", "second"] });
  }, 60_000);

  it("learns why its answer was refused, and never repeats answers that broke something", async () => {
    const { run: runId } = await start();
    await extendRun(at.db.service, runId, () => [agentTask]);
    let n = 0;
    at.answer = () => ({ word: `answer ${++n}` });
    const words: string[] = [], reasons: string[][] = [];
    const ask = (after: (tools: Parameters<Parameters<typeof run>[0]>[0]) => Promise<void>) => async (tools: Parameters<Parameters<typeof run>[0]>[0]) => {
      reasons.push(await tools.refusedBefore());
      words.push((await tools.generate("coding", "same question", schema)).word);
      await after(tools);
      return { output: {} };
    };
    expect(await run(ask(async (tools) => { await tools.refuse("The answer", ["It has no heading"]); throw new ModelError("refused", true); }))).toBe("retrying");
    expect(await run(ask(async () => { throw new TypeError("cannot read x"); }))).toBe("retrying");
    expect(await run(ask(async () => {}))).toBe("succeeded");
    expect(words).toEqual(["answer 1", "answer 2", "answer 3"]);
    expect(reasons).toEqual([[], ["It has no heading"], ["It has no heading"]]);
  }, 60_000);

  it("keeps an unlimited budget unlimited", async () => {
    const { run: runId } = await start();
    await extendRun(at.db.service, runId, () => [agentTask]);
    const task = (await claimTask(at.db.service, 60_000))!;
    await recordUsage(at.db.service, task, { provider: "p", model: "m", inputTokens: 1, outputTokens: 1, costUsd: 3 });
    await blockTask(at.db.service, task, "Stopped");
    await resumeRun(at.db.service, runId, { costBudgetUsd: 1 });
    expect((await at.db.service`select cost_budget_usd from workflow_runs where id = ${runId}`)[0]!.cost_budget_usd).toBeNull();
  });
});
