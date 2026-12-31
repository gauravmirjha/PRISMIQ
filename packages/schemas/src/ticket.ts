/** How bad a fault is for a visitor. Critical and high ones have to be solved. */
export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const serious = (s: Severity) => s === "critical" || s === "high";

/** What a reviewer can say about a ticket from an earlier look. */
export const VERDICTS = ["solved", "still_there", "cannot_tell"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** One fault somebody saw, from the moment it was found until someone else checked the repair. */
export interface Ticket {
  id: string;
  /** "opening", "shared", or "<pageId>/<sectionId>". */
  part: string;
  /** The page it was seen on, so the same page is looked at again. Tickets from before this was kept have none. */
  page?: string;
  where: string;
  seen: string;
  fix: string;
  severity: Severity;
  /** The task and the agent that saw it, and the pictures it was seen in. */
  foundBy: { task: string; agent: string };
  evidence: string[];
  /** The agent that has to repair it. */
  owner: string;
  /** "repaired" is the maker's word. Only a later look by the reviewer closes a ticket. */
  status: "open" | "repaired" | "closed";
  /** "doubt" marks a look that ended without an answer, so somebody has to look again even if nothing is changed. */
  history: { at: string; by: string; status: Ticket["status"]; note?: string; doubt?: true }[];
}
export interface TicketSet { tickets: Ticket[] }

type Found = { where: string; part: string; page?: string; seen: string; fix: string; severity: Severity; evidence?: string[] };
export const unsolved = (tickets: readonly Ticket[]) => tickets.filter((t) => t.status === "open");
/** A repair nobody has checked, or a check that ended in doubt. */
export const needsLook = (t: Ticket) => t.status === "repaired" || (t.status === "open" && Boolean(t.history.at(-1)?.doubt));
/** The page to look at again. The opening is on the home page; a shared part can be on any page. */
export const pageOf = (t: Pick<Ticket, "part" | "page">, home: string) => t.page ?? (t.part.includes("/") ? t.part.split("/")[0]! : t.part === "opening" ? home : undefined);

export function openTickets(
  earlier: readonly Ticket[], faults: readonly Found[],
  o: { parts: readonly string[]; owner: (part: string) => string; foundBy: Ticket["foundBy"]; evidence: string[]; at: string },
): Ticket[] {
  return faults.map((f, i) => {
    // A part nobody knows belongs to everyone, so it is still seen by whoever repairs the site.
    const part = o.parts.includes(f.part) ? f.part : "shared";
    return {
      id: `T${earlier.length + i + 1}`, part, ...(f.page && { page: f.page }), where: f.where, seen: f.seen, fix: f.fix, severity: f.severity, owner: o.owner(part), foundBy: o.foundBy,
      evidence: f.evidence?.length ? f.evidence : o.evidence, status: "open", history: [{ at: o.at, by: o.foundBy.agent, status: "open" }],
    };
  });
}

const move = (t: Ticket, status: Ticket["status"], by: string, at: string, note?: string, doubt?: true): Ticket => ({ ...t, status, history: [...t.history, { at, by, status, ...(note && { note }), ...(doubt && { doubt }) }] });

/** The maker says these are done. Nobody else has looked yet. */
export const markRepaired = (tickets: readonly Ticket[], ids: readonly string[], by: string, at: string): Ticket[] =>
  tickets.map((t) => (t.status === "open" && ids.includes(t.id) ? move(t, "repaired", by, at) : t));

/** One answer about one earlier ticket. */
export interface Look { id: string; verdict: Verdict; seen: string; evidence?: string[] }

/**
 * The reviewer looked again. A ticket closes only when everyone who was asked says it is solved.
 * A doubtful answer, or none at all, leaves it open: silence is never proof.
 */
export const retest = (tickets: readonly Ticket[], looks: readonly Look[], by: string, at: string): Ticket[] =>
  tickets.map((t) => {
    if (t.status === "closed") return t;
    const mine = looks.filter((l) => l.id === t.id), there = mine.find((l) => l.verdict === "still_there"), doubt = mine.find((l) => l.verdict === "cannot_tell");
    if (there) return { ...move(t, "open", by, at, there.seen || "Still visible"), evidence: there.evidence?.length ? there.evidence : t.evidence };
    if (doubt) return move(t, "open", by, at, `Could not be confirmed${doubt.seen ? `: ${doubt.seen}` : ""}`, true);
    return mine.length ? move(t, "closed", by, at, mine[0]!.seen) : move(t, "open", by, at, "The reviewer did not mention it", true);
  });
