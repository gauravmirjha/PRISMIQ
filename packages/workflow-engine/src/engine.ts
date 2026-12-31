import { json, type Db, type Sql, type Tx } from "@prismiq/database";
import {
  assertAcyclic,
  deriveRunStatus,
  taskSpecSchema,
  type ApprovalDecision,
  type TaskSpecInput,
  type TaskStatus,
} from "@prismiq/schemas";

export interface TaskRow {
  id: string;
  workspace_id: string;
  project_id: string;
  run_id: string;
  key: string;
  title: string;
  kind: "agent" | "approval";
  agent_id: string | null;
  agent_version: string | null;
  input: Record<string, unknown>;
  output: Record<string, unknown> | null;
  tool_permissions: string[];
  status: TaskStatus;
  attempt: number;
  max_attempts: number;
  timeout_ms: number;
  lease_token: string | null;
}
export type ClaimedTask = TaskRow & { lease_token: string; agent_id: string; agent_version: string };

export interface RunInput {
  workspaceId: string;
  projectId: string;
  briefId: string;
  userId: string;
  kind: string;
  idempotencyKey: string;
  tokenBudget: number;
  costBudgetUsd: number | null;
  tasks: TaskSpecInput[];
}

/** The lease was lost or the task was cancelled: this worker's result no longer counts. */
export class LeaseLostError extends Error {
  constructor() {
    super("The task is no longer held by this worker");
  }
}
export class ConflictError extends Error {}

export async function recordEvent(
  db: Db,
  e: { workspaceId: string; runId: string; taskId?: string | null; type: string; message: string; data?: unknown },
): Promise<void> {
  await db`insert into execution_events (workspace_id, run_id, task_id, type, message, data)
    values (${e.workspaceId}, ${e.runId}, ${e.taskId ?? null}, ${e.type}, ${e.message}, ${json(db, e.data ?? {})})`;
}

const lockRun = (tx: Tx, runId: string) => tx`select id from workflow_runs where id = ${runId} for update`;

async function insertTasks(
  tx: Tx,
  run: { id: string; workspaceId: string; projectId: string },
  specs: TaskSpecInput[],
  parentTaskId: string | null = null,
): Promise<void> {
  const tasks = specs.map((s) => taskSpecSchema.parse(s));
  const ids = new Map<string, string>(
    (await tx`select key, id from agent_tasks where run_id = ${run.id}`).map((r) => [r.key, r.id]),
  );
  assertAcyclic([...[...ids.keys()].map((key) => ({ key, dependsOn: [] })), ...tasks]);
  const offset = ids.size;
  for (const [i, t] of tasks.entries()) {
    const [agent] = t.agentId
      ? await tx`select v.version, v.definition from agents a
          join agent_versions v on v.agent_id = a.id and v.version = a.current_version where a.id = ${t.agentId}`
      : [];
    if (t.agentId && !agent) throw new Error(`Agent "${t.agentId}" is not registered`);
    const [row] = await tx`insert into agent_tasks (workspace_id, project_id, run_id, parent_task_id, key, title,
        kind, agent_id, agent_version, input, tool_permissions, max_attempts, timeout_ms, position)
      values (${run.workspaceId}, ${run.projectId}, ${run.id}, ${parentTaskId}, ${t.key}, ${t.title}, ${t.kind},
        ${t.agentId}, ${agent?.version ?? null}, ${json(tx, t.input)}, ${agent?.definition.allowed_tools ?? []},
        ${t.maxAttempts}, ${t.timeoutMs}, ${offset + i}) returning id`;
    ids.set(t.key, row!.id);
  }
  for (const t of tasks) {
    for (const dep of t.dependsOn) {
      await tx`insert into task_dependencies (task_id, depends_on, workspace_id)
        values (${ids.get(t.key)!}, ${ids.get(dep)!}, ${run.workspaceId})`;
    }
  }
}

/** Promotes tasks whose dependencies are done, then recomputes the run's status. */
async function settle(tx: Tx, runId: string): Promise<void> {
  await tx`update agent_tasks t
    set status = case when t.kind = 'approval' then 'waiting_for_approval' else 'ready' end
    where t.run_id = ${runId} and t.status = 'queued' and not exists (
      select 1 from task_dependencies d join agent_tasks p on p.id = d.depends_on
      where d.task_id = t.id and p.status <> 'succeeded')`;
  const rows = await tx<{ status: TaskStatus }[]>`select status from agent_tasks where run_id = ${runId}`;
  const status = deriveRunStatus(rows.map((r) => r.status));
  const over = ["succeeded", "failed", "cancelled"].includes(status);
  await tx`update workflow_runs set status = ${status}, finished_at = ${over ? tx`now()` : null}
    where id = ${runId} and status <> ${status}`;
}

