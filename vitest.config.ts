import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
import WeightedSequencer from "./vitest.sequencer";

export default defineConfig({
  plugins: [react()],
  test: {
    // Engine tests run in node; client/component tests can opt into jsdom with
    // a `// @vitest-environment jsdom` comment at the top of the file.
    environment: "node",
    include: ["tests/unit/**/*.test.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
    passWithNoTests: true,
    // Shards equilibrados por duração medida em vez do sha1 do caminho (#915).
    sequence: { sequencer: WeightedSequencer },
    // No CI o job test não tem Next server: usa os 4 vCPUs em vez do default (cpus-1) (#1226).
    maxWorkers: 4,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@tests": path.resolve(__dirname, "./tests"),
    },
  },
});
