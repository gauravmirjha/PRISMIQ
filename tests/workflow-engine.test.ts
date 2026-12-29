import { asUser } from "@prismiq/database";
import { planRevision } from "@prismiq/agent-core";
import { TASK_STATUSES, canTransition, type TaskSpecInput } from "@prismiq/schemas";
import {
  blockTask, budgetProblem, cancelRun, claimTask, completeTask, ConflictError, createRun, decideApproval,
  failTask, heartbeat, LeaseLostError, reapExpired, recordUsage, resumeRun,
} from "@prismiq/workflow-engine";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedProject, testDatabase, type TestDb } from "./support/database";

let db: TestDb;
let seed: Awaited<ReturnType<typeof seedProject>>;
beforeAll(async () => void (db = await testDatabase()));
afterAll(() => db.close());
beforeEach(async () => {
  await db.service`delete from projects`;
  seed = await seedProject(db.service);
});

const agent = (key: string, ...dependsOn: string[]): TaskSpecInput => ({ key, title: key, kind: "agent", agentId: "research", dependsOn });
const gate = (key: string, redoKey: string): TaskSpecInput => ({
  key, title: key, kind: "approval", agentId: null, dependsOn: [redoKey],
  input: { redo: { key: redoKey, title: redoKey, agentId: "research" }, revision: 1 },
});
const start = (tasks: TaskSpecInput[], idempotencyKey = "k1") =>
  createRun(db.service, { ...seed, kind: "research", idempotencyKey, tokenBudget: 1000, costBudgetUsd: null, tasks });
const claim = async () => {
  const t = await claimTask(db.service, 60_000);
  if (!t) throw new Error("nothing to claim");
  return t;
};
const statusOf = async (runId: string) => (await db.service`select status from workflow_runs where id = ${runId}`)[0]!.status;
const tasksOf = async (runId: string) =>
  Object.fromEntries((await db.service`select key, status from agent_tasks where run_id = ${runId}`).map((r) => [r.key, r.status]));

