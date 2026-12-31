/** How bad a fault is for a visitor. Critical and high ones have to be solved. */
export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const serious = (s: Severity) => s === "critical" || s === "high";

/** One fault somebody saw, from the moment it was found until someone else checked the repair. */
export interface Ticket {
  id: string;
  /** "opening", "shared", or "<pageId>/<sectionId>". */
  part: string;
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
  history: { at: string; by: string; status: Ticket["status"]; note?: string }[];
}
export interface TicketSet { tickets: Ticket[] }

type Found = { where: string; part: string; seen: string; fix: string; severity: Severity };
export const unsolved = (tickets: readonly Ticket[]) => tickets.filter((t) => t.status === "open");

export function openTickets(
  earlier: readonly Ticket[], faults: readonly Found[],
  o: { parts: readonly string[]; owner: (part: string) => string; foundBy: Ticket["foundBy"]; evidence: string[]; at: string },
): Ticket[] {
  return faults.map((f, i) => {
    // A part nobody knows belongs to everyone, so it is still seen by whoever repairs the site.
    const part = o.parts.includes(f.part) ? f.part : "shared";
    return { ...f, id: `T${earlier.length + i + 1}`, part, owner: o.owner(part), foundBy: o.foundBy, evidence: o.evidence, status: "open", history: [{ at: o.at, by: o.foundBy.agent, status: "open" }] };
  });
}

const move = (t: Ticket, status: Ticket["status"], by: string, at: string, note?: string): Ticket => ({ ...t, status, history: [...t.history, { at, by, status, ...(note && { note }) }] });

/** The maker says these are done. Nobody else has looked yet. */
export const markRepaired = (tickets: readonly Ticket[], ids: readonly string[], by: string, at: string): Ticket[] =>
  tickets.map((t) => (t.status === "open" && ids.includes(t.id) ? move(t, "repaired", by, at) : t));

/** The reviewer looked again. What can still be seen is open, whatever the maker said. */
export const retest = (tickets: readonly Ticket[], stillOpen: readonly string[], by: string, at: string): Ticket[] =>
  tickets.map((t) => (t.status === "closed" ? t : stillOpen.includes(t.id) ? move(t, "open", by, at, "Still visible") : move(t, "closed", by, at)));
