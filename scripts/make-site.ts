import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  BUILD_RUN, DESIGN_RUN, loadAgentDefinitions, loadSharedKnowledge, planBuild, planDesign, planResearch, planSeo, RESEARCH_RUN, SEO_RUN,
  syncAgentRegistry, syncSharedKnowledge,
} from "@prismiq/agent-core";
import { executeTask, type Services } from "@prismiq/agent-core/worker";
import { connect, json, LocalStorage, migrate } from "@prismiq/database";
import { ResearchBrowser } from "@prismiq/research-engine";
import { briefSchema, designTasteSchema, type BuiltSite, type TaskSpecInput } from "@prismiq/schemas";
import { claimTask, createRun, resumeRun } from "@prismiq/workflow-engine";
import { ROOT } from "./env";
import { startPostgres } from "./postgres";

// pnpm make-site <brief.json>: runs every agent from brief to finished site without the studio.
// It uses the signed-in Claude Code program unless another provider is set, and its own local
// database in .data/make, so stopping and starting again continues where it left off.
const file = process.argv[2];
if (!file) throw new Error("Usage: pnpm make-site <brief.json>");
const { name, slug, brief: raw, taste: wanted } = JSON.parse(await readFile(file, "utf8")) as { name: string; slug: string; brief: object; taste?: object };
if (!name || !/^[a-z0-9-]+$/.test(slug)) throw new Error("The brief needs a name, and a slug of lowercase letters, digits and hyphens");
const brief = briefSchema.parse({ ...raw, approvalMode: "autonomous" });
const taste = designTasteSchema.parse(wanted ?? {});
if (!process.env.MODEL_ROUTES) process.env.CLAUDE_CODE ||= "1";
const home = path.join(ROOT, ".data", "make", slug);
const out = path.join(ROOT, "output", "sites", slug);
await mkdir(home, { recursive: true });
const pg = await startPostgres({ dir: path.join(home, "pg"), port: 54_391, password: "local-make-password" });
const sql = connect(pg.url(), 4);
const storage = new LocalStorage(path.join(home, "files"));
const opened: Promise<ResearchBrowser>[] = [];
const services: Services = {
  sql, storage, search: null,
  browser: () => opened[0] ?? (opened.push(ResearchBrowser.launch()), opened[0]!),
};
const started = Date.now();
const log = (m: string) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(5)}s  ${m}`);
try {
  await migrate(sql, path.join(ROOT, "supabase", "migrations"));
  await syncAgentRegistry(sql, await loadAgentDefinitions(path.join(ROOT, "agents")));
  await syncSharedKnowledge(sql, await loadSharedKnowledge(path.join(ROOT, "design-knowledge")));
  let [project] = await sql`select p.id, p.workspace_id, p.created_by, b.id as brief_id from projects p join project_briefs b on b.project_id = p.id order by b.version desc limit 1`;
  if (!project) {
    const [user] = await sql`insert into users (email, display_name, password_hash) values ('local@prismiq.invalid', 'Local', 'x') returning id`;
    const [ws] = await sql`insert into workspaces (name) values ('Local') returning id`;
    const [p] = await sql`insert into projects (workspace_id, name, created_by) values (${ws!.id}, ${name}, ${user!.id}) returning id`;
    const [b] = await sql`insert into project_briefs (workspace_id, project_id, version, content, created_by)
      values (${ws!.id}, ${p!.id}, 1, ${json(sql, brief)}, ${user!.id}) returning id`;
    project = { id: p!.id, workspace_id: ws!.id, created_by: user!.id, brief_id: b!.id } as never;
  }
  const at = project!;
  // --redo design throws away that stage and everything built on it.
  const order = [RESEARCH_RUN, DESIGN_RUN, SEO_RUN, BUILD_RUN];
  const redo = process.argv.includes("--redo") ? process.argv[process.argv.indexOf("--redo") + 1] : undefined;
  if (redo !== undefined) {
    if (!order.includes(redo)) throw new Error(`--redo needs one of ${order.join(", ")}`);
    await sql`update workflow_runs set status = 'cancelled' where project_id = ${at.id} and kind in ${sql(order.slice(order.indexOf(redo)))}`;
  }
  const stage = async (kind: string, tasks: TaskSpecInput[]): Promise<string> => {
    let [run] = await sql`select id, status from workflow_runs where project_id = ${at.id} and kind = ${kind} and status <> 'cancelled' order by created_at desc limit 1`;
    if (run?.status === "succeeded") return log(`${kind}: already done`), run.id;
    if (run && ["blocked", "failed"].includes(run.status)) await resumeRun(sql, run.id);
    if (!run) {
      const { runId } = await createRun(sql, {
        workspaceId: at.workspace_id, projectId: at.id, briefId: at.brief_id, userId: at.created_by, kind, idempotencyKey: randomUUID(),
        tokenBudget: 3_000_000, costBudgetUsd: null, tasks,
      });
      run = { id: runId } as never;
    }
    log(`${kind}: working`);
    const id = run!.id as string;
    const live = async () => (await sql`select status from workflow_runs where id = ${id}`)[0]!.status === "active";
    await Promise.all([0, 1].map(async () => {
      while (await live()) {
        const task = await claimTask(sql, 60_000);
        if (task) {
          const result = await executeTask(services, task, 60_000);
          log(`  ${task.title}: ${result}`);
          if (result === "succeeded") continue;
          const [why] = await sql`select message from execution_events where task_id = ${task.id} and type <> 'task.note' order by id desc limit 1`;
          console.log(`         ${why?.message.slice(0, 900)}`);
        }
        else await new Promise((r) => setTimeout(r, 1000));
      }
    }));
    const [end] = await sql`select status from workflow_runs where id = ${id}`;
    for (const e of await sql`select message from execution_events where run_id = ${id} and type = 'task.note' order by id`) console.log(`         ${e.message.slice(0, 600)}`);
    if (end!.status !== "succeeded") {
      const wrong = await sql`select title, error ->> 'message' as why from agent_tasks where run_id = ${id} and error is not null`;
      throw new Error(`${kind} is ${end!.status}. ${wrong.map((w) => `${w.title}: ${w.why}`).join("; ")}`);
    }
    return id;
  };
  const researchRunId = await stage(RESEARCH_RUN, planResearch(brief, { searchConfigured: false }));
  const designRunId = await stage(DESIGN_RUN, planDesign(brief, { researchRunId, taste }));
  const seoRunId = await stage(SEO_RUN, planSeo(brief, { researchRunId, designRunId }));
  const buildRunId = await stage(BUILD_RUN, planBuild(brief, { researchRunId, designRunId, seoRunId }));

  const saved = await sql`select distinct on (kind) kind, content, task_id from artifacts where project_id = ${at.id} order by kind, created_at desc`;
  const get = (kind: string) => saved.find((a) => a.kind === kind)?.content;
  const site = get("site") as BuiltSite;
  await rm(out, { recursive: true, force: true });
  for (const p of site.pages) {
    await mkdir(path.dirname(path.join(out, p.path)), { recursive: true });
    await writeFile(path.join(out, p.path), await storage.get(p.key));
  }
  await mkdir(path.join(out, "plan"), { recursive: true });
  for (const a of saved) await writeFile(path.join(out, "plan", `${a.kind}.json`), JSON.stringify(a.content, null, 2));
  const [used] = await sql`select sum(input_tokens)::int as i, sum(output_tokens)::int as o, count(*)::int as n from execution_costs where run_id in (select id from workflow_runs where project_id = ${at.id})`;
  log(`Finished run ${buildRunId.slice(0, 8)}: ${out}`);
  console.log(`Idea: ${site.idea}\nModel calls: ${used!.n}, tokens in ${used!.i}, out ${used!.o}\nFaults left: ${site.defects.length}${site.defects.map((d) => `\n  - ${d}`).join("")}\nNotes:${site.notes.map((n) => `\n  - ${n}`).join("")}`);
} finally {
  await (await opened[0])?.close();
  await sql.end();
  await pg.stop();
}
