import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { ModelCapability } from "@prismiq/schemas";
import { APICallError, generateText, NoObjectGeneratedError, Output, type LanguageModel } from "ai";
import type { z } from "zod";
import { ConfigurationError, costUsd, routeModel, type ModelRoute } from "./routing";

function languageModel({ provider, model }: ModelRoute): LanguageModel {
  switch (provider) {
    case "anthropic":
      return createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(model);
    case "google":
      return createGoogleGenerativeAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY })(model);
    case "openrouter":
      return createOpenAICompatible({
        name: "openrouter",
        baseURL: "https://openrouter.ai/api/v1",
        apiKey: process.env.OPENROUTER_API_KEY,
        supportsStructuredOutputs: true,
      })(model);
    case "ollama":
      return createOpenAICompatible({
        name: "ollama",
        baseURL: process.env.OLLAMA_BASE_URL!,
        supportsStructuredOutputs: true,
      })(model);
  }
}

export interface GenerationUsage extends ModelRoute {
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
}

/** A model call that did not work, and whether trying again could help. */
export class ModelError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean, options?: ErrorOptions) {
    super(message, options);
    this.retryable = retryable;
  }
}

export interface GenerateOptions<T extends z.ZodType> {
  capability: ModelCapability;
  system: string;
  prompt: string;
  schema: T;
  maxOutputTokens: number;
  abortSignal: AbortSignal;
  /** Called for every response that used tokens, including unusable ones. */
  onUsage: (usage: GenerationUsage) => Promise<void>;
}

/** One structured generation. Retries belong to the workflow engine, not here. */
export async function generateStructured<T extends z.ZodType>(o: GenerateOptions<T>): Promise<z.infer<T>> {
  const route = routeModel(o.capability);
  const report = (u: { inputTokens?: number; outputTokens?: number } | undefined) => {
    const tokens = { inputTokens: u?.inputTokens ?? 0, outputTokens: u?.outputTokens ?? 0 };
    return o.onUsage({ ...route, ...tokens, costUsd: costUsd(route, tokens) });
  };
  let result;
  try {
    result = await generateText({
      model: languageModel(route),
      instructions: o.system,
      prompt: o.prompt,
      output: Output.object({ schema: o.schema }),
      maxOutputTokens: o.maxOutputTokens,
      abortSignal: o.abortSignal,
      maxRetries: 0,
    });
  } catch (e) {
    if (o.abortSignal.aborted) throw o.abortSignal.reason;
    if (NoObjectGeneratedError.isInstance(e)) {
      await report(e.usage);
      throw new ModelError(`${route.model} returned an answer that did not match the required format`, true, { cause: e });
    }
    if (APICallError.isInstance(e)) {
      if (e.statusCode === 401 || e.statusCode === 403) {
        throw new ConfigurationError(`${route.provider} rejected the API key (HTTP ${e.statusCode})`);
      }
      const what = e.statusCode ? `answered with HTTP ${e.statusCode}` : "could not be reached";
      throw new ModelError(`${route.provider} ${what} for ${route.model}`, e.isRetryable, { cause: e });
    }
    throw e;
  }
  await report(result.usage);
  if (result.finishReason === "length") {
    throw new ModelError(`${route.model} ran out of room before finishing its answer`, true);
  }
  return result.output as z.infer<T>;
}
