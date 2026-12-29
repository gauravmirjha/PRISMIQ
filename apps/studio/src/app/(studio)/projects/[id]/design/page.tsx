import { randomUUID } from "node:crypto";
import { DESIGN_RUN } from "@prismiq/agent-core";
import { openTaste } from "@prismiq/schemas";
import Link from "next/link";
import { ConceptChoices, ConceptView, directionNote } from "@/components/concept-view";
import { Decision } from "@/components/run-controls";
import { RunActivity, RunOverview } from "@/components/run-overview";
import { StyleGallery, TasteSummary } from "@/components/style-gallery";
import { UxView } from "@/components/ux-view";
import { approvedResearch, getProject, latestBrief, latestRun, query, savedTaste } from "@/lib/data";

export default async function DesignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { project, brief, research, latest, proposed, taste } = await query(async (tx) => {
    const project = await getProject(tx, id);
    const latest = await latestRun(tx, project.id, DESIGN_RUN);
    const [k] = latest ? await tx`select count(*)::int as n from knowledge_items where run_id = ${latest.run.id} and status = 'candidate'` : [];
    return {
      project, latest, taste: await savedTaste(tx, project.id), proposed: (k?.n ?? 0) as number, brief: await latestBrief(tx, project.id), research: await approvedResearch(tx, project.id),
    };
  });
  const wait = project.can_edit && !research && (
    <p className="max-w-[56ch] text-graphite">Design builds on approved research. <Link className="link text-ink" href={`/projects/${id}/research`}>Go to research</Link></p>
  );
  const live = latest && ["active", "waiting_for_approval", "blocked"].includes(latest.run.status);
  const gallery = <StyleGallery projectId={project.id} taste={taste} canEdit={project.can_edit} start={research && !live ? { key: randomUUID(), again: Boolean(latest) } : undefined} />;
  if (!latest) {
    return (
      <div className="grid gap-6">
        <div className="grid gap-2">
          <h2>How do you want it to look?</h2>
          <p className="max-w-[64ch]">These are working templates made in this studio. Open them, try them, and say which ones are you. The agents then plan the pages and propose three directions at that level, made from your own subject.</p>
          {wait}
        </div>
        {gallery}
      </div>
    );
  }
  const { tasks, ux, concepts, direction } = latest;
  const gate = tasks.find((t) => t.status === "waiting_for_approval");
  const choosing = gate && concepts && gate.key.startsWith("choose-direction");
  // While a revision runs, the directions on screen are the ones being replaced.
  const others = concepts?.concepts.filter((c) => !direction || c.key !== direction.concept.key) ?? [];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <RunOverview view={latest} canEdit={project.can_edit} briefVersion={brief.version} start={wait || null} />
      <details className="sheet p-5 sm:p-8">
        <summary className="text-[17px]"><span className="font-[620]">How you want it to look.</span> <TasteSummary taste={taste} /></summary>
        <div className="mt-6">{gallery}</div>
        {JSON.stringify(taste) !== JSON.stringify(latest.taste ?? openTaste()) && <p className="mt-4 text-graphite">These choices changed after this design started. Design again to use them.</p>}
      </details>
      {latest.run.status === "succeeded" && direction && <p><Link className="button" data-kind="primary" href={`/projects/${id}/seo`}>Go to content and SEO</Link></p>}
      {proposed > 0 && (
        <p>{proposed === 1 ? "One reusable lesson is" : `${proposed} reusable lessons are`} waiting for your review. <Link className="link" href="/library">Open the library</Link></p>
      )}
      {gate && !choosing && project.can_edit && <Decision key={gate.id} taskId={gate.id} title={gate.title} />}
      {direction && (
        <section className="grid gap-4"><h2>Chosen direction</h2><ConceptView concept={direction.concept} projectId={id} note={directionNote(direction)} /></section>
      )}
      {others.length > 0 && (
        <section className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <h2>{direction ? "Directions not taken" : "Three directions"}</h2>
          {others.map((c) => (
            <ConceptView key={c.key} concept={c} projectId={id}
              note={!direction && concepts!.recommendation.key === c.key ? `Recommended by the Creative Director: ${concepts!.recommendation.reason}` : undefined} />
          ))}
        </section>
      )}
      {choosing && project.can_edit && (
        <Decision key={gate.id} taskId={gate.id} title={gate.title} approve="Choose direction" change="Ask for changes or a mix"
          hint="Needed for changes. For a mix, say what to take from each, such as A with the type from C">
          <ConceptChoices set={concepts} />
        </Decision>
      )}
      {ux && <UxView ux={ux} open={!concepts} />}
      <RunActivity view={latest} columns />
    </div>
  );
}
