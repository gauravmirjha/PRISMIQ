"use client";

export default function StudioError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="grid justify-items-start gap-4">
      <h1>This page could not load</h1>
      <p className="max-w-[56ch]">Nothing was lost. The database may be stopped or still starting. Check the window where PRISMIQ is running, then try again.</p>
      <button className="button" data-kind="primary" onClick={reset}>Try again</button>
    </div>
  );
}
