import { block, solids } from "@prismiq/site-kit";
import { BundleError, bundleScript } from "@prismiq/site-kit/bundle";
import { DEPTH, designTasteSchema, hasTaste, openTaste, STYLE_IDS, tasteForAgents, tasteProblems } from "@prismiq/schemas";
import { existsSync } from "node:fs";
import path from "node:path";
import { MeshBasicMaterial, Object3D } from "three";
import { describe, expect, it } from "vitest";
import { CONCEPTS } from "./support/design-fixtures";

const STYLES_FOLDER = path.resolve(import.meta.dirname, "../apps/studio/public/styles");

describe("physics", () => {
  const at = (x: number, y: number) => { const o = new Object3D(); o.position.set(x, y, 0); return o; };
  it("falls as real things fall, at any frame rate", () => {
    const after = (fps: number) => { const w = solids(), o = at(0, 100); w.add(o, { shape: "ball", r: 0.1 }, 1, { drag: 0 }); for (let i = 0; i < fps; i++) w.step(1 / fps); return o.position.y; };
    // One second of free fall is 4.91 m.
    for (const fps of [30, 60, 144]) expect(Math.abs(100 - after(fps) - 4.91)).toBeLessThan(0.06);
    expect(Math.abs(after(30) - after(144))).toBeLessThan(0.09);
  });
  it("keeps a stack of eight boxes standing, comes to rest and repeats exactly", () => {
    const run = () => {
      const w = solids({ bounce: 0.1 }), m = new MeshBasicMaterial();
      w.fixed({ shape: "box", size: [20, 1, 20] }, 0, -0.5, 0);
      const boxes = Array.from({ length: 8 }, (_, i) => { const b = block(1, 1, 1, m); b.position.set(0, 0.5 + i * 1.001, 0); w.add(b, { shape: "box", size: [1, 1, 1] }); return b; });
      w.settle(12);
      expect(w.moving()).toBe(false);
      return boxes.map((b) => [b.position.x, b.position.y]);
    };
    const [first, second] = [run(), run()];
    expect(first).toEqual(second);
    first.forEach(([x, y], i) => { expect(Math.abs(x!)).toBeLessThan(0.08); expect(Math.abs(y! - 0.5 - i)).toBeLessThan(0.08); });
  });
});

describe("page scripts", () => {
  it("compiles against the kit and nothing else on this computer", async () => {
    expect(await bundleScript(`import { mix } from "kit"; document.title = String(mix(0, 10, 0.5)); // </script>`)).not.toContain("</script");
    for (const from of ["node:fs", "./index.ts", "../../../.env", "react", "F:/PRISMIQ/.env"]) await expect(bundleScript(`import x from "${from}"; x()`)).rejects.toThrow(/cannot be imported/);
    await expect(bundleScript("const = 1")).rejects.toThrow(BundleError);
    await expect(bundleScript(`import { nothing } from "kit"; nothing()`)).rejects.toThrow(/No matching export/);
  });
});

describe("design taste", () => {
  it("has a working template and two pictures for every style", () => {
    for (const id of STYLE_IDS) for (const f of ["index.html", "wide.webp", "phone.webp"]) expect(existsSync(path.join(STYLES_FOLDER, id, f)), `${id}/${f}`).toBe(true);
  });
  it("starts open, refuses contradictions and is described to agents in words", () => {
    expect(hasTaste(openTaste())).toBe(false);
    expect(designTasteSchema.safeParse({ like: ["ferry"], avoid: ["ferry"] }).success).toBe(false);
    const t = designTasteSchema.parse({ like: ["pith"], depth: "physics" });
    expect(tasteForAgents(t)).toMatchObject({ liked_styles: [{ name: "Tipped out" }], depth: DEPTH.physics });
  });
  it("sends directions back when they ignore what was asked for", () => {
    const ask = (t: object) => tasteProblems(CONCEPTS, designTasteSchema.parse(t)).join("\n");
    expect(ask({})).toBe("");
    expect(ask({ depth: "3d" })).toMatch(/likes 3D: at least one/);
    // Liking 3D never decides what is recommended: the direction that shows the business best may be flat.
    const one = { ...CONCEPTS, concepts: CONCEPTS.concepts.map((c) => (c.key === "C" ? { ...c, medium: "scene" as const } : c)) };
    expect(tasteProblems(one, designTasteSchema.parse({ depth: "3d" }))).toEqual([]);
    expect(ask({ depth: "physics" })).toMatch(/real physics/);
    expect(ask({ pictures: "none" })).toMatch(/type and colour only/);
    expect(ask({ movement: "still" })).toMatch(/A: the client wants it still/);
    expect(ask({ depth: "flat" })).toBe("");
  });
});
