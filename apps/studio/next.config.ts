import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const root = path.resolve(import.meta.dirname, "../..");
const envFile = path.join(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const dev = process.env.NODE_ENV === "development";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  // Set STUDIO_DIST=.next/check to build and test beside a studio that is running, without touching its files.
  distDir: process.env.STUDIO_DIST || ".next",
  turbopack: { root },
  outputFileTracingRoot: root,
  transpilePackages: ["@prismiq/schemas", "@prismiq/database", "@prismiq/model-providers", "@prismiq/workflow-engine", "@prismiq/agent-core"],
  serverExternalPackages: ["postgres"],
  poweredByHeader: false,
  typedRoutes: false,
  headers: async () => [
    {
      // Generated pages send their own, stricter rules: see app/sites.
      source: "/((?!sites/|styles/).*)",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
    {
      // The style templates bring their own rules in the page. The sandbox keeps them apart from the studio.
      source: "/styles/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "sandbox allow-scripts; frame-ancestors 'self'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    },
  ],
};
export default config;
