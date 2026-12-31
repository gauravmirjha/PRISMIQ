import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

export interface LocalPostgres {
  url: (user?: string, password?: string, database?: string) => string;
  stop: () => Promise<void>;
}

const run = promisify(execFile);

async function binaries(): Promise<{ pg_ctl: string; initdb: string }> {
  const platform = process.platform === "win32" ? "windows" : process.platform;
  const fromHere = createRequire(import.meta.url);
  const fromPackage = createRequire(fromHere.resolve("embedded-postgres"));
  return import(pathToFileURL(fromPackage.resolve(`@embedded-postgres/${platform}-${process.arch}`)).href);
}

/**
 * Starts a real PostgreSQL 17 from npm binaries: no Docker or system install.
 * Uses pg_ctl directly because the npm wrapper force-kills the server on Windows.
 */
export async function startPostgres(opts: {
  dir: string;
  port: number;
  password: string;
  flags?: string[];
}): Promise<LocalPostgres> {
  const bin = await binaries();
  const log = `${opts.dir}.log`;
  if (!existsSync(path.join(opts.dir, "PG_VERSION"))) {
    await mkdir(path.dirname(opts.dir), { recursive: true });
    const secret = `${opts.dir}.pw`;
    await writeFile(secret, opts.password, { mode: 0o600 });
    try {
      await run(bin.initdb, [
        "-D", opts.dir, "-U", "postgres", "-A", "scram-sha-256", `--pwfile=${secret}`, "-E", "UTF8", "--locale=C",
      ]);
    } finally {
      await rm(secret, { force: true });
    }
  }
  const status = () => run(bin.pg_ctl, ["status", "-D", opts.dir]).then(() => true, () => false);
  if (!(await status())) {
    const flags = ["-p", String(opts.port), "-c", "listen_addresses=127.0.0.1", ...(opts.flags ?? [])].join(" ");
    try {
      // The server outlives pg_ctl, so it gets no pipes to hold on to. Closed pipes would not do: Linux ends a program that writes to one.
      await new Promise<void>((resolve, reject) => {
        const child = spawn(bin.pg_ctl, ["start", "-w", "-t", "40", "-D", opts.dir, "-l", log, "-o", flags], { stdio: "ignore", windowsHide: true });
        child.on("error", reject);
        child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`pg_ctl exited with ${code}`))));
      });
    } catch (e) {
      const tail = (await readFile(log, "utf8").catch(() => "")).split("\n").slice(-12).join("\n");
      throw new Error(`PostgreSQL did not start on port ${opts.port}.\n${tail}`, { cause: e });
    }
  }
  return {
    url: (user = "postgres", password = opts.password, database = "postgres") =>
      `postgres://${user}:${password}@127.0.0.1:${opts.port}/${database}`,
    stop: async () => void (await run(bin.pg_ctl, ["stop", "-m", "fast", "-w", "-D", opts.dir])),
  };
}
