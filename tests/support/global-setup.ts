import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { connect, migrate } from "@prismiq/database";
import { loadAgentDefinitions, syncAgentRegistry } from "@prismiq/agent-core";
import type { TestProject } from "vitest/node";
import { ROOT } from "../../scripts/env";
import { startPostgres } from "../../scripts/postgres";

declare module "vitest" {
  export interface ProvidedContext {
    pgPort: number;
  }
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });

/** A throwaway PostgreSQL with one migrated template that each test file copies. */
export default async function setup(project: TestProject) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "prismiq-test-"));
  const port = await freePort();
  // No fsync: this data never needs to survive a crash.
  const pg = await startPostgres({
    dir: path.join(dir, "pg"), port, password: "test", flags: ["-c", "fsync=off"],
  });
  const admin = connect(pg.url(), 1);
  await admin`create database template_prismiq`;
  await admin.end();
  const sql = connect(pg.url("postgres", "test", "template_prismiq"), 1);
  await migrate(sql, path.join(ROOT, "supabase", "migrations"));
  await sql`alter role prismiq_app login password 'test'`;
  await syncAgentRegistry(sql, await loadAgentDefinitions(path.join(ROOT, "agents")));
  await sql.end();
  project.provide("pgPort", port);
  return async () => {
    await pg.stop();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
}
