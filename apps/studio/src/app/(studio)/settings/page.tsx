import { isConfigured, PROVIDER_IDS, PROVIDERS, routeModel } from "@prismiq/model-providers";
import { MODEL_CAPABILITIES, type ModelCapability } from "@prismiq/schemas";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Settings" };

const WORK: Record<ModelCapability, string> = {
  fast: "Quick sorting and extraction", reasoning: "Requirements and research", vision: "Reviewing screenshots", coding: "Writing code",
};
function route(capability: ModelCapability) {
  try {
    const r = routeModel(capability);
    return { ok: true, text: `${PROVIDERS[r.provider].name}, ${r.model}` };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : String(e) };
  }
}
const Row = ({ name, ok, detail }: { name: string; ok: boolean; detail: string }) => (
  <div className="grid gap-x-6 px-5 py-3.5 sm:grid-cols-[240px_1fr]"><dt className="font-[580]">{name}</dt><dd className={ok ? "" : "text-graphite"}>{detail}</dd></div>
);

export default async function SettingsPage() {
  await requireUser();
  const search = Boolean(process.env.BRAVE_SEARCH_API_KEY?.trim());
  return (
    <div className="grid max-w-4xl gap-9">
      <div>
        <h1>Settings</h1>
        <p className="mt-2 max-w-[62ch] text-graphite">Keys live in the .env file on the server and are never sent to the browser. Restart PRISMIQ after changing them.</p>
      </div>
      <section>
        <h2 className="mb-3">Model providers</h2>
        <dl className="sheet divide-y divide-line">
          {PROVIDER_IDS.map((id) => <Row key={id} name={PROVIDERS[id].name} ok={isConfigured(id)} detail={isConfigured(id) ? "Key is set" : `Not set up. Add ${PROVIDERS[id].envVar}`} />)}
        </dl>
      </section>
      <section>
        <h2 className="mb-3">Which model does what</h2>
        <dl className="sheet divide-y divide-line">{MODEL_CAPABILITIES.map((c) => { const r = route(c); return <Row key={c} name={WORK[c]} ok={r.ok} detail={r.text} />; })}</dl>
      </section>
      <section>
        <h2 className="mb-3">Research</h2>
        <dl className="sheet divide-y divide-line">
          <Row name="Reference inspection" ok detail="Ready. Uses a local browser and respects robots.txt" />
          <Row name="Web search" ok={search} detail={search ? "Brave Search key is set" : "Not set up. Add BRAVE_SEARCH_API_KEY to find references beyond the brief"} />
        </dl>
      </section>
    </div>
  );
}
