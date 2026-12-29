"use client";

import { DEPTH, MOVEMENT, PICTURES, STYLES, STYLE_IDS, type DesignTaste } from "@prismiq/schemas";
import { useState } from "react";
import { saveTasteAction } from "@/lib/actions";
import { ActionForm, Field } from "./form";

const OPINIONS = [["like", "I like this"], ["open", "No opinion"], ["avoid", "Not for us"]] as const;

function Choice({ name, legend, options, value }: { name: string; legend: string; options: Record<string, string>; value: string }) {
  return (
    <fieldset className="grid content-start gap-2">
      <legend className="mb-2 font-[580]">{legend}</legend>
      {Object.entries(options).map(([key, label]) => (
        <label key={key} className="flex min-h-8 items-center gap-2.5">
          <input type="radio" name={name} value={key} defaultChecked={key === value} className="size-4 accent-ink" />{label}
        </label>
      ))}
    </fieldset>
  );
}

/** Working templates to like or rule out. Every design agent follows what is saved here. */
export function StyleGallery({ projectId, taste, canEdit, start }: { projectId: string; taste: DesignTaste; canEdit: boolean; start?: { key: string; again: boolean } }) {
  const [said, setSaid] = useState<Record<string, string>>(() => Object.fromEntries([...taste.like.map((s) => [s, "like"]), ...taste.avoid.map((s) => [s, "avoid"])]));
  return (
    <ActionForm
      action={saveTasteAction.bind(null, projectId)}
      className="grid gap-8"
      foot={(pending, state) => canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          {start && <button className="button" data-kind="primary" name="intent" value="start" disabled={pending}>{pending ? "Working" : start.again ? "Design again" : "Start design"}</button>}
          <button className="button" name="intent" value="save" disabled={pending}>Save choices</button>
          {state.saved && !pending && <p role="status" className="text-graphite">{state.saved}</p>}
        </div>
      )}
    >
      {start && <input type="hidden" name="key" value={start.key} />}
      <ul className="grid gap-x-6 gap-y-10 md:grid-cols-2">
        {STYLE_IDS.map((id) => {
          const s = STYLES[id], mine = said[id] ?? "open";
          return (
            <li key={id} className="grid content-start gap-3">
              <a href={`/styles/${id}/index.html`} target="_blank" rel="noreferrer" aria-label={`Open ${s.name} in a new tab`} className={`block overflow-hidden rounded-sheet outline-offset-4 ${mine === "like" ? "ring-4 ring-ink ring-offset-2 ring-offset-booth" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- already sized and compressed */}
                <img src={`/styles/${id}/wide.webp`} width={1200} height={750} alt={`${s.name}: ${s.says}`} loading="lazy" className={`h-auto w-full ${mine === "avoid" ? "opacity-35 grayscale" : ""}`} />
              </a>
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1"><h3 className="text-[19px]">{s.name}</h3><p className="text-graphite">{s.needs.join(", ")}</p></div>
              <p className="-mt-1 max-w-[54ch] text-[16px]">{s.says}</p>
              <p className="-mt-2 text-graphite">Suits: {s.suits.toLowerCase()}</p>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <fieldset disabled={!canEdit} className="flex w-fit max-w-full flex-wrap rounded-control border border-ink bg-sheet">
                <legend className="sr-only">Your opinion of {s.name}</legend>
                {OPINIONS.map(([value, label]) => (
                  <label key={value} className="relative flex min-h-10 items-center px-3.5 has-checked:bg-ink has-checked:text-sheet has-focus-visible:outline-2 has-focus-visible:outline-offset-2">
                    <input type="radio" name={`style-${id}`} value={value} checked={mine === value} onChange={() => setSaid({ ...said, [id]: value })} className="absolute inset-0 opacity-0" />{label}
                  </label>
                ))}
              </fieldset>
              <a className="link inline-flex min-h-10 items-center" href={`/styles/${id}/index.html`} target="_blank" rel="noreferrer">Open it and try it<span className="sr-only">: {s.name}</span></a>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="sheet grid gap-8 p-5 sm:grid-cols-3 sm:p-8">
        <Choice name="depth" legend="Flat or 3D" options={DEPTH} value={taste.depth} />
        <Choice name="movement" legend="Movement" options={MOVEMENT} value={taste.movement} />
        <Choice name="pictures" legend="Pictures" options={PICTURES} value={taste.pictures} />
        <div className="sm:col-span-3"><Field name="notes" label="In your own words" hint="Sites you love and why, colours to use or avoid, anything you never want to see" rows={3} defaultValue={taste.notes} readOnly={!canEdit} /></div>
      </div>
    </ActionForm>
  );
}

/** The saved choices in one line. */
export function TasteSummary({ taste }: { taste: DesignTaste }) {
  const parts = [
    taste.like.length > 0 && `Like ${taste.like.map((s) => STYLES[s].name).join(", ")}`, taste.avoid.length > 0 && `Not ${taste.avoid.map((s) => STYLES[s].name).join(", ")}`,
    taste.depth !== "open" && DEPTH[taste.depth], taste.movement !== "open" && MOVEMENT[taste.movement], taste.pictures !== "open" && PICTURES[taste.pictures],
  ].filter(Boolean);
  return <>{parts.length ? parts.join(". ") : "Nothing chosen yet, so the agents decide"}</>;
}
