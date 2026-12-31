import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newFolder, saveNew } from "../scripts/output";

describe("saving a finished site", () => {
  let dir: string;
  beforeAll(async () => void (dir = await mkdtemp(path.join(os.tmpdir(), "prismiq-output-"))));
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("never touches what an earlier run, or a person, left there", async () => {
    await mkdir(path.join(dir, "today"));
    await writeFile(path.join(dir, "today", "index.html"), "changed by hand");
    const first = await newFolder(dir, "today"), second = await newFolder(dir, "today");
    expect([first, second].map((f) => path.basename(f))).toEqual(["today-2", "today-3"]);
    await saveNew(first, [{ path: "index.html", bytes: "new" }, { path: "classes/index.html", bytes: "classes" }]);
    expect(await readFile(path.join(dir, "today", "index.html"), "utf8")).toBe("changed by hand");
    expect((await readdir(first)).sort()).toEqual(["classes", "index.html"]);
  });
  it("stops instead of replacing a file or leaving its folder", async () => {
    const folder = await newFolder(dir, "strict");
    await saveNew(folder, [{ path: "a.txt", bytes: "first" }]);
    await expect(saveNew(folder, [{ path: "a.txt", bytes: "second" }])).rejects.toThrow(/EEXIST/);
    expect(await readFile(path.join(folder, "a.txt"), "utf8")).toBe("first");
    await expect(saveNew(folder, [{ path: "../b.txt", bytes: "x" }])).rejects.toThrow(/outside/);
  });
  it("leaves make-site no way to delete anything", async () => {
    const code = await readFile(path.join(import.meta.dirname, "..", "scripts", "make-site.ts"), "utf8");
    expect(code).not.toMatch(/\b(rm|rmdir|unlink|rmSync|unlinkSync)\b/);
  });
});
