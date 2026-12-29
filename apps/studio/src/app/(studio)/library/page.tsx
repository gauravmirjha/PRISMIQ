import { KNOWLEDGE_CATEGORIES } from "@prismiq/schemas";
import type { Metadata } from "next";
import Link from "next/link";
import { KnowledgeReview } from "@/components/knowledge-review";
import { query } from "@/lib/data";

export const metadata: Metadata = { title: "Library" };

const NAMES: Record<string, string> = {
  layout: "Layout", typography: "Typography", color: "Colour", ux: "User experience", component: "Components", motion: "Motion",
  "3d": "3D", accessibility: "Accessibility", performance: "Speed", principle: "Principles", content: "Content", seo: "Search and AI",
};
interface Item {
  id: string; shared: boolean; title: string; category: string; content: string; when_to_use: string; status: string;
  confidence: string; license_status: string; sources: { url?: string; license: string; owner?: string }[]; can_edit: boolean;
}

const sourceName = (url: string) => {
  const u = new URL(url);
  return u.host === "github.com" ? u.pathname.slice(1) : u.host;
};

function Lesson({ item: k }: { item: Item }) {
  const house = k.sources.every((s) => !s.url);
  const body = (
    <>
      <p className="mt-1 max-w-[74ch]">{k.content}</p>
      <p className="mt-1 max-w-[74ch] text-graphite">Use for: {k.when_to_use}</p>
      <p className="mt-2 text-[13px] text-graphite">
        {house ? <Link className="link" href="/guide">From your team’s design guide</Link> : (
          <>
            {!k.shared && `Learned here, ${k.confidence} confidence. `}Based on{" "}
            {k.sources.map((s, i) => s.url && (
              <span key={s.url}>
                {i > 0 && ", "}<a className="link" href={s.url} target="_blank" rel="noreferrer noopener">{sourceName(s.url)}</a>
                {k.shared && ` by ${s.owner}, restated under ${s.license}`}
              </span>
            ))}
          </>
        )}
      </p>
    </>
  );
  // Lessons waiting for a decision are shown in full; the rest open when asked.
  if (k.status === "candidate") {
    return (
      <li className="grid gap-x-8 gap-y-3 px-5 py-5 md:grid-cols-[minmax(0,1fr)_auto]">
        <div><h3>{k.title}</h3>{body}</div>
        {k.can_edit && <KnowledgeReview id={k.id} title={k.title} status={k.status} />}
      </li>
    );
  }
  return (
    <li>
      <details className="px-5">
        <summary className="flex min-h-12 items-center justify-between gap-5 py-2"><h3>{k.title}</h3><span className="shrink-0 text-[13px] text-graphite">{NAMES[k.category]}</span></summary>
        <div className="grid gap-x-8 gap-y-3 pb-5 md:grid-cols-[minmax(0,1fr)_auto]">
          <div>{body}</div>
          {!k.shared && k.can_edit && <KnowledgeReview id={k.id} title={k.title} status={k.status} />}
        </div>
      </details>
    </li>
  );
}

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ topic?: string; q?: string }> }) {
  const { topic, q = "" } = await searchParams;
  const category = KNOWLEDGE_CATEGORIES.find((c) => c === topic) ?? null;
  const text = q.trim().slice(0, 200);
  const { items, counts, references } = await query(async (tx) => ({
    items: await tx<Item[]>`select id, workspace_id is null as shared, title, category, content, when_to_use, status, confidence,
        license_status, sources, workspace_id is not null and app.can_edit(workspace_id) as can_edit
      from knowledge_items where (${category}::text is null or category = ${category})
        and (${text} = '' or search @@ websearch_to_tsquery('english', ${text}))
      order by workspace_id is null, title`,
    counts: await tx<{ category: string; n: number }[]>`select category, count(*)::int as n from knowledge_items where status = 'approved' group by category`,
    references: await tx<{ id: string; publisher: string; title: string; ref: string; project_id: string; project: string }[]>`
      select distinct on (s.publisher, s.project_id) x.id, s.publisher, s.title, s.ref, s.project_id, p.name as project
      from research_sources s join reference_screenshots x on x.source_id = s.id and x.label = 'desktop' join projects p on p.id = s.project_id
      order by s.publisher, s.project_id, s.retrieved_at desc limit 24`,
  }));
  const used = items.filter((k) => k.status === "approved");
  const isHouse = (k: Item) => k.shared && !k.sources.some((s) => s.url);
  const groups = [
    ["Waiting for your review", items.filter((k) => k.status === "candidate")],
    ["Your team’s rules", used.filter(isHouse)],
    ["Learned in your projects", used.filter((k) => !k.shared)],
    ["From open design guides", used.filter((k) => k.shared && !isHouse(k))],
    ["Rejected", items.filter((k) => k.status === "rejected")],
  ] as const;
  const link = (c: string | null) => `/library${c || text ? "?" : ""}${new URLSearchParams({ ...(c && { topic: c }), ...(text && { q: text }) })}`;
  const total = counts.reduce((a, c) => a + c.n, 0);
  return (
    <>
      <h1>Library</h1>
      <p className="mb-7 mt-2 max-w-[64ch] text-graphite">Design lessons the agents may use. They look here before planning pages or proposing directions. New lessons from your research wait until you approve them.</p>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
        <div className="grid gap-5">
          <form action="/library" role="search" className="grid gap-1.5">
            <label htmlFor="q" className="font-[580]">Search lessons</label>
            <input id="q" name="q" type="search" defaultValue={text} className="field" />
            {category && <input type="hidden" name="topic" value={category} />}
          </form>
          <nav aria-label="Topics" className="flex flex-wrap gap-x-5 lg:grid">
            {[null, ...KNOWLEDGE_CATEGORIES].map((c) => (
              <Link key={c ?? "all"} href={link(c)} aria-current={category === c ? "page" : undefined}
                className="flex min-h-10 items-center justify-between gap-3 text-graphite hover:text-ink aria-[current]:font-[640] aria-[current]:text-ink">
                <span>{c ? NAMES[c] : "Everything"}</span><span>{c ? counts.find((x) => x.category === c)?.n ?? 0 : total}</span>
              </Link>
            ))}
          </nav>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-9">
          {items.length === 0 && <p>No lessons match. <Link className="link" href="/library">Show everything</Link></p>}
          {groups.map(([name, list]) => list.length > 0 && (
            <section key={name}><h2 className="mb-3">{name}</h2><ul className="sheet divide-y divide-line">{list.map((k) => <Lesson key={k.id} item={k} />)}</ul></section>
          ))}
          {references.length > 0 && !text && !category && (
            <section>
              <h2 className="mb-3">Reference sites</h2>
              <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {references.map((r) => (
                  <li key={r.id} className="sheet overflow-hidden">
                    <Link href={`/projects/${r.project_id}/research#${r.ref}`} className="block hover:bg-white">
                      {/* eslint-disable-next-line @next/next/no-img-element -- access-checked file */}
                      <img src={`/files/${r.id}`} width={1440} height={900} loading="lazy" alt="" className="h-auto w-full" />
                      <span className="block px-4 py-3"><span className="block font-[600]">{r.publisher}</span><span className="text-graphite">For {r.project}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
