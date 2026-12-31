import { randomUUID } from "node:crypto";
import { DESIGN_RUN, SEO_RUN, SITE_CHECK_RUN } from "@prismiq/agent-core";
import { placeOf } from "@prismiq/schemas";
import Link from "next/link";
import { Decision, StartRun, StartSiteCheck } from "@/components/run-controls";
import { isLive, RunActivity, RunLine, RunOverview } from "@/components/run-overview";
import { ContentSeoView, SiteCheckView } from "@/components/seo-view";
import { finishedRun, getProject, latestBrief, latestRun, query } from "@/lib/data";
import { when } from "@/lib/labels";

export default async function SeoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { project, brief, design, plan, check, ux } = await query(async (tx) => {
    const project = await getProject(tx, id);
    return {
      project, brief: await latestBrief(tx, project.id), design: await finishedRun(tx, project.id, DESIGN_RUN, "ux"),
      plan: await latestRun(tx, project.id, SEO_RUN), check: await latestRun(tx, project.id, SITE_CHECK_RUN),
      ux: (await latestRun(tx, project.id, DESIGN_RUN))?.ux,
    };
  });
  const start = !project.can_edit ? null : design ? (
    <StartRun kind="seo" projectId={project.id} requestKey={randomUUID()} again={Boolean(plan)} />
  ) : (
    <p className="max-w-[56ch] text-graphite">The words follow an approved design. <Link className="link text-ink" href={`/projects/${id}/design`}>Go to design</Link></p>
  );
  const gate = plan?.tasks.find((t) => t.status === "waiting_for_approval");
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-12">
      <section className="grid grid-cols-[minmax(0,1fr)] gap-6">
        {plan ? (
          <RunOverview view={plan} canEdit={project.can_edit} briefVersion={brief.version} start={start} />
        ) : (
          <>
            <h2>Content and search plan</h2>
            <p className="max-w-[64ch]">Agents write the words for every page, then plan how each one is found in search engines and in AI answers. They mark missing facts instead of inventing them.</p>
            {start}
          </>
        )}
        {plan?.run.status === "succeeded" && plan.seo && <p><Link className="button" data-kind="primary" href={`/projects/${id}/build`}>Go to the site</Link></p>}
        {gate && project.can_edit && <Decision key={gate.id} taskId={gate.id} title={gate.title} />}
        {plan?.content && <ContentSeoView content={plan.content} seo={plan.seo} ux={ux} name={project.name} place={placeOf(brief.content)} />}
      </section>
      <section className="grid grid-cols-[minmax(0,1fr)] gap-6 border-t border-line pt-8">
        <div>
          <h2>Check a live site</h2>
          <p className="max-w-[64ch] text-graphite">Reads a few pages as a search engine would, with and without scripts, and shows which AI crawlers may read them. It needs no AI model.</p>
        </div>
        {check && !check.siteCheck && <RunLine view={check} working="Reading the site. This takes up to a few minutes." />}
        {project.can_edit && !(check && isLive(check)) && <StartSiteCheck key={check?.run.id ?? "first"} projectId={project.id} requestKey={randomUUID()} url={check?.siteCheck?.url ?? ""} />}
        {check?.siteCheck && <><p>{new URL(check.siteCheck.url).host}, checked {when(new Date(check.siteCheck.checkedAt))}</p><SiteCheckView check={check.siteCheck} /></>}
      </section>
      {plan && <RunActivity view={plan} columns />}
    </div>
  );
}
