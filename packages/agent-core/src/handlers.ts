import type { Sql, Tx } from "@prismiq/database";
import { ModelError } from "@prismiq/model-providers";
import {
  briefSchema,
  requirementsSchema,
  researchSynthesisSchema,
  unsupportedCitations,
  type Brief,
  type PageFacts,
  type Requirements,
} from "@prismiq/schemas";
import { z } from "zod";
import type { Toolbox } from "./toolbox";

export interface HandlerResult {
  output: Record<string, unknown>;
  persist?: (tx: Tx) => Promise<void>;
}
export type Handler = (tools: Toolbox, sql: Sql) => Promise<HandlerResult>;

/** Work that cannot succeed by trying again. */
export class PermanentError extends Error {}

/** Data for a prompt. Escaping "<" means the content can never close its own block. */
const block = (tag: string, value: unknown, attributes = "") =>
  `<${tag}${attributes}>\n${JSON.stringify(value, null, 1).replaceAll("<", "\\u003c")}\n</${tag}>`;

async function loadBrief(sql: Sql, runId: string): Promise<{ name: string; brief: Brief }> {
  const [row] = await sql`select p.name, b.content from workflow_runs r
    join projects p on p.id = r.project_id join project_briefs b on b.id = r.brief_id where r.id = ${runId}`;
  if (!row) throw new PermanentError("The brief for this run no longer exists");
  return { name: row.name, brief: briefSchema.parse(row.content) };
}

async function latestArtifact(sql: Sql, runId: string, kind: string): Promise<unknown> {
  const [row] = await sql`select content from artifacts where run_id = ${runId} and kind = ${kind}
    order by created_at desc limit 1`;
  return row?.content;
}

/** The previous version and the reviewer's note, when this task is a revision. */
async function revisionContext(tools: Toolbox, sql: Sql, kind: string): Promise<string> {
  const note = tools.task.input.note;
  if (typeof note !== "string") return "";
  const previous = await latestArtifact(sql, tools.task.run_id, kind);
  return `\n\nA person reviewed the previous version and asked for changes. Address the note and keep what still holds.\n${block("previous_version", previous)}\n${block("review_note", note)}`;
}

const requirements: Handler = async (tools, sql) => {
  const { name, brief } = await loadBrief(sql, tools.task.run_id);
  const result = await tools.generate(
    "reasoning",
    `Turn this brief into requirements.\n${block("brief", { projectName: name, ...brief })}${await revisionContext(tools, sql, "requirements")}`,
    requirementsSchema,
  );
  return {
    output: { pages: result.pages.length, openQuestions: result.openQuestions.length },
    persist: (tx) => tools.saveArtifact(tx, "requirements", result),
  };
};

const MAX_DISCOVERED = 4;

const discovery: Handler = async (tools, sql) => {
  const { brief } = await loadBrief(sql, tools.task.run_id);
  const needs = (await latestArtifact(sql, tools.task.run_id, "requirements")) as Requirements;
  const known = new Set(brief.referenceUrls.map((u) => new URL(u).hostname));
  const found = new Map<string, { url: string; title: string }>();
  for (const query of needs.searchQueries.slice(0, 4)) {
    for (const r of await tools.search(query, 10)) {
      if (!/^https?:/.test(r.url)) continue;
      const host = new URL(r.url).hostname;
      if (!known.has(host) && !found.has(host)) found.set(host, r);
    }
  }
  const results = [...found.values()].map((r, i) => ({ id: i + 1, ...r }));
  if (!results.length) {
    await tools.note("Search found nothing new");
    return { output: { urls: [] } };
  }
  const picked = await tools.generate(
    "reasoning",
    `Choose up to ${MAX_DISCOVERED} search results worth inspecting as design references. Prefer real product, brand and studio sites over articles, directories and marketplaces. Choose fewer if few are relevant.\n${block("research_questions", needs.researchQuestions)}\n${block("untrusted_source", results, ' id="search-results"')}`,
    z.object({ choices: z.array(z.object({ id: z.number().int(), reason: z.string() })) }),
  );
  const choices = picked.choices.slice(0, MAX_DISCOVERED).flatMap((c) => {
    const hit = results.find((r) => r.id === c.id);
    return hit ? [{ url: hit.url, title: hit.title, reason: c.reason }] : [];
  });
  return {
    output: { urls: [...new Set(choices.map((c) => c.url))] },
    persist: (tx) => tools.saveArtifact(tx, "discovery", { queries: needs.searchQueries.slice(0, 4), considered: results.length, choices }),
  };
};

