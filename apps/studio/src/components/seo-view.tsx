import {
  CRAWLERS, pageHead, seoFiles, seoGaps, siteFindings, type ContentPlan, type Finding, type Place, type SeoPlan, type SiteCheck, type Ux,
} from "@prismiq/schemas";

const LEVEL: Record<Finding["level"], string> = { fix: "Fix first", improve: "Improve", know: "Good to know" };
const short = (url: string) => new URL(url).pathname;

function CheckFindings({ check }: { check: SiteCheck }) {
  const found = siteFindings(check);
  if (!found.length) return <p>Nothing to fix on the pages that were read.</p>;
  return (["fix", "improve", "know"] as const).map((level) => {
    const list = found.filter((f) => f.level === level);
    return list.length > 0 && (
      <section key={level}>
        <h3 className={level === "fix" ? "mb-1 text-alert" : "mb-1"}>{LEVEL[level]}</h3>
        <ul className="divide-y divide-line">
          {list.map((f) => (
            <li key={f.title} className="py-3">
              <p className="font-[600]">{f.title}</p>
              <p className="max-w-[72ch]">{f.detail}</p>
              {f.pages.length > 0 && <p className="break-words text-[13px] text-graphite">{f.pages.length === check.pages.length && f.pages.length > 1 ? "Every page read" : f.pages.map(short).join(", ")}</p>}
            </li>
          ))}
        </ul>
      </section>
    );
  });
}

