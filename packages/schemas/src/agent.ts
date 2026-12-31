import { z } from "zod";

export const DEPARTMENTS = [
  "orchestration",
  "research",
  "ux",
  "direction",
  "content",
  "design",
  "genre",
  "build",
  "quality",
] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** Everything an agent could be allowed to do. Unlisted means denied. */
export const TOOL_IDS = [
  "model.generate",
  "web.search",
  "browser.inspect",
  "artifact.write",
  "source.record",
  "site.render",
  "pictures.find",
] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export const MODEL_CAPABILITIES = ["fast", "reasoning", "vision", "coding"] as const;
export type ModelCapability = (typeof MODEL_CAPABILITIES)[number];

/** Everything one agent can hand to another. "brief", "taste" and "sources" come from people and the browser. */
export const ARTIFACT_KINDS = [
  "brief", "taste", "sources", "requirements", "discovery", "research-synthesis", "ux", "concepts", "direction", "knowledge", "content", "seo", "site-check",
  "pictures", "structure", "opening", "draft", "opening-review", "motion", "site-bundle", "site", "site-review", "tickets", "delivery",
] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

/** How an agent works: 1 follows instructions, 2 checks constraints, 3 looks for failure, 4 weighs evidence, 5 improves its method. */
export const CAPABILITY_LEVELS = ["L1", "L2", "L3", "L4", "L5"] as const;
/** How long a model may think. Left out means the model's own default. */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

/** Section 4.3 agent contract. */
export const agentDefinitionSchema = z.strictObject({
  agent_id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  department: z.enum(DEPARTMENTS),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, "Use a semantic version such as 1.0.0"),
  mission: z.string().min(10),
  responsibilities: z.array(z.string()).min(1),
  non_responsibilities: z.array(z.string()).min(1),
  allowed_tools: z.array(z.enum(TOOL_IDS)),
  required_permissions: z.array(z.string()),
  /** What it needs before it can start, and the only kinds it may save. */
  inputs: z.array(z.enum(ARTIFACT_KINDS)),
  outputs: z.array(z.enum(ARTIFACT_KINDS)).min(1),
  capability_level: z.enum(CAPABILITY_LEVELS),
  /** Numbers a run can be measured by. */
  success_metrics: z.array(z.string()).min(1),
  /** When to stop and hand the problem up instead of going on. */
  escalation_conditions: z.array(z.string()).min(1),
  compatible_models: z.array(z.enum(MODEL_CAPABILITIES)),
  required_context: z.array(z.string()),
  quality_checks: z.array(z.string()).min(1),
  retry_policy: z.strictObject({ max_attempts: z.number().int().min(1).max(5) }),
  budget_policy: z.strictObject({
    max_output_tokens: z.number().int().positive(),
    timeout_ms: z.number().int().positive(),
    effort: z.enum(EFFORTS).optional(),
  }),
  evaluation_suite: z.string().nullable(),
});
export type AgentDefinition = z.infer<typeof agentDefinitionSchema> & {
  system_instructions: string;
};
