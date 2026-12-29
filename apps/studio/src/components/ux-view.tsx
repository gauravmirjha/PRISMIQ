import type { Ux } from "@prismiq/schemas";
import type { ReactNode } from "react";

type Section = Ux["wireframes"][number]["sections"][number];
type Element = Section["elements"][number];
const PICTURES: Element[] = ["image", "video", "figure"];

function Block({ kind, big }: { kind: Element; big?: boolean }) {
  const bar = "block bg-graphite/60";
  const line = "block h-[3px] bg-graphite/35";
  switch (kind) {
    case "heading": return <span className={`${bar} ${big ? "h-4 w-11/12" : "h-2 w-3/4"}`} />;
    case "text": return <span className="grid gap-1"><i className={line} /><i className={line} /><i className={`${line} w-2/3`} /></span>;
    case "action": return <span className="block h-3 w-10 rounded-[2px] bg-ink" />;
    case "list": return <span className="grid gap-1.5">{[0, 1, 2].map((i) => <i key={i} className="block border-b border-graphite/40 pb-1"><b className="block h-[4px] w-1/2 bg-graphite/45" /></i>)}</span>;
    case "form": return <span className="grid gap-1"><i className="block h-3 border border-graphite/50" /><i className="block h-3 border border-graphite/50" /></span>;
    case "quote": return <span className="block border-l-2 border-graphite/60 pl-1.5"><i className={line} /></span>;
    case "navigation": return <span className="flex gap-1.5">{[0, 1, 2].map((i) => <i key={i} className="h-[4px] w-4 bg-graphite/45" />)}</span>;
    default: return (
      <svg viewBox="0 0 40 24" preserveAspectRatio="none" className="block min-h-9 w-full flex-1 border border-graphite/45 bg-graphite/10"><path d="M0 0L40 24M40 0L0 24" stroke="currentColor" strokeOpacity=".3" vectorEffect="non-scaling-stroke" /></svg>
    );
  }
}

function Drawn({ section: s, phone }: { section: Section; phone: boolean }) {
  const words = s.elements.filter((e) => !PICTURES.includes(e));
  const pictures = s.elements.filter((e) => PICTURES.includes(e));
  const stack = (list: Element[], big = false) => <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5">{list.map((e, i) => <Block key={i} kind={e} big={big} />)}</div>;
  const wrap = (children: ReactNode, className = "") => <div className={`p-2.5 ${className}`}>{children}</div>;
  if (s.layout === "band") return wrap(<div className="flex items-center gap-2">{stack(s.elements)}</div>, "bg-graphite/15");
  if (s.layout === "media") return wrap(<div className="flex min-h-14 flex-col gap-1.5">{(pictures.length ? pictures : ["image" as const]).map((e, i) => <Block key={i} kind={e} />)}{stack(words)}</div>);
  if (s.layout === "table") return wrap(<><Block kind="heading" /><div className={`mt-2 grid gap-px border border-graphite/40 ${phone ? "grid-cols-2" : "grid-cols-4"}`}>{Array.from({ length: phone ? 6 : 12 }, (_, i) => <i key={i} className="h-2.5 bg-graphite/15" />)}</div></>);
  if (!phone && (s.layout === "split" || s.layout === "split-reversed")) {
    return wrap(<div className={`flex min-h-16 gap-3 ${s.layout === "split-reversed" ? "flex-row-reverse" : ""}`}>{stack(words)}<div className="flex flex-1 flex-col gap-1.5">{(pictures.length ? pictures : ["image" as const]).map((e, i) => <Block key={i} kind={e} />)}</div></div>);
  }
  if (!phone && (s.layout === "columns" || s.layout === "grid")) {
    const inner = s.elements.filter((e) => e !== "heading");
    return wrap(<><Block kind="heading" /><div className="mt-2 grid grid-cols-3 gap-2.5">{Array.from({ length: s.layout === "grid" ? 6 : 3 }, (_, i) => <div key={i} className="flex flex-col gap-1.5">{(inner.length ? inner : ["text" as const]).map((e, j) => <Block key={j} kind={e} />)}</div>)}</div></>);
  }
  return wrap(stack(s.elements, s.layout === "statement"), s.layout === "statement" ? "py-5" : "");
}

