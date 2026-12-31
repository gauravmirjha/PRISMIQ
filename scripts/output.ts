import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/** Makes a folder that was not there before. When the name is taken, the next free one is used. */
export async function newFolder(parent: string, name: string): Promise<string> {
  await mkdir(parent, { recursive: true });
  for (let i = 1; ; i++) {
    const folder = path.join(parent, i === 1 ? name : `${name}-${i}`);
    try {
      await mkdir(folder);
      return folder;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
}

/** Adds files to a folder. A file that is already there is never replaced: the save stops instead. */
export async function saveNew(folder: string, files: readonly { path: string; bytes: string | Uint8Array }[]): Promise<void> {
  const root = path.resolve(folder);
  for (const f of files) {
    const to = path.resolve(root, f.path);
    if (!to.startsWith(root + path.sep)) throw new Error(`"${f.path}" is outside the output folder`);
    await mkdir(path.dirname(to), { recursive: true });
    await writeFile(to, f.bytes, { flag: "wx" });
  }
}