/** Creates the run once. Repeating the same idempotency key returns the first run. */
export async function createRun(sql: Sql, input: RunInput): Promise<{ runId: string; created: boolean }> {
  return sql.begin(async (tx) => {
    await tx`select id from projects where id = ${input.projectId} for update`;
    const [same] = await tx`select id from workflow_runs
      where project_id = ${input.projectId} and idempotency_key = ${input.idempotencyKey}`;
    if (same) return { runId: same.id as string, created: false };
    const [live] = await tx`select id from workflow_runs where project_id = ${input.projectId}
      and kind = ${input.kind} and status in ('active', 'waiting_for_approval', 'blocked')`;
    if (live) throw new ConflictError("This project already has a run in progress. Finish or cancel it first.");
    const [run] = await tx`insert into workflow_runs
        (workspace_id, project_id, brief_id, kind, idempotency_key, token_budget, cost_budget_usd, created_by)
      values (${input.workspaceId}, ${input.projectId}, ${input.briefId}, ${input.kind}, ${input.idempotencyKey},
        ${input.tokenBudget}, ${input.costBudgetUsd}, ${input.userId}) returning id`;
    const runId = run!.id as string;
    await insertTasks(tx, { id: runId, workspaceId: input.workspaceId, projectId: input.projectId }, input.tasks);
    await recordEvent(tx, { workspaceId: input.workspaceId, runId, type: "run.created", message: "Run started" });
    await settle(tx, runId);
    return { runId, created: true };
  });
}

/** Takes one due task. SKIP LOCKED keeps workers from ever sharing a task. */
export async function claimTask(sql: Sql, leaseMs: number): Promise<ClaimedTask | null> {
  const [task] = await sql<ClaimedTask[]>`
    update agent_tasks set status = 'running', attempt = attempt + 1, lease_token = gen_random_uuid(),
      lease_expires_at = now() + ${leaseMs} * interval '1 millisecond',
      started_at = coalesce(started_at, now()), error = null
    where id = (
      select id from agent_tasks where status in ('ready', 'retrying') and run_after <= now()
      order by run_after, created_at, position limit 1 for update skip locked)
    returning *`;
  if (!task) return null;
  await recordEvent(sql, {
    workspaceId: task.workspace_id, runId: task.run_id, taskId: task.id, type: "task.started",
    message: `${task.title}: attempt ${task.attempt} of ${task.max_attempts}`,
  });
  return task;
}

/** Extends the lease. False means stop working: cancelled, timed out or taken over. */
export async function heartbeat(sql: Sql, task: ClaimedTask, leaseMs: number): Promise<boolean> {
  const rows = await sql`update agent_tasks
    set lease_expires_at = now() + ${leaseMs} * interval '1 millisecond'
    where id = ${task.id} and status = 'running' and lease_token = ${task.lease_token} returning id`;
  return rows.length === 1;
}

/** Locks the task and proves this worker still owns it before anything is written. */
async function holdLease(tx: Tx, task: ClaimedTask): Promise<void> {
  await lockRun(tx, task.run_id);
  const rows = await tx`select id from agent_tasks
    where id = ${task.id} and status = 'running' and lease_token = ${task.lease_token} for update`;
  if (rows.length !== 1) throw new LeaseLostError();
}

/** Saves results and finishes the task in one transaction, so neither exists alone. */
export async function completeTask(
  sql: Sql,
  task: ClaimedTask,
  output: Record<string, unknown>,
  persist?: (tx: Tx) => Promise<void>,
): Promise<void> {
  await sql.begin(async (tx) => {
    await holdLease(tx, task);
    await persist?.(tx);
    await tx`update agent_tasks set status = 'succeeded', output = ${json(tx, output)}, lease_token = null,
      lease_expires_at = null, finished_at = now() where id = ${task.id}`;
    await recordEvent(tx, {
      workspaceId: task.workspace_id, runId: task.run_id, taskId: task.id, type: "task.succeeded",
      message: `${task.title}: done`,
    });
    await settle(tx, task.run_id);
  });
}

export const backoffMs = (attempt: number) => Math.min(60_000, 2_000 * 2 ** (attempt - 1));

