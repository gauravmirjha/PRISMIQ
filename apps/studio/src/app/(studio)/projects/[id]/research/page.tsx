import { randomUUID } from "node:crypto";
import { RESEARCH_RUN } from "@prismiq/agent-core";
import { missingEssentials } from "@prismiq/schemas";
import Link from "next/link";
import { Report, RequirementsView } from "@/components/report";
import { Decision, StartRun } from "@/components/run-controls";
import { RunActivity, RunOverview } from "@/components/run-overview";
import { SourceCard } from "@/components/source-card";
import { getProject, latestBrief, latestRun, query } from "@/lib/data";

export default async function ResearchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { project, brief, latest } = await query(async (tx) => {
    const project = await getProject(tx, id);
    return { project, brief: await latestBrief(tx, project.id), latest: await latestRun(tx, project.id, RESEARCH_RUN) };
  });
  const missing = missingEssentials(brief.content);
  const start = !project.can_edit ? null : missing.length ? (
    <p className="max-w-[56ch] text-graphite">
      Research needs more from the brief: {missing.join(", ").toLowerCase()}. <Link className="link text-ink" href={`/projects/${id}`}>Finish the brief</Link>
    </p>
  ) : (
    <StartRun kind="research" projectId={project.id} requestKey={randomUUID()} again={Boolean(latest)} />
  );
  if (!latest) {
    return (
      <div className="grid gap-5">
        <p className="max-w-[60ch]">Agents turn the brief into requirements, open each reference site in a real browser, and compare what they find. Every claim links to the page it came from.</p>
        {start}
      </div>
    );
  }
  const { tasks, sources, requirements, synthesis, run } = latest;
  const gate = tasks.find((t) => t.status === "waiting_for_approval");
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <RunOverview view={latest} canEdit={project.can_edit} briefVersion={brief.version} start={start} />
      {run.status === "succeeded" && synthesis && (
        <p><Link className="button" data-kind="primary" href={`/projects/${id}/design`}>Go to design</Link></p>
      )}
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
        <RunActivity view={latest} />
      </div>
    </div>
  );
}
