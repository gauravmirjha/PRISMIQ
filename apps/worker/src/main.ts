import { existsSync } from "node:fs";
import path from "node:path";
import { executeTask, type Services } from "@prismiq/agent-core/worker";
import { serviceSql, storageFromEnv } from "@prismiq/database";
import { ResearchBrowser, searchFromEnv } from "@prismiq/research-engine";
import { claimTask, reapExpired } from "@prismiq/workflow-engine";

const envFile = path.resolve(import.meta.dirname, "../../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const LEASE_MS = 60_000;
const IDLE_MS = 1_000;
const CONCURRENCY = 2;

const log = (message: string) => console.log(`[worker] ${message}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sql = serviceSql();

let browser: Promise<ResearchBrowser> | null = null;
const services: Services = {
  sql,
  storage: storageFromEnv(),
  search: searchFromEnv(),
  browser: async () => {
    if (browser && !(await browser.catch(() => null))?.connected) browser = null;
    return (browser ??= ResearchBrowser.launch());
  },
};

let stopping = false;
async function loop(): Promise<void> {
  while (!stopping) {
    try {
      const task = await claimTask(sql, LEASE_MS);
      if (!task) {
        await sleep(IDLE_MS);
        continue;
      }
      log(`${task.key} started (attempt ${task.attempt})`);
      log(`${task.key} ${await executeTask(services, task, LEASE_MS)}`);
    } catch (e) {
      log(`Database problem, trying again: ${e instanceof Error ? e.message : e}`);
      await sleep(5_000);
    }
  }
}
const reaper = setInterval(() => {
  reapExpired(sql).then((n) => n && log(`Recovered ${n} abandoned task(s)`), () => {});
}, 15_000);

async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  clearInterval(reaper);
  // Anything unfinished is picked up again once its lease runs out.
  await Promise.race([Promise.all(loops), sleep(8_000)]);
  await (await browser?.catch(() => null))?.close().catch(() => {});
  await sql.end({ timeout: 2 });
  process.exit(0);
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());

log("Ready");
const loops = Array.from({ length: CONCURRENCY }, loop);
