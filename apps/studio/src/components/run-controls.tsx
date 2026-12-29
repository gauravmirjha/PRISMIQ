"use client";

import { controlRunAction, decideAction, startResearchAction } from "@/lib/actions";
import { ActionForm, Field } from "./form";

export function StartResearch({ projectId, requestKey, again }: { projectId: string; requestKey: string; again: boolean }) {
  return (
    <ActionForm
      action={startResearchAction.bind(null, projectId)}
      className="grid justify-items-start gap-3"
      foot={(pending) => (
        <button className="button" data-kind="primary" disabled={pending}>
          {pending ? "Starting research" : again ? "Research again" : "Start research"}
        </button>
      )}
    >
      <input type="hidden" name="key" value={requestKey} />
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

export function Decision({ taskId, title }: { taskId: string; title: string }) {
  return (
    <ActionForm
      action={decideAction}
      className="sheet grid gap-4 border-l-4 border-ink p-5"
      foot={(pending) => (
        <div className="flex flex-wrap gap-3">
          <button className="button" data-kind="primary" name="decision" value="approved" disabled={pending}>Approve</button>
          <button className="button" name="decision" value="changes_requested" disabled={pending}>Request changes</button>
        </div>
      )}
    >
      <h2>{title}</h2>
      <input type="hidden" name="taskId" value={taskId} />
      <Field name="note" label="Note" hint="Needed only when you request changes" rows={2} />
    </ActionForm>
  );
}