const inspectReferences: Handler = async (tools, sql) => {
  const input = z
    .object({ urls: z.array(z.string()).optional(), urlsFrom: z.string().optional(), origin: z.enum(["brief", "search"]) })
    .parse(tools.task.input);
  let urls = input.urls ?? [];
  if (input.urlsFrom) {
    const [row] = await sql`select output from agent_tasks where run_id = ${tools.task.run_id} and key = ${input.urlsFrom}`;
    urls = z.object({ urls: z.array(z.string()) }).parse(row?.output).urls;
  }
  urls = [...new Set(urls)];
  const prefix = input.origin === "brief" ? "S" : "D";
  const records: ((tx: Tx) => Promise<void>)[] = [];
  let inspected = 0;
  // One page at a time: polite to the sites and light on memory.
  for (const [i, url] of urls.entries()) {
    const found = await tools.inspect(url);
    if (found.status === "inspected") inspected++;
    else await tools.note(`${url} was not inspected: ${found.note}`);
    records.push(await tools.recordSource(`${prefix}${i + 1}`, input.origin, found));
  }
  return {
    output: { requested: urls.length, inspected },
    persist: async (tx) => {
      for (const record of records) await record(tx);
    },
  };
};

const synthesis: Handler = async (tools, sql) => {
  const { name, brief } = await loadBrief(sql, tools.task.run_id);
  const needs = await latestArtifact(sql, tools.task.run_id, "requirements");
  const sources = await sql<{ ref: string; final_url: string; facts: PageFacts }[]>`
    select ref, final_url, facts from research_sources
    where run_id = ${tools.task.run_id} and access_status = 'inspected' order by origin, ref`;
  if (!sources.length) {
    throw new PermanentError("None of the reference sites could be inspected. Cancel this run, change the reference sites in the brief and start again");
  }
  const missed = await sql`select ref, requested_url, access_status from research_sources
    where run_id = ${tools.task.run_id} and access_status <> 'inspected'`;
  const evidence = sources
    .map((s) => block("untrusted_source", { url: s.final_url, ...s.facts }, ` id="${s.ref}"`))
    .join("\n");
  const report = await tools.generate(
    "reasoning",
    `Compare these references for the project "${name}" and answer the research questions.\n${block("visual_direction", brief.visualDirection)}\n${block("requirements", needs)}\n${evidence}\nSources that could not be read, for uncertainties only:\n${block("not_inspected", missed)}${await revisionContext(tools, sql, "research-synthesis")}`,
    researchSynthesisSchema,
  );
  const invented = unsupportedCitations(report, new Set(sources.map((s) => s.ref)));
  if (invented.length) {
    throw new ModelError(`The report cited sources that were not inspected (${invented.join(", ")}), so it was rejected`, true);
  }
  return {
    output: { patterns: report.patterns.length, principles: report.principles.length, sources: sources.length },
    persist: (tx) => tools.saveArtifact(tx, "research-synthesis", report),
  };
};

const byKey: Record<string, Handler> = {
  requirements,
  discovery,
  references: inspectReferences,
  "discovered-references": inspectReferences,
  synthesis,
};

export function handlerFor(taskKey: string): Handler {
  const handler = byKey[taskKey.replace(/-r\d+$/, "")];
  if (!handler) throw new PermanentError(`Nothing knows how to do "${taskKey}"`);
  return handler;
}
