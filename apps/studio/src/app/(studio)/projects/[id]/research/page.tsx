import { randomUUID } from "node:crypto";
import { missingEssentials } from "@prismiq/schemas";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { Report, RequirementsView } from "@/components/report";
import { Decision, RunControls, StartResearch } from "@/components/run-controls";
import { SourceCard } from "@/components/source-card";
import { TaskGraph } from "@/components/task-graph";
import { getProject, latestBrief, latestRun, query } from "@/lib/data";
import { RUN_LABEL, when } from "@/lib/labels";

export default async function ResearchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { project, brief, latest } = await query(async (tx) => {
    const project = await getProject(tx, id);
    return { project, brief: await latestBrief(tx, project.id), latest: await latestRun(tx, project.id) };
  });
  const missing = missingEssentials(brief.content);
  const start = !project.can_edit ? null : missing.length ? (
    <p className="max-w-[56ch] text-graphite">
      Research needs more from the brief: {missing.join(", ").toLowerCase()}. <Link className="link text-ink" href={`/projects/${id}`}>Finish the brief</Link>
    </p>
  ) : (
    <StartResearch projectId={project.id} requestKey={randomUUID()} again={Boolean(latest)} />
  );
  if (!latest) {
    return (
      <div className="grid gap-5">
        <p className="max-w-[60ch]">Agents turn the brief into requirements, open each reference site in a real browser, and compare what they find. Every claim links to the page it came from.</p>
        {start}
      </div>
    );
  }
  const { run, tasks, sources, events, usage, requirements, synthesis } = latest;
  const live = ["active", "waiting_for_approval", "blocked"].includes(run.status);
  const problems = tasks.filter((t) => t.problem && ["blocked", "failed", "retrying"].includes(t.status));
  const gate = tasks.find((t) => t.status === "waiting_for_approval");
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      {run.status === "active" && <AutoRefresh />}
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <h2 role="status">{RUN_LABEL[run.status]}</h2>
          <p className="text-graphite">Started {when(run.created_at)} from brief version {run.brief_version}{brief.version > run.brief_version && `. The brief is now version ${brief.version}`}</p>
        </div>
        {project.can_edit && (live || run.status === "failed") && <RunControls runId={run.id} live={live} canResume={problems.some((t) => t.status !== "retrying")} />}
        {!live && start}
      </div>
      {problems.map((t) => (
        <p key={t.id} className="rounded-control bg-alert-soft px-4 py-3 text-alert"><span className="font-[600]">{t.title}.</span> {t.problem}.</p>
      ))}
      <TaskGraph tasks={tasks} />
      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
          {gate && project.can_edit && <Decision key={gate.id} taskId={gate.id} title={gate.title} />}
          {synthesis && <Report report={synthesis} />}
          {requirements && <RequirementsView requirements={requirements} />}
          {sources.length > 0 && (
            <section>
              <h2 className="mb-4">Sources</h2>
              <div className="grid items-start gap-5 md:grid-cols-2">{sources.map((s) => <SourceCard key={s.id} source={s} />)}</div>
            </section>
          )}
        </div>
        <aside className="grid gap-6">
          <section>
            <h2 className="mb-2">Usage</h2>
            <p>{usage.tokens.toLocaleString("en-GB")} of {run.token_budget.toLocaleString("en-GB")} tokens</p>
            <p className="text-graphite">
              {usage.calls === 0 ? "No model calls yet" : usage.unpriced ? "Cost unknown: no price is set for this model" : `$${(usage.cost ?? 0).toFixed(4)} over ${usage.calls} calls`}
            </p>
          </section>
          <section>
            <h2 className="mb-2">Activity</h2>
            <ol className="grid gap-2.5 text-[14px]">
              {events.map((e) => (
                <li key={e.id}><span className="block break-words">{e.message}</span><time className="text-[13px] text-graphite" dateTime={e.created_at.toISOString()}>{when(e.created_at)}</time></li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