describe("durable execution", () => {
  it("enforces the same transitions in the database as in code", async () => {
    for (const from of TASK_STATUSES) {
      for (const to of TASK_STATUSES) {
        const [row] = await db.service`select app.can_transition(${from}, ${to}) as ok`;
        expect([from, to, row!.ok]).toEqual([from, to, canTransition(from, to)]);
      }
    }
    const { runId } = await start([agent("a")]);
    await expect(db.service`update agent_tasks set status = 'succeeded' where run_id = ${runId}`).rejects.toThrow(/Illegal/);
  });

  it("returns the same run for a repeated request and allows one live run", async () => {
    const first = await start([agent("a")]);
    expect(await start([agent("a")])).toEqual({ runId: first.runId, created: false });
    await expect(start([agent("a")], "k2")).rejects.toThrow(ConflictError);
  });

  it("makes dependents wait, then finishes the run", async () => {
    const { runId } = await start([agent("a"), agent("b", "a")]);
    const a = await claim();
    expect(await claimTask(db.service, 60_000)).toBeNull();
    await completeTask(db.service, a, {});
    await completeTask(db.service, await claim(), {});
    expect(await statusOf(runId)).toBe("succeeded");
  });

  it("never gives one task to two workers", async () => {
    await start(Array.from({ length: 12 }, (_, i) => agent(`t${i}`)));
    const claimed = (await Promise.all(Array.from({ length: 30 }, () => claimTask(db.service, 60_000)))).filter(Boolean);
    expect(claimed.length).toBeLessThanOrEqual(12);
    expect(new Set(claimed.map((t) => t!.id)).size).toBe(claimed.length);
  });

  it("backs off between attempts, then sets the task aside", async () => {
    const { runId } = await start([{ ...agent("a"), maxAttempts: 2 }]);
    expect(await failTask(db.service, await claim(), { message: "x", retryable: true })).toBe("retrying");
    expect(await claimTask(db.service, 60_000)).toBeNull();
    await db.service`update agent_tasks set run_after = now()`;
    expect(await failTask(db.service, await claim(), { message: "x", retryable: true })).toBe("failed");
    const [t] = await db.service`select dead_lettered_at from agent_tasks where run_id = ${runId}`;
    expect(t!.dead_lettered_at).not.toBeNull();
    expect(await statusOf(runId)).toBe("failed");
  });

  it("recovers a task from a dead worker and ignores that worker's late result", async () => {
    await start([agent("a")]);
    const dead = await claim();
    await db.service`update agent_tasks set lease_expires_at = now() - interval '1 second'`;
    expect(await reapExpired(db.service)).toBe(1);
    await db.service`update agent_tasks set run_after = now()`;
    const alive = await claim();
    expect(await heartbeat(db.service, dead, 1000)).toBe(false);
    await expect(completeTask(db.service, dead, {})).rejects.toThrow(LeaseLostError);
    await completeTask(db.service, alive, {});
  });

  it("saves nothing when finishing a task fails part way", async () => {
    const { runId } = await start([agent("a")]);
    const t = await claim();
    await expect(completeTask(db.service, t, {}, async (tx) => {
      await tx`insert into artifacts (workspace_id, project_id, run_id, task_id, kind, content, produced_by)
        values (${t.workspace_id}, ${t.project_id}, ${t.run_id}, ${t.id}, 'x', '{}', 'x')`;
      throw new Error("disk full");
    })).rejects.toThrow("disk full");
    expect(await db.service`select 1 from artifacts where run_id = ${runId}`).toHaveLength(0);
    expect(await tasksOf(runId)).toEqual({ a: "running" });
  });

  it("blocks on missing setup without using up an attempt, and resumes", async () => {
    const { runId } = await start([agent("a"), agent("b", "a")]);
    await blockTask(db.service, await claim(), "No key");
    expect(await statusOf(runId)).toBe("blocked");
    expect(await resumeRun(db.service, runId)).toBe(1);
    expect((await claim()).attempt).toBe(1);
  });

  it("resumes a finished-but-failed run", async () => {
    const { runId } = await start([agent("a")]);
    await failTask(db.service, await claim(), { message: "x", retryable: false });
    await resumeRun(db.service, runId);
    await completeTask(db.service, await claim(), {});
    expect(await statusOf(runId)).toBe("succeeded");
  });

  it("keeps tasks in the order they were planned", async () => {
    const { runId } = await start([agent("z"), agent("m", "z"), agent("a", "m")]);
    const rows = await db.service`select key from agent_tasks where run_id = ${runId} order by position`;
    expect(rows.map((r) => r.key)).toEqual(["z", "m", "a"]);
  });

  it("cancels running work", async () => {
    const { runId } = await start([agent("a"), agent("b", "a")]);
    const a = await claim();
    await cancelRun(db.service, runId);
    expect(await heartbeat(db.service, a, 1000)).toBe(false);
    expect(await tasksOf(runId)).toEqual({ a: "cancelled", b: "cancelled" });
    expect(await statusOf(runId)).toBe("cancelled");
  });

  it("stops at a budget and keeps unknown cost separate from zero", async () => {
    const { runId } = await start([agent("a")]);
    const t = await claim();
    expect(await budgetProblem(db.service, runId)).toBeNull();
    await recordUsage(db.service, t, { provider: "p", model: "m", inputTokens: 900, outputTokens: 100, costUsd: null });
    expect(await budgetProblem(db.service, runId)).toMatch(/1000 tokens/);
  });
});

