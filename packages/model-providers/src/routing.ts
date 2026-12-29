import { MODEL_CAPABILITIES, type ModelCapability } from "@prismiq/schemas";

export const PROVIDER_IDS = ["anthropic", "google", "openrouter", "ollama", "claude-code"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
type Env = Record<string, string | undefined>;

export const PROVIDERS: Record<
  ProviderId,
  { name: string; envVar: string; defaults: Partial<Record<ModelCapability, string>> }
> = {
  anthropic: {
    name: "Anthropic",
    envVar: "ANTHROPIC_API_KEY",
    defaults: {
      fast: "claude-haiku-5-5",
      reasoning: "claude-opus-5-6",
      vision: "claude-opus-5-6",
      coding: "claude-opus-5-6",
    },
  },
  google: {
    name: "Google AI Studio",
    envVar: "GOOGLE_GENERATIVE_AI_API_KEY",
    defaults: {
      fast: "gemini-3.8-flash",
      reasoning: "gemini-3.8-flash",
      vision: "gemini-3.8-flash",
      coding: "gemini-3.8-flash",
    },
  },
  // Their catalogues change and vary by account, so a model must be named in MODEL_ROUTES.
  openrouter: { name: "OpenRouter", envVar: "OPENROUTER_API_KEY", defaults: {} },
  ollama: { name: "Ollama", envVar: "OLLAMA_BASE_URL", defaults: {} },
  // The Claude Code program on this computer, with its own sign-in. Last, so a key always wins.
  "claude-code": {
    name: "Claude Code",
    envVar: "CLAUDE_CODE",
    defaults: { fast: "claude-haiku-5-5", reasoning: "claude-opus-5-6", vision: "claude-opus-5-6", coding: "claude-opus-5-6" },
  },
};

export interface ModelRoute {
  provider: ProviderId;
  model: string;
}

/** Something a person has to set up. Tasks that hit this are blocked, not failed. */
export class ConfigurationError extends Error {}

export const isConfigured = (id: ProviderId, env: Env = process.env) => Boolean(env[PROVIDERS[id].envVar]?.trim());

const splitPairs = (raw: string | undefined): [string, string][] =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((pair) => {
      const at = pair.indexOf("=");
      if (at < 1) throw new ConfigurationError(`"${pair}" should look like name=value`);
      return [pair.slice(0, at).trim(), pair.slice(at + 1).trim()];
    });

function parseRoute(value: string): ModelRoute {
  const at = value.indexOf(":"); // Model names may contain colons themselves.
  const provider = value.slice(0, at) as ProviderId;
  const model = value.slice(at + 1);
  if (at < 1 || !model || !PROVIDER_IDS.includes(provider)) {
    throw new ConfigurationError(`MODEL_ROUTES: "${value}" should be provider:model, with one of ${PROVIDER_IDS.join(", ")}`);
  }
  return { provider, model };
}

/** Picks the model for a kind of work: an explicit route first, then provider order. */
export function routeModel(capability: ModelCapability, env: Env = process.env): ModelRoute {
  for (const [name, value] of splitPairs(env.MODEL_ROUTES)) {
    if (!MODEL_CAPABILITIES.includes(name as ModelCapability)) {
      throw new ConfigurationError(`MODEL_ROUTES: "${name}" is not one of ${MODEL_CAPABILITIES.join(", ")}`);
    }
    if (name !== capability) continue;
    const route = parseRoute(value);
    if (!isConfigured(route.provider, env)) {
      throw new ConfigurationError(
        `MODEL_ROUTES sends ${capability} work to ${PROVIDERS[route.provider].name}, but ${PROVIDERS[route.provider].envVar} is not set`,
      );
    }
    return route;
  }
  for (const id of PROVIDER_IDS) {
    const model = PROVIDERS[id].defaults[capability];
    if (model && isConfigured(id, env)) return { provider: id, model };
  }
  throw new ConfigurationError(
    `No model is set up for ${capability} work. Add a provider key to .env, or set CLAUDE_CODE=1 to use the Claude Code program on this computer, restart, then resume the run`,
  );
}

/** Cost in USD, or null when no price was configured for the model. */
export function costUsd(
  route: ModelRoute,
  usage: { inputTokens: number; outputTokens: number },
  env: Env = process.env,
): number | null {
  if (route.provider === "ollama") return 0;
  const entry = splitPairs(env.MODEL_PRICES).find(([k]) => k === `${route.provider}:${route.model}`);
  if (!entry) return null;
  const [input, output] = entry[1].split("/").map(Number);
  if (!Number.isFinite(input) || !Number.isFinite(output)) {
    throw new ConfigurationError(`MODEL_PRICES: "${entry[0]}=${entry[1]}" should end in input/output, such as 3/15`);
  }
  return (usage.inputTokens * input! + usage.outputTokens * output!) / 1_000_000;
}
