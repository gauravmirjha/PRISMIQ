import { ConfigurationError, ModelError } from "@prismiq/model-providers";
import type { AgentDefinition } from "@prismiq/schemas";
import { blockTask, completeTask, failTask, heartbeat, LeaseLostError, type ClaimedTask } from "@prismiq/workflow-engine";
import { BlockedError, handlerFor, PermanentError, type Handler } from "./handlers";
import { PermissionError, Toolbox, type Services } from "./toolbox";

export type { Services } from "./toolbox";
export { Toolbox, PermissionError } from "./toolbox";

class TimeoutError extends Error {}

/** Runs one claimed task to a recorded outcome. Resolves in every case but a lost database. */
export async function executeTask(
  services: Services,
  task: ClaimedTask,
  leaseMs: number,
  resolve: (key: string) => Handler = handlerFor,
): Promise<string> {
  const { sql } = services;
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(new TimeoutError(`Stopped after ${Math.round(task.timeout_ms / 1000)} seconds`)),
    task.timeout_ms,
  );
  let beating = false;
  const beat = setInterval(() => {
    if (beating) return;
    beating = true;
    heartbeat(sql, task, leaseMs)
      .then((held) => held || controller.abort(new LeaseLostError()))
      .catch(() => {}) // A missed beat is survivable; the lease covers several.
      .finally(() => (beating = false));
  }, leaseMs / 4);
  let tools: Toolbox | undefined;
  try {
    const [row] = await sql<{ definition: AgentDefinition }[]>`select definition from agent_versions
      where agent_id = ${task.agent_id} and version = ${task.agent_version}`;
    if (!row) throw new PermanentError(`${task.agent_id}@${task.agent_version} is not registered`);
    tools = new Toolbox(task, row.definition, controller.signal, services);
    const aborted = new Promise<never>((_, reject) =>
      controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true }),
    );
    aborted.catch(() => {});
    const result = await Promise.race([resolve(task.key)(tools, sql), aborted]);
    await completeTask(sql, task, result.output, result.persist);
    return "succeeded";
  } catch (e) {
    if (e instanceof LeaseLostError) return "superseded";
    try {
      if (e instanceof ConfigurationError || e instanceof BlockedError) {
        await blockTask(sql, task, e.message);
        return "blocked";
      }
      const message = e instanceof Error ? e.message : String(e);
      // Answers are kept when the work was only interrupted. After any other fault they are the likely cause.
      if (!(e instanceof TimeoutError || e instanceof ModelError)) await tools?.discard(message.slice(0, 200)).catch(() => {});
      const retryable =
        e instanceof PermanentError || e instanceof PermissionError
          ? false
          : e instanceof Error && "retryable" in e ? Boolean(e.retryable) : true;
      return await failTask(sql, task, { message: message.slice(0, 1000), retryable });
    } catch (inner) {
      if (inner instanceof LeaseLostError) return "superseded";
      throw inner;
    }
  } finally {
    clearTimeout(timeout);
    clearInterval(beat);
  }
}
