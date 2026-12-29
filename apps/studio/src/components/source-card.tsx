import type { SourceView } from "@/lib/data";
import { ACCESS_LABEL, when } from "@/lib/labels";

function Swatches({ colors }: { colors: { value: string; share: number }[] }) {
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {colors.slice(0, 6).map((c) => (
        <span key={c.value} role="img" aria-label={c.value} title={c.value} className="size-5 border border-line" style={{ background: c.value }} />
      ))}
    </span>
  );
}

export function SourceCard({ source: s }: { source: SourceView }) {
  const url = s.final_url ?? s.requested_url;
  const shot = (label: string) => s.shots.find((x) => x.label === label);
  const [desktop, mobile, full] = [shot("desktop"), shot("mobile"), shot("full-page")];
  return (
    <article className="sheet overflow-hidden" id={s.ref}>
      {desktop && (
        <div className="flex items-start gap-2 bg-tray p-2">
          {/* Private, access-checked files, so the image optimiser cannot fetch them. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/files/${desktop.id}`} width={desktop.width} height={desktop.height} loading="lazy" alt={`${s.publisher} on a desktop screen`} className="min-w-0 flex-[1440] h-auto" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {mobile && <img src={`/files/${mobile.id}`} width={mobile.width} height={mobile.height} loading="lazy" alt={`${s.publisher} on a phone`} className="min-w-0 flex-[416] h-auto" />}
        </div>
      )}
      <div className="grid gap-3 p-5">
        <div>
          <h3 className="flex gap-2"><span className="text-research">{s.ref}</span> {s.title || s.publisher}</h3>
          <a href={url} target="_blank" rel="noreferrer noopener" className="link break-all text-graphite">{url}</a>
        </div>
        {!s.facts && <p className="text-alert">{ACCESS_LABEL[s.access_status]}. {s.access_note}</p>}
        {s.facts && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 [&_dt]:text-graphite">
            <dt>Type</dt>
            <dd>{s.facts.fonts.slice(0, 2).map((f) => `${f.family} ${Math.round(f.share * 100)}%`).join(", ")}, largest {s.facts.typeScale[0]}px</dd>
            <dt>Colour</dt>
            <dd className="flex flex-wrap gap-3"><Swatches colors={s.facts.colors.background} /><Swatches colors={s.facts.colors.text} /></dd>
            <dt>Structure</dt>
            <dd>{s.facts.sections.length} sections over {s.facts.pageHeight.toLocaleString("en-GB")}px</dd>
            <dt>Images</dt>
            <dd>{s.facts.media.images}{s.facts.media.imagesMissingAlt > 0 && `, ${s.facts.media.imagesMissingAlt} without alt text`}</dd>
            {s.facts.horizontalOverflowOnMobile && (<><dt>Phone</dt><dd>Scrolls sideways at 390px</dd></>)}
          </dl>
        )}
        <p className="text-[13px] text-graphite">
          {s.access_method}, {when(s.retrieved_at)}. {s.license_status === "unknown" ? "Licence unknown: treat as all rights reserved." : s.license_status}
          {s.access_note && s.facts ? ` ${s.access_note}.` : ""}
          {full && <> <a className="link" href={`/files/${full.id}`} target="_blank" rel="noopener">Full page image</a></>}
        </p>
      </div>
    </article>
  );
}
