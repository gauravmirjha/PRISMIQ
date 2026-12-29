"use server";

import { planResearch, planRevision, PlanError, RESEARCH_RUN } from "@prismiq/agent-core";
import { json, serviceSql, type Tx } from "@prismiq/database";
import { approvalDecisionSchema, briefSchema, missingEssentials } from "@prismiq/schemas";
import { cancelRun, ConflictError, createRun, decideApproval, resumeRun } from "@prismiq/workflow-engine";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser, signIn, signOut, signUp } from "./auth";
import { getProject, latestBrief, query } from "./data";

export interface FormState {
  error?: string;
  fields?: Record<string, string>;
  saved?: string;
}
const email = z.string().trim().toLowerCase().pipe(z.email("Enter an email address, like name@studio.com").max(320));

export async function signUpAction(_: FormState, form: FormData): Promise<FormState> {
  const parsed = z
    .object({
      name: z.string().trim().min(1, "Enter your name").max(100),
      email,
      password: z.string().min(10, "Use at least 10 characters").max(200),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { fields: firstErrors(parsed.error) };
  if (!(await signUp(parsed.data))) return { fields: { email: "This email already has an account. Sign in instead." } };
  redirect("/");
}

export async function signInAction(_: FormState, form: FormData): Promise<FormState> {
  const parsed = z.object({ email, password: z.string().min(1).max(200) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Enter your email and password." };
  const result = await signIn(parsed.data.email, parsed.data.password);
  if (result === "locked") return { error: "Too many tries for this email. Wait 15 minutes, then try again." };
  if (result === "wrong") return { error: "That email and password do not match an account." };
  redirect("/");
}

export async function signOutAction(): Promise<void> {
  await signOut();
  redirect("/sign-in");
}

export async function createProjectAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const name = z.string().trim().min(1).max(120).safeParse(form.get("name"));
  if (!name.success) return { error: "Give the project a name of up to 120 characters." };
  const id = await query(async (tx) => {
    const [ws] = await tx`select workspace_id from workspace_members
      where user_id = ${user.id} and role in ('owner', 'editor') order by created_at limit 1`;
    if (!ws) return null;
    const [row] = await tx`insert into projects (workspace_id, name, created_by)
      values (${ws.workspace_id}, ${name.data}, ${user.id}) returning id`;
    return row!.id as string;
  });
  if (!id) return { error: "You can view this workspace but not add projects to it." };
  redirect(`/projects/${id}`);
}

const LISTS = ["pages", "referenceUrls", "competitors", "integrations"];

export async function saveBriefAction(projectId: string, _: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = Object.fromEntries(
    [...form].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [
      k, LISTS.includes(k) ? String(v).split("\n").map((l) => l.trim()).filter(Boolean) : v,
    ]),
  );
  const parsed = briefSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: "The brief was not saved. Fix the marked fields and save again.", fields: firstErrors(parsed.error) };
  }
  const version = await query(async (tx) => {
    const project = await getProject(tx, projectId);
    if (!project.can_edit) return null;
    await tx`select pg_advisory_xact_lock(hashtext(${project.id}))`;
    const { version: current } = await latestBrief(tx, project.id);
    await tx`insert into project_briefs (workspace_id, project_id, version, content, created_by)
      values (${project.workspace_id}, ${project.id}, ${current + 1}, ${json(tx, parsed.data)}, ${user.id})`;
    await tx`update projects set name = name where id = ${project.id}`; // Moves it to the top of the list.
    return current + 1;
  });
  if (!version) return { error: "You can view this project but not change it." };
  revalidatePath(`/projects/${projectId}`, "layout");
  return { saved: `Saved as version ${version}` };
}

export async function startResearchAction(projectId: string, _: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const key = z.uuid().parse(form.get("key"));
  const { project, brief } = await query(async (tx) => {
    const project = await getProject(tx, projectId);
    return { project, brief: await latestBrief(tx, project.id) };
  });
  if (!project.can_edit) return { error: "You can view this project but not start research." };
  const missing = missingEssentials(brief.content);
  if (!brief.id || missing.length) return { error: `The brief still needs: ${missing.join(", ").toLowerCase()}.` };
  try {
    await createRun(serviceSql(), {
      workspaceId: project.workspace_id, projectId: project.id, briefId: brief.id, userId: user.id, kind: RESEARCH_RUN,
      idempotencyKey: key, tokenBudget: Number(process.env.RUN_TOKEN_BUDGET || 200_000),
      costBudgetUsd: process.env.RUN_COST_BUDGET_USD ? Number(process.env.RUN_COST_BUDGET_USD) : null,
      tasks: planResearch(brief.content, { searchConfigured: Boolean(process.env.BRAVE_SEARCH_API_KEY?.trim()) }),
    });
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/projects/${projectId}/research`);
  return {};
}

/** Confirms, under row level security, that this person may act on the run. */
async function editableRun(tx: Tx, where: { runId: string } | { taskId: string }) {
  const [row] = "runId" in where
    ? await tx`select id as run_id, project_id from workflow_runs where id = ${where.runId} and app.can_edit(workspace_id)`
    : await tx`select run_id, project_id from agent_tasks where id = ${where.taskId} and kind = 'approval' and app.can_edit(workspace_id)`;
  return row as { run_id: string; project_id: string } | undefined;
}

export async function controlRunAction(_: FormState, form: FormData): Promise<FormState> {
  const { runId, intent } = z.object({ runId: z.uuid(), intent: z.enum(["resume", "cancel"]) }).parse(Object.fromEntries(form));
  const run = await query((tx) => editableRun(tx, { runId }));
  if (!run) return { error: "You can view this run but not change it." };
  if (intent === "cancel") await cancelRun(serviceSql(), run.run_id);
  else if (!(await resumeRun(serviceSql(), run.run_id))) return { error: "Nothing is waiting to be resumed." };
  revalidatePath(`/projects/${run.project_id}/research`);
  return {};
}

export async function decideAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const input = z
    .object({ taskId: z.uuid(), decision: approvalDecisionSchema, note: z.string().trim().max(4000).default("") })
    .parse({ taskId: form.get("taskId"), decision: form.get("decision"), note: form.get("note") ?? "" });
  if (input.decision === "changes_requested" && !input.note) return { error: "Say what should change, so the next version can address it." };
  const run = await query((tx) => editableRun(tx, { taskId: input.taskId }));
  if (!run) return { error: "You can view this run but not approve it." };
  try {
    await decideApproval(serviceSql(), { ...input, userId: user.id }, (task) => planRevision(task, input.note));
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/projects/${run.project_id}/research`);
  return {};
}

function known(e: unknown): FormState {
  if (e instanceof ConflictError || e instanceof PlanError) return { error: e.message };
  throw e;
}
function firstErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) out[String(issue.path[0])] ??= issue.message;
  return out;
}
