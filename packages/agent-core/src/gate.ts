import type { Db } from "@prismiq/database";
import { deliveryProblems, type BuiltSite, type Delivery, type SavedReview, type TicketSet } from "@prismiq/schemas";

/**
 * Whether the newest site of a run may be delivered. The gate task, the studio's approval and make-site
 * all ask here, so none of them can let through what another would stop.
 */
export async function checkDelivery(db: Db, runId: string): Promise<Delivery> {
  const rows = await db<{ kind: string; content: unknown }[]>`select distinct on (kind) kind, content from artifacts
    where run_id = ${runId} and kind in ('site', 'site-review', 'tickets') order by kind, created_at desc`;
  const get = <T>(kind: string) => rows.find((r) => r.kind === kind)?.content as T | undefined;
  return deliveryProblems({ site: get<BuiltSite>("site"), review: get<SavedReview>("site-review"), tickets: get<TicketSet>("tickets")?.tickets ?? [] });
}
