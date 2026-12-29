import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CopyPrompt } from "@/components/copy-prompt";

export const metadata: Metadata = { title: "Design guide" };

// The same file the builder and the reviewing agent read, so the page and the agents never disagree.
const FILE = path.join(/*turbopackIgnore: true*/ process.cwd(), "..", "..", "design-knowledge", "house", "design-guide.md");
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const inline = (s: string): ReactNode[] => s.split(/\*\*(.+?)\*\*/g).map((x, i) => (i % 2 ? <b key={i} className="font-[640]">{x}</b> : x));
const cells = (row: string) => row.split("|").slice(1, -1).map((c) => c.trim());

/** Draws the few kinds of Markdown the guide uses. */
function Block({ text, at }: { text: string; at: string }) {
  const lines = text.split("\n");
  if (text.startsWith("```")) return <CopyPrompt text={lines.slice(1, -1).join("\n")} />;
  if (text.startsWith("|")) {
    const head = cells(lines[0]!), rows = lines.slice(2).map(cells);
    return (
      <table role="table" className="sheet block w-full border-collapse text-left md:table">
        <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group"><tr role="row">{head.map((h) => <th role="columnheader" key={h} scope="col" className="px-5 pb-2 pt-4 font-[580] text-graphite">{h}</th>)}</tr></thead>
        <tbody role="rowgroup" className="block md:table-row-group">
          {rows.map((r) => (
            <tr role="row" key={r[0]} className="grid gap-0.5 border-t border-line px-5 py-4 first:border-t-0 md:table-row md:first:border-t">
              {r.map((c, i) => <td role="cell" key={i} className={`align-top md:px-5 md:py-3.5 ${i === 0 ? "font-[620] md:whitespace-nowrap" : i === 2 ? "text-graphite" : ""}`}>{inline(c)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (text.startsWith("- [ ] ")) {
    return (
      <ul className="sheet divide-y divide-line">
        {lines.map((l, i) => <li key={l}><label className="flex min-h-12 cursor-pointer items-start gap-3.5 px-5 py-3 has-checked:text-graphite"><input type="checkbox" name={`${at}-${i}`} className="mt-0.5 size-5 shrink-0 accent-ink" /><span>{inline(l.slice(6))}</span></label></li>)}
      </ul>
    );
  }
  if (text.startsWith("- ")) return <ul className="grid max-w-[70ch] list-disc gap-1.5 pl-5">{lines.map((l) => <li key={l}>{inline(l.slice(2))}</li>)}</ul>;
  if (/^\d+\. /.test(text)) return <ol className="grid max-w-[70ch] list-decimal gap-2 pl-5 text-[17px]">{lines.map((l) => <li key={l} className="pl-1">{inline(l.replace(/^\d+\. /, ""))}</li>)}</ol>;
  if (/^\*\*[^*]+\*\*$/.test(text)) return <h3 className="-mb-2 mt-3 text-[17px]">{text.slice(2, -2)}</h3>;
  return <p className="max-w-[70ch]">{inline(text)}</p>;
}

/** Blank lines separate blocks, except inside a code fence. A bold line directly above a list is its heading. */
function blocks(body: string): string[] {
  const out: string[] = [];
  for (const part of body.trim().split(/(```[\s\S]*?```)/)) {
    if (part.startsWith("```")) out.push(part);
    else out.push(...part.replace(/^(\*\*[^*\n]+\*\*)\n(?=- )/gm, "$1\n\n").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean));
  }
  return out;
}

export default async function GuidePage() {
  const [intro = "", ...parts] = (await readFile(FILE, "utf8")).split(/^## /m);
  const [title = "", ...rest] = intro.trim().split("\n");
  const sections = parts.map((p) => ({ name: p.slice(0, p.indexOf("\n")).trim(), blocks: blocks(p.slice(p.indexOf("\n"))) }));
  return (
    <>
      <h1>{title.replace(/^# /, "")}</h1>
      <p className="mb-8 mt-2 max-w-[64ch] text-graphite">{rest.join(" ").trim()} The agents that build and judge your sites read this same guide.</p>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-8 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label="In this guide" className="flex flex-wrap gap-x-5 lg:sticky lg:top-6 lg:grid">
          {sections.map((s) => <a key={s.name} href={`#${slug(s.name)}`} className="flex min-h-10 items-center text-graphite hover:text-ink">{s.name}</a>)}
        </nav>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-14 text-[16px]">
          {sections.map((s) => (
            <section key={s.name} id={slug(s.name)} className="grid scroll-mt-6 grid-cols-[minmax(0,1fr)] gap-4">
              <h2 className="text-[24px]">{s.name}</h2>
              {s.blocks.map((b, i) => <Block key={i} text={b} at={`${slug(s.name)}-${i}`} />)}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
