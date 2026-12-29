import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Sql } from "./client";

/** Applies new migrations in order, each in its own transaction. */
export async function migrate(sql: Sql, dir: string): Promise<string[]> {
  await sql`create schema if not exists app`;
  await sql`create table if not exists app.migrations (
    name text primary key, checksum text not null, applied_at timestamptz not null default now())`;
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const name of files) {
    const body = (await readFile(path.join(dir, name), "utf8")).replaceAll("\r\n", "\n");
    const checksum = createHash("sha256").update(body).digest("hex");
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(727274)`;
      const [row] = await tx`select checksum from app.migrations where name = ${name}`;
      if (row) {
        if (row.checksum !== checksum) {
          throw new Error(`${name} was edited after it was applied. Add a new migration instead.`);
        }
        return;
      }
      await tx.unsafe(body);
      await tx`insert into app.migrations (name, checksum) values (${name}, ${checksum})`;
      applied.push(name);
    });
  }
  return applied;
}
