import { asUser, storageFromEnv } from "@prismiq/database";
import { currentUser } from "@/lib/auth";

/** Serves a screenshot only to people who can see its workspace. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user || !/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [row] = await asUser(user.id, (tx) => tx`select storage_key from reference_screenshots where id::text = ${id.toLowerCase()}`);
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(await storageFromEnv().get(row.storage_key)), {
    headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400, immutable", "content-security-policy": "default-src 'none'" },
  });
}
