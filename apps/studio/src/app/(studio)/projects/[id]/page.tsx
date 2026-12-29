import { missingEssentials } from "@prismiq/schemas";
import { BriefForm } from "@/components/brief-form";
import { getProject, latestBrief, query } from "@/lib/data";

export default async function BriefPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { project, brief } = await query(async (tx) => {
    const project = await getProject(tx, id);
    return { project, brief: await latestBrief(tx, project.id) };
  });
  return (
    <BriefForm projectId={project.id} brief={brief.content} version={brief.version} canEdit={project.can_edit} missing={missingEssentials(brief.content)} />
  );
}
