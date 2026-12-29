import type { ReactNode } from "react";
import type { RunView } from "@/lib/data";
import { RUN_KIND, RUN_LABEL, when } from "@/lib/labels";
import { AutoRefresh } from "./auto-refresh";
import { RunControls } from "./run-controls";
import { TaskGraph } from "./task-graph";

export const isLive = (view: RunView) => ["active", "waiting_for_approval", "blocked"].includes(view.run.status);

/** A one-step run needs a sentence, not a graph. */
export function RunLine({ view, working }: { view: RunView; working: string }) {
  const problem = view.tasks.find((t) => t.problem && t.status !== "succeeded")?.problem;
  return (
    <div role="status">
      {view.run.status === "active" && <><AutoRefresh /><p className="font-[600]">{working}</p></>}
      {view.run.status !== "active" && problem && <p className="rounded-control bg-alert-soft px-4 py-3 text-alert">{problem}.</p>}
    </div>
  );
}

/** The top of every run page: where it stands, what is wrong, and the task graph. */
export function RunOverview({ view, canEdit, briefVersion, start }: { view: RunView; canEdit: boolean; briefVersion: number; start: ReactNode }) {
  const { run, tasks } = view;
  const live = isLive(view);
  const problems = tasks.filter((t) => t.problem && ["blocked", "failed", "retrying"].includes(t.status));
  return (
    <>
      {run.status === "active" && <AutoRefresh />}
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <div role="status"><h2>{RUN_LABEL[run.status]}</h2></div>
          <p className="text-graphite">
            Started {when(run.created_at)} from brief version {run.brief_version}
            {briefVersion > run.brief_version && `. The brief is now version ${briefVersion}`}
          </p>
        </div>
        {canEdit && (live || run.status === "failed") && <RunControls runId={run.id} live={live} canResume={problems.some((t) => t.status !== "retrying")} />}
        {!live && start}
      </div>
      {problems.map((t) => (
        <p key={t.id} className="rounded-control bg-alert-soft px-4 py-3 text-alert"><span className="font-[600]">{t.title}.</span> {t.problem}.</p>
      ))}
      <TaskGraph tasks={tasks} label={`Tasks, ${(RUN_KIND[run.kind]?.name ?? "this run").toLowerCase()}`} />
    </>
  );
}

export function RunActivity({ view, columns = false }: { view: RunView; columns?: boolean }) {
  const { usage, run, events } = view;
  return (
    <aside className={columns ? "grid gap-8 border-t border-line pt-8 md:grid-cols-[240px_minmax(0,1fr)]" : "grid gap-6"}>
      <section>
        <h2 className="mb-2">Usage</h2>
        <p>{usage.tokens.toLocaleString("en-GB")} of {run.token_budget.toLocaleString("en-GB")} tokens</p>
        <p className="text-graphite">
          {usage.calls === 0 ? "No model calls yet" : usage.unpriced ? "Cost unknown: no price is set for this model" : `$${(usage.cost ?? 0).toFixed(4)} over ${usage.calls} ${usage.calls === 1 ? "call" : "calls"}`}
        </p>
      </section>
      <section>
        <h2 className="mb-2">Activity</h2>
        <ol className={`grid gap-2.5 text-[14px] ${columns ? "sm:grid-cols-2 sm:gap-x-8" : ""}`}>
          {events.slice(0, columns ? 16 : 40).map((e) => (
            <li key={e.id}><span className="block break-words">{e.message}</span><time className="text-[13px] text-graphite" dateTime={e.created_at.toISOString()}>{when(e.created_at)}</time></li>
          ))}
        </ol>
      </section>
    </aside>
  );
}
