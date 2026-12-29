import { z } from "zod";

export const DEPARTMENTS = [
  "orchestration",
  "research",
  "ux",
  "direction",
  "content",
  "design",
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
  input_schema: z.string().nullable(),
  output_schema: z.string().nullable(),
  compatible_models: z.array(z.enum(MODEL_CAPABILITIES)),
  required_context: z.array(z.string()),
  quality_checks: z.array(z.string()).min(1),
  retry_policy: z.strictObject({ max_attempts: z.number().int().min(1).max(5) }),
  budget_policy: z.strictObject({
    max_output_tokens: z.number().int().positive(),
    timeout_ms: z.number().int().positive(),
  }),
  evaluation_suite: z.string().nullable(),
});
export type AgentDefinition = z.infer<typeof agentDefinitionSchema> & {
  system_instructions: string;
};
