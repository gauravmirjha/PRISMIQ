import { serve } from "./site";

/**
 * A stand-in for a model server, reached through the real Ollama adapter. It proves the
 * plumbing around a model. It says nothing about how good a real model's work is.
 */
export async function standInModel(answer: (prompt: string) => unknown) {
  const prompts: string[] = [];
  const server = await serve({
    "/v1/chat/completions": (_, res, body) => {
      const content = JSON.parse(body).messages.at(-1).content;
      const prompt: string = typeof content === "string" ? content : content[0].text;
      prompts.push(prompt);
      const value = answer(prompt);
      if (value === undefined) return void res.writeHead(500).end("{}");
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        id: "1", object: "chat.completion", created: 1, model: "stand-in",
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(value) } }],
        usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
      }));
    },
  });
  return { ...server, prompts, env: { OLLAMA_BASE_URL: `${server.url}/v1`, MODEL_ROUTES: "reasoning=ollama:stand-in,coding=ollama:stand-in,vision=ollama:stand-in" } };
}