function Frame({ sections, phone }: { sections: Section[]; phone: boolean }) {
  return (
    <div aria-hidden className={`divide-y divide-graphite/25 self-start border border-graphite/50 bg-white text-graphite ${phone ? "w-[84px] shrink-0" : "min-w-0 flex-1"}`}>
      {sections.map((s, i) => <Drawn key={i} section={s} phone={phone} />)}
    </div>
  );
}

function Branch({ pages, parent }: { pages: Ux["sitemap"]; parent: string | null }) {
  return (
    <ul className={parent === null ? "grid gap-3" : "mt-2 grid gap-2 border-l-2 border-ux/40 pl-4"}>
      {pages.filter((p) => p.parentId === parent).map((p) => (
        <li key={p.id}>
          <span className="font-[600]">{p.name}.</span> <span className="text-graphite">{p.purpose}</span>
          {pages.some((c) => c.parentId === p.id) && <Branch pages={pages} parent={p.id} />}
        </li>
      ))}
    </ul>
  );
}

export function UxView({ ux, open }: { ux: Ux; open: boolean }) {
  const page = (id: string) => ux.sitemap.find((p) => p.id === id)?.name ?? id;
  return (
    <details className="sheet p-5 sm:p-8" open={open}>
      <summary className="text-[19px] font-[620]">Page plan</summary>
      <div className="mt-6 grid gap-9">
        <div className="grid gap-8 lg:grid-cols-2">
          <section><h3 className="mb-3">Pages</h3><Branch pages={ux.sitemap} parent={null} /></section>
          <section>
            <h3 className="mb-3">Journeys</h3>
            <div className="grid gap-4">
              {ux.flows.map((f) => (
                <div key={f.name}>
                  <p className="font-[600]">{f.name}</p>
                  <p className="text-graphite">{f.goal}</p>
                  <ol className="mt-1.5 grid list-decimal gap-1 pl-5">{f.steps.map((s, i) => <li key={i}><span className="font-[600]">{page(s.pageId)}.</span> {s.does}</li>)}</ol>
                </div>
              ))}
            </div>
          </section>
        </div>
        <section>
          <h3 className="mb-4">Wireframes</h3>
          <div className="grid gap-x-8 gap-y-10 md:grid-cols-2">
            {ux.wireframes.map((w) => (
              <article key={w.pageId}>
                <h4 className="mb-2 font-[600]">{page(w.pageId)}</h4>
                <div className="flex gap-3"><Frame sections={w.sections} phone={false} /><Frame sections={w.sections} phone /></div>
                <ol className="mt-3 grid list-decimal gap-0.5 pl-5 text-[14px]">{w.sections.map((s, i) => <li key={i}><span className="font-[600]">{s.name}.</span> <span className="text-graphite">{s.job}</span></li>)}</ol>
              </article>
            ))}
          </div>
        </section>
        <div className="grid gap-8 md:grid-cols-3">
          {([["What people need", ux.userNeeds.map((n) => `${n.audience}: ${n.need} (${n.evidence})`)], ["Accessibility", ux.accessibility], ["How to tell it works", ux.acceptance]] as const).map(([title, items]) => (
            <section key={title}><h3 className="mb-2">{title}</h3><ul className="grid list-disc gap-1 pl-5">{items.map((x) => <li key={x}>{x}</li>)}</ul></section>
          ))}
        </div>
        {ux.uncertainties.length > 0 && <section><h3 className="mb-2">Still uncertain</h3><ul className="grid list-disc gap-1 pl-5">{ux.uncertainties.map((x) => <li key={x}>{x}</li>)}</ul></section>}
      </div>
    </details>
  );
}
