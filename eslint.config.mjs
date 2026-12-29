import next from "eslint-config-next";
import typescript from "eslint-config-next/typescript";

export default [
  { ignores: ["**/.next/**", "**/node_modules/**", ".data/**", "**/next-env.d.ts", "packages/research-engine/src/extract-page.js", "output/**"] },
  ...next,
  ...typescript,
  { settings: { next: { rootDir: "apps/studio" }, react: { version: "19.3" } } },
];
