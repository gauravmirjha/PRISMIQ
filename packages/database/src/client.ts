import postgres from "postgres";

export type Sql = postgres.Sql<Record<string, never>>;
export type Tx = postgres.TransactionSql<Record<string, never>>;
export type Db = Sql | Tx;
export type Json = postgres.JSONValue;

/** Small pools: Supabase's session pooler allows about 15 connections per role. */
export function connect(url: string, max = 5): Sql {
  const local = ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
  return postgres(url, { max, onnotice: () => {}, idle_timeout: 60, connect_timeout: 15, ssl: local ? false : "require" });
}

/** jsonb parameter from any plain value that was already validated by a schema. */
export const json = (db: Db, value: unknown) => db.json(value as Json);

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run "pnpm run setup" to create .env.`);
  return value;
}

// Kept on globalThis so Next's dev reloads do not leak connection pools.
const pools = globalThis as unknown as { prismiqApp?: Sql; prismiqService?: Sql };

/** Bound by row level security. Use through asUser(). */
export const appSql = () => (pools.prismiqApp ??= connect(required("DATABASE_URL")));

/** Owning role: skips row level security. Only the engine, the worker and auth. */
export const serviceSql = () => (pools.prismiqService ??= connect(required("DATABASE_SERVICE_URL")));

/** Runs a transaction in which the database itself limits rows to this user's. */
export async function asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>, sql: Sql = appSql()): Promise<T> {
  return (await sql.begin(async (tx) => {
    await tx`select set_config('app.user_id', ${userId}, true)`;
    return fn(tx);
  })) as T;
}
