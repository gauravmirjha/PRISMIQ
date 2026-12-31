import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { BUILD_RUN, SEO_RUN } from "@prismiq/agent-core";
import { placeOf } from "@prismiq/schemas";
import Link from "next/link";
import { Decision, StartRun, UseNewPlace } from "@/components/run-controls";
import { RunActivity, RunOverview } from "@/components/run-overview";
import { finishedRun, getProject, latestBrief, latestRun, query } from "@/lib/data";

const Points = ({ of }: { of: string[] }) => <ul className="mt-1 grid list-disc gap-1 pl-5">{of.map((x) => <li key={x} className="break-words">{x}</li>)}</ul>;

export default async function BuildPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string; size?: string }> }) {
  const { id } = await params;
  const { page, size } = await searchParams;
  const { project, brief, seo, latest } = await query(async (tx) => {
    const project = await getProject(tx, id);
    return { project, brief: await latestBrief(tx, project.id), seo: await finishedRun(tx, project.id, SEO_RUN, "seo"), latest: await latestRun(tx, project.id, BUILD_RUN) };
  });
  const start = !project.can_edit ? null : seo ? (
    <div className="grid justify-items-start gap-3">
      <StartRun kind="build" projectId={project.id} requestKey={randomUUID()} again={Boolean(latest)} />
      {!brief.content.domain && <p className="max-w-[56ch] text-graphite">The brief has no domain yet, so the site will have no canonical addresses and no sitemap. You can <Link className="link text-ink" href={`/projects/${id}`}>add it to the brief</Link> now or later.</p>}
    </div>
  ) : (
    <p className="max-w-[56ch] text-graphite">The site is built from the approved words. <Link className="link text-ink" href={`/projects/${id}/seo`}>Go to content and SEO</Link></p>
  );
  if (!latest) {
    return (
      <div className="grid gap-5">
        <p className="max-w-[60ch]">A team builds the site. One master chooses the pictures, one designs the structure, one designs the movement, and a specialist in the kind of design you chose makes the opening. The Frontend Builder stitches their parts together, opens every page at five sizes and repairs what fails. Another agent, which built none of it, then judges the screenshots and sends weak work back.</p>
        {start}
      </div>
    );
  }
  const { site, siteId, tasks, review, delivery } = latest;
  const left = latest.tickets?.filter((t) => t.status !== "closed") ?? [], solved = (latest.tickets?.length ?? 0) - left.length;
  const gate = tasks.find((t) => t.status === "waiting_for_approval");
  const shown = site?.pages.find((p) => p.pageId === page) ?? site?.pages[0];
  const phone = size === "phone";
  const link = (p: string, s: boolean) => `/projects/${id}/build?${new URLSearchParams({ page: p, ...(s && { size: "phone" }) })}`;
  const tab = "flex min-h-10 items-center border-b-2 border-transparent text-graphite hover:text-ink aria-[current]:border-ink aria-[current]:font-[600] aria-[current]:text-ink";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <RunOverview view={latest} canEdit={project.can_edit} briefVersion={brief.version} start={start} />
      {site && shown && (
        <>
          <p className="max-w-[70ch] text-[17px]">{site.idea}</p>
          <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
            <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
              <nav aria-label="Pages of the site" className="flex flex-wrap gap-x-5">{site.pages.map((p) => <Link key={p.pageId} href={link(p.pageId, phone)} aria-current={p === shown ? "page" : undefined} className={tab}>{p.name}</Link>)}</nav>
              <div className="flex flex-wrap items-center gap-x-5">
                <Link href={link(shown.pageId, false)} aria-current={phone ? undefined : "true"} className={tab}>Computer</Link>
                <Link href={link(shown.pageId, true)} aria-current={phone ? "true" : undefined} className={tab}>Phone</Link>
                <a className="button" href={`/sites/${siteId}/${shown.path}`} target="_blank" rel="noreferrer">Open the site</a>
              </div>
            </div>
            <iframe key={`${siteId}-${shown.path}-${phone}`} title={`${shown.name}, preview`} src={`/sites/${siteId}/${shown.path}`} sandbox="allow-scripts" className={`h-[820px] max-w-full border border-line bg-white ${phone ? "mx-auto w-[390px]" : "w-full"}`} />
          </section>
          {site.place && !isDeepStrictEqual(site.place, { ...placeOf(brief.content), language: site.place.language }) && project.can_edit && ["succeeded", "waiting_for_approval"].includes(latest.run.status) && <UseNewPlace runId={latest.run.id} />}
          {gate && project.can_edit && (
            <Decision key={gate.id} taskId={gate.id} title={gate.title} mayApprove={delivery?.ready ?? true}>
              {delivery && !delivery.ready && <div className="rounded-control bg-alert-soft px-4 py-3 text-alert"><p className="font-[600]">It cannot be approved yet</p><Points of={delivery.blocks} /></div>}
              {Boolean(delivery?.warnings.length) && <div><p className="font-[600]">Know this before you approve</p><Points of={delivery!.warnings} /></div>}
            </Decision>
          )}
          {review && (
            <section className="sheet grid gap-6 p-5 sm:p-8 md:grid-cols-[1.2fr_1fr]">
              <div className="grid content-start gap-3">
                <h2>What the reviewing agent saw</h2>
                <p className="max-w-[62ch] text-[16px]">{review.first_impression}</p>
                {latest.tickets && <p>{solved === 1 ? "1 fault was" : `${solved} faults were`} repaired and checked. {left.length ? `${left.length} still open.` : "None is open."}</p>}
                {left.length > 0 && <details><summary className="font-[580]">Faults still open ({left.length})</summary><ul className="mt-3 grid list-disc gap-2 pl-5">{left.map((t) => <li key={t.id}><b className="font-[620]">{t.id}, {t.severity}. {t.where}:</b> {t.seen} {t.fix}</li>)}</ul></details>}
              </div>
              <dl className="grid content-start gap-1.5">{Object.entries(review.marks).map(([name, mark]) => <div key={name} className="flex justify-between border-b border-line py-1.5"><dt className="first-letter:uppercase">{name}</dt><dd>{mark} of 5</dd></div>)}</dl>
            </section>
          )}
          <section className="sheet grid gap-8 p-5 sm:p-8 md:grid-cols-2">
            <div>
              <h2 className="mb-2">{site.defects.length ? `Faults the browser finds (${site.defects.length})` : "No faults found"}</h2>
              {site.defects.length > 0 && <ul className="grid list-disc gap-1.5 pl-5">{site.defects.map((d) => <li key={d} className="break-words">{d}</li>)}</ul>}
              <p className="mt-3 text-[14px] text-graphite">Checked: {site.checks.join("; ")}. A person still has the last word on how it looks.</p>
            </div>
            <div>{site.files && <><h2 className="mb-2">Files for search engines</h2><ul className="mb-6 grid list-disc gap-1.5 pl-5">{site.files.map((f) => <li key={f.path}><a className="link" href={`/sites/${siteId}/${f.path}`} target="_blank" rel="noreferrer">{f.path}</a></li>)}</ul></>}<h2 className="mb-2">Left for you</h2><ul className="grid list-disc gap-1.5 pl-5">{site.notes.map((n) => <li key={n}>{n}</li>)}</ul>
              {Boolean(site.pictures?.length) && <><h2 className="mt-6 mb-2">Pictures used</h2><ul className="grid list-disc gap-1.5 pl-5">{site.pictures!.map((p) => <li key={p.id}><a className="link" href={p.credit.page} target="_blank" rel="noreferrer">{p.credit.title}</a>{p.credit.author && `, ${p.credit.author}`}. {p.credit.license}</li>)}</ul></>}
            </div>
          </section>
        </>
      )}
      <RunActivity view={latest} columns />
    </div>
  );
}