async function applyFailure(
  tx: Tx,
  task: TaskRow,
  failure: { message: string; retryable: boolean },
): Promise<"retrying" | "failed"> {
  const retry = failure.retryable && task.attempt < task.max_attempts;
  const status = retry ? "retrying" : "failed";
  await tx`update agent_tasks set status = ${status}, lease_token = null, lease_expires_at = null,
    error = ${json(tx, failure)},
    run_after = now() + ${retry ? backoffMs(task.attempt) : 0} * interval '1 millisecond',
    finished_at = ${retry ? null : tx`now()`}, dead_lettered_at = ${retry ? null : tx`now()`}
    where id = ${task.id}`;
  await recordEvent(tx, {
    workspaceId: task.workspace_id, runId: task.run_id, taskId: task.id, type: `task.${status}`,
    message: `${task.title}: ${failure.message}`,
  });
  await settle(tx, task.run_id);
  return status;
}

export async function failTask(
  sql: Sql,
  task: ClaimedTask,
  failure: { message: string; retryable: boolean },
): Promise<"retrying" | "failed"> {
  return sql.begin(async (tx) => {
    await holdLease(tx, task);
    return applyFailure(tx, task, failure);
  });
}

/** Parks a task on something a person must fix, such as a missing key or a spent budget. */
export async function blockTask(sql: Sql, task: ClaimedTask, reason: string): Promise<void> {
  await sql.begin(async (tx) => {
    await holdLease(tx, task);
    await tx`update agent_tasks set status = 'blocked', lease_token = null, lease_expires_at = null,
      attempt = attempt - 1, error = ${json(tx, { message: reason, retryable: true })} where id = ${task.id}`;
    await recordEvent(tx, {
      workspaceId: task.workspace_id, runId: task.run_id, taskId: task.id, type: "task.blocked",
      message: `${task.title}: ${reason}`,
    });
    await settle(tx, task.run_id);
  });
}

/** Recovers tasks whose worker died. Returns how many were recovered. */
export async function reapExpired(sql: Sql): Promise<number> {
  const stale = await sql`select id, run_id from agent_tasks
    where status = 'running' and lease_expires_at < now()`;
  let reaped = 0;
  for (const { id, run_id } of stale) {
    await sql.begin(async (tx) => {
      await lockRun(tx, run_id);
      const [task] = await tx<TaskRow[]>`select * from agent_tasks
        where id = ${id} and status = 'running' and lease_expires_at < now() for update`;
      if (!task) return;
      await applyFailure(tx, task, { message: "The worker stopped responding", retryable: true });
      reaped++;
    });
  }
  return reaped;
}

const keysOf = async (tx: Tx, runId: string): Promise<string[]> => (await tx`select key from agent_tasks where run_id = ${runId} order by position`).map((r) => r.key);

export interface ResumeOptions {
  /** Today's limits. A run that used up its old limit can go on under a higher one; a limit is never lowered. */
  tokenBudget?: number;
  costBudgetUsd?: number;
  /** Work to do before a stopped task is tried again. An empty list means: just try it again. */
  before?: (task: TaskRow, keys: string[]) => TaskSpecInput[];
}

/** Puts blocked and failed tasks back in line with a fresh set of attempts. Everything that was finished stays finished. */
export async function resumeRun(sql: Sql, runId: string, options: ResumeOptions = {}): Promise<number> {
  return sql.begin(async (tx) => {
    await lockRun(tx, runId);
    const stopped = await tx<TaskRow[]>`select * from agent_tasks where run_id = ${runId} and status in ('blocked', 'failed') order by position for update`;
    if (!stopped[0]) return 0;
    const { workspace_id: workspaceId, project_id: projectId } = stopped[0];
    if (options.tokenBudget) await tx`update workflow_runs set token_budget = greatest(token_budget, ${options.tokenBudget}) where id = ${runId}`;
    if (options.costBudgetUsd !== undefined) {
      // No limit at all is written as null, and stays that way.
      await tx`update workflow_runs set cost_budget_usd = case when cost_budget_usd is null then null else greatest(cost_budget_usd, ${options.costBudgetUsd}::numeric) end where id = ${runId}`;
    }
    for (const task of stopped) {
      const extra = options.before?.(task, await keysOf(tx, runId)) ?? [], last = extra.at(-1);
      if (last) {
        await insertTasks(tx, { id: runId, workspaceId, projectId }, extra, task.id);
        await tx`insert into task_dependencies (task_id, depends_on, workspace_id)
          select ${task.id}, id, workspace_id from agent_tasks where run_id = ${runId} and key = ${last.key}`;
      }
      await tx`update agent_tasks set status = ${last ? "queued" : "ready"}, attempt = 0, run_after = now(), error = null,
        dead_lettered_at = null, finished_at = null where id = ${task.id}`;
    }
    await recordEvent(tx, {
      workspaceId, runId, type: "run.resumed",
      message: `Resumed ${stopped.length} ${stopped.length === 1 ? "task" : "tasks"}`,
    });
    await settle(tx, runId);
    return stopped.length;
  });
}

