import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { bundleScript } from "@prismiq/site-kit/bundle";
import { pageHead, pagePath, type FontName, type SiteBundle, type SitePlan } from "@prismiq/schemas";

const require = createRequire(import.meta.url);
export async function fontFace(name: FontName): Promise<string> {
  const slug = name.toLowerCase().replaceAll(" ", "-");
  const bytes = await readFile(require.resolve(`@fontsource-variable/${slug}/files/${slug}-latin-wght-normal.woff2`));
  return `@font-face{font-family:"${name} Variable";src:url(data:font/woff2;base64,${bytes.toString("base64")}) format("woff2");font-weight:100 900;font-display:swap}`;
}
const sha = (s: string) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Turns what the builder wrote into complete pages. Each is one file that opens with a double
 * click. Its own security rules allow no outside request, and no script but the one built here.
 */
export async function assembleSite(b: SiteBundle, plan: SitePlan, pictures: ReadonlyMap<string, Uint8Array> = new Map()): Promise<{ pageId: string; name: string; path: string; html: string }[]> {
  const { display, text } = plan.direction.concept.tokens.type;
  const fonts = (await Promise.all([...new Set([display, text])].map(fontFace))).join("");

  const urls = new Map([...pictures].map(([id, bytes]) => [id, `data:image/webp;base64,${Buffer.from(bytes).toString("base64")}`]));
  const inline = (s: string) => s.replace(/picture:([a-z0-9-]+)/g, (whole, id: string) => urls.get(id) ?? whole);
  const css = inline(b.css), { language } = plan.place;
  const direction = (new Intl.Locale(language) as Intl.Locale & { getTextInfo(): { direction: string } }).getTextInfo().direction === "rtl" ? ' dir="rtl"' : "";

  return Promise.all(plan.ux.sitemap.map(async (entry) => {
    const { slug } = plan.seo.pages.find((p) => p.pageId === entry.id)!;
    const depth = slug.split("/").filter(Boolean).length;
    // Relative addresses, so the site works from a folder as well as a server.
    const local = (html: string) => html.replace(/(\bhref\s*=\s*)(["'])(\/[^"']*)\2/gi, (_, attribute: string, q: string, href: string) => {
      const [to, anchor] = href.split("#");
      const current = to === slug && !anchor ? ' aria-current="page"' : "";
      return `${attribute}${q}${"../".repeat(depth)}${pagePath(to!)}${anchor ? `#${anchor}` : ""}${q}${current}`;
    });
    const head = pageHead(plan.seo, entry.id, plan.name, plan.place);
    const data = [...head.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => sha(m[1]!));
    const js = b.js.trim();
    const scene = b.scenes?.find((s) => s.pageId === entry.id), code = scene ? await bundleScript(scene.js) : "";
    const scripts = [...data, ...(js ? [sha(js)] : []), ...(code ? [sha(code)] : [])].join(" ") || "'none'";
    const policy = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; script-src ${scripts}; base-uri 'none'; form-action 'none'`;
    const main = b.pages.find((p) => p.pageId === entry.id)!.main;
    return {
      pageId: entry.id, name: entry.name, path: pagePath(slug),
      html: `<!doctype html>\n<html lang="${language}"${direction}>\n<head>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${escape(policy)}">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n${head}\n<style>${fonts}\n${css}</style>\n</head>\n<body data-page="${escape(entry.id)}">\n${inline(local(b.header))}\n<main id="main">\n${inline(local(main))}\n</main>\n${inline(local(b.footer))}\n${js ? `<script>${js}</script>\n` : ""}${code ? `<script>${code}</script>\n` : ""}</body>\n</html>\n`,
    };
  }));
}
