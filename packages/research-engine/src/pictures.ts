import sharp from "sharp";
import { z } from "zod";

/** A picture anyone may use, with where it came from. */
export interface FoundPicture {
  title: string;
  author: string;
  license: "CC0" | "Public domain";
  page: string;
  url: string;
  width: number;
  height: number;
}
const AGENT = { "user-agent": "design-studio-tool/1.0" };
const plain = (s: unknown) => String(s ?? "").replace(/<[^>]*>/g, " ").replace(/&\w+;/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
const HOSTS = /^(upload\.wikimedia\.org|openaccess-cdn\.clevelandart\.org)$/;

async function answer(url: string, signal: AbortSignal): Promise<unknown> {
  const r = await fetch(url, { headers: AGENT, signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const commons = z.object({ error: z.object({ code: z.string(), info: z.string() }).optional(), query: z.object({ pages: z.record(z.string(), z.object({
  title: z.string(), index: z.number().default(99),
  imageinfo: z.array(z.object({ thumburl: z.string().optional(), url: z.string(), descriptionurl: z.string(), width: z.number(), height: z.number(), mime: z.string(), extmetadata: z.record(z.string(), z.object({ value: z.unknown() })).default({}) })).default([]),
})) }).optional() });
const cleveland = z.object({ data: z.array(z.object({
  title: z.string(), url: z.string(), share_license_status: z.string(), creators: z.array(z.object({ description: z.string().nullish() })).default([]),
  images: z.object({ print: z.object({ url: z.string(), width: z.coerce.number(), height: z.coerce.number() }).nullish() }).nullish(),
})) });

/** Looks for photographs or old prints that carry no licence conditions. Neither service needs a key. */
export async function findPictures(query: string, kind: "photograph" | "print", signal: AbortSignal): Promise<FoundPicture[]> {
  if (kind === "print") {
    const found = cleveland.parse(await answer(`https://openaccess-api.clevelandart.org/api/artworks/?q=${encodeURIComponent(query)}&cc0=1&has_image=1&type=Print&limit=8`, signal));
    return found.data.filter((a) => a.share_license_status === "CC0" && a.images?.print).map((a) => ({
      title: plain(a.title), author: plain(a.creators[0]?.description), license: "CC0", page: a.url, ...a.images!.print!,
    }));
  }
  const q = new URLSearchParams({
    action: "query", format: "json", generator: "search", gsrnamespace: "6", gsrlimit: "12", gsrsearch: `${query} filetype:bitmap haslicense:unrestricted filew:>1600`,
    prop: "imageinfo", iiprop: "url|extmetadata|size|mime", iiurlwidth: "1920", iiextmetadatafilter: "LicenseShortName|Artist|ImageDescription",
  });
  let found;
  for (let i = 0; ; i++) {
    found = commons.parse(await answer(`https://commons.wikimedia.org/w/api.php?${q}`, signal));
    if (!found.error) break;
    // It says so plainly when it is overloaded. Wait, and never press on.
    if (i === 3 || !/busy|maxlag|ratelimited/.test(found.error.code)) throw new Error(found.error.info);
    await new Promise((r) => setTimeout(r, 4000 * (i + 1)));
  }
  return Object.values(found.query?.pages ?? {}).sort((a, b) => a.index - b.index).flatMap((p) => {
    const i = p.imageinfo[0], license = plain(i?.extmetadata.LicenseShortName?.value);
    // The search filter is a hint; the file's own licence decides.
    const free = /^cc0/i.test(license) ? "CC0" as const : /^public domain/i.test(license) ? "Public domain" as const : null;
    if (!i?.thumburl || !free || i.mime !== "image/jpeg") return [];
    return [{ title: plain(p.title.replace(/^File:|\.\w+$/g, "")), author: plain(i.extmetadata.Artist?.value), license: free, page: i.descriptionurl, url: i.thumburl, width: i.width, height: i.height }];
  });
}

/** Downloads one picture and makes two sizes: one to judge, one to publish. */
export async function fetchPicture(p: FoundPicture, signal: AbortSignal): Promise<{ thumb: Uint8Array; full: Uint8Array; width: number; height: number }> {
  if (!HOSTS.test(new URL(p.url).hostname) || !p.url.startsWith("https://")) throw new Error(`${p.url} is not on a known picture server`);
  const r = await fetch(p.url, { headers: AGENT, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const bytes = Buffer.from(await r.arrayBuffer());
  if (bytes.length > 30_000_000) throw new Error("The file is too large");
  const image = sharp(bytes, { limitInputPixels: 80_000_000 }).rotate();
  const [thumb, full] = await Promise.all([
    image.clone().resize({ width: 640, height: 640, fit: "inside" }).webp({ quality: 70 }).toBuffer(),
    image.clone().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 64 }).toBuffer({ resolveWithObject: true }),
  ]);
  return { thumb, full: full.data, width: full.info.width, height: full.info.height };
}
