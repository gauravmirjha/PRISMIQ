import type { Sql } from "@prismiq/database";
import type { AgentDefinition, Ticket, TicketSet } from "@prismiq/schemas";

/** What one agent passed to the next, put together from what the run already recorded. Nobody has to write it. */
export interface Handoff {
  runId: string;
  projectId: string;
  from: { task: string; taskId: string; agent: string };
  to: { task: string; taskId: string; agent: string };
  status: string;
  artifacts: { id: string; kind: string }[];
  decisions: string[];
  uncertainties: string[];
  /** Tickets that are still open and belong to the receiver. */
  blockers: string[];
  /** What the maker promises, so the receiver knows what to check. */
  acceptance: string[];
  /** Notes made while working: what a browser or a rule found, and what was sent back. */
  evidence: string[];
}
export interface RunRecord {
  /** From the start of the build to the first independent look. Null while there was none. */
  minutesToFirstReview: number | null;
  tasks: { runId: string; task: string; agent: string; status: string; attempts: number; seconds: number | null; tokensIn: number; tokensOut: number; calls: number }[];
  handoffs: Handoff[];
  tickets: Ticket[];
}

const texts = (v: unknown): string[] => (Array.isArray(v) ? v : v ? [v] : []).map((x) => (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400));
const pick = (content: unknown, keys: string[]) => keys.flatMap((k) => texts((content as Record<string, unknown> | null)?.[k]));
const REVIEWS = ["review-opening", "review"];

interface Row {
  id: string; run_id: string; project_id: string; key: string; kind: string; agent_id: string | null; agent_version: string | null; status: string; attempt: number;
  started_at: Date | null; finished_at: Date | null; definition: AgentDefinition | null; tokens_in: number; tokens_out: number; calls: number; notes: string[];
}

/** Reads runs in the order given. The last one is the build, whose clock starts with its first task. */
export async function runRecord(sql: Sql, runIds: string[]): Promise<RunRecord> {
  const [tasks, edges, artifacts] = await Promise.all([
    sql<Row[]>`select t.id, t.run_id, t.project_id, t.key, t.kind, t.agent_id, t.agent_version, t.status, t.attempt, t.started_at, t.finished_at, v.definition,
        coalesce(c.i, 0)::float8 as tokens_in, coalesce(c.o, 0)::float8 as tokens_out, coalesce(c.n, 0)::int as calls,
        coalesce(array(select e.message from execution_events e where e.task_id = t.id and e.type = 'task.note' order by e.id), '{}') as notes
      from agent_tasks t left join agent_versions v on v.agent_id = t.agent_id and v.version = t.agent_version
      left join (select task_id, sum(input_tokens) as i, sum(output_tokens) as o, count(*) as n from execution_costs group by task_id) c on c.task_id = t.id
      where t.run_id = any(${runIds}) order by array_position(${runIds}::uuid[], t.run_id), t.position`,
    sql<{ task_id: string; depends_on: string }[]>`select d.task_id, d.depends_on from task_dependencies d join agent_tasks t on t.id = d.task_id where t.run_id = any(${runIds})`,
    sql<{ id: string; run_id: string; task_id: string; kind: string; content: unknown }[]>`select id, run_id, task_id, kind, content from artifacts where run_id = any(${runIds}) order by created_at`,
  ]);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const name = (t: Row) => ({ task: t.key, taskId: t.id, agent: `${t.agent_id}@${t.agent_version}` });
  const tickets = (artifacts.findLast((a) => a.kind === "tickets")?.content as TicketSet | undefined)?.tickets ?? [];
  // A person's approval stands between two agents. The work still goes from one to the other.
  const makers = (id: string): Row[] => edges.filter((e) => e.task_id === id).flatMap(({ depends_on }) => {
    const t = byId.get(depends_on);
    return !t ? [] : t.kind === "approval" ? makers(t.id) : [t];
  });
  const handoffs = tasks.filter((t) => t.kind === "agent").flatMap((to) => makers(to.id).map((from): Handoff => {
    const given = artifacts.filter((a) => a.task_id === from.id), all = (keys: string[]) => given.flatMap((a) => pick(a.content, keys));
    return {
      runId: to.run_id, projectId: to.project_id, from: name(from), to: name(to), status: from.status,
      artifacts: given.map(({ id, kind }) => ({ id, kind })),
      decisions: all(["reason", "idea", "forTheStitcher", "first_impression"]),
      uncertainties: all(["uncertainties", "assumptions", "openQuestions", "factsNeeded", "notes"]),
      blockers: tickets.filter((x) => x.status === "open" && x.owner === to.agent_id).map((x) => `${x.id} (${x.severity}): ${x.seen}`),
      acceptance: from.definition?.quality_checks ?? [], evidence: from.notes,
    };
  }));
  const last = tasks.filter((t) => t.run_id === runIds.at(-1));
  const start = Math.min(...last.flatMap((t) => (t.started_at ? [t.started_at.getTime()] : [])));
  const first = Math.min(...last.flatMap((t) => (REVIEWS.includes(t.key) && t.status === "succeeded" && t.finished_at ? [t.finished_at.getTime()] : [])));
  return {
    minutesToFirstReview: Number.isFinite(first - start) ? Math.round((first - start) / 6000) / 10 : null,
    tasks: tasks.filter((t) => t.kind === "agent").map((t) => ({
      runId: t.run_id, task: t.key, agent: name(t).agent, status: t.status, attempts: t.attempt,
      seconds: t.started_at && t.finished_at ? Math.round((t.finished_at.getTime() - t.started_at.getTime()) / 1000) : null, tokensIn: t.tokens_in, tokensOut: t.tokens_out, calls: t.calls,
    })),
    handoffs, tickets,
  };
}
