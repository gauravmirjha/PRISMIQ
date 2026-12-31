"use client";

import type { ReactNode } from "react";
import { controlRunAction, decideAction, newPlaceAction, startBuildAction, startResearchAction, startSeoAction, startSiteCheckAction } from "@/lib/actions";
import { ActionForm, Field } from "./form";

const START = {
  research: { action: startResearchAction, first: "Start research", again: "Research again", busy: "Starting research" },
  seo: { action: startSeoAction, first: "Write content and search plan", again: "Write it again", busy: "Starting" },
  build: { action: startBuildAction, first: "Build the site", again: "Build again", busy: "Starting the build" },
};

export function StartRun({ kind, projectId, requestKey, again }: { kind: keyof typeof START; projectId: string; requestKey: string; again: boolean }) {
  const words = START[kind];
  return (
    <ActionForm
      action={words.action.bind(null, projectId)}
      className="grid justify-items-start gap-3"
      foot={(pending) => (
        <button className="button" data-kind="primary" disabled={pending}>
          {pending ? words.busy : again ? words.again : words.first}
        </button>
      )}
    >
      <input type="hidden" name="key" value={requestKey} />
    </ActionForm>
  );
}

export function StartSiteCheck({ projectId, requestKey, url }: { projectId: string; requestKey: string; url: string }) {
  return (
    <ActionForm
      action={startSiteCheckAction.bind(null, projectId)}
      className="grid max-w-[560px] gap-3"
      foot={(pending) => <button className="button justify-self-start" disabled={pending}>{pending ? "Starting the check" : "Check site"}</button>}
    >
      <Field name="url" label="Site address" defaultValue={url} placeholder="https://example.com" />
      <input type="hidden" name="key" value={requestKey} />
    </ActionForm>
  );
}

export function UseNewPlace({ runId }: { runId: string }) {
  return (
    <ActionForm action={newPlaceAction} className="sheet grid gap-3 border-l-4 border-ink p-5" foot={(pending) => <button className="button justify-self-start" disabled={pending}>{pending ? "Starting" : "Use the new details"}</button>}>
      <h2>The domain or the location in the brief changed</h2>
      <p className="max-w-[64ch]">This site still names the old one in its page heads, robots.txt and sitemap. Bringing them up to date changes nothing people see and uses no AI model.</p>
      <input type="hidden" name="runId" value={runId} />
    </ActionForm>
  );
}

export function RunControls({ runId, canResume, live }: { runId: string; canResume: boolean; live: boolean }) {
  return (
    <ActionForm
      action={controlRunAction}
      className="grid gap-3"
      foot={(pending) => (
        <div className="flex gap-3">
          {canResume && <button className="button" data-kind="primary" name="intent" value="resume" disabled={pending}>Resume</button>}
          {live && <button className="button" name="intent" value="cancel" disabled={pending}>Cancel run</button>}
        </div>
      )}
    >
      <input type="hidden" name="runId" value={runId} />
    </ActionForm>
  );
}

export function Decision({ taskId, title, approve = "Approve", change = "Request changes", hint = "Needed only when you request changes", mayApprove = true, children }: {
  taskId: string; title: string; approve?: string; change?: string; hint?: string; mayApprove?: boolean; children?: ReactNode;
}) {
  return (
    <ActionForm
      action={decideAction}
      className="sheet grid gap-4 border-l-4 border-ink p-5"
      foot={(pending) => (
        <div className="flex flex-wrap gap-3">
          {mayApprove && <button className="button" data-kind="primary" name="decision" value="approved" disabled={pending}>{approve}</button>}
          <button className="button" name="decision" value="changes_requested" disabled={pending}>{change}</button>
        </div>
      )}
    >
      <h2>{title}</h2>
      <input type="hidden" name="taskId" value={taskId} />
      {children}
      <Field name="note" label="Note" hint={hint} rows={2} />
    </ActionForm>
  );
}
