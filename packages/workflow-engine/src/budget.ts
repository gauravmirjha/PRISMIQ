import type { Db } from "@prismiq/database";

export interface Usage {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
}

export async function recordUsage(
  db: Db,
  task: { id: string; run_id: string; workspace_id: string },
  u: Usage,
): Promise<void> {
  await db`insert into execution_costs
    (workspace_id, run_id, task_id, provider, model, input_tokens, output_tokens, cost_usd)
    values (${task.workspace_id}, ${task.run_id}, ${task.id}, ${u.provider}, ${u.model},
      ${u.inputTokens}, ${u.outputTokens}, ${u.costUsd})`;
}

/** A plain sentence when the run may not spend any more, otherwise null. */
export async function budgetProblem(db: Db, runId: string): Promise<string | null> {
  const [r] = await db`select r.token_budget::float8 as token_budget, r.cost_budget_usd::float8 as cost_budget,
      coalesce(sum(c.input_tokens + c.output_tokens), 0)::float8 as tokens,
      coalesce(sum(c.cost_usd), 0)::float8 as cost
    from workflow_runs r left join execution_costs c on c.run_id = r.id
    where r.id = ${runId} group by r.id`;
  if (!r) return "The run no longer exists";
  if (r.tokens >= r.token_budget) return `The run has used its budget of ${r.token_budget} tokens`;
  if (r.cost_budget !== null && r.cost >= r.cost_budget) return `The run has used its budget of $${r.cost_budget}`;
  return null;
}
