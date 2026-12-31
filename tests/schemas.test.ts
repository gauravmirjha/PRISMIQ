import path from "node:path";
import { loadAgentDefinitions, planBuild, planResearch, RUNNABLE_AGENTS } from "@prismiq/agent-core";
import { handlerFor } from "@prismiq/agent-core/worker";
import { ConfigurationError, costUsd, routeModel } from "@prismiq/model-providers";
import {
  assertAcyclic, briefSchema, deriveRunStatus, emptyBrief, missingEssentials, unsupportedCitations,
  MEDIA,
  type Medium,
} from "@prismiq/schemas";
import { describe, expect, it } from "vitest";
import { ROOT } from "../scripts/env";

describe("brief", () => {
  it("accepts a partial brief and names what is missing", () => {
    const brief = briefSchema.parse({ industry: "Ceramics", pages: ["Home"] });
    expect(missingEssentials(brief)).toEqual(["What the brand does", "Who it is for", "Main goal of the site"]);
    expect(brief.approvalMode).toBe("milestone");
  });
  it("rejects reference addresses that are not web pages", () => {
    for (const url of ["javascript:alert(1)", "file:///etc/passwd", "example.com"]) {
      expect(briefSchema.safeParse({ referenceUrls: [url] }).success).toBe(false);
    }
  });
});

describe("task graph", () => {
  it("rejects cycles, unknown dependencies and repeated keys", () => {
    const t = (key: string, ...dependsOn: string[]) => ({ key, dependsOn });
    expect(() => assertAcyclic([t("a", "b"), t("b", "a")])).toThrow(/cycle/);
    expect(() => assertAcyclic([t("a", "x")])).toThrow(/Unknown/);
    expect(() => assertAcyclic([t("a"), t("a")])).toThrow(/unique/);
  });
  it("derives a run's status from its tasks", () => {
    expect(deriveRunStatus(["succeeded", "running", "blocked"])).toBe("active");
    expect(deriveRunStatus(["succeeded", "blocked", "queued"])).toBe("blocked");
    expect(deriveRunStatus(["failed", "queued"])).toBe("failed");
    expect(deriveRunStatus(["succeeded", "waiting_for_approval"])).toBe("waiting_for_approval");
    expect(deriveRunStatus(["succeeded", "succeeded"])).toBe("succeeded");
  });
  it("plans approval gates by mode and refuses when there is nothing to research", () => {
    const keys = (approvalMode: "assisted" | "milestone" | "autonomous", searchConfigured: boolean) =>
      planResearch({ ...emptyBrief(), approvalMode, referenceUrls: ["https://example.com"] }, { searchConfigured }).map((t) => t.key);
    expect(keys("autonomous", false)).toEqual(["requirements", "references", "synthesis"]);
    expect(keys("milestone", false)).toContain("approve-research");
    expect(keys("assisted", true)).toEqual([
      "requirements", "approve-requirements", "references", "discovery", "discovered-references", "synthesis", "approve-research",
    ]);
    expect(() => planResearch(emptyBrief(), { searchConfigured: false })).toThrow(/reference site/);
  });
  it("only plans tasks that a runnable agent and a handler can do", () => {
    const tasks = planResearch({ ...emptyBrief(), approvalMode: "assisted", referenceUrls: ["https://example.com"] }, { searchConfigured: true });
    for (const t of tasks.filter((t) => t.kind === "agent")) {
      expect(RUNNABLE_AGENTS.has(t.agentId!)).toBe(true);
      expect(handlerFor(t.key)).toBeTypeOf("function");
    }
  });
});

describe("agent definitions", () => {
  it("are valid, and no reviewer or researcher can do more than it should", async () => {
    const all = await loadAgentDefinitions(path.join(ROOT, "agents"));
    expect(all).toHaveLength(22);
    // Every kind of design has a master who can do the work, and every planned task has someone to do it.
    for (const medium of Object.keys(MEDIA) as Medium[]) {
      for (const t of planBuild(emptyBrief(), { researchRunId: "r", designRunId: "d", seoRunId: "s", medium }).filter((t) => t.kind === "agent")) {
        expect(all.map((a) => a.agent_id)).toContain(t.agentId);
        expect(RUNNABLE_AGENTS.has(t.agentId!)).toBe(true);
        expect(handlerFor(t.key)).toBeTypeOf("function");
      }
    }
    // Nobody waits for something that nobody makes.
    const made = new Set<string>(["brief", "taste", ...all.flatMap((a) => a.outputs)]);
    for (const a of all) for (const kind of a.inputs) expect(made, `${a.agent_id} needs ${kind}`).toContain(kind);
    const tools = Object.fromEntries(all.map((a) => [a.agent_id, a.allowed_tools]));
    expect(tools["browser-research"]).toEqual(["browser.inspect", "source.record"]);
    expect(tools.research).not.toContain("browser.inspect");
  });
});

describe("model routing", () => {
  it("uses the first configured provider unless a route says otherwise", () => {
    expect(routeModel("reasoning", { ANTHROPIC_API_KEY: "k", GOOGLE_GENERATIVE_AI_API_KEY: "k" }).provider).toBe("anthropic");
    expect(routeModel("fast", { OLLAMA_BASE_URL: "http://x", MODEL_ROUTES: "fast=ollama:qwen3:8b" })).toEqual({
      provider: "ollama", model: "qwen3:8b",
    });
  });
  it("explains what is missing instead of guessing", () => {
    expect(() => routeModel("reasoning", {})).toThrow(ConfigurationError);
    expect(() => routeModel("reasoning", { OLLAMA_BASE_URL: "http://x" })).toThrow(ConfigurationError);
    expect(() => routeModel("fast", { MODEL_ROUTES: "fast=google:g" })).toThrow(/GOOGLE_GENERATIVE_AI_API_KEY/);
  });
  it("reports unknown prices as unknown, never as free", () => {
    const usage = { inputTokens: 1_000_000, outputTokens: 500_000 };
    const route = { provider: "google", model: "g" } as const;
    expect(costUsd(route, usage, {})).toBeNull();
    expect(costUsd(route, usage, { MODEL_PRICES: "google:g=2/10" })).toBe(7);
    expect(costUsd({ provider: "ollama", model: "x" }, usage, {})).toBe(0);
  });
});

it("spots citations of sources nobody inspected", () => {
  const cite = (...sourceIds: string[]) => ({ name: "n", observation: "o", whyItMatters: "w", confidence: "low" as const, sourceIds });
  const report = { overview: "", patterns: [cite("S1", "S9")], principles: [], conflicts: [], avoid: [], uncertainties: [] };
  expect(unsupportedCitations(report, new Set(["S1"]))).toEqual(["S9"]);
});
