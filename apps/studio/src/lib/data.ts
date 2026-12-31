import { asUser, type Tx } from "@prismiq/database";
import {
  briefSchema, designTasteSchema, emptyBrief, type Brief, type BuiltSite, type ConceptSet, type ContentPlan, type Delivery, type DesignTaste, type Direction, type PageFacts, type Requirements,
  type ResearchSynthesis, type RunStatus, type SeoPlan, type SiteCheck, type SiteReview, type TaskStatus, type TicketSet, type Ux,
} from "@prismiq/schemas";
import { notFound } from "next/navigation";
import { requireUser } from "./auth";

/** Every read goes through here: signed in, and limited by row level security. */
export async function query<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return asUser((await requireUser()).id, fn);
}
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const uuidOr404 = (id: string) => (UUID.test(id) ? id : notFound());

export interface Project {
  id: string;
  workspace_id: string;
  name: string;
  can_edit: boolean;
}
export async function getProject(tx: Tx, id: string): Promise<Project> {
  const [row] = await tx<Project[]>`select id, workspace_id, name, app.can_edit(workspace_id) as can_edit
    from projects where id = ${uuidOr404(id)}`;
  return row ?? notFound();
}

/** How the person wants this project's designs to look. */
export async function savedTaste(tx: Tx, projectId: string): Promise<DesignTaste> {
  const [row] = await tx`select design_taste from projects where id = ${projectId}`;
  return designTasteSchema.parse(row?.design_taste ?? {});
}

export interface SavedBrief {
  id: string | null;
  version: number;
  content: Brief;
}
export async function latestBrief(tx: Tx, projectId: string): Promise<SavedBrief> {
  const [row] = await tx`select id, version, content from project_briefs
    where project_id = ${projectId} order by version desc limit 1`;
  return row
    ? { id: row.id, version: row.version, content: briefSchema.parse(row.content) }
    : { id: null, version: 0, content: emptyBrief() };
}

export interface TaskView {
  id: string;
  key: string;
  title: string;
  kind: "agent" | "approval";
  agent: string | null;
  department: string | null;
  status: TaskStatus;
  attempt: number;
  max_attempts: number;
  problem: string | null;
  depends_on: string[];
}
export interface SourceView {
  id: string;
  ref: string;
  requested_url: string;
  final_url: string | null;
  title: string;
  publisher: string;
  access_method: string;
  access_status: string;
  access_note: string;
  license_status: string;
  retrieved_at: Date;
  facts: PageFacts | null;
  shots: { id: string; label: string; width: number; height: number }[];
}
export type RunView = NonNullable<Awaited<ReturnType<typeof latestRun>>>;
export async function latestRun(tx: Tx, projectId: string, kind: string) {
  const [run] = await tx<{ id: string; kind: string; status: RunStatus; brief_version: number; token_budget: number; created_at: Date }[]>`
    select r.id, r.kind, r.status, r.created_at, r.token_budget::float8 as token_budget, b.version as brief_version
    from workflow_runs r join project_briefs b on b.id = r.brief_id
    where r.project_id = ${projectId} and r.kind = ${kind} order by r.created_at desc limit 1`;
  if (!run) return null;
  const tasks = await tx<TaskView[]>`select t.id, t.key, t.title, t.kind, a.name as agent, a.department, t.status, t.attempt,
      t.max_attempts, t.error ->> 'message' as problem,
      coalesce(array(select p.key from task_dependencies d join agent_tasks p on p.id = d.depends_on where d.task_id = t.id), '{}') as depends_on
    from agent_tasks t left join agents a on a.id = t.agent_id where t.run_id = ${run.id} order by t.position`;
  const sources = await tx<SourceView[]>`select s.*, coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'label', x.label,
      'width', x.width, 'height', x.height) order by x.created_at, x.label) from reference_screenshots x where x.source_id = s.id), '[]') as shots
    from research_sources s where s.run_id = ${run.id} order by s.origin, s.ref`;
  const artifacts = await tx`select distinct on (kind) id, kind, content, produced_by, created_at from artifacts
    where run_id = ${run.id} order by kind, created_at desc`;
  const events = await tx<{ id: string; type: string; message: string; created_at: Date }[]>`
    select id, type, message, created_at from execution_events where run_id = ${run.id} order by id desc limit 40`;
  const [usage] = await tx`select coalesce(sum(input_tokens + output_tokens), 0)::float8 as tokens, sum(cost_usd)::float8 as cost,
      count(*) filter (where cost_usd is null)::int as unpriced, count(*)::int as calls from execution_costs where run_id = ${run.id}`;
  const [first] = await tx`select input -> 'taste' as taste from agent_tasks where run_id = ${run.id} order by position limit 1`;
  const artifact = (kind: string) => artifacts.find((a) => a.kind === kind)?.content;
  return {
    run, tasks, sources, events, taste: first?.taste ? designTasteSchema.parse(first.taste) : null,
    usage: usage as { tokens: number; cost: number | null; unpriced: number; calls: number },
    requirements: artifact("requirements") as Requirements | undefined,
    synthesis: artifact("research-synthesis") as ResearchSynthesis | undefined,
    ux: artifact("ux") as Ux | undefined,
    concepts: artifact("concepts") as ConceptSet | undefined,
    direction: artifact("direction") as Direction | undefined,
    siteCheck: artifact("site-check") as SiteCheck | undefined,
    content: artifact("content") as ContentPlan | undefined,
    seo: artifact("seo") as SeoPlan | undefined,
    review: artifact("site-review") as SiteReview | undefined,
    tickets: (artifact("tickets") as TicketSet | undefined)?.tickets,
    delivery: artifact("delivery") as Delivery | undefined,
    site: artifact("site") as BuiltSite | undefined,
    siteId: artifacts.find((a) => a.kind === "site")?.id as string | undefined,
  };
}

/** The newest finished run of a kind that left the given artifact, with the runs it was built on. */
export async function finishedRun(tx: Tx, projectId: string, kind: string, artifact: string) {
  const [row] = await tx<{ id: string; brief_id: string; content: unknown; input: Record<string, string> }[]>`
    select r.id, r.brief_id, b.content, (select t.input from agent_tasks t where t.run_id = r.id order by t.position limit 1) as input
    from workflow_runs r join project_briefs b on b.id = r.brief_id
    where r.project_id = ${projectId} and r.kind = ${kind} and r.status = 'succeeded'
      and exists (select 1 from artifacts a where a.run_id = r.id and a.kind = ${artifact})
    order by r.created_at desc limit 1`;
  return row ? { id: row.id, briefId: row.brief_id, brief: briefSchema.parse(row.content), input: row.input } : null;
}

/** The newest finished research a design can build on. */
export const approvedResearch = (tx: Tx, projectId: string) => finishedRun(tx, projectId, "research", "research-synthesis");
