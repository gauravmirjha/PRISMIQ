import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { BUILD_RUN } from "@prismiq/agent-core";
import { connect, json, storageFromEnv } from "@prismiq/database";
import { renderSite } from "@prismiq/research-engine";
import type { BuiltSite } from "@prismiq/schemas";
import { loadEnv, need } from "./env";

// pnpm import-site <project id> <page.html> [notes.json]: puts a finished one-page site in a project's
// Site section, after the same browser checks a generated site gets. Nothing already there is changed:
// earlier sites stay in the project's history. notes.json: { idea, action, notes: [] }
const [projectId, file, about] = process.argv.slice(2);
if (!projectId || !file) throw new Error("Usage: pnpm import-site <project id> <page.html> [notes.json]");
loadEnv();
const html = await readFile(file, "utf8");
const { idea, action, notes } = { idea: path.basename(file), action: "", notes: [] as string[], ...(about && JSON.parse(await readFile(about, "utf8"))) };
const report = await renderSite([{ path: "index.html", html }], { action, signal: AbortSignal.timeout(120_000) });
console.log(report.defects.length ? `Faults:\n  ${report.defects.join("\n  ")}` : "The browser found no faults");
if (process.argv.includes("--check")) process.exit(report.defects.length ? 1 : 0);

const sql = connect(need("DATABASE_SERVICE_URL"), 1), storage = storageFromEnv();
try {
  const [p] = await sql`select p.id, p.name, p.workspace_id, p.created_by, b.id as brief_id from projects p join project_briefs b on b.project_id = p.id
    where p.id = ${projectId} order by b.version desc limit 1`;
  if (!p) throw new Error("There is no such project, or it has no brief");
  const key = `import-${createHash("sha256").update(html).digest("hex").slice(0, 32)}`;
  const [same] = await sql`select id from workflow_runs where project_id = ${p.id} and idempotency_key = ${key}`;
  if (same) console.log(`This exact page is already in "${p.name}"`);
  else {
    const taskId = randomUUID(), folder = `${p.workspace_id}/${p.id}/${taskId}`;
    const put = async (name: string, bytes: Uint8Array) => { await storage.put(`${folder}/${name}`, bytes); return `${folder}/${name}`; };
    const page = await put("index.html", new TextEncoder().encode(html));
    const shots = await Promise.all(report.shots.map(async (s, i) => ({ label: s.label, width: s.width, key: await put(`shots/${i}-${s.width}.jpg`, s.bytes) })));
    const site: BuiltSite = { idea, notes, defects: report.defects, checks: report.checks, shots, pages: [{ pageId: "home", name: "Home", path: "index.html", key: page }] };
    await sql.begin(async (tx) => {
      const [run] = await tx`insert into workflow_runs (workspace_id, project_id, brief_id, kind, status, idempotency_key, token_budget, created_by, finished_at)
        values (${p.workspace_id}, ${p.id}, ${p.brief_id}, ${BUILD_RUN}, 'succeeded', ${key}, 1, ${p.created_by}, now()) returning id`;
      await tx`insert into agent_tasks (id, workspace_id, project_id, run_id, key, title, kind, status, max_attempts, timeout_ms, finished_at)
        values (${taskId}, ${p.workspace_id}, ${p.id}, ${run!.id}, 'import', 'Add a finished page', 'approval', 'succeeded', 1, 1000, now())`;
      await tx`insert into artifacts (workspace_id, project_id, run_id, task_id, kind, content, produced_by)
        values (${p.workspace_id}, ${p.id}, ${run!.id}, ${taskId}, 'site', ${json(tx, site)}, 'imported')`;
      await tx`insert into execution_events (workspace_id, run_id, task_id, type, message) values (${p.workspace_id}, ${run!.id}, ${taskId}, 'task.note', 'A finished page was added to the project')`;
    });
    console.log(`Added to "${p.name}"`);
  }
} finally {
  await sql.end();
}
