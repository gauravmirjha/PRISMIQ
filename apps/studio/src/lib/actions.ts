"use server";

import {
  BUILD_RUN, checkDelivery, deliversSite, DESIGN_RUN, loadPlace, planBuild, planDesign, planNewPlace, planRepair, planResearch, planRevision, planSeo, planSiteCheck, PlanError, RESEARCH_RUN, SEO_RUN, SITE_CHECK_RUN,
} from "@prismiq/agent-core";
import { json, serviceSql, storageFromEnv, type Tx } from "@prismiq/database";
import {
  approvalDecisionSchema, briefSchema, designTasteSchema, httpUrlSchema, languageClash, STYLE_IDS, missingEssentials, type ConceptSet, type Direction, type TaskSpecInput,
} from "@prismiq/schemas";
import { cancelRun, ConflictError, createRun, decideApproval, extendRun, resumeRun, type TaskRow } from "@prismiq/workflow-engine";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser, signIn, signOut, signUp } from "./auth";
import { approvedResearch, finishedRun, getProject, latestBrief, query, savedTaste, type Project } from "./data";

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
    const tasks = planResearch(brief.content, { searchConfigured: Boolean(process.env.BRAVE_SEARCH_API_KEY?.trim()) });
    await startRun(project, { userId: user.id, briefId: brief.id, kind: RESEARCH_RUN, key, tasks });
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/projects/${projectId}/research`);
  return {};
}

export async function startDesignAction(projectId: string, _: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const key = z.uuid().parse(form.get("key"));
  const { project, research, taste } = await query(async (tx) => {
    const project = await getProject(tx, projectId);
    return { project, research: await approvedResearch(tx, project.id), taste: await savedTaste(tx, project.id) };
  });
  if (!project.can_edit) return { error: "You can view this project but not start its design." };
  if (!research) return { error: "Finish and approve the research first. The directions are built on it." };
  try {
    const tasks = planDesign(research.brief, { researchRunId: research.id, taste });
    await startRun(project, { userId: user.id, briefId: research.briefId, kind: DESIGN_RUN, key, tasks });
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/projects/${projectId}/design`);
  return {};
}

