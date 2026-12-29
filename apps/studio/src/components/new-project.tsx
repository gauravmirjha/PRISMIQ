"use client";

import { createProjectAction } from "@/lib/actions";
import { ActionForm, Field } from "./form";

export function NewProject() {
  return (
    <ActionForm
      action={createProjectAction}
      className="sheet grid gap-4 p-5"
      foot={(pending) => <button className="button" data-kind="primary" disabled={pending}>{pending ? "Creating project" : "Create project"}</button>}
    >
      <h2>Start a project</h2>
      <Field label="Project name" name="name" autoComplete="off" />
    </ActionForm>
  );
}
