import { defineConfig, devices } from "@playwright/test";
import {
  AUTH_STATE_PATH,
  E2E_BETA_ALLOWLIST,
  E2E_BETA_CUTOFF,
  MOCK_SUPABASE_ANON_KEY,
  MOCK_SUPABASE_PORT,
  MOCK_SUPABASE_URL,
} from "./tests/e2e/support/auth-state";

/**
 * `E2E_BASE_URL` points the suite at a server that is already running; nothing
 * is started then. Otherwise Playwright serves the production build
 * (`pnpm build` first) on port 3100 so it never clashes with `pnpm dev`.
 */
const customBaseURL = process.env.E2E_BASE_URL;
const port = Number(process.env.E2E_APP_PORT ?? 3100) || 3100;
const baseURL = customBaseURL ?? `http://localhost:${port}`;
const noDbPort = Number(process.env.E2E_NO_DB_PORT ?? 3101) || 3101;
const noDbBaseURL = process.env.E2E_NO_DB_BASE_URL ?? `http://localhost:${noDbPort}`;
const noDbSpec = /decks-unavailable\.spec\.ts/;
// Cenários de jogo real (#778) rodam em job próprio (E2E_REAL_PLAY=1, `pnpm test:e2e:real`).
const realPlaySpec = /real-play[\\/].*\.spec\.ts/;
const realPlay = process.env.E2E_REAL_PLAY === "1";
// Testes de propriedade da UI (#782): job próprio (E2E_PROPERTY=1, `pnpm test:e2e:property`).
const propertySpec = /e2e[\\/]property[\\/].*\.spec\.ts/;
const property = process.env.E2E_PROPERTY === "1";
// E2E online (F7 I2): projeto próprio com E2E_ONLINE=1 (`pnpm test:e2e:online`).
const onlineSpec = /e2e[\\/]online[\\/].*\.spec\.ts/;
const online = process.env.E2E_ONLINE === "1";
const skip = [
  noDbSpec,
  onlineSpec,
  ...(property ? [realPlaySpec] : realPlay ? [propertySpec] : [realPlaySpec, propertySpec]),
];
// Specs are independent (unique deck names in the shared Postgres, local drafts per browser context)
// and `fullyParallel` is on: CI runners have 4 vCPU, so leave one for the Next server and run 3
// workers instead of serializing (#882).
const mockSupabasePort = MOCK_SUPABASE_PORT;
const mockSupabaseUrl = MOCK_SUPABASE_URL;
const ciWorkers = Number(process.env.E2E_WORKERS ?? 3) || 3;
const onlineWorkers = 1;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Real-play matches from the hand can pass 30s on a busy parallel CI runner (#882).
  timeout: 90_000,
  // Real play is deterministic (seed + fixed deck): a retry would only hide a flaky proof.
  retries: process.env.CI && !realPlay && !property ? 2 : 0,
  // The online suite's fixture owns fixed port 3001, so it stays serial.
  workers: online ? onlineWorkers : process.env.CI ? ciWorkers : undefined,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "on-first-retry",
    storageState: AUTH_STATE_PATH,
  },
  // Every spec runs on both: the board is first-class on laptop and phone.
  // Both use Chromium (the only browser CI installs); mobile is a Pixel 7 at 390x844.
  projects: [
    {
      name: "auth",
      testMatch: /support\/auth\.setup\.ts/,
    },
    {
      name: "desktop",
      dependencies: ["auth"],
      testIgnore: skip,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "mobile",
      dependencies: ["auth"],
      testIgnore: skip,
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
      },
    },
    ...(online
      ? [
          {
            name: "online",
            dependencies: ["auth"],
            testMatch: onlineSpec,
            use: {
              ...devices["Desktop Chrome"],
              viewport: { width: 1440, height: 900 },
            },
          },
        ]
      : []),
    ...(customBaseURL
      ? []
      : [
          {
            name: "no-db",
            dependencies: ["auth"],
            testMatch: noDbSpec,
            use: {
              ...devices["Desktop Chrome"],
              baseURL: noDbBaseURL,
              viewport: { width: 1440, height: 900 },
            },
          },
        ]),
  ],
  webServer: customBaseURL
    ? undefined
    : [
        {
          command: `pnpm exec tsx tests/e2e/support/mock-supabase.ts`,
          url: `${mockSupabaseUrl}/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
          env: { MOCK_SUPABASE_PORT: String(mockSupabasePort) },
        },
        {
          command: `pnpm start --port ${port}`,
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
          // Turns on the dev-only pages (/dev/table) the specs render, read per request.
          // Runtime auth env points to the local mock GoTrue; the build needs no keys.
          env: {
            NEXT_PUBLIC_E2E: "1",
            NEXT_PUBLIC_SUPABASE_URL: mockSupabaseUrl,
            NEXT_PUBLIC_SUPABASE_ANON_KEY: MOCK_SUPABASE_ANON_KEY,
            BETA_ACCESS_CUTOFF: E2E_BETA_CUTOFF,
            BETA_ALLOWLIST_EMAILS: E2E_BETA_ALLOWLIST,
            // Feedback (#1210): player@riftbound.gg is the admin account in E2E;
            // GitHub issue creation talks to the local mock endpoint.
            ADMIN_EMAILS: "player@riftbound.gg",
            GITHUB_TOKEN: "test-github-token",
            GITHUB_REPO: "test/repo",
            GITHUB_API_URL: `${mockSupabaseUrl}/github`,
          },
        },
        {
          command: `pnpm start --port ${noDbPort}`,
          url: noDbBaseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
          // A second server without a database, for the honest persistence states.
          env: {
            NEXT_PUBLIC_E2E: "1",
            DATABASE_URL: "",
            NEXT_PUBLIC_SUPABASE_URL: mockSupabaseUrl,
            NEXT_PUBLIC_SUPABASE_ANON_KEY: MOCK_SUPABASE_ANON_KEY,
            BETA_ACCESS_CUTOFF: E2E_BETA_CUTOFF,
            BETA_ALLOWLIST_EMAILS: E2E_BETA_ALLOWLIST,
          },
        },
      ],
});
