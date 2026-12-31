"use client";

import type { ApprovalMode, Brief } from "@prismiq/schemas";
import Link from "next/link";
import type { ReactNode } from "react";
import { saveBriefAction, type FormState } from "@/lib/actions";
import { ActionForm, Field } from "./form";

const MODES: Record<ApprovalMode, [string, string]> = {
  assisted: ["Ask at every step", "You approve the requirements and the research."],
  milestone: ["Ask at milestones", "Agents work alone, then you approve the finished research."],
  autonomous: ["Do not ask", "Agents finish on their own, within the run's budget."],
};

function Group({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <section className="grid gap-5 border-t border-line py-8 first:border-0 first:pt-0 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10">
      <div>
        <h2>{title}</h2>
        <p className="mt-1.5 max-w-[34ch] text-graphite">{about}</p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 [&>.wide]:sm:col-span-2">{children}</div>
    </section>
  );
}

export function BriefForm({ projectId, brief, version, canEdit, missing }: {
  projectId: string; brief: Brief; version: number; canEdit: boolean; missing: string[];
}) {
  const field = (state: FormState) => {
    const F = (name: Exclude<keyof Brief, "approvalMode">, label: string, o: { hint?: string; rows?: number; wide?: boolean } = {}) => {
      const value = brief[name];
      return (
        <div className={o.wide ? "wide" : undefined}>
          <Field name={name} label={label} hint={o.hint} rows={o.rows} readOnly={!canEdit} error={state.fields?.[name]}
            defaultValue={Array.isArray(value) ? value.join("\n") : value} />
        </div>
      );
    };
    return F;
  };
  return (
    <ActionForm
      action={saveBriefAction.bind(null, projectId)}
      className="sheet p-5 sm:p-8"
      foot={(pending, state) => (
        <div className="sticky bottom-0 -mx-5 -mb-5 mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line bg-sheet px-5 py-4 sm:-mx-8 sm:-mb-8 sm:px-8">
          {canEdit && <button className="button" data-kind="primary" disabled={pending}>{pending ? "Saving brief" : "Save brief"}</button>}
          <p role="status" className="text-graphite">{state.saved ?? (version ? `Version ${version}` : "Not saved yet")}</p>
          <p className="ml-auto text-graphite">
            {missing.length ? `Research needs: ${missing.join(", ").toLowerCase()}` : <Link className="link text-ink" href={`/projects/${projectId}/research`}>Go to research</Link>}
          </p>
        </div>
      )}
    >
      {(state) => {
        const F = field(state);
        return (
          <>
            <Group title="The brand" about="Enough for someone who has never heard of the client.">
              {F("industry", "Industry")}
              {F("targetAudience", "Who it is for", { rows: 2 })}
              {F("brandDescription", "What the brand does", { rows: 3, wide: true })}
            </Group>
            <Group title="The site" about="What it should achieve and what it has to contain.">
              {F("primaryGoal", "Main goal of the site", { rows: 2 })}
              {F("conversionGoal", "What a visitor should do", { rows: 2 })}
              {F("pages", "Pages needed", { rows: 4, hint: "One per line" })}
              {F("contentRequirements", "Content to include", { rows: 4 })}
            </Group>
            <Group title="Facts for search engines" about="Used exactly as you write them. Anything you leave empty is left out of the site, never made up.">
              {F("domain", "Domain of the site", { hint: "Such as www.harbour-pottery.co.uk. Without it there is no sitemap" })}
              {F("language", "Language of the site", { hint: "A language code, such as en, en-GB, de or fr" })}
              {F("location", "Address or area", { hint: "Only if customers visit you or you serve an area", wide: true })}
            </Group>
            <Group title="Direction" about="What to look at and how it should feel. References are studied for principles, not copied.">
              {F("visualDirection", "Preferred look", { rows: 3, wide: true })}
              {F("referenceUrls", "Reference sites", { rows: 3, hint: "Full addresses, one per line, up to 8" })}
              {F("competitors", "Competitors", { rows: 3, hint: "One per line" })}
              {F("motionRequirements", "Motion", { rows: 2 })}
              {F("threeDRequirements", "3D", { rows: 2 })}
            </Group>
            <Group title="Limits" about="Anything the design must respect.">
              {F("accessibilityRequirements", "Accessibility", { rows: 2 })}
              {F("responsivePriorities", "Devices that matter most", { rows: 2 })}
              {F("performanceConstraints", "Speed", { rows: 2 })}
              {F("technicalConstraints", "Technology", { rows: 2 })}
              {F("integrations", "Services to connect", { rows: 2, hint: "One per line" })}
            </Group>
            <Group title="Approvals" about="How often the agents stop and ask you.">
              <fieldset className="wide grid gap-3" disabled={!canEdit}>
                <legend className="sr-only">How often to ask</legend>
                {Object.entries(MODES).map(([value, [label, detail]]) => (
                  <label key={value} className="flex items-baseline gap-3">
                    <input type="radio" name="approvalMode" value={value} defaultChecked={brief.approvalMode === value} className="translate-y-0.5 accent-ink" />
                    <span><span className="font-[580]">{label}</span> <span className="block text-graphite">{detail}</span></span>
                  </label>
                ))}
              </fieldset>
            </Group>
          </>
        );
      }}
    </ActionForm>
  );
}
