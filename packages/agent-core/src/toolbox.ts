import { createHash } from "node:crypto";
import { json, type ObjectStorage, type Sql, type Tx } from "@prismiq/database";
import { ConfigurationError, generateStructured, type ModelImage } from "@prismiq/model-providers";
import { fetchPicture, findPictures, renderSite, type FoundPicture, type Inspection, type RenderReport, type ResearchBrowser, type SearchProvider, type SearchResult } from "@prismiq/research-engine";
import type { AgentDefinition, ArtifactKind, KnowledgeSet, ModelCapability, SiteCheck, ToolId } from "@prismiq/schemas";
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

  async generate<T extends z.ZodType>(capability: ModelCapability, prompt: string, schema: T, images?: ModelImage[]): Promise<z.infer<T>> {
    this.assert("model.generate");
    const problem = await budgetProblem(this.services.sql, this.task.run_id);
    if (problem) throw new ConfigurationError(`${problem}. Raise the limit in .env, then start a new run`);
    return generateStructured({
      capability, prompt, schema, images, system: this.agent.system_instructions,
      maxOutputTokens: this.agent.budget_policy.max_output_tokens, effort: this.agent.budget_policy.effort, abortSignal: this.signal,
      onUsage: async (u) => {
        await recordUsage(this.services.sql, this.task, u);
        // Work that was thrown away costs as much time as work that was kept, so it must never go unseen.
        if (u.restarts) await this.note(`The model had to start its answer again (${u.restarts}). ${u.outputTokens} tokens written, with a limit of ${this.agent.budget_policy.max_output_tokens} for one answer`, u);
      },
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

  async checkSite(url: string): Promise<SiteCheck> {
    this.assert("browser.inspect");
    await this.note(`Checking ${url}`);
    const browser = await this.services.browser();
    return browser.checkSite(url, this.signal);
  }

  /** Looks for pictures without licence conditions. A service that is busy is noted, not fatal. */
  async findPictures(query: string, kind: "photograph" | "print"): Promise<FoundPicture[]> {
    this.assert("pictures.find");
    try {
      return await findPictures(query, kind, this.signal);
    } catch (e) {
      this.signal.throwIfAborted();
      await this.note(`No pictures for "${query}": ${e instanceof Error ? e.message : "the service did not answer"}`);
      return [];
    }
  }

  async fetchPicture(picture: FoundPicture) {
    this.assert("pictures.find");
    return fetchPicture(picture, this.signal).catch(() => { this.signal.throwIfAborted(); return null; });
  }

  /** Reads back a file this run stored. */
  async readFile(key: string): Promise<Uint8Array> {
    if (!key.startsWith(`${this.task.workspace_id}/${this.task.run_id}/`)) throw new PermissionError("That file belongs to another run");
    return this.services.storage.get(key);
  }

  /** Opens generated pages in a separate browser with no network. */
  async render(files: { path: string; html: string }[], action: string): Promise<RenderReport> {
    this.assert("site.render");
    await this.note(`Testing ${files.length} pages in a browser`);
    return renderSite(files, { action, signal: this.signal });
  }

  /** Stores generated files for this attempt and returns their keys. */
  async storeFiles(files: { path: string; bytes: Uint8Array }[]): Promise<string[]> {
    this.assert("artifact.write");
    const t = this.task;
    return Promise.all(files.map(async (f) => {
      const key = `${t.workspace_id}/${t.run_id}/site-${t.lease_token.slice(0, 8)}/${f.path}`;
      await this.services.storage.put(key, f.bytes);
      return key;
    }));
  }

  /** The agent and version that is speaking, as it is recorded everywhere. */
  get signature(): string {
    return `${this.task.agent_id}@${this.task.agent_version}`;
  }

  async saveArtifact(tx: Tx, kind: ArtifactKind, content: unknown): Promise<void> {
    this.assert("artifact.write");
    // Versions published before contracts named their outputs have none to check.
    if (this.agent.outputs && !this.agent.outputs.includes(kind)) throw new PermissionError(`${this.agent.name} may not hand over "${kind}"`);
    const t = this.task;
    await tx`insert into artifacts (workspace_id, project_id, run_id, task_id, kind, content, produced_by)
      values (${t.workspace_id}, ${t.project_id}, ${t.run_id}, ${t.id}, ${kind}, ${json(tx, content)},
        ${this.signature})`;
  }

  /** Adds lessons as candidates. Only a person can approve them. */
  async proposeKnowledge(tx: Tx, set: KnowledgeSet, sources: { ref: string; url: string; license: string }[]): Promise<void> {
    this.assert("artifact.write");
    const t = this.task;
    for (const k of set.items) {
      const cited = sources.filter((s) => k.sourceIds.includes(s.ref)).map(({ url, license }) => ({ url, license }));
      await tx`insert into knowledge_items (workspace_id, run_id, title, category, content, when_to_use, industries, tags,
          sources, license_status, confidence, produced_by)
        values (${t.workspace_id}, ${t.run_id}, ${k.title}, ${k.category}, ${k.content}, ${k.whenToUse}, ${k.industries}, ${k.tags},
          ${json(tx, cited)}, 'principles only', ${k.confidence}, ${`${t.agent_id}@${t.agent_version}`})`;
    }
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
