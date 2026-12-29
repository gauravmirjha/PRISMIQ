import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { serviceSql } from "@prismiq/database";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

const COOKIE = "prismiq_session";
const DAYS = 14;
const PARAMS: ScryptOptions = { N: 2 ** 16, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };

export interface User {
  id: string;
  email: string;
  displayName: string;
}

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, 32, PARAMS, (e, key) => (e ? reject(e) : resolve(key))),
  );
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}.${(await derive(password, salt)).toString("base64")}`;
}
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(".").map((p) => Buffer.from(p, "base64"));
  return timingSafeEqual(await derive(password, salt!), key!);
}
// Checked when the email is unknown, so both cases take the same time.
let decoy: Promise<string> | undefined;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

async function startSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + DAYS * 86_400_000);
  const sql = serviceSql();
  await sql`delete from sessions where expires_at < now()`;
  await sql`insert into sessions (token_hash, user_id, expires_at) values (${hashToken(token)}, ${userId}, ${expires})`;
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", expires,
    secure: (await headers()).get("x-forwarded-proto") === "https",
  });
}

/** Creates the person and their first workspace. False when the email is taken. */
export async function signUp(input: { email: string; name: string; password: string }): Promise<boolean> {
  const hash = await hashPassword(input.password);
  const userId = await serviceSql().begin(async (tx) => {
    const [user] = await tx`insert into users (email, display_name, password_hash)
      values (${input.email}, ${input.name}, ${hash}) on conflict (email) do nothing returning id`;
    if (!user) return null;
    const [ws] = await tx`insert into workspaces (name) values (${`${input.name}'s studio`.slice(0, 120)}) returning id`;
    await tx`insert into workspace_members (workspace_id, user_id, role) values (${ws!.id}, ${user.id}, 'owner')`;
    return user.id as string;
  });
  if (!userId) return false;
  await startSession(userId);
  return true;
}

export async function signIn(email: string, password: string): Promise<"ok" | "wrong" | "locked"> {
  const sql = serviceSql();
  await sql`delete from sign_in_attempts where attempted_at < now() - interval '15 minutes'`;
  // Counted before checking, so parallel guesses cannot slip past the limit.
  await sql`insert into sign_in_attempts (email) values (${email})`;
  const [tries] = await sql`select count(*)::int as n from sign_in_attempts where email = ${email}`;
  if (tries!.n > 10) return "locked";
  const [user] = await sql`select id, password_hash from users where email = ${email}`;
  const stored = user?.password_hash ?? (await (decoy ??= hashPassword(randomBytes(16).toString("hex"))));
  const matches = await verifyPassword(password, stored);
  if (!user || !matches) return "wrong";
  await sql`delete from sign_in_attempts where email = ${email}`;
  await startSession(user.id);
  return "ok";
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await serviceSql()`delete from sessions where token_hash = ${hashToken(token)}`;
  jar.delete(COOKIE);
}

export const currentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await serviceSql()`select u.id, u.email, u.display_name from sessions s join users u on u.id = s.user_id
    where s.token_hash = ${hashToken(token)} and s.expires_at > now()`;
  return row ? { id: row.id, email: row.email, displayName: row.display_name } : null;
});

export async function requireUser(): Promise<User> {
  return (await currentUser()) ?? redirect("/sign-in");
}
