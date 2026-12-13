import { defineConfig } from "vitest/config";
import path from "node:path";

/** Projeto separado: testes de integração contra `DATABASE_URL` (`pnpm test:db`). */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/db/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@tests": path.resolve(__dirname, "./tests"),
    },
  },
});