export function SiteCheckView({ check }: { check: SiteCheck }) {
  return (
    <div className="sheet grid gap-8 p-5 sm:p-8">
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-6"><CheckFindings check={check} /></div>
        <section>
          <h3 className="mb-2">Who may read the site</h3>
          <ul className="divide-y divide-line">
            {CRAWLERS.map((c) => {
              const allowed = check.crawlers.find((x) => x.agent === c.agent)?.allowed ?? true;
              return (
                <li key={c.agent} className="flex items-start justify-between gap-4 py-2">
                  <span><span className="font-[600]">{c.agent}</span><span className="block text-[13px] text-graphite">{c.does}</span></span>
                  <span className={!allowed && c.purpose === "search" ? "font-[600] text-alert" : ""}>{allowed ? "Allowed" : "Blocked"}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[13px] text-graphite">Blocking a training crawler does not stop a site being found. That choice is yours.</p>
        </section>
      </div>
      <details>
        <summary className="font-[600]">Pages read ({check.pages.length})</summary>
        <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="Pages read">
          <table className="w-full min-w-[720px] text-left text-[14px]">
            <thead><tr className="border-b border-line">{["Page", "Title and description", "Words", "Without scripts", "Structured data"].map((h) => <th key={h} scope="col" className="py-2 pr-5 font-[600]">{h}</th>)}</tr></thead>
            <tbody>
              {check.pages.map((p) => (
                <tr key={p.url} className="border-b border-line align-top">
                  <th scope="row" className="py-2.5 pr-5 font-[600]">{short(p.url)}</th>
                  <td className="max-w-[44ch] py-2.5 pr-5">{p.title || "No title"}<span className="block text-graphite">{p.description || "No description"}</span></td>
                  <td className="py-2.5 pr-5 tabular-nums">{p.words}</td><td className="py-2.5 pr-5 tabular-nums">{p.wordsWithoutScripts ?? "Unknown"}</td>
                  <td className="py-2.5">{p.structuredData.join(", ") || "None"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[13px] text-graphite">
          Sitemap: {check.sitemap === null ? "none found" : `${check.sitemap} addresses`}. {check.skipped.length > 0 && `${check.skipped.length} more linked pages were not read.`}
        </p>
      </details>
    </div>
  );
}

const Placeholders = ({ text }: { text: string }) =>
  text.split(/(\[[^\]\n]{2,80}\])/g).map((part, i) => (i % 2 ? <mark key={i} className="bg-content/15 font-[600] text-ink">{part}</mark> : part));

function File({ name, children }: { name: string; children: string }) {
  return (
    <details className="border-t border-line pt-3">
      <summary className="font-[600]">{name}</summary>
      <pre tabIndex={0} aria-label={name} className="mt-3 overflow-x-auto bg-tray p-4 font-mono text-[13px] leading-relaxed">{children}</pre>
    </details>
  );
}

export function ContentSeoView({ content, seo, ux, name, place }: { content: ContentPlan; seo?: SeoPlan; ux?: Ux; name: string; place: Place }) {
  const title = (id: string) => ux?.sitemap.find((p) => p.id === id)?.name ?? id;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      {content.factsNeeded.length > 0 && (
        <section className="sheet border-l-4 border-content p-5 sm:p-8">
          <h2 className="mb-1">Only you can supply these</h2>
          <p className="mb-3 text-graphite">Nothing was made up. These gaps are marked in the words below.</p>
          <ul className="grid gap-2">{content.factsNeeded.map((f, i) => <li key={i}><span className="font-[600]">{f.fact}.</span> {f.why} <span className="text-graphite">({title(f.pageId)})</span></li>)}</ul>
        </section>
      )}
      {seo && <p className="max-w-[70ch] text-[17px]">{seo.summary}</p>}
      <section className="grid gap-5">
        <h2>Pages</h2>
        {content.pages.map((p) => {
          const s = seo?.pages.find((x) => x.pageId === p.pageId);
          return (
            <article key={p.pageId} className="sheet grid gap-x-10 gap-y-6 p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
              <div className="grid content-start gap-5">
                <h3 className="text-[21px]">{title(p.pageId)}</h3>
                {s && (
                  <div aria-label="How it may look in search results" role="group" className="bg-white p-4 outline-1 outline-line">
                    <p className="text-[13px] text-graphite">{place.domain ? new URL(place.domain).host : "No domain yet"}{s.slug === "/" ? "" : s.slug}</p>
                    <p className="text-[18px] leading-snug text-research">{s.title}</p>
                    <p className="mt-1 text-[14px]">{s.description}</p>
                  </div>
                )}
                <dl className="grid gap-3">
                  <div><dt className="font-[600]">The visitor asks</dt><dd>{p.question}</dd></div>
                  <div><dt className="font-[600]">The short answer</dt><dd><Placeholders text={p.answer} /></dd></div>
                  {s && <div><dt className="font-[600]">People might search for</dt><dd>{s.searches.join(", ")}<span className="block text-[13px] text-graphite">Guesses at wording, not measured demand</span></dd></div>}
                  {s && s.linksTo.length > 0 && <div><dt className="font-[600]">Links to</dt><dd>{s.linksTo.map(title).join(", ")}</dd></div>}
                </dl>
              </div>
              <details open={p === content.pages[0]}>
                <summary className="font-[600]">Read the words</summary>
                <div className="mt-4 grid gap-4">
                  <p className="text-[21px] font-[620] leading-tight"><Placeholders text={p.headline} /></p>
                  {p.sections.map((x, i) => <div key={i}><h4 className="font-[600]"><Placeholders text={x.heading} /></h4><p className="max-w-[68ch] whitespace-pre-line"><Placeholders text={x.copy} /></p></div>)}
                </div>
              </details>
            </article>
          );
        })}
      </section>
      {seo && (
        <section className="sheet grid gap-9 p-5 sm:p-8">
          <div>
            <h2>Being cited by AI assistants</h2>
            <p className="mb-4 max-w-[68ch] text-graphite">Questions people may ask ChatGPT, Claude, Perplexity or Google, and why your page could deserve the citation. Nobody can promise one.</p>
            <ul className="grid gap-4 md:grid-cols-2">{seo.aiAnswers.map((a) => <li key={a.question}><p className="font-[600]">{a.question}</p><p>{a.whyUs} <span className="text-graphite">({title(a.pageId)})</span></p></li>)}</ul>
          </div>
          <div className="grid gap-8 md:grid-cols-3">
            <div><h3 className="mb-1">Training on your site</h3><p><span className="font-[600]">{seo.training.allow ? "Suggested: allow." : "Suggested: decline."}</span> {seo.training.reason} Either way you stay findable.</p></div>
            {seo.offSite.length > 0 && <div><h3 className="mb-1">Beyond the site</h3><ul className="grid list-disc gap-1.5 pl-5">{seo.offSite.map((o) => <li key={o.action}>{o.action}. <span className="text-graphite">{o.why}</span></li>)}</ul></div>}
            <div><h3 className="mb-1">What to measure</h3><ul className="grid list-disc gap-1.5 pl-5">{seo.measures.map((m) => <li key={m}>{m}</li>)}</ul></div>
          </div>
          <div className="grid gap-3">
            <h3>Files for the build</h3>
            {seoGaps(seo, name, place, title).map((g) => <p key={g} className="max-w-[72ch] text-graphite">{g}.</p>)}
            {seoFiles(seo, place).map((f) => <File key={f.path} name={f.path}>{f.text}</File>)}
            {seo.pages.map((p) => <File key={p.pageId} name={`Head of ${title(p.pageId)}`}>{pageHead(seo, p.pageId, name, place)}</File>)}
          </div>
        </section>
      )}
    </div>
  );
}
