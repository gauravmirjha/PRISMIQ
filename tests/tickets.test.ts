import { markRepaired, needsLook, openTickets, pageOf, retest, unsolved } from "@prismiq/schemas";
import { describe, expect, it } from "vitest";

const fault = (part: string) => ({ where: "home", part, seen: "Too small", fix: "Larger", severity: "high" as const });
const look = (id: string, verdict: "solved" | "still_there" | "cannot_tell", seen = "") => ({ id, verdict, seen });
const o = { parts: ["opening", "home/places"], owner: (p: string) => (p === "opening" ? "genre-tool" : "frontend-builder"), foundBy: { task: "review", agent: "design-quality-director@1.2.0" }, evidence: ["a.jpg"], at: "1" };

describe("tickets", () => {
  it("get an owner, and one on an unknown part still belongs to somebody", () => {
    const first = openTickets([], [fault("opening"), fault("the big glass thing")], o);
    expect(first.map((t) => [t.id, t.part, t.owner])).toEqual([["T1", "opening", "genre-tool"], ["T2", "shared", "frontend-builder"]]);
    expect(openTickets(first, [fault("home/places")], o)[0]!.id).toBe("T3");
  });
  it("are closed by the reviewer only, and open again when the fault is still there", () => {
    const claimed = markRepaired(openTickets([], [fault("opening"), fault("opening")], o), ["T1", "T2", "T9"], "maker", "2");
    expect(claimed.map((t) => t.status)).toEqual(["repaired", "repaired"]);
    const seen = retest(claimed, [look("T1", "solved"), look("T2", "still_there")], "reviewer", "3");
    expect(seen.map((t) => t.status)).toEqual(["closed", "open"]);
    expect(unsolved(seen).map((t) => t.id)).toEqual(["T2"]);
    expect(seen[1]!.history.map((h) => [h.by.split("@")[0], h.status])).toEqual([["design-quality-director", "open"], ["maker", "repaired"], ["reviewer", "open"]]);
    expect(retest(seen, [look("T1", "still_there")], "reviewer", "4")[0]!.status).toBe("closed"); // Closed stays closed; a new fault gets a new ticket.
  });
  it("are never closed by silence or by doubt", () => {
    const claimed = markRepaired(openTickets([], [fault("opening"), fault("opening"), fault("opening")], o), ["T1", "T2", "T3"], "maker", "2");
    const seen = retest(claimed, [look("T1", "cannot_tell", "It is below the fold"), look("T3", "solved"), look("T3", "cannot_tell")], "reviewer", "3");
    expect(seen.map((t) => [t.id, t.status, t.history.at(-1)!.note])).toEqual([
      ["T1", "open", "Could not be confirmed: It is below the fold"], ["T2", "open", "The reviewer did not mention it"], ["T3", "open", "Could not be confirmed"]]);
    // Somebody has to look again, even when the maker finds nothing left to change.
    expect([...seen, ...claimed].every(needsLook)).toBe(true);
    expect(retest(claimed, ["T1", "T2", "T3"].map((id) => look(id, "still_there")), "reviewer", "3").some(needsLook)).toBe(false);
  });
  it("know their page, so the same page is looked at again", () => {
    const [a, b, c] = openTickets([], [{ ...fault("shared"), page: "kiln", evidence: ["k.jpg"] }, fault("home/places"), fault("opening")], o);
    expect([a, b, c].map((t) => pageOf(t!, "home"))).toEqual(["kiln", "home", "home"]);
    expect([a!.evidence, b!.evidence]).toEqual([["k.jpg"], ["a.jpg"]]);
  });
});
