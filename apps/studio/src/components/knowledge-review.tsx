"use client";

import { reviewKnowledgeAction } from "@/lib/actions";
import { ActionForm } from "./form";

export function KnowledgeReview({ id, title, status }: { id: string; title: string; status: string }) {
  return (
    <ActionForm
      action={reviewKnowledgeAction}
      className="grid content-start gap-2"
      foot={(pending) => (
        <div className="flex gap-2">
          {status !== "approved" && <button className="button" data-kind="primary" name="status" value="approved" disabled={pending} aria-label={`Approve ${title}`}>Approve</button>}
          {status !== "rejected" && <button className="button" name="status" value="rejected" disabled={pending} aria-label={`Reject ${title}`}>{status === "approved" ? "Withdraw" : "Reject"}</button>}
        </div>
      )}
    >
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}
