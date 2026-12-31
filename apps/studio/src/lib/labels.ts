import type { RunStatus, TaskStatus } from "@prismiq/schemas";

export const RUN_LABEL: Record<RunStatus, string> = {
  active: "Working",
  waiting_for_approval: "Waiting for your approval",
  blocked: "Needs you before it can go on",
  succeeded: "Finished",
  failed: "Stopped by a problem",
  cancelled: "Cancelled",
};
export const TASK_LABEL: Record<TaskStatus, string> = {
  queued: "Waiting its turn",
  ready: "Up next",
  running: "Working",
  waiting_for_input: "Needs your input",
  waiting_for_approval: "Needs your approval",
  succeeded: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
  retrying: "Trying again soon",
  blocked: "Needs you",
};
export const ACCESS_LABEL: Record<string, string> = {
  inspected: "Inspected",
  robots_disallowed: "Not read: the site asks robots to stay out",
  access_restricted: "Not read: access is restricted",
  unreachable: "Not read: could not be reached",
  refused_unsafe: "Not read: unsafe address",
};
export const DEPARTMENT_LABEL: Record<string, string> = {
  orchestration: "Orchestration", research: "Research", ux: "User experience", direction: "Creative direction", content: "Content and search",
  design: "Structure, pictures and motion", genre: "Genre masters", build: "Build", quality: "Quality",
};
/** Where a run is shown, and what it is called in a list. */
export const RUN_KIND: Record<string, { page: string; name: string }> = {
  research: { page: "research", name: "Research" }, design: { page: "design", name: "Design" }, seo: { page: "seo", name: "Content and SEO" },
  "site-check": { page: "seo", name: "Site check" }, build: { page: "build", name: "Site" },
};
export const when = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(d);
