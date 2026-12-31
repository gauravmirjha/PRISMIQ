import { asUser, storageFromEnv } from "@prismiq/database";
import type { BuiltSite } from "@prismiq/schemas";
import { currentUser } from "@/lib/auth";

/**
 * Shows a generated page to people who can see its project. "sandbox" gives the page an origin of
 * its own, so its script can never read the studio's cookies or act as the person viewing it.
 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string; path: string[] }> }) {
  const { id, path } = await params;
  const user = await currentUser();
  if (!user || !/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [row] = await asUser(user.id, (tx) => tx<{ content: BuiltSite }[]>`select content from artifacts where id::text = ${id.toLowerCase()} and kind = 'site'`);
  const wanted = path.join("/"), page = [...(row?.content.pages ?? []), ...(row?.content.files ?? [])].find((p) => p.path === wanted);
  if (!page) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(await storageFromEnv().get(page.key)), {
    headers: {
      "content-type": `${wanted.endsWith(".txt") ? "text/plain" : wanted.endsWith(".xml") ? "application/xml" : "text/html"}; charset=utf-8`, "cache-control": "private, max-age=3600", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox allow-scripts; frame-ancestors 'self'",
    },
  });
}
