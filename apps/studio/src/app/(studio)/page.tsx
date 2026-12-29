import type { RunStatus, TaskStatus } from "@prismiq/schemas";
import Link from "next/link";
import { NewProject } from "@/components/new-project";
import { query } from "@/lib/data";
import { DEPARTMENT_LABEL, RUN_KIND, RUN_LABEL, TASK_LABEL, when } from "@/lib/labels";

interface Row {
  id: string;
  name: string;
  updated_at: Date;
  has_brief: boolean;
  status: RunStatus | null;
  kind: string | null;
  tasks: { title: string; status: TaskStatus; department: string | null }[];
  covers: { id: string; publisher: string }[];
}

/** One band per task, lit in its department's colour once done. */
function Spectrum({ tasks }: { tasks: Row["tasks"] }) {
  const done = tasks.filter((t) => t.status === "succeeded").length;
  return (
    <div>
      <div role="img" aria-label={`${done} of ${tasks.length} tasks done`} className="flex h-2.5 gap-0.5">
        {tasks.map((t, i) => {
          const wrong = ["blocked", "failed"].includes(t.status);
          const lit = ["succeeded", "running", "waiting_for_approval"].includes(t.status);
          return (
            <span key={i} title={`${t.title}: ${TASK_LABEL[t.status]}${t.department ? ` (${DEPARTMENT_LABEL[t.department]})` : ""}`}
              className={`flex-1 ${t.status === "running" ? "working" : ""}`}
              style={{ background: wrong ? "var(--color-alert)" : lit ? `var(--color-${t.department ?? "ink"})` : "var(--color-line)" }} />
          );
        })}
      </div>
      <p className="mt-1.5 text-[13px] text-graphite">{done} of {tasks.length} tasks done</p>
    </div>
  );
}

const NEEDS_YOU: (RunStatus | null)[] = ["waiting_for_approval", "blocked", "failed"];

export default async function ProjectsPage() {
  const projects = await query((tx) => tx<Row[]>`
    select p.id, p.name, greatest(p.updated_at, r.updated_at) as updated_at, r.status, r.kind,
      exists (select 1 from project_briefs b where b.project_id = p.id) as has_brief,
      coalesce((select jsonb_agg(jsonb_build_object('title', t.title, 'status', t.status, 'department', a.department) order by t.position)
        from agent_tasks t left join agents a on a.id = t.agent_id where t.run_id = r.id), '[]') as tasks,
      coalesce((select jsonb_agg(c) from (select x.id, s.publisher from research_sources s
        join reference_screenshots x on x.source_id = s.id and x.label = 'desktop'
        where s.run_id = (select id from workflow_runs w where w.project_id = p.id and w.kind = 'research' order by created_at desc limit 1)
        order by s.origin, s.ref limit 3) c), '[]') as covers
    from projects p left join lateral (select id, status, kind, updated_at from workflow_runs w
      where w.project_id = p.id order by created_at desc limit 1) r on true
    order by 3 desc`);
  const waiting = projects.filter((p) => NEEDS_YOU.includes(p.status)).length;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section>
        <h1>Projects</h1>
        <p className="mb-6 mt-1.5 max-w-[60ch] text-graphite">
          {projects.length === 0
            ? "No projects yet. Name one to start its brief. Research can begin once the brief says who the site is for and what it should do."
            : waiting === 0 ? "Nothing needs you right now." : waiting === 1 ? "One project needs you." : `${waiting} projects need you.`}
        </p>
        <ul className="grid gap-4">
          {projects.map((p) => (
            <li key={p.id} className="sheet relative grid gap-5 p-5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink hover:bg-white sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
              <div className="grid content-between gap-5">
                <div>
                  <h2 className="text-[21px]">
                    <Link href={p.kind ? `/projects/${p.id}/${RUN_KIND[p.kind]?.page ?? p.kind}` : `/projects/${p.id}`} className="outline-none after:absolute after:inset-0">{p.name}</Link>
                  </h2>
                  <p className={["blocked", "failed"].includes(p.status ?? "") ? "text-alert" : p.status === "waiting_for_approval" ? "font-[600]" : "text-graphite"}>
                    {p.status ? `${RUN_KIND[p.kind ?? ""]?.name ?? "Work"}: ${RUN_LABEL[p.status].toLowerCase()}` : p.has_brief ? "Brief saved, research not started" : "Brief not started"}
                  </p>
                  <p className="text-[13px] text-graphite">Last changed {when(p.updated_at)}</p>
                </div>
                {p.tasks.length > 0 && <Spectrum tasks={p.tasks} />}
              </div>
              {p.covers.length > 0 ? (
                <div className="flex items-start gap-2 bg-tray p-2">
                  {p.covers.map((c) => (
                    // eslint-disable-next-line @next/next/no-img-element -- access-checked file
                    <img key={c.id} src={`/files/${c.id}`} width={1440} height={900} loading="lazy" alt={`Reference: ${c.publisher}`} className="h-auto min-w-0 flex-1" />
                  ))}
                </div>
              ) : (
                <p className="grid min-h-24 place-items-center bg-tray p-4 text-center text-graphite">References appear here once research has looked at them</p>
              )}
            </li>
          ))}
        </ul>
      </section>
      <NewProject />
    </div>
  );
}
