import path from "node:path";
import { connect, migrate, storageFromEnv, SupabaseStorage, type Sql } from "@prismiq/database";
import { loadAgentDefinitions, loadSharedKnowledge, syncAgentRegistry, syncSharedKnowledge } from "@prismiq/agent-core";
import { need, ROOT } from "./env";

/** Applies migrations, gives the studio role its login, and publishes agents. */
export async function prepareDatabase(): Promise<void> {
  const sql = connect(need("DATABASE_SERVICE_URL"), 1);
  try {
    const applied = await migrate(sql, path.join(ROOT, "supabase", "migrations"));
    console.log(applied.length ? `Applied ${applied.join(", ")}` : "Database is up to date");
    await ensureStudioLogin(sql);
    const published = await syncAgentRegistry(sql, await loadAgentDefinitions(path.join(ROOT, "agents")));
    console.log(published.length ? `Published ${published.join(", ")}` : "Agent registry is up to date");
    const lessons = await syncSharedKnowledge(sql, await loadSharedKnowledge(path.join(ROOT, "design-knowledge")));
    console.log(lessons ? `Updated ${lessons} shared design lessons` : "Shared design lessons are up to date");
    const storage = storageFromEnv();
    if (storage instanceof SupabaseStorage) await storage.ensureBucket();
  } finally {
    await sql.end();
  }
}

async function studioCanLogIn(): Promise<boolean> {
  const app = connect(need("DATABASE_URL"), 1);
  try {
    await app`select 1`;
    return true;
  } catch (e) {
    // Wrong password, or a role that may not log in yet. Anything else is a real problem.
    if (["28P01", "28000"].includes((e as { code?: string }).code ?? "")) return false;
    throw e;
  } finally {
    await app.end();
  }
}

/**
 * Sets the studio role's password only when it does not work already. Resetting it
 * every time breaks sign-in for a while: Supabase's pooler caches the old one.
 */
async function ensureStudioLogin(sql: Sql): Promise<void> {
  if (await studioCanLogIn()) return;
  const password = decodeURIComponent(new URL(need("DATABASE_URL")).password);
  if (!/^[A-Za-z0-9_-]{16,}$/.test(password)) {
    throw new Error("The DATABASE_URL password must be at least 16 letters, digits, - or _");
  }
  await sql.unsafe(`alter role prismiq_app login password '${password}'`);
  for (let i = 0; i < 30; i++) {
    if (await studioCanLogIn()) return;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("The studio's database role still cannot log in. Wait a minute, then start again.");
}
