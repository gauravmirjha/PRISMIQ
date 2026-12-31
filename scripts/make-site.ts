import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  BUILD_RUN, checkDelivery, DESIGN_RUN, loadAgentDefinitions, loadSharedKnowledge, planBuild, planClosing, planDesign, planNewPlace, planRepair, planResearch, planSeo, RESEARCH_RUN, SEO_RUN,
  runRecord, syncAgentRegistry, syncSharedKnowledge,
} from "@prismiq/agent-core";
import { executeTask, type Services } from "@prismiq/agent-core/worker";
import { connect, json, LocalStorage, migrate } from "@prismiq/database";
import { ResearchBrowser } from "@prismiq/research-engine";
import { briefSchema, designTasteSchema, languageClash, placeOf, type Brief, type BuiltSite, type Direction, type TaskSpecInput } from "@prismiq/schemas";
import { cancelRun, claimTask, createRun, extendRun, reapExpired, resumeRun } from "@prismiq/workflow-engine";
import { ROOT } from "./env";
import { newFolder, saveNew } from "./output";
import { startPostgres } from "./postgres";

// pnpm make-site <brief.json>: runs every agent from brief to finished site without the studio.
// It uses the signed-in Claude Code program unless another provider is set, and its own local
// database in .data/make, so stopping and starting again continues where it left off.
// Results go to a new folder in output/sites/<slug> every time. Nothing that is already there is changed or deleted.
const file = process.argv[2];
if (!file) throw new Error("Usage: pnpm make-site <brief.json> [--redo research|design|seo|build] [--only design] [--budget tokens]");
// Each stage may use this many tokens. A stage that stopped at its limit goes on when a higher one is given.
const tokenBudget = process.argv.includes("--budget") ? Number(process.argv[process.argv.indexOf("--budget") + 1]) : 3_000_000;
if (!Number.isInteger(tokenBudget) || tokenBudget < 1) throw new Error("--budget needs a number of tokens, such as 3000000");
// --only design stops when the three directions are ready, before anything is built on one of them.
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : undefined;
if (process.argv.includes("--only") && only !== "design") throw new Error("--only needs design");
const { name, slug, brief: raw, taste: wanted } = JSON.parse(await readFile(file, "utf8")) as { name: string; slug: string; brief: object; taste?: object };
if (!name || !/^[a-z0-9-]+$/.test(slug)) throw new Error("The brief needs a name, and a slug of lowercase letters, digits and hyphens");
const brief = briefSchema.parse({ ...raw, approvalMode: "autonomous" });
const taste = designTasteSchema.parse(wanted ?? {});
if (!process.env.MODEL_ROUTES) process.env.CLAUDE_CODE ||= "1";
const home = path.join(ROOT, ".data", "make", slug);
/** One new folder for everything this run saves: the website in "site", and how it was made in "plan". */
let folder: Promise<string> | undefined;
const out = () => (folder ??= newFolder(path.join(ROOT, "output", "sites", slug), new Date().toLocaleString("sv").slice(0, 16).replace(" ", "-").replace(":", "")));
const asJson = (name: string, value: unknown) => ({ path: `plan/${name}.json`, bytes: JSON.stringify(value, null, 2) });
let drafts = 0;
if (!brief.domain) console.log("The brief has no domain. The site will have no canonical addresses and no sitemap until you add \"domain\" to the brief.");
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
const workers: Promise<void>[] = [];
let over = false, lost: unknown, reaper: NodeJS.Timeout | undefined;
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
  // A changed brief becomes a new version. Stages made from the old one must be redone on purpose.
  // A domain or a location changes only what search engines read, so nothing has to be redone for those.
  const [current] = await sql`select content from project_briefs where id = ${project!.brief_id}`;
  const before = briefSchema.parse(current!.content), design = (b: Brief) => ({ ...b, domain: "", location: "" });
  if (!isDeepStrictEqual(before, brief)) {
    if (!process.argv.includes("--redo") && !isDeepStrictEqual(design(before), design(brief))) throw new Error("The brief changed since the last run. Add --redo research, design, seo or build to use the new one");
    const [b] = await sql`insert into project_briefs (workspace_id, project_id, version, content, created_by)
      select workspace_id, project_id, version + 1, ${json(sql, brief)}, created_by from project_briefs where id = ${project!.brief_id} returning id`;
    project = { ...project!, brief_id: b!.id } as never;
    log("The brief changed: using the new one");
  }
  const at = project!;
  // --redo design throws away that stage and everything built on it.
  const order = [RESEARCH_RUN, DESIGN_RUN, SEO_RUN, BUILD_RUN];
  const redo = process.argv.includes("--redo") ? process.argv[process.argv.indexOf("--redo") + 1] : undefined;
  if (redo !== undefined) {
    if (!order.includes(redo)) throw new Error(`--redo needs one of ${order.join(", ")}`);
    const old = await sql`select id from workflow_runs where project_id = ${at.id} and kind in ${sql(order.slice(order.indexOf(redo)))}`;
    // Tasks first: one left ready would still be handed out.
    for (const { id } of old) await cancelRun(sql, id);
    await sql`update workflow_runs set status = 'cancelled' where id = any(${old.map((r) => r.id)}) and status <> 'cancelled'`;
  }
  // The first thing worth looking at, long before the site is finished.
  const showDraft = async (runId: string) => {
    const [row] = await sql<{ content: BuiltSite }[]>`select content from artifacts where run_id = ${runId} and kind = 'draft' order by created_at desc limit 1`;
    const page = row?.content.pages[0];
    if (!page) return;
    const file = `draft-${++drafts}.html`;
    await saveNew(await out(), [{ path: file, bytes: await storage.get(page.key) }]);
    log(`  The draft can be opened: ${path.join(await out(), file)}`);
  };
  // Workers take whatever is ready, from any stage, so work that does not depend on each other overlaps.
  const work = async () => {
    while (!over) {
      const task = await claimTask(sql, 60_000);
      if (!task) { await new Promise((r) => setTimeout(r, 500)); continue; }
      const result = await executeTask(services, task, 60_000);
      log(`  ${task.title}: ${result}`);
      if (result !== "succeeded") {
        const [why] = await sql`select message from execution_events where task_id = ${task.id} and type <> 'task.note' order by id desc limit 1`;
        console.log(`         ${why?.message.slice(0, 900)}`);
      } else if (["opening", "fix-opening"].includes(task.key)) await showDraft(task.run_id);
    }
  };
  // A worker that cannot reach the database must end the run, not leave it waiting for work nobody does.
  workers.push(...[0, 1, 2].map(() => work().catch((e) => { lost ??= e; })));
  // A task that was running when this program was closed is taken up again as soon as its lease has run out.
  reaper = setInterval(() => void reapExpired(sql).then((n) => { if (n) log(`Going on with ${n} ${n === 1 ? "task that was" : "tasks that were"} stopped half-way`); }, () => {}), 5_000);
  /** Finds the run of a stage, or starts it. */
  const begin = async (kind: string, tasks: TaskSpecInput[]): Promise<string> => {
    let [run] = await sql`select id, status from workflow_runs where project_id = ${at.id} and kind = ${kind} and status <> 'cancelled' order by created_at desc limit 1`;
    // A build that was planned before the gate existed still gets its last review and the gate. Its finished work is kept.
    if (run && kind === BUILD_RUN && (await extendRun(sql, run.id, (keys) => planClosing(tasks[0]!.input!, keys)))) run.status = await statusOf(run.id);
    if (run?.status === "succeeded" && kind === BUILD_RUN) {
      const site = await newestSite(run.id);
      if (site?.files && !isDeepStrictEqual(site.place, placeOf(brief))) {
        await extendRun(sql, run.id, (keys) => planNewPlace(tasks[0]!.input!, keys));
        run.status = await statusOf(run.id);
        log("The domain or the location changed: writing new page heads and search files");
      }
    }
    if (run?.status === "succeeded") return log(`${kind}: already done`), run.id;
    if (run && ["blocked", "failed"].includes(run.status)) await resumeRun(sql, run.id, { tokenBudget, before: planRepair });
    if (!run) {
      const { runId } = await createRun(sql, {
        workspaceId: at.workspace_id, projectId: at.id, briefId: at.brief_id, userId: at.created_by, kind, idempotencyKey: randomUUID(),
        tokenBudget, costBudgetUsd: null, tasks,
      });
      run = { id: runId } as never;
    }
    log(`${kind}: working`);
    return run!.id as string;
  };
  const newestSite = async (id: string) => (await sql<{ content: BuiltSite }[]>`select content from artifacts where run_id = ${id} and kind = 'site' order by created_at desc limit 1`)[0]?.content;
  const statusOf = async (id: string) => (await sql`select status from workflow_runs where id = ${id}`)[0]!.status as string;
  const until = async (id: string, ready: () => Promise<boolean>) => {
    while ((await statusOf(id)) === "active" && !(await ready())) {
      if (lost) throw lost;
      await new Promise((r) => setTimeout(r, 500));
    }
  };
  const finish = async (kind: string, id: string): Promise<string> => {
    await until(id, async () => false);
    const [end] = await sql`select status from workflow_runs where id = ${id}`;
    for (const e of await sql`select message from execution_events where run_id = ${id} and type = 'task.note' order by id`) console.log(`         ${e.message.slice(0, 600)}`);
    if (end!.status !== "succeeded") {
      const wrong = await sql`select title, error ->> 'message' as why from agent_tasks where run_id = ${id} and error is not null`;
      throw new Error(`${kind} is ${end!.status}. ${wrong.map((w) => `${w.title}: ${w.why}`).join("; ")}`);
    }
    return id;
  };
  const stage = async (kind: string, tasks: TaskSpecInput[]) => finish(kind, await begin(kind, tasks));
  const researchRunId = await stage(RESEARCH_RUN, planResearch(brief, { searchConfigured: false }));
  const designRunId = await begin(DESIGN_RUN, planDesign(brief, { researchRunId, taste }));
  if (only === "design") {
    await finish(DESIGN_RUN, designRunId);
    const made = await sql`select distinct on (kind) kind, content from artifacts where run_id = any(${[researchRunId, designRunId]}) order by kind, created_at desc`;
    await saveNew(await out(), made.map((a) => asJson(a.kind, a.content)));
    log(`The directions are ready: ${path.join(await out(), "plan", "concepts.json")}`);
  } else {
  // The words need the page plan, not the direction. They are written while the directions are drawn.
  await until(designRunId, async () => (await sql`select 1 from artifacts where run_id = ${designRunId} and kind = 'ux'`).length > 0);
  const both = await Promise.allSettled([finish(DESIGN_RUN, designRunId), stage(SEO_RUN, planSeo(brief, { researchRunId, designRunId }))]);
  for (const b of both) if (b.status === "rejected") throw b.reason;
  const seoRunId = (both[1] as PromiseFulfilledResult<string>).value;
  const [chosen] = await sql<{ content: Direction }[]>`select content from artifacts where run_id = ${designRunId} and kind = 'direction' order by created_at desc limit 1`;
  const [words] = await sql`select content ->> 'language' as language from artifacts where run_id = ${seoRunId} and kind = 'content' order by created_at desc limit 1`;
  const clash = languageClash(words?.language ?? undefined, brief.language);
  if (clash) throw new Error(`${clash}. To make them again, add --redo seo`);
  const buildRunId = await begin(BUILD_RUN, planBuild(brief, { researchRunId, designRunId, seoRunId, medium: chosen!.content.concept.medium ?? "type" }));
  const stopped = await finish(BUILD_RUN, buildRunId).then(() => undefined, (e: Error) => e);
  // Asked here again: only a site that passes is saved as finished.
  const delivery = await checkDelivery(sql, (key) => storage.get(key), buildRunId), ready = delivery.ready && !stopped;

  const saved = await sql`select distinct on (kind) kind, content, task_id from artifacts where project_id = ${at.id} order by kind, created_at desc`;
  const site = await newestSite(buildRunId), place = ready ? "site" : "site-not-ready";
  if (!site) throw stopped ?? new Error("The build left no site");
  await saveNew(await out(), await Promise.all([...site.pages, ...(site.files ?? [])].map(async (p) => ({ path: `${place}/${p.path}`, bytes: await storage.get(p.key) }))));
  // Who did what, how long it took, what was handed on, and what became of every fault.
  const record = await runRecord(sql, [researchRunId, designRunId, seoRunId, buildRunId]);
  await saveNew(await out(), [...saved.map((a) => asJson(a.kind, a.content)), asJson("run", record)]);
  const [used] = await sql`select sum(input_tokens)::int as i, sum(output_tokens)::int as o, count(*)::int as n from execution_costs where run_id in (select id from workflow_runs where project_id = ${at.id})`;
  log(ready ? `Finished run ${buildRunId.slice(0, 8)}: ${path.join(await out(), place)}` : `Not ready to deliver. You can look at it here: ${path.join(await out(), place)}`);
  for (const b of delivery.blocks) console.log(`  Must be solved: ${b}`);
  for (const w of delivery.warnings) console.log(`  Know this: ${w}`);
  console.log(`Idea: ${site.idea}\nModel calls: ${used!.n}, tokens in ${used!.i}, out ${used!.o}\nMinutes of the build before the first review: ${record.minutesToFirstReview ?? "not known"}\nTickets: ${record.tickets.length} opened, ${record.tickets.filter((t) => t.status === "closed").length} solved and checked, ${record.tickets.filter((t) => t.status === "repaired").length} repaired but not checked, ${record.tickets.filter((t) => t.status === "open").length} open\nFaults left: ${site.defects.length}${site.defects.map((d) => `\n  - ${d}`).join("")}\nNotes:${site.notes.map((n) => `\n  - ${n}`).join("")}`);
  if (!ready) {
    process.exitCode = 1;
    console.log("Run the same command again to have it repaired and reviewed once more. Everything that is finished is kept.");
    if (stopped) console.log(stopped.message);
  }
  }
} finally {
  over = true;
  clearInterval(reaper);
  await Promise.allSettled(workers);
  await (await opened[0])?.close();
  await sql.end();
  await pg.stop();
}
