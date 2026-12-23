import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

// What the pure layers (engine, scripts, cards, ai) may not import.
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
    "@/lib/sim/ai",
    "@/lib/sim/ai/*",
    "@/app/*",
  ],
  message:
    "the pure layers (engine, scripts, cards, ai): no React, Next, DB, client, online or ai imports (see CLAUDE.md)",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "dist/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
    "supabase/.temp/**",
  ]),
  // The engine, the card scripts, the card catalog and the bots are pure: no UI, DB, network,
  // clock or randomness. Randomness comes from a seeded RNG (the game state's, or the one the
  // host derives for a bot); time is an input. The ai layer imports itself by relative paths.
  {
    files: [
      "src/lib/sim/engine/**",
      "src/lib/sim/scripts/**",
      "src/lib/sim/cards/**",
      "src/lib/sim/ai/**",
    ],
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
  // The replay timeline (#1364) is pure too; it only reads the client's log formatter.
  {
    files: ["src/lib/sim/replay/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              ...PURE_IMPORTS,
              group: PURE_IMPORTS.group.filter((path) => path !== "@/lib/sim/client/*"),
            },
          ],
        },
      ],
    },
  },
  // The database schema never reaches the browser bundle (#1370): UI code may only read its types.
  {
    files: ["src/app/**", "src/components/**", "src/lib/sim/client/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^@/lib/db|(^|/)lib/db)/schema$",
              allowTypeImports: true,
              message:
                "the schema must not reach the client bundle: put shared constants in a dependency-free module",
            },
          ],
        },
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
