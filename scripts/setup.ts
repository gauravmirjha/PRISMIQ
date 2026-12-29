import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { ENV_FILE, loadEnv, localPostgresOptions, ROOT, usesLocalDatabase } from "./env";
import { startPostgres } from "./postgres";
import { prepareDatabase } from "./prepare-database";

if (!existsSync(ENV_FILE)) {
  const secret = () => randomBytes(24).toString("base64url");
  const [owner, app] = [secret(), secret()];
  const template = await readFile(path.join(ROOT, ".env.example"), "utf8");
  await writeFile(
    ENV_FILE,
    template
      .replaceAll("OWNER_PASSWORD", owner)
      .replaceAll("APP_PASSWORD", app)
      .replace("STORAGE_DIR=", `STORAGE_DIR=${path.join(ROOT, ".data", "storage").replaceAll("\\", "/")}`),
  );
  console.log("Created .env with new random database passwords");
}
loadEnv();
const pg = usesLocalDatabase() ? await startPostgres(localPostgresOptions()) : null;
try {
  await prepareDatabase();
} finally {
  await pg?.stop();
}
console.log('Setup finished. Run "pnpm dev" and open http://localhost:3100');
