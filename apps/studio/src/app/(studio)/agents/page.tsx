import { RUNNABLE_AGENTS } from "@prismiq/agent-core";
import { DEPARTMENTS, type AgentDefinition } from "@prismiq/schemas";
import type { Metadata } from "next";
import { query } from "@/lib/data";
import { DEPARTMENT_LABEL } from "@/lib/labels";

export const metadata: Metadata = { title: "Agents" };

export default async function AgentsPage() {
  const agents = await query((tx) => tx<{ definition: AgentDefinition }[]>`select v.definition from agents a
    join agent_versions v on v.agent_id = a.id and v.version = a.current_version order by a.name`);
  return (
    <>
      <h1>Agents</h1>
      <p className="mb-8 mt-2 max-w-[62ch] text-graphite">Each agent has one job and a fixed list of tools. Nothing outside that list is available to it, whatever it reads or is asked to do.</p>
      <div className="grid gap-9">
        {DEPARTMENTS.map((d) => (
          <section key={d} className="grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)]">
            <h2 className="flex items-center gap-2.5 self-start"><span aria-hidden className="h-5 w-1.5" style={{ background: `var(--color-${d})` }} />{DEPARTMENT_LABEL[d]}</h2>
            <div className="sheet divide-y divide-line">
              {agents.map((a) => a.definition).filter((a) => a.department === d).map((a) => (
                <details key={a.agent_id} className="px-5 py-4">
                  <summary className="marker:text-graphite">
                    <span className="font-[600]">{a.name}</span>
                    <span className="ml-3 text-graphite">{RUNNABLE_AGENTS.has(a.agent_id) ? `Version ${a.version}` : "Defined, not built yet"}</span>
                    <span className="mt-1 block max-w-[72ch] pl-4">{a.mission}</span>
                  </summary>
                  <div className="mt-4 grid gap-5 pl-4 sm:grid-cols-3 [&_ul]:mt-1 [&_ul]:grid [&_ul]:gap-1 [&_ul]:text-graphite">
                    <div><h3>Does</h3><ul>{a.responsibilities.map((r) => <li key={r}>{r}</li>)}</ul></div>
                    <div><h3>Does not</h3><ul>{a.non_responsibilities.map((r) => <li key={r}>{r.replace(/^Does not /, "").replace(/^./, (c) => c.toUpperCase())}</li>)}</ul></div>
                    <div><h3>Tools</h3><ul>{a.allowed_tools.map((r) => <li key={r}>{r}</li>)}</ul></div>
                  </div>
                </details>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
