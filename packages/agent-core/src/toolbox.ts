import { createHash } from "node:crypto";
import { json, type ObjectStorage, type Sql, type Tx } from "@prismiq/database";
import { ConfigurationError, generateStructured } from "@prismiq/model-providers";
import type { Inspection, ResearchBrowser, SearchProvider, SearchResult } from "@prismiq/research-engine";
import type { AgentDefinition, ModelCapability, ToolId } from "@prismiq/schemas";
import { budgetProblem, recordEvent, recordUsage, type ClaimedTask } from "@prismiq/workflow-engine";
import type { z } from "zod";

export interface Services {
  sql: Sql;
  storage: ObjectStorage;
  search: SearchProvider | null;
  browser: () => Promise<ResearchBrowser>;
}

export class PermissionError extends Error {}

/**
 * The only way a handler can act on the world. Every call checks the permissions
 * that were fixed on the task when it was created.
 */
export class Toolbox {
  readonly task: ClaimedTask;
  readonly agent: AgentDefinition;
  readonly signal: AbortSignal;
  private readonly services: Services;

  constructor(task: ClaimedTask, agent: AgentDefinition, signal: AbortSignal, services: Services) {
    this.task = task;
    this.agent = agent;
    this.signal = signal;
    this.services = services;
  }

  private assert(tool: ToolId): void {
    if (!this.task.tool_permissions.includes(tool)) {
      throw new PermissionError(`${this.agent.name} is not allowed to use ${tool}`);
    }
  }

  async note(message: string, data?: unknown): Promise<void> {
    const { workspace_id, run_id, id } = this.task;
    await recordEvent(this.services.sql, { workspaceId: workspace_id, runId: run_id, taskId: id, type: "task.note", message, data });
  }

  async generate<T extends z.ZodType>(capability: ModelCapability, prompt: string, schema: T): Promise<z.infer<T>> {
    this.assert("model.generate");
    const problem = await budgetProblem(this.services.sql, this.task.run_id);
    if (problem) throw new ConfigurationError(`${problem}. Raise the limit in .env, then start a new run`);
    return generateStructured({
      capability, prompt, schema, system: this.agent.system_instructions,
      maxOutputTokens: this.agent.budget_policy.max_output_tokens, abortSignal: this.signal,
      onUsage: (u) => recordUsage(this.services.sql, this.task, u),
    });
  }

  async search(query: string, count: number): Promise<SearchResult[]> {
    this.assert("web.search");
    if (!this.services.search) throw new ConfigurationError("Web search is not set up. Add BRAVE_SEARCH_API_KEY to .env");
    await this.note(`Searching the web for "${query}"`);
    return this.services.search.search(query, count, this.signal);
  }

  async inspect(url: string): Promise<Inspection> {
    this.assert("browser.inspect");
    await this.note(`Opening ${url}`);
    const browser = await this.services.browser();
    return browser.inspect(url, this.signal);
  }

  async saveArtifact(tx: Tx, kind: string, content: unknown): Promise<void> {
    this.assert("artifact.write");
    const t = this.task;
    await tx`insert into artifacts (workspace_id, project_id, run_id, task_id, kind, content, produced_by)
      values (${t.workspace_id}, ${t.project_id}, ${t.run_id}, ${t.id}, ${kind}, ${json(tx, content)},
        ${`${t.agent_id}@${t.agent_version}`})`;
  }

  /** Uploads screenshots now; returns the step that records the source with the task. */
  async recordSource(ref: string, origin: "brief" | "search", found: Inspection): Promise<(tx: Tx) => Promise<void>> {
    this.assert("source.record");
    const t = this.task;
    const shots = await Promise.all(
      found.screenshots.map(async ({ bytes, ...shot }) => {
        const key = `${t.workspace_id}/${t.run_id}/${ref}-${shot.label}-${t.lease_token.slice(0, 8)}.jpg`;
        await this.services.storage.put(key, bytes);
        return { ...shot, key, sha256: createHash("sha256").update(bytes).digest("hex") };
      }),
    );
    const site = new URL(found.finalUrl ?? found.requestedUrl).hostname.replace(/^www\./, "");
    return async (tx) => {
      const [row] = await tx`insert into research_sources (workspace_id, project_id, run_id, task_id, ref, requested_url,
          final_url, title, publisher, origin, access_method, access_status, access_note, facts, retrieved_at)
        values (${t.workspace_id}, ${t.project_id}, ${t.run_id}, ${t.id}, ${ref}, ${found.requestedUrl}, ${found.finalUrl},
          ${found.facts?.title ?? ""}, ${site}, ${origin}, 'Automated browser, robots.txt respected', ${found.status},
          ${found.note}, ${found.facts ? json(tx, found.facts) : null}, ${found.retrievedAt}) returning id`;
      for (const s of shots) {
        await tx`insert into reference_screenshots (workspace_id, source_id, label, width, height, storage_key, sha256)
          values (${t.workspace_id}, ${row!.id}, ${s.label}, ${s.width}, ${s.height}, ${s.key}, ${s.sha256})`;
      }
    };
  }
}
