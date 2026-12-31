import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { Effort } from "@prismiq/schemas";
import { ModelError } from "./errors";
import type { ModelImage } from "./generate";
import { ConfigurationError } from "./routing";

/** The real program, not the npm shell script: no shell means nothing to quote or inject. */
function program(): string {
  const named = process.env.CLAUDE_CODE_PATH?.trim();
  if (named) return named;
  const file = process.platform === "win32" ? "claude.exe" : "claude";
  const places = [
    ...(process.env.APPDATA ? [path.join(process.env.APPDATA, "npm", "node_modules", "@anthropic-ai", "claude-code", "bin")] : []),
    path.join(os.homedir(), ".local", "bin"), ...(process.env.PATH ?? "").split(path.delimiter),
  ];
  const found = places.filter(Boolean).map((p) => path.join(p, file)).find((p) => existsSync(p));
  if (!found) throw new ConfigurationError("Claude Code was not found on this computer. Install it, or set CLAUDE_CODE_PATH in .env");
  return found;
}

// Only what the program needs to run and find its own sign-in. Never our database or storage keys.
const PASS = ["PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "SYSTEMROOT", "COMSPEC", "TEMP", "TMP", "HOMEDRIVE", "HOMEPATH", "USERNAME", "USER", "LANG", "XDG_CONFIG_HOME", "CLAUDE_CONFIG_DIR"];

const replySchema = z.object({
  is_error: z.boolean().optional(), subtype: z.string().optional(), api_error_status: z.number().nullish(),
  num_turns: z.number().optional(),
  result: z.string().optional(), structured_output: z.unknown().optional(),
  usage: z.object({
    input_tokens: z.number(), output_tokens: z.number(),
    cache_creation_input_tokens: z.number().default(0), cache_read_input_tokens: z.number().default(0),
    output_tokens_details: z.object({ thinking_tokens: z.number().default(0) }).optional(),
  }).optional(),
});

/** One answer is two turns: the answer, and the program confirming its form. */
const ONE_ANSWER = 2;
interface ProgramUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  /** Times the program had to go on after an answer it could not use, such as one cut off at the limit. */
  restarts: number;
}

/** One answer from the signed-in Claude Code program, with every tool, plugin and setting switched off. */
export async function askClaudeCode(o: {
  model: string; system: string; prompt: string; images?: ModelImage[]; schema: z.ZodType; maxOutputTokens: number; effort?: Effort; abortSignal: AbortSignal;
}): Promise<{ value: unknown; usage: ProgramUsage }> {
  const schema = z.toJSONSchema(o.schema);
  delete schema.$schema; // The program checks answers with an older validator that rejects this line.
  const exe = program();
  // An empty folder, so no project notes or settings can leak into the answer.
  const cwd = await mkdtemp(path.join(os.tmpdir(), "prismiq-claude-"));
  try {
    const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => PASS.includes(k.toUpperCase())));
      const child = spawn(exe, [
        "-p", ...(o.images?.length ? ["--input-format", "stream-json", "--output-format", "stream-json", "--verbose"] : ["--output-format", "json"]), "--model", o.model, ...(o.effort ? ["--effort", o.effort] : []), "--system-prompt", o.system, "--json-schema", JSON.stringify(schema),
        "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence",
      ], { cwd, env: { ...env, CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(o.maxOutputTokens) } as unknown as NodeJS.ProcessEnv, windowsHide: true, signal: o.abortSignal, stdio: "pipe" });
      let stdout = "", stderr = "";
      child.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
      child.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
      child.on("error", reject);
      child.on("close", () => resolve({ stdout, stderr }));
      child.stdin.on("error", () => {}); // It may exit before reading everything; "close" reports why.
      child.stdin.end(o.images?.length ? `${JSON.stringify({ type: "user", message: { role: "user", content: [
        { type: "text", text: o.prompt },
        ...o.images.flatMap((i) => [{ type: "text", text: i.label }, { type: "image", source: { type: "base64", media_type: i.type, data: Buffer.from(i.bytes).toString("base64") } }]),
      ] } })}\n` : o.prompt);
    }).catch((e) => {
      throw o.abortSignal.aborted ? o.abortSignal.reason : e;
    });
    // With pictures the program reports line by line, and the last line is the result.
    return readReply(o.images?.length ? stdout.split("\n").findLast((l) => l.includes('"type":"result"')) ?? "" : stdout, stderr);
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => {});
  }
}

/** Turns the program's report into an answer, or into a problem a person can act on. */
export function readReply(stdout: string, stderr: string): { value: unknown; usage: ProgramUsage } {
  const at = stdout.indexOf("{");
  let reply;
  try {
    reply = replySchema.parse(JSON.parse(stdout.slice(Math.max(at, 0))));
  } catch (e) {
    throw new ModelError(`Claude Code gave no usable answer. ${stderr.trim().slice(0, 200)}`, true, { cause: e });
  }
  if (reply.is_error || reply.structured_output === undefined) {
    const why = reply.result?.trim().slice(0, 300) || reply.subtype || "no answer";
    if (reply.api_error_status === 401 || /log ?in|sign ?in|authenticat/i.test(why)) {
      throw new ConfigurationError("Claude Code is not signed in. Run claude in a terminal, sign in, then resume the run");
    }
    if (reply.api_error_status === 429 || /limit/i.test(why)) throw new ConfigurationError(`Claude Code reached a usage limit: ${why}. Resume the run later`);
    throw new ModelError(`Claude Code stopped: ${why}`, true);
  }
  const u = reply.usage;
  return {
    value: reply.structured_output,
    usage: { inputTokens: u ? u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens : 0, outputTokens: u?.output_tokens ?? 0,
      thinkingTokens: u?.output_tokens_details?.thinking_tokens ?? 0, restarts: Math.max(0, (reply.num_turns ?? ONE_ANSWER) - ONE_ANSWER) },
  };
}
