import { loadEnv, localPostgresOptions } from "./env";
import { startPostgres } from "./postgres";
import { prepareDatabase } from "./prepare-database";

// Runs only the local database, for working on the studio or worker separately.
loadEnv();
const pg = await startPostgres(localPostgresOptions());
await prepareDatabase();
console.log("Database is running. Press Ctrl+C to stop.");
process.on("SIGINT", () => void pg.stop().then(() => process.exit(0)));
