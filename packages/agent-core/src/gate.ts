import { isDeepStrictEqual } from "node:util";
import type { Db } from "@prismiq/database";
import { briefSchema, deliveryProblems, languageClash, placeOf, seoFileProblems, seoGaps, type BuiltSite, type Delivery, type Place, type SavedReview, type SeoPlan, type TicketSet } from "@prismiq/schemas";

/** Taken from the newest brief: a domain or an address may arrive long after the research, and changes no design. */
export async function loadPlace(db: Db, projectId: string): Promise<Place> {
  const [row] = await db`select content from project_briefs where project_id = ${projectId} order by version desc limit 1`;
  return placeOf(briefSchema.parse(row?.content ?? {}));
}

/**
 * Whether the newest site of a run may be delivered. The gate task, the studio's approval and make-site
 * all ask here, so none of them can let through what another would stop.
 */
export async function checkDelivery(db: Db, read: (key: string) => Promise<Uint8Array>, runId: string): Promise<Delivery> {
  const rows = await db<{ kind: string; content: unknown }[]>`select distinct on (kind) kind, content from artifacts
    where run_id = ${runId} and kind in ('site', 'site-review', 'tickets') order by kind, created_at desc`;
  const get = <T>(kind: string) => rows.find((r) => r.kind === kind)?.content as T | undefined;
  const site = get<BuiltSite>("site"), found = deliveryProblems({ site, review: get<SavedReview>("site-review"), tickets: get<TicketSet>("tickets")?.tickets ?? [] });
  const search = site?.pages.length ? await checkSearchFiles(db, read, runId, site) : { blocks: [], warnings: [] };
  const blocks = [...found.blocks, ...search.blocks];
  return { ready: !blocks.length, blocks, warnings: [...found.warnings, ...search.warnings] };
}

/** Reads back the files that would be delivered. What was meant to be written does not count. */
async function checkSearchFiles(db: Db, read: (key: string) => Promise<Uint8Array>, runId: string, site: BuiltSite): Promise<Pick<Delivery, "blocks" | "warnings">> {
  const [about] = await db<{ project_id: string; name: string; plan: SeoPlan | null }[]>`select r.project_id, p.name, (select a.content from artifacts a
      where a.kind = 'seo' and a.project_id = r.project_id and a.run_id::text = (select t.input ->> 'seoRunId' from agent_tasks t where t.run_id = r.id order by t.position limit 1)
      order by a.created_at desc limit 1) as plan
    from workflow_runs r join projects p on p.id = r.project_id where r.id = ${runId}`;
  if (!about?.plan) return { blocks: ["The search plan of this site no longer exists"], warnings: [] };
  const place = await loadPlace(db, about.project_id);
  if (!site.files || !site.place) return { blocks: ["The page heads, robots.txt and the sitemap were not made yet"], warnings: [] };
  const clash = languageClash(site.place.language, place.language);
  if (clash) return { blocks: [clash], warnings: [] };
  if (!isDeepStrictEqual(site.place, place)) return { blocks: ["The domain or the location in the brief changed after the site was finished"], warnings: [] };
  const text = async (key: string) => new TextDecoder().decode(await read(key));
  const [pages, files] = await Promise.all([
    Promise.all(site.pages.map(async (p) => ({ pageId: p.pageId, name: p.name, html: await text(p.key) }))), Promise.all(site.files.map(async (f) => ({ path: f.path, text: await text(f.key) }))),
  ]);
  return {
    blocks: seoFileProblems({ plan: about.plan, place, pages, files }),
    warnings: seoGaps(about.plan, about.name, place, (id) => site.pages.find((p) => p.pageId === id)?.name ?? id),
  };
}
