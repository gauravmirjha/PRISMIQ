import type { Requirements, ResearchSynthesis } from "@prismiq/schemas";
import type { ReactNode } from "react";

const Cites = ({ ids, confidence }: { ids: string[]; confidence?: string }) => (
  <span className="text-[13px] text-graphite">
    {ids.map((id) => <a key={id} href={`#${id}`} className="link mr-1.5 font-[600] text-research">{id}</a>)}
    {confidence && `${confidence} confidence`}
  </span>
);
const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid gap-3 border-t border-line pt-6"><h3>{title}</h3>{children}</section>
);

export function Report({ report: r }: { report: ResearchSynthesis }) {
  return (
    <article className="sheet grid gap-7 p-5 sm:p-8 [&_p]:max-w-[68ch]">
      <div className="grid gap-3"><h2>What the research says</h2><p className="text-[17px]">{r.overview}</p></div>
      <Part title="Patterns">
        {r.patterns.map((p) => <div key={p.name}><p className="font-[600]">{p.name}</p><p>{p.observation} {p.whyItMatters}</p><Cites ids={p.sourceIds} confidence={p.confidence} /></div>)}
      </Part>
      <Part title="Principles to apply">
        {r.principles.map((p) => <div key={p.principle}><p className="font-[600]">{p.principle}</p><p>{p.application}</p><Cites ids={p.sourceIds} confidence={p.confidence} /></div>)}
      </Part>
      {r.avoid.length > 0 && <Part title="Habits to avoid">{r.avoid.map((a) => <p key={a.habit}><span className="font-[600]">{a.habit}.</span> {a.reason}</p>)}</Part>}
      {r.conflicts.length > 0 && <Part title="Where sources disagree">{r.conflicts.map((c) => <div key={c.topic}><p><span className="font-[600]">{c.topic}.</span> {c.detail}</p><Cites ids={c.sourceIds} /></div>)}</Part>}
      {r.uncertainties.length > 0 && <Part title="Still uncertain"><ul className="list-disc pl-5">{r.uncertainties.map((u) => <li key={u}>{u}</li>)}</ul></Part>}
    </article>
  );
}

export function RequirementsView({ requirements: r }: { requirements: Requirements }) {
  const list = (title: string, items: string[]) =>
    items.length > 0 && <Part title={title}><ul className="grid max-w-[68ch] list-disc gap-1 pl-5">{items.map((i) => <li key={i}>{i}</li>)}</ul></Part>;
  return (
    <details className="sheet p-5 sm:p-8">
      <summary className="text-[19px] font-[620]">Requirements</summary>
      <div className="mt-5 grid gap-6">
        <p className="max-w-[68ch]">{r.summary}</p>
        <Part title="Pages">{r.pages.map((p) => <p key={p.name} className="max-w-[68ch]"><span className="font-[600]">{p.name}.</span> {p.purpose}</p>)}</Part>
        {list("Must do", r.functional)}
        {list("Constraints", r.constraints)}
        {list("Questions for research", r.researchQuestions)}
        {list("Assumptions", r.assumptions)}
        {list("Open questions", r.openQuestions)}
      </div>
    </details>
  );
}