/** Adds work to the end of a run that was planned before that work existed. What is finished stays finished. */
export async function extendRun(sql: Sql, runId: string, more: (keys: string[]) => TaskSpecInput[]): Promise<number> {
  return sql.begin(async (tx) => {
    await lockRun(tx, runId);
    const [run] = await tx`select workspace_id, project_id, status from workflow_runs where id = ${runId}`;
    if (!run || run.status === "cancelled") throw new ConflictError("This run was cancelled, so nothing can be added to it.");
    const added = more(await keysOf(tx, runId));
    if (!added.length) return 0;
    await insertTasks(tx, { id: runId, workspaceId: run.workspace_id, projectId: run.project_id }, added);
    await recordEvent(tx, { workspaceId: run.workspace_id, runId, type: "run.extended", message: `Added ${added.length} ${added.length === 1 ? "task" : "tasks"}` });
    await settle(tx, runId);
    return added.length;
  });
}

export async function cancelRun(sql: Sql, runId: string): Promise<void> {
  await sql.begin(async (tx) => {
    await lockRun(tx, runId);
    const rows = await tx`update agent_tasks set status = 'cancelled', lease_token = null,
      lease_expires_at = null, finished_at = now()
      where run_id = ${runId} and status not in ('succeeded', 'failed', 'cancelled') returning workspace_id`;
    if (!rows[0]) return;
    await recordEvent(tx, {
      workspaceId: rows[0].workspace_id, runId, type: "run.cancelled", message: "Run cancelled",
    });
    await settle(tx, runId);
  });
}

/** Records a person's decision. "Changes requested" may add follow-up tasks. */
export async function decideApproval(
  sql: Sql,
  input: { taskId: string; userId: string; decision: ApprovalDecision; note: string; choice?: string },
  followUp?: (task: TaskRow, keys: string[]) => TaskSpecInput[],
  /** Saves what an approval decided, in the same transaction. */
  onApproved?: (tx: Tx, task: TaskRow) => Promise<void>,
): Promise<void> {
  await sql.begin(async (tx) => {
    const [ref] = await tx`select run_id from agent_tasks where id = ${input.taskId}`;
    if (!ref) throw new ConflictError("That approval no longer exists.");
    await lockRun(tx, ref.run_id);
    const [task] = await tx<TaskRow[]>`select * from agent_tasks where id = ${input.taskId} for update`;
    if (task?.status !== "waiting_for_approval") throw new ConflictError("That approval was already decided.");
    await tx`insert into approvals (workspace_id, task_id, decision, note, decided_by)
      values (${task.workspace_id}, ${task.id}, ${input.decision}, ${input.note}, ${input.userId})`;
    if (input.decision === "changes_requested" && followUp) {
      const run = { id: task.run_id, workspaceId: task.workspace_id, projectId: task.project_id };
      const added = followUp(task, await keysOf(tx, task.run_id));
      await insertTasks(tx, run, added, task.id);
      // Anything that was waiting on this approval now waits on the last follow-up.
      const last = added.at(-1);
      if (last) {
        await tx`update task_dependencies d set depends_on = n.id from agent_tasks n
          where d.depends_on = ${task.id} and n.run_id = ${task.run_id} and n.key = ${last.key}
            and d.task_id not in (select id from agent_tasks where parent_task_id = ${task.id})`;
      }
    }
    if (input.decision === "approved") await onApproved?.(tx, task);
    await tx`update agent_tasks set status = 'succeeded', finished_at = now(),
      output = ${json(tx, { decision: input.decision, note: input.note, ...(input.choice && { choice: input.choice }) })} where id = ${task.id}`;
    await recordEvent(tx, {
      workspaceId: task.workspace_id, runId: task.run_id, taskId: task.id, type: `approval.${input.decision}`,
      message: `${task.title}: ${input.decision === "approved" ? "approved" : "changes requested"}`,
    });
    await settle(tx, task.run_id);
  });
}
