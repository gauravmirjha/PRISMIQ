import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The only code a generated site may import. Nothing else on this computer can be reached. */
const LIBRARIES: Record<string, string> = { kit: "./index.ts", three: "three", "cannon-es": "cannon-es", planck: "planck" };

export class BundleError extends Error {}

/** Checks and joins a script written for one page with the libraries it imports. It is never run here. */
export async function bundleScript(source: string): Promise<string> {
  const only: Plugin = {
    name: "only-the-kit",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if (a.kind === "entry-point") return { path: "page.js", namespace: "page" };
        if (a.namespace !== "page") return; // Our own code and the libraries resolve as usual.
        const to = LIBRARIES[a.path];
        if (!to) return { errors: [{ text: `"${a.path}" cannot be imported. Only ${Object.keys(LIBRARIES).join(", ")} are available` }] };
        return b.resolve(to, { kind: "import-statement", resolveDir: HERE });
      });
      b.onLoad({ filter: /.*/, namespace: "page" }, () => ({ contents: source, loader: "js", resolveDir: HERE }));
    },
  };
  try {
    const out = await build({ entryPoints: ["page.js"], bundle: true, write: false, minify: true, format: "iife", target: "es2022", platform: "browser", legalComments: "none", logLevel: "silent", plugins: [only] });
    return out.outputFiles[0]!.text.replace(/<\/script/gi, "<\\/script").trim();
  } catch (e) {
    const errors = (e as { errors?: { text: string; location?: { line: number; lineText: string } | null }[] }).errors;
    if (!errors?.length) throw e;
    throw new BundleError(errors.slice(0, 5).map((x) => `${x.text}${x.location ? ` (line ${x.location.line}: ${x.location.lineText.trim().slice(0, 100)})` : ""}`).join("; "));
  }
}
