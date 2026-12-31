import { z } from "zod";

export const TASK_STATUSES = [
  "queued",
  "ready",
  "running",
  "waiting_for_input",
  "waiting_for_approval",
  "succeeded",
  "failed",
  "cancelled",
  "retrying",
  "blocked",
] as const;
export const taskStatusSchema = z.enum(TASK_STATUSES);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

/**
 * The only legal moves between statuses. The database enforces the same table
 * in app.enforce_task_transition(); tests/workflow.test.ts compares the two.
 */
export const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  queued: ["ready", "waiting_for_approval", "cancelled", "blocked"],
  ready: ["running", "cancelled", "blocked"],
  running: [
    "succeeded",
    "failed",
    "retrying",
    "blocked",
    "waiting_for_input",
    "waiting_for_approval",
    "cancelled",
  ],
  waiting_for_input: ["ready", "cancelled"],
  waiting_for_approval: ["succeeded", "cancelled"],
  retrying: ["ready", "running", "cancelled"],
  blocked: ["ready", "queued", "cancelled"],
  succeeded: [],
  failed: ["ready", "queued"],
  cancelled: [],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TASK_TRANSITIONS[from].includes(to);
}

export const RUN_STATUSES = [
  "active",
  "waiting_for_approval",
  "blocked",
  "succeeded",
  "failed",
  "cancelled",
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** A run's status is always derived from its tasks, never set by hand. */
export function deriveRunStatus(statuses: readonly TaskStatus[]): RunStatus {
  const has = (...s: TaskStatus[]) => statuses.some((x) => s.includes(x));
  if (has("ready", "running", "retrying")) return "active";
  if (has("waiting_for_approval", "waiting_for_input")) return "waiting_for_approval";
  if (has("blocked")) return "blocked";
  if (has("failed")) return "failed";
  if (has("cancelled")) return "cancelled";
  if (has("queued")) return "active";
  return "succeeded";
}

export const approvalDecisionSchema = z.enum(["approved", "changes_requested"]);
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;

export const taskSpecSchema = z.object({
  key: z.string().regex(/^[a-z0-9.-]+$/),
  title: z.string().min(1),
  kind: z.enum(["agent", "approval"]),
  agentId: z.string().nullable(),
  input: z.record(z.string(), z.unknown()).default({}),
  dependsOn: z.array(z.string()).default([]),
  timeoutMs: z.number().int().positive().default(180_000),
  maxAttempts: z.number().int().min(1).max(10).default(3),
});
export type TaskSpec = z.infer<typeof taskSpecSchema>;
export type TaskSpecInput = z.input<typeof taskSpecSchema>;

/** Throws when keys repeat, a dependency is unknown, or the graph has a cycle. */
export function assertAcyclic(tasks: readonly Pick<TaskSpec, "key" | "dependsOn">[]): void {
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  if (byKey.size !== tasks.length) throw new Error("Task keys must be unique");
  const state = new Map<string, "open" | "done">();
  const visit = (key: string, trail: string[]) => {
    if (state.get(key) === "done") return;
    if (state.get(key) === "open") {
      throw new Error(`Task graph has a cycle: ${[...trail, key].join(" > ")}`);
    }
    const task = byKey.get(key);
    if (!task) throw new Error(`Unknown dependency "${key}"`);
    state.set(key, "open");
    for (const dep of task.dependsOn) visit(dep, [...trail, key]);
    state.set(key, "done");
  };
  for (const t of tasks) visit(t.key, []);
}
