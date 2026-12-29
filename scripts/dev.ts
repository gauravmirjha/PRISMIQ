import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { loadEnv, localPostgresOptions, ROOT, usesLocalDatabase } from "./env";
import { startPostgres } from "./postgres";
import { prepareDatabase } from "./prepare-database";

// Starts everything: database, migrations, worker, studio. Ctrl+C stops it all.
// "--prod" serves an existing production build instead of the dev server.
loadEnv();
const mode = process.argv.includes("--prod") ? "start" : "dev";
const pg = usesLocalDatabase() ? await startPostgres(localPostgresOptions()) : null;
await prepareDatabase();

const studio = path.join(ROOT, "apps", "studio");
const children: ChildProcess[] = [
  spawn(process.execPath, ["--import", "tsx", path.join(ROOT, "apps", "worker", "src", "main.ts")], {
    cwd: ROOT, stdio: "inherit",
  }),
  spawn(process.execPath, [path.join(studio, "node_modules", "next", "dist", "bin", "next"), mode, "-H", "localhost", "-p", "3100"], {
    cwd: studio, stdio: "inherit",
  }),
];
let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill();
  await pg?.stop();
  process.exit(code);
}
process.on("SIGINT", () => void stop(0));
process.on("SIGTERM", () => void stop(0));
for (const c of children) c.on("exit", (code) => void stop(code ?? 1));
