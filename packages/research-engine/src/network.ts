import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { AddressInfo } from "node:net";

export class UnsafeAddressError extends Error {}

const blocked = new net.BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(ip, bits, "ipv4");
// Inside the public IPv6 range, these embed or tunnel to other addresses.
for (const [ip, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  blocked.addSubnet(ip, bits, "ipv6");
}
const publicV6 = new net.BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return !blocked.check(ip, "ipv4");
  return net.isIPv6(ip) && publicV6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");
}

export interface NetworkPolicy {
  /** Tests only: "host:port" entries allowed despite not being public. */
  allow?: ReadonlySet<string>;
}

/** Resolves a host and returns the one address to connect to, or throws. */
export async function resolvePublic(host: string, port: number, policy: NetworkPolicy = {}): Promise<string> {
  const bare = host.replace(/^\[|\]$/g, "");
  if (policy.allow?.has(`${bare}:${port}`)) return "127.0.0.1";
  if (port !== 80 && port !== 443) throw new UnsafeAddressError(`Port ${port} is not allowed`);
  const found = net.isIP(bare) ? [{ address: bare }] : await lookup(bare, { all: true });
  // One private answer is enough to refuse: mixed answers are how rebinding works.
  if (!found.length || !found.every((a) => isPublicAddress(a.address))) {
    throw new UnsafeAddressError(`${bare} is not a public address`);
  }
  return found[0]!.address;
}

const portOf = (u: URL) => Number(u.port || (u.protocol === "https:" ? 443 : 80));

export function checkUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new UnsafeAddressError("Only web addresses are allowed");
  if (url.username || url.password) throw new UnsafeAddressError("Addresses with a sign-in are not allowed");
  return url;
}

/** Small GET for robots.txt and the like, held to the same address rules. */
export async function guardedGet(
  raw: string,
  o: { userAgent: string; policy?: NetworkPolicy; maxBytes?: number; timeoutMs?: number },
  redirects = 5,
): Promise<{ status: number; body: string }> {
  const url = checkUrl(raw);
  const address = await resolvePublic(url.hostname, portOf(url), o.policy);
  const res = await new Promise<{ status: number; location?: string; body: string }>((resolve, reject) => {
    const maxBytes = o.maxBytes ?? 512_000;
    const req = (url.protocol === "https:" ? https : http).request(
      {
        host: address, port: portOf(url), path: url.pathname + url.search, agent: false,
        servername: net.isIP(url.hostname) ? undefined : url.hostname,
        headers: { host: url.host, "user-agent": o.userAgent, accept: "text/plain,*/*;q=0.5" },
        signal: AbortSignal.timeout(o.timeoutMs ?? 10_000),
      },
      (r) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () =>
          resolve({ status: r.statusCode ?? 0, location: r.headers.location, body: Buffer.concat(chunks).toString("utf8") });
        r.on("data", (c: Buffer) => {
          if (size < maxBytes) chunks.push(c);
          size += c.length;
          if (size >= maxBytes) {
            done();
            r.destroy();
          }
        });
        r.on("end", done);
        r.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });
  if (res.status >= 300 && res.status < 400 && res.location) {
    if (redirects === 0) throw new Error("Too many redirects");
    return guardedGet(new URL(res.location, url).href, o, redirects - 1);
  }
  return { status: res.status, body: res.body };
}

/**
 * Forward proxy for the research browser. It resolves each host, checks it, and
 * connects to that exact address, so neither a redirect, a subresource nor DNS
 * rebinding can reach this machine or its network.
 */
export async function startGuardProxy(policy: NetworkPolicy = {}): Promise<{ url: string; close: () => Promise<void> }> {
  const sockets = new Set<net.Socket>();
  const server = http.createServer((req, res) => {
    void (async () => {
      const url = checkUrl(req.url ?? "");
      const address = await resolvePublic(url.hostname, portOf(url), policy);
      const headers: http.OutgoingHttpHeaders = { ...req.headers, host: url.host };
      delete headers["proxy-connection"];
      const upstream = http.request(
        { host: address, port: portOf(url), method: req.method, path: url.pathname + url.search, headers, agent: false },
        (r) => {
          res.writeHead(r.statusCode ?? 502, r.headers);
          r.pipe(res);
          r.on("error", () => res.destroy());
        },
      );
      upstream.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
      res.on("close", () => upstream.destroy());
      req.pipe(upstream);
    })().catch(() => res.writeHead(403, { "x-prismiq-refused": "1" }).end());
  });
  server.on("connect", (req, client: net.Socket, head: Buffer) => {
    client.on("error", () => client.destroy());
    void (async () => {
      const target = new URL(`https://${req.url}`);
      const address = await resolvePublic(target.hostname, portOf(target), policy);
      const upstream = net.connect(portOf(target), address, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        upstream.write(head);
        upstream.pipe(client).pipe(upstream);
      });
      upstream.on("error", () => client.destroy());
      upstream.on("close", () => client.destroy());
      client.on("close", () => upstream.destroy());
    })().catch(() => client.end("HTTP/1.1 403 Forbidden\r\n\r\n"));
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((r) => {
        server.close(() => r());
        for (const s of sockets) s.destroy();
      }),
  };
}
