import { COMPOSITIONS, contrast, FONTS, type Concept, type ConceptSet, type Direction } from "@prismiq/schemas";
import { Specimen } from "./specimen";

const ROLES = { canvas: "Background", surface: "Panels", ink: "Text", inkSoft: "Quiet text", accent: "Accent", accentInk: "On accent", line: "Lines" };

function Tokens({ concept: { tokens: t } }: { concept: Concept }) {
  return (
    <div className="grid gap-5">
      <ul className="flex flex-wrap gap-x-5 gap-y-3">
        {(Object.keys(ROLES) as (keyof typeof ROLES)[]).map((role) => [role, t.color[role]] as const).map(([role, value]) => (
          <li key={role} className="flex items-center gap-2 text-[13px]">
            <span aria-hidden className="size-8 border border-line" style={{ background: value }} />
            <span>{ROLES[role]}<span className="block text-graphite">{value.toLowerCase()}</span></span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 [&_dt]:text-graphite">
        <dt>Display</dt><dd>{t.type.display}, {FONTS[t.type.display]}</dd>
        <dt>Text</dt><dd>{t.type.text}, {t.type.baseSize}px, scale {t.type.ratio}</dd>
        <dt>Space</dt><dd>{t.space.unit}px steps, {t.space.section}px between sections</dd>
        <dt>Shape</dt><dd>{t.shape.radius ? `${t.shape.radius}px corners` : "Square corners"}, {t.shape.border ? `${t.shape.border}px borders` : "no borders"}, {t.shape.shadow === "none" ? "no shadow" : `${t.shape.shadow} shadow`}</dd>
        <dt>Contrast</dt><dd>Text {contrast(t.color.ink, t.color.canvas).toFixed(1)}, quiet text {contrast(t.color.inkSoft, t.color.canvas).toFixed(1)}, on accent {contrast(t.color.accentInk, t.color.accent).toFixed(1)}</dd>
      </dl>
    </div>
  );
}

export function ConceptView({ concept: c, note, projectId }: { concept: Concept; note?: string; projectId: string }) {
  const facts: [string, string][] = [
    ["The moment", c.moment.what], ["Without the effect", c.moment.without], ["Composition", COMPOSITIONS[c.composition]], ["For the audience", c.audienceFit], ["For the brand", c.brandFit],
    ["Pictures", c.imagery], ["Motion", c.motion], ["3D", c.threeD],
  ];
  return (
    <article className="sheet overflow-hidden" aria-labelledby={`concept-${c.key}`}>
      <div className="grid gap-1 p-5 sm:px-8 sm:py-6">
        <h3 id={`concept-${c.key}`} className="text-[23px]"><span className="mr-3 text-direction">{c.key}</span>{c.name}</h3>
        <p className="max-w-[72ch] text-[17px]">{c.thesis}</p>
        {note && <p className="mt-1 max-w-[72ch] text-graphite">{note}</p>}
      </div>
      <Specimen concept={c} />
      <details className="p-5 sm:p-8">
        <summary className="font-[600]">Reasoning, tokens and risks</summary>
        <div className="mt-6 grid gap-8 lg:grid-cols-2">
          <div className="grid content-start gap-6">
            <dl className="grid gap-3">{facts.map(([k, v]) => <div key={k}><dt className="font-[600]">{k}</dt><dd className="max-w-[62ch]">{v}</dd></div>)}</dl>
            <div>
              <h4 className="font-[600]">The Creative Director&rsquo;s own marks, out of 5</h4>
              <p>Clear {c.scores.clear}, fitting {c.scores.fitting}, distinctive {c.scores.distinctive}, buildable {c.scores.buildable}</p>
            </div>
            <div><h4 className="font-[600]">Layout rules</h4><ul className="grid list-disc gap-1 pl-5">{c.layoutPrinciples.map((p) => <li key={p}>{p}</li>)}</ul></div>
          </div>
          <div className="grid content-start gap-6">
            <Tokens concept={c} />
            <div><h4 className="font-[600]">Further down the page</h4><ul className="grid gap-1">{c.sections.map((s) => <li key={s.name}><span className="font-[600]">{s.name}.</span> {s.idea}</li>)}</ul></div>
            <div><h4 className="font-[600]">Risks</h4><ul className="grid list-disc gap-1 pl-5">{c.risks.map((r) => <li key={r}>{r}</li>)}</ul></div>
            <div><h4 className="font-[600]">What it learned from</h4><ul className="grid gap-1">{c.evidence.map((e, i) => <li key={i}><a className="link mr-2 font-[600] text-research" href={`/projects/${projectId}/research#${e.sourceId}`}>{e.sourceId}</a>{e.takeaway}</li>)}</ul></div>
          </div>
        </div>
      </details>
    </article>
  );
}

export function ConceptChoices({ set }: { set: ConceptSet }) {
  return (
    <fieldset>
      <legend className="mb-2 font-[580]">Direction</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {set.concepts.map((c) => (
          <label key={c.key} className="flex min-h-12 items-center gap-3 border border-line bg-white px-4 py-2 has-checked:border-ink has-checked:outline-1 has-checked:outline-ink">
            <input type="radio" name="choice" value={c.key} className="accent-ink" />
            <span><span className="font-[600] text-direction">{c.key}</span> {c.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const directionNote = (d: Direction) =>
  d.chosenBy === "agent" ? `Chosen by the Creative Director, because nobody was to be asked: ${d.reason}` : d.reason ? `Your note: ${d.reason}` : "You chose this direction.";
