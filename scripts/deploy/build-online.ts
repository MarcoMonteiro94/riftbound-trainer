/**
 * Bundle do servidor online (#995/#1229) com o SHA do commit injetado em
 * tempo de build. `ONLINE_BUILD_SHA` vem do `ARG GIT_SHA` do Dockerfile.online
 * ou do ambiente local; sem ele o servidor reporta `unknown`.
 */

import { build } from "esbuild";

async function main(): Promise<void> {
  const sha = process.env.ONLINE_BUILD_SHA?.trim() || "unknown";
  await build({
    entryPoints: ["src/server/online/main.ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    alias: { "@": "./src" },
    outfile: "dist/online-server.cjs",
    logLevel: "warning",
    define: { __ONLINE_BUILD_SHA__: JSON.stringify(sha) },
  });
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
