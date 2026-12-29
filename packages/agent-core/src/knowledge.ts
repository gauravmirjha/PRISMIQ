import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { json, type Db, type Sql } from "@prismiq/database";
import { KNOWLEDGE_CATEGORIES } from "@prismiq/schemas";
import { z } from "zod";

/** Licences whose ideas we restate with credit. Anything else needs a person first. */
const OPEN_LICENSES = ["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "CC0-1.0", "CC-BY-4.0"] as const;

const reviewed = {
  owner: z.string().min(1), license_status: z.literal("reviewed"), files_read: z.array(z.string()).min(1),
  retrieved_at: z.iso.date(), method: z.string().min(1),
};
const fileSchema = z.strictObject({
  provenance: z.discriminatedUnion("kind", [
    z.strictObject({
      ...reviewed, kind: z.literal("repository"), source_url: z.url({ protocol: /^https$/ }),
      commit: z.string().regex(/^[0-9a-f]{40}$/), license: z.enum(OPEN_LICENSES),
    }),
    // Official pages, used for facts. Several may support one file.
    z.strictObject({
      kind: z.literal("documentation"), owner: reviewed.owner, license_status: reviewed.license_status, retrieved_at: reviewed.retrieved_at, method: reviewed.method,
      license: z.enum(["CC-BY-4.0", "Facts only"]), source_urls: z.array(z.url({ protocol: /^https$/ })).min(1),
    }),
    // The studio's own method, written by the people who run it.
    z.strictObject({ ...reviewed, kind: z.literal("house"), license: z.literal("Own work") }),
  ]),
  items: z.array(z.strictObject({
    slug: z.string().regex(/^[a-z0-9-]+$/), version: z.number().int().positive(), category: z.enum(KNOWLEDGE_CATEGORIES),
    title: z.string().min(1).max(120), content: z.string().min(40).max(1200), whenToUse: z.string().min(1).max(400),
    tags: z.array(z.string()).max(8),
  })).min(1),
});
export type SharedKnowledge = z.infer<typeof fileSchema>;

export async function loadSharedKnowledge(root: string): Promise<SharedKnowledge[]> {
  const files = (await readdir(root, { recursive: true }))
    // "styles" holds the working templates, which are not lessons.
    .filter((f) => f.endsWith(".json") && f.split(path.sep)[0] !== "styles").sort();
  const loaded = await Promise.all(files.map(async (file) => {
    const parsed = fileSchema.safeParse(JSON.parse(await readFile(path.join(root, file), "utf8")));
    if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`);
    return parsed.data;
  }));
  const slugs = loaded.flatMap((f) => f.items.map((i) => i.slug));
  const repeated = slugs.find((s, i) => slugs.indexOf(s) !== i);
  if (repeated) throw new Error(`Two shared lessons are called "${repeated}"`);
  return loaded;
}

/** Publishes shared lessons to every workspace, and withdraws ones that were removed. */
export async function syncSharedKnowledge(sql: Sql, files: SharedKnowledge[]): Promise<number> {
  return sql.begin(async (tx) => {
    let changed = 0;
    for (const { provenance: p, items } of files) {
      const credit = { license: p.license, owner: p.owner };
      const source = p.kind === "documentation" ? p.source_urls.map((url) => ({ ...credit, url }))
        : [{ ...credit, ...(p.kind === "repository" && { url: p.source_url, commit: p.commit }) }];
      for (const k of items) {
        const rows = await tx`insert into knowledge_items (slug, title, category, content, when_to_use, tags, sources,
            license_status, confidence, status, version, produced_by)
          values (${k.slug}, ${k.title}, ${k.category}, ${k.content}, ${k.whenToUse}, ${k.tags}, ${json(tx, source)},
            ${p.license}, 'medium', 'approved', ${k.version}, ${p.kind === "house" ? "house" : "shared"})
          on conflict (slug) where workspace_id is null do update set title = excluded.title, category = excluded.category,
            content = excluded.content, when_to_use = excluded.when_to_use, tags = excluded.tags, sources = excluded.sources,
            license_status = excluded.license_status, version = excluded.version, status = 'approved'
          where (knowledge_items.title, knowledge_items.category, knowledge_items.content, knowledge_items.when_to_use,
              knowledge_items.tags, knowledge_items.sources, knowledge_items.version, knowledge_items.status)
            is distinct from (excluded.title, excluded.category, excluded.content, excluded.when_to_use,
              excluded.tags, excluded.sources, excluded.version, 'approved')
          returning id`;
        changed += rows.length;
      }
    }
    const keep = files.flatMap((f) => f.items.map((i) => i.slug));
    const gone = await tx`delete from knowledge_items where workspace_id is null and slug <> all(${keep}) returning id`;
    return changed + gone.length;
  });
}

export interface FoundKnowledge {
  id: string;
  title: string;
  category: string;
  content: string;
  when_to_use: string;
}

/**
 * Approved lessons for a task, ranked by wording, industry, how sure we are and whether
 * the lesson is the studio's own. At most four per category, so one topic cannot
 * crowd out the rest. Matching is by words, not meaning.
 */
export async function findKnowledge(
  db: Db,
  q: { workspaceId: string; industry: string; categories: string[]; text: string; limit?: number },
): Promise<FoundKnowledge[]> {
  const words = [...new Set(q.text.toLowerCase().match(/[a-z]{4,}/g) ?? [])].slice(0, 60).join(" or ");
  return db<FoundKnowledge[]>`
    with scored as (
      select id, title, category, content, when_to_use, updated_at,
        ts_rank(search, websearch_to_tsquery('english', ${words})) * 2
          + case confidence when 'high' then 0.3 when 'medium' then 0.2 else 0.05 end
          + case when workspace_id is not null or produced_by = 'house' then 0.15 else 0 end
          + case when exists (select 1 from unnest(industries) i where i <> '' and ${q.industry} ilike '%' || i || '%') then 0.3 else 0 end as score
      from knowledge_items
      where status = 'approved' and category = any(${q.categories}) and (workspace_id is null or workspace_id = ${q.workspaceId})
    ), ranked as (select *, row_number() over (partition by category order by score desc, updated_at desc, id) as place from scored)
    select id, title, category, content, when_to_use from ranked where place <= 4
    order by score desc, id limit ${q.limit ?? 20}`;
}
