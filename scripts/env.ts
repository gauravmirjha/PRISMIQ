import { existsSync } from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const ENV_FILE = path.join(ROOT, ".env");

export function loadEnv(): void {
  if (!existsSync(ENV_FILE)) throw new Error('There is no .env yet. Run "pnpm run setup" first.');
  process.loadEnvFile(ENV_FILE);
}
export function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is missing from .env`);
  return v;
}
/** Local mode means .env points at the bundled database rather than a hosted one. */
export const usesLocalDatabase = () => Boolean(process.env.LOCAL_POSTGRES_PORT);
export const localPostgresOptions = () => ({
  dir: path.join(ROOT, ".data", "postgres"),
  port: Number(need("LOCAL_POSTGRES_PORT")),
  password: need("LOCAL_POSTGRES_PASSWORD"),
});
