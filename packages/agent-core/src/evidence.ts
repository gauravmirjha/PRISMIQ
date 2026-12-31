import { pageOf, SEVERITIES, shotsOf, type BuiltSite, type Ticket } from "@prismiq/schemas";

/** Takes one from each list in turn, so no page or ticket uses up the room of another. */
function inTurn<T>(lists: readonly (readonly T[])[], max: number): T[] {
  const out = new Set<T>();
  for (let i = 0; out.size < max && lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length && out.size < max) out.add(l[i]!);
  return [...out];
}

/** The screenshots that belong to what the test browser found: the same page, at the nearest size that is photographed. */
export function faultShots<T extends { path: string; width: number }>(faults: readonly string[], shots: readonly T[], max: number): T[] {
  const paths = [...new Set(shots.map((s) => s.path))].sort((a, b) => b.length - a.length), lists = new Map<string, T[]>();
  for (const fault of faults) {
    const path = paths.find((p) => fault.startsWith(`${p} `) || fault.startsWith(`${p}:`)), at = Number(/ at (\d+) px/.exec(fault)?.[1] ?? 0);
    if (!path) continue;
    for (const width of at ? [at < 800 ? 390 : 1440] : [1440, 390]) lists.set(`${path} ${width}`, shots.filter((s) => s.path === path && s.width === width));
  }
  return inTurn([...lists.values()], max);
}

type Shot = NonNullable<BuiltSite["shots"]>[number];
/** The screenshots that show the tickets, worst first. Each label names the tickets it is about. */
export function ticketShots(tickets: readonly Ticket[], site: Pick<BuiltSite, "pages" | "shots">, home: string, max: number): { key: string; label: string }[] {
  const shots = site.shots ?? [], about = new Map<Shot, string[]>();
  const lists = [...tickets].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)).map((t) => {
    const path = site.pages.find((p) => p.pageId === (pageOf(t, home) ?? home))?.path;
    // The pictures it was seen in, if they are of this version of the site. Otherwise the same page as it is now.
    const own = shots.filter((s) => t.evidence.includes(s.key));
    const list = (own.length ? own : path ? shotsOf(shots, path) : []).slice(0, 4);
    for (const s of list) about.set(s, [...(about.get(s) ?? []), t.id]);
    return list;
  });
  return inTurn(lists, max).map((s) => ({ key: s.key, label: `${s.label}. Tickets: ${about.get(s)!.join(", ")}` }));
}

/** A fair share of every page, for a note that can be about anything. */
export const pageShots = (site: Pick<BuiltSite, "pages" | "shots">, max: number): Shot[] =>
  inTurn(site.pages.flatMap((p) => [1440, 390].map((w) => shotsOf(site.shots ?? [], p.path).filter((s) => s.width === w))), max);