/** Saves how the person wants their designs, and starts the design when they ask for both. */
export async function saveTasteAction(projectId: string, state: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const said = (opinion: string) => STYLE_IDS.filter((id) => form.get(`style-${id}`) === opinion);
  const parsed = designTasteSchema.safeParse({
    like: said("like"), avoid: said("avoid"), depth: form.get("depth") ?? undefined, movement: form.get("movement") ?? undefined, pictures: form.get("pictures") ?? undefined, notes: form.get("notes") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const saved = await query(async (tx) => {
    const project = await getProject(tx, projectId);
    if (!project.can_edit) return false;
    await tx`update projects set design_taste = ${json(tx, parsed.data)} where id = ${project.id}`;
    return true;
  });
  if (!saved) return { error: "You can view this project but not change it." };
  if (form.get("intent") === "start") return startDesignAction(projectId, state, form);
  revalidatePath(`/projects/${projectId}/design`);
  return { saved: "Saved. The next design follows these choices" };
}

export async function startSiteCheckAction(projectId: string, _: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const key = z.uuid().parse(form.get("key"));
  const typed = String(form.get("url") ?? "").trim();
  const url = httpUrlSchema.safeParse(/^https?:/i.test(typed) ? typed : `https://${typed}`);
  if (!typed || !url.success) return { error: "Enter the address of the site to check, such as https://example.com" };
  const { project, brief } = await query(async (tx) => {
    const project = await getProject(tx, projectId);
    return { project, brief: await latestBrief(tx, project.id) };
  });
  if (!project.can_edit) return { error: "You can view this project but not start a check." };
  if (!brief.id) return { error: "Save the brief once first. It can be mostly empty." };
  try {
    await startRun(project, { userId: user.id, briefId: brief.id, kind: SITE_CHECK_RUN, key, tasks: planSiteCheck(url.data) });
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/projects/${projectId}/seo`);
  return {};
}

export async function startSeoAction(projectId: string, _: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const key = z.uuid().parse(form.get("key"));
  const { project, design } = await query(async (tx) => {
    const project = await getProject(tx, projectId);
    return { project, design: await finishedRun(tx, project.id, DESIGN_RUN, "ux") };
  });
  if (!project.can_edit) return { error: "You can view this project but not start this work." };
  if (!design?.input.researchRunId) return { error: "Choose a design direction first. The words follow its page plan." };
  try {
    const tasks = planSeo(design.brief, { researchRunId: design.input.researchRunId, designRunId: design.id });
    await startRun(project, { userId: user.id, briefId: design.briefId, kind: SEO_RUN, key, tasks });
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/projects/${projectId}/seo`);
  return {};
}

export async function startBuildAction(projectId: string, _: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const key = z.uuid().parse(form.get("key"));
  const { project, seo, direction, clash } = await query(async (tx) => {
    const project = await getProject(tx, projectId);
    const seo = await finishedRun(tx, project.id, SEO_RUN, "seo");
    const [row] = await tx<{ content: Direction }[]>`select content from artifacts
      where project_id = ${project.id} and run_id = ${seo?.input.designRunId ?? null} and kind = 'direction' order by created_at desc limit 1`;
    const [words] = await tx`select content ->> 'language' as language from artifacts where run_id = ${seo?.id ?? null} and kind = 'content' order by created_at desc limit 1`;
    return { project, seo, direction: row?.content, clash: languageClash(words?.language ?? undefined, (await loadPlace(tx, project.id)).language) };
  });
  if (!project.can_edit) return { error: "You can view this project but not build its site." };
  if (!seo?.input.researchRunId || !seo.input.designRunId) return { error: "Approve the content and search plan first. The site is built from it." };
  if (!direction) return { error: "Choose a direction first. It decides which master makes the opening." };
  if (clash) return { error: `${clash}.` };
  try {
    const tasks = planBuild(seo.brief, { researchRunId: seo.input.researchRunId, designRunId: seo.input.designRunId, seoRunId: seo.id, medium: direction.concept.medium ?? "type" });
    await startRun(project, { userId: user.id, briefId: seo.briefId, kind: BUILD_RUN, key, tasks });
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/projects/${projectId}/build`);
  return {};
}

const startRun = (project: Project, r: { userId: string; briefId: string; kind: string; key: string; tasks: TaskSpecInput[] }) =>
  createRun(serviceSql(), {
    workspaceId: project.workspace_id, projectId: project.id, briefId: r.briefId, userId: r.userId, kind: r.kind,
    idempotencyKey: r.key, tokenBudget: tokenBudget(r.kind), costBudgetUsd: costBudget(), tasks: r.tasks,
  });
/** A whole site by several masters, its reviews and their corrections are far more to write than anything else. */
const tokenBudget = (kind: string) => Number(process.env.RUN_TOKEN_BUDGET || 200_000) * (kind === BUILD_RUN ? 7 : 1);
const costBudget = () => (process.env.RUN_COST_BUDGET_USD ? Number(process.env.RUN_COST_BUDGET_USD) : null);

/** Confirms, under row level security, that this person may act on the run. */
async function editableRun(tx: Tx, where: { runId: string } | { taskId: string }) {
  const [row] = "runId" in where
    ? await tx`select id as run_id, project_id, kind from workflow_runs where id = ${where.runId} and app.can_edit(workspace_id)`
    : await tx`select run_id, project_id, key from agent_tasks where id = ${where.taskId} and kind = 'approval' and app.can_edit(workspace_id)`;
  return row as { run_id: string; project_id: string; kind: string; key: string } | undefined;
}

export async function controlRunAction(_: FormState, form: FormData): Promise<FormState> {
  const { runId, intent } = z.object({ runId: z.uuid(), intent: z.enum(["resume", "cancel"]) }).parse(Object.fromEntries(form));
  const run = await query((tx) => editableRun(tx, { runId }));
  if (!run) return { error: "You can view this run but not change it." };
  if (intent === "cancel") await cancelRun(serviceSql(), run.run_id);
  // Today's limits count, so raising them in .env is enough to let a stopped run go on.
  else if (!(await resumeRun(serviceSql(), run.run_id, { tokenBudget: tokenBudget(run.kind), costBudgetUsd: costBudget() ?? undefined, before: planRepair }))) return { error: "Nothing is waiting to be resumed." };
  revalidatePath(`/projects/${run.project_id}`, "layout");
  return {};
}

/** The domain or the location changed after the site was finished: new page heads and search files, without asking a model. */
export async function newPlaceAction(_: FormState, form: FormData): Promise<FormState> {
  const runId = z.uuid().parse(form.get("runId"));
  const found = await query(async (tx) => {
    const run = await editableRun(tx, { runId });
    const [first] = await tx`select input from agent_tasks where run_id = ${runId} order by position limit 1`;
    return run?.kind === BUILD_RUN && first ? { run, input: first.input as Record<string, unknown> } : null;
  });
  if (!found) return { error: "You can view this site but not change it." };
  try {
    await extendRun(serviceSql(), runId, (keys) => planNewPlace(found.input, keys));
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/projects/${found.run.project_id}`, "layout");
  return {};
}

const readStored = (key: string) => storageFromEnv().get(key);

export async function decideAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const input = z
    .object({ taskId: z.uuid(), decision: approvalDecisionSchema, note: z.string().trim().max(4000).default(""), choice: z.enum(["A", "B", "C"]).optional() })
    .parse({ taskId: form.get("taskId"), decision: form.get("decision"), note: form.get("note") ?? "", choice: form.get("choice") ?? undefined });
  if (input.decision === "changes_requested" && !input.note) return { error: "Say what should change, so the next version can address it." };
  const run = await query((tx) => editableRun(tx, { taskId: input.taskId }));
  if (!run) return { error: "You can view this run but not approve it." };
  try {
    const mayGoOn = deliversSite(run) && !(await checkDelivery(serviceSql(), readStored, run.run_id)).ready;
    await decideApproval(serviceSql(), { ...input, userId: user.id }, (task, keys) => planRevision(task, input.note, keys, mayGoOn), async (tx, task) => {
      await guardDelivery(tx, task);
      await saveChoice(input.choice, input.note)(tx, task);
    });
  } catch (e) {
    return known(e);
  }
  revalidatePath(`/projects/${run.project_id}`, "layout");
  return {};
}

/** Approving a site delivers it. The gate decides here again, so no button can get past it. */
async function guardDelivery(tx: Tx, task: TaskRow): Promise<void> {
  if (!deliversSite(task)) return;
  const { ready, blocks } = await checkDelivery(tx, readStored, task.run_id);
  if (!ready) throw new ConflictError(`This site cannot be approved yet. ${blocks.slice(0, 5).join(". ")}. Request changes to have it repaired and reviewed again.`);
}

/** Records the chosen direction together with the approval, or refuses both. */
const saveChoice = (choice: string | undefined, note: string) => async (tx: Tx, task: TaskRow) => {
  if (task.input.choose !== "concepts") return;
  const [row] = await tx<{ content: ConceptSet }[]>`select content from artifacts where run_id = ${task.run_id} and kind = 'concepts'
    order by created_at desc limit 1`;
  const concept = row?.content.concepts.find((c) => c.key === choice);
  if (!concept) throw new ConflictError("Pick one of the three directions first.");
  const direction: Direction = { concept, chosenBy: "person", reason: note };
  await tx`insert into artifacts (workspace_id, project_id, run_id, task_id, kind, content, produced_by)
    values (${task.workspace_id}, ${task.project_id}, ${task.run_id}, ${task.id}, 'direction', ${json(tx, direction)}, 'person')`;
};

export async function reviewKnowledgeAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const { id, status } = z.object({ id: z.uuid(), status: z.enum(["approved", "rejected"]) }).parse(Object.fromEntries(form));
  const rows = await query((tx) => tx`update knowledge_items set status = ${status}, reviewed_by = ${user.id}, reviewed_at = now()
    where id = ${id} and workspace_id is not null and app.can_edit(workspace_id) returning id`);
  if (!rows.length) return { error: "You can view this lesson but not review it." };
  revalidatePath("/library");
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
