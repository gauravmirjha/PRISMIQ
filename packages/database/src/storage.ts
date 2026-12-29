import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Object storage for large files. Swap in Supabase Storage behind this interface. */
export interface ObjectStorage {
  put(key: string, body: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(keys: string[]): Promise<void>;
}

export class LocalStorage implements ObjectStorage {
  private readonly root: string;
  constructor(root: string) {
    this.root = path.resolve(root);
  }
  private resolve(key: string): string {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Storage key escapes the storage folder");
    return full;
  }
  async put(key: string, body: Uint8Array): Promise<void> {
    const file = this.resolve(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
  }
  async get(key: string): Promise<Uint8Array> {
    return readFile(this.resolve(key));
  }
  async remove(keys: string[]): Promise<void> {
    await Promise.all(keys.map((key) => rm(this.resolve(key), { force: true })));
  }
}

/** Private Supabase Storage bucket, reached only from the server with the secret key. */
export class SupabaseStorage implements ObjectStorage {
  private readonly base: string;
  private readonly key: string;
  private readonly bucket: string;
  constructor(url: string, key: string, bucket = "prismiq") {
    this.base = `${url.replace(/\/$/, "")}/storage/v1`;
    this.key = key;
    this.bucket = bucket;
  }
  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    return fetch(`${this.base}/${path}`, {
      ...init, signal: AbortSignal.timeout(30_000), headers: { ...init.headers, apikey: this.key },
    });
  }
  private object(key: string): string {
    return `object/${this.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }
  async ensureBucket(): Promise<void> {
    const found = await this.request(`bucket/${this.bucket}`);
    if (found.ok) {
      if (((await found.json()) as { public: boolean }).public) throw new Error(`The "${this.bucket}" bucket is public. Make it private.`);
      return;
    }
    const made = await this.request("bucket", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: this.bucket, name: this.bucket, public: false }),
    });
    if (!made.ok) throw new Error(`Could not create the storage bucket: HTTP ${made.status} ${await made.text()}`);
  }
  async put(key: string, body: Uint8Array): Promise<void> {
    const res = await this.request(this.object(key), {
      method: "POST", body: new Uint8Array(body), headers: { "content-type": "image/jpeg", "x-upsert": "true" },
    });
    if (!res.ok) throw new Error(`Could not save a file: HTTP ${res.status}`);
  }
  async get(key: string): Promise<Uint8Array> {
    const res = await this.request(this.object(key));
    if (!res.ok) throw new Error(`Could not read a file: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }
  async remove(keys: string[]): Promise<void> {
    if (!keys.length) return;
    const res = await this.request(`object/${this.bucket}`, {
      method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ prefixes: keys }),
    });
    if (!res.ok) throw new Error(`Could not delete files: HTTP ${res.status}`);
  }
}

export function storageFromEnv(): ObjectStorage {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY, STORAGE_DIR } = process.env;
  if (SUPABASE_URL && SUPABASE_SECRET_KEY) return new SupabaseStorage(SUPABASE_URL, SUPABASE_SECRET_KEY);
  if (!STORAGE_DIR) throw new Error('STORAGE_DIR is not set. Run "pnpm run setup" to create .env.');
  return new LocalStorage(STORAGE_DIR);
}
