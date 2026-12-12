import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

// What the pure layers (engine, scripts) may not import.
const PURE_IMPORTS = {
  group: [
    "react",
    "react-dom",
    "next",
    "next/*",
    "@supabase/*",
    "drizzle-orm",
    "drizzle-orm/*",
    "postgres",
    "@/lib/db/*",
    "@/lib/sim/client/*",
    "@/lib/sim/online/*",
    "@/app/*",
  ],
  message: "the engine is pure: no React, Next, DB, client or online imports (see CLAUDE.md)",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
    "supabase/.temp/**",
  ]),
  // The engine, the card scripts and the card catalog are pure: no UI, DB, network, clock or
  // randomness. Randomness comes from the seeded RNG in the game state; time is an input.
  {
    files: ["src/lib/sim/engine/**", "src/lib/sim/scripts/**", "src/lib/sim/cards/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [PURE_IMPORTS] }],
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "use the seeded RNG in the game state" },
        { object: "Date", property: "now", message: "no clock in the engine: pass time in" },
        {
          object: "performance",
          property: "now",
          message: "no clock in the engine: pass time in",
        },
      ],
      "no-restricted-globals": [
        "error",
        ...["Date", "crypto", "fetch", "localStorage", "sessionStorage", "window", "document"].map(
          (name) => ({
            name,
            message: "the engine is pure: no clock, crypto, network or browser globals",
          }),
        ),
      ],
    },
  },
  // Dependencies only go down: scripts import the engine, never the other way round.
  {
    files: ["src/lib/sim/engine/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            PURE_IMPORTS,
            {
              regex: "(^@/lib/sim/scripts|(^|/)scripts)(/|$)",
              message: "the engine does not import the card scripts: scripts import the engine",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
