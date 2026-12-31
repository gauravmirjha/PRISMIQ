import { markRepaired, openTickets, retest, unsolved } from "@prismiq/schemas";
import { describe, expect, it } from "vitest";

const fault = (part: string) => ({ where: "home", part, seen: "Too small", fix: "Larger", severity: "high" as const });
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
    const seen = retest(claimed, ["T2"], "reviewer", "3");
    expect(seen.map((t) => t.status)).toEqual(["closed", "open"]);
    expect(unsolved(seen).map((t) => t.id)).toEqual(["T2"]);
    expect(seen[1]!.history.map((h) => [h.by.split("@")[0], h.status])).toEqual([["design-quality-director", "open"], ["maker", "repaired"], ["reviewer", "open"]]);
    expect(retest(seen, ["T1"], "reviewer", "4")[0]!.status).toBe("closed"); // Closed stays closed; a new fault gets a new ticket.
  });
});