describe("approvals", () => {
  const taskId = async (runId: string, key: string) =>
    (await db.service`select id from agent_tasks where run_id = ${runId} and key = ${key}`)[0]!.id as string;
  const decide = async (runId: string, key: string, decision: "approved" | "changes_requested", note = "") =>
    decideApproval(db.service, { taskId: await taskId(runId, key), userId: seed.userId, decision, note }, (t) => planRevision(t, note));

  it("holds later work until approved, and counts one decision", async () => {
    const { runId } = await start([agent("draft"), gate("ok", "draft"), agent("next", "ok")]);
    await completeTask(db.service, await claim(), {});
    expect(await statusOf(runId)).toBe("waiting_for_approval");
    expect(await claimTask(db.service, 60_000)).toBeNull();
    await decide(runId, "ok", "approved");
    await expect(decide(runId, "ok", "approved")).rejects.toThrow(ConflictError);
    expect((await claim()).key).toBe("next");
  });

  it("redoes the work on request, keeps later work waiting, and has a limit", async () => {
    const { runId } = await start([agent("draft"), gate("ok", "draft"), agent("next", "ok")]);
    await completeTask(db.service, await claim(), {});
    let key = "ok";
    for (let i = 1; i <= 3; i++) {
      await decide(runId, key, "changes_requested", "Warmer");
      const redo = await claim();
      expect([redo.key, redo.input.note]).toEqual([`draft-r${i}`, "Warmer"]);
      expect((await tasksOf(runId)).next).toBe("queued");
      await completeTask(db.service, redo, {});
      key = `ok-r${i}`;
    }
    await expect(decide(runId, key, "changes_requested", "Again")).rejects.toThrow(/3 times/);
    await decide(runId, key, "approved");
    expect((await claim()).key).toBe("next");
  });
});

describe("row level security", () => {
  it("shows each person only their own workspace and blocks writes across it", async () => {
    const { runId } = await start([agent("a")]);
    const stranger = await seedProject(db.service);
    const count = (userId: string) => asUser(userId, async (tx) => {
      const out: Record<string, number> = {};
      for (const t of ["workspaces", "projects", "project_briefs", "workflow_runs", "agent_tasks", "execution_events"]) {
        out[t] = (await tx`select 1 from ${tx(t)}`).length;
      }
      return out;
    }, db.app);
    expect(await count(seed.userId)).toEqual({ workspaces: 1, projects: 1, project_briefs: 1, workflow_runs: 1, agent_tasks: 1, execution_events: 1 });
    expect(await count(stranger.userId)).toEqual({ workspaces: 1, projects: 1, project_briefs: 1, workflow_runs: 0, agent_tasks: 0, execution_events: 0 });

    const asStranger = <T>(fn: Parameters<typeof asUser<T>>[1]) => asUser(stranger.userId, fn, db.app);
    await expect(asStranger((tx) => tx`insert into projects (workspace_id, name, created_by)
      values (${seed.workspaceId}, 'x', ${stranger.userId})`)).rejects.toThrow(/row-level security/);
    expect(await asStranger((tx) => tx`update projects set name = 'x' where id = ${seed.projectId} returning id`)).toHaveLength(0);
    // Even a member cannot touch engine state or read credentials directly.
    const asOwner = <T>(fn: Parameters<typeof asUser<T>>[1]) => asUser(seed.userId, fn, db.app);
    await expect(asOwner((tx) => tx`update workflow_runs set status = 'succeeded' where id = ${runId}`)).rejects.toThrow(/permission denied/);
    await expect(asOwner((tx) => tx`select password_hash from users`)).rejects.toThrow(/permission denied/);
    await expect(asOwner((tx) => tx`select * from sessions`)).rejects.toThrow(/permission denied/);
  });

  it("lets a viewer read but not write, and shows nothing without a user", async () => {
    await db.service`update workspace_members set role = 'viewer' where user_id = ${seed.userId}`;
    await expect(asUser(seed.userId, (tx) => tx`insert into projects (workspace_id, name, created_by)
      values (${seed.workspaceId}, 'x', ${seed.userId})`, db.app)).rejects.toThrow(/row-level security/);
    expect(await db.app`select 1 from projects`).toHaveLength(0);
  });

  it("has a policy decision on every table", async () => {
    const open = await db.service`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`;
    expect(open.map((r) => r.relname)).toEqual([]);
  });
});
