import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { json, type Sql } from "@prismiq/database";
import { agentDefinitionSchema, GENRE_AGENTS, type AgentDefinition } from "@prismiq/schemas";

/** Reads agents/<group>/<id>/{agent.json,instructions.md} and validates each one. */
export async function loadAgentDefinitions(root: string): Promise<AgentDefinition[]> {
  const files = (await readdir(root, { recursive: true })).filter((f) => path.basename(f) === "agent.json").sort();
  const definitions = await Promise.all(
    files.map(async (file) => {
      const dir = path.dirname(path.join(root, file));
      const parsed = agentDefinitionSchema.safeParse(JSON.parse(await readFile(path.join(dir, "agent.json"), "utf8")));
      if (!parsed.success) throw new Error(`${file}: ${parsed.error.message}`);
      if (parsed.data.agent_id !== path.basename(dir)) throw new Error(`${file}: agent_id must match its folder name`);
      const instructions = (await readFile(path.join(dir, "instructions.md"), "utf8")).replaceAll("\r\n", "\n").trim();
      if (!instructions) throw new Error(`${file}: instructions.md is empty`);
      return { ...parsed.data, system_instructions: instructions };
    }),
  );
  if (new Set(definitions.map((d) => d.agent_id)).size !== definitions.length) throw new Error("Agent ids must be unique");
  return definitions;
}

/** Publishes new versions. Changing a definition without a new version is an error. */
export async function syncAgentRegistry(sql: Sql, definitions: AgentDefinition[]): Promise<string[]> {
  return sql.begin(async (tx) => {
    const published: string[] = [];
    for (const d of definitions) {
      const hash = createHash("sha256").update(JSON.stringify(d)).digest("hex");
      const [existing] = await tx`select content_hash from agent_versions
        where agent_id = ${d.agent_id} and version = ${d.version}`;
      if (existing && existing.content_hash !== hash) {
        throw new Error(`Agent "${d.agent_id}" changed but is still version ${d.version}. Raise its version.`);
      }
      if (!existing) {
        await tx`insert into agent_versions (agent_id, version, definition, content_hash)
          values (${d.agent_id}, ${d.version}, ${json(tx, d)}, ${hash})`;
        published.push(`${d.agent_id}@${d.version}`);
      }
      await tx`insert into agents (id, name, department, current_version)
        values (${d.agent_id}, ${d.name}, ${d.department}, ${d.version})
        on conflict (id) do update set name = excluded.name, department = excluded.department,
          current_version = excluded.current_version, updated_at = now()
        where agents.current_version <> excluded.current_version`;
    }
    return published;
  });
}

/** Agents that have a working handler today. The rest are defined but not built. */
export const RUNNABLE_AGENTS: ReadonlySet<string> = new Set([
  "orchestrator", "research", "browser-research", "design-intelligence", "ux-architect", "creative-director",
  "content-strategist", "seo-specialist", "picture-master", "ui-designer", ...GENRE_AGENTS, "motion-master", "frontend-builder", "design-quality-director",
]);
