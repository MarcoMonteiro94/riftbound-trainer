import { defineConfig, devices } from "@playwright/test";
import {
  AUTH_STATE_PATH,
  E2E_BETA_ALLOWLIST,
  E2E_BETA_CUTOFF,
  MOCK_SUPABASE_ANON_KEY,
  MOCK_SUPABASE_PORT,
  MOCK_SUPABASE_SECRET_KEY,
  MOCK_SUPABASE_URL,
  ONLINE_E2E_WORKERS,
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
// Provas de jogo real de carta, regra e bot são viewport-neutras: rodam no desktop
// uma vez e não se repetem no celular (#1226). No celular continuam os fluxos de
// toque, layout, preview e overlay (mobile-preview, battlefield-preview,
// hand-layout, decision-sheet, issue-914, etc.).
const mobileRealPlayDuplicates =
  /real-play[\\/](?:abandoned-hall|annie-runes|attached-unit-gear-move-1165|auto-resolve-1285|bot-block-target-825|bot-combat-spell-1474|bot-no-suicide-824|card-art-842|card-art-880|choose-player-bot-836|choose-runes-1443|equipment-bot-822|fallen-feline-1372|falling-star|gear-might|guardian-angel|hextech-gauntlets|hidden|hwei-brooding-painter-1176|import-rune-pool|issue-826-bot-spells|issue-827-swap-combat|issue-923-stunned-combat-damage|issue-1247-unit-gear|jagged-cutlass|kato-the-arm|legend-ability-823|legend-empower|meta-top-cards|order-source-1138|recall-attachments-1137|rematch|sand-soldier-token-865|soul-sword-level3|token-banish-829|tryndamere-ganking|undo-resume-auto|weaponmaster-no-cost|weaponmaster)\.spec\.ts$/;
// Specs de smoke sem diferença de layout/interação entre desktop e celular rodam uma vez
// no desktop (#1226). Ficam de fora os que medem viewports, toque, hover, overlays, PWA
// e o modal de Trash; quem mede layout/overflow em 390x844 continua no projeto mobile.
const MOBILE_SMOKE_VIEWPORT_NEUTRAL = [
  "accelerate",
  "auth-gating-1042",
  "baron-nashor-780",
  "bot-focus-749",
  "bot-naming-759",
  "bot-naming-785",
  "card-count",
  "card-library-keywords-883",
  "card-main-print-884",
  "card-set-rftb-888",
  "cosmetics-cache-1179",
  "decision-prompts",
  "deck-editor-errors-815",
  "deck-flow",
  "deck-import",
  "deck-legend-887",
  "decks-same-set",
  "difficulty",
  "equip-damage-764",
  "equipment",
  "falling-star",
  "feedback-1263",
  "guardian-angel",
  "hide-card",
  "irelia-discount",
  "login-wall-1307",
  "leaderboard",
  "legend-ability",
  "legion",
  "log-paid-732",
  "login-keep-signed-in-1128",
  "match-persistence",
  "me-stats-1100",
  "move-combat",
  "mulligan-1030",
  "offline-deck-snapshot-1122",
  "offline-intercept-1182",
  "offline-update-multitab-1181",
  "play-champion",
  "play-from-trash",
  "play-hub-setup-816",
  "play-hub-thumbs",
  "radiance",
  "replay-storage-1364",
  "repro-hunt-r3",
  "response-completeness",
  "rune-payment",
  "session-expired-1169",
  "setup-606",
  "shell-819",
  "smoke",
  "stats",
  "stats-seed-1049",
  "theme",
  "trigger-lines-748",
  "ui-text-773",
  "you-stats",
];
const mobileSmokeDuplicates = new RegExp(
  `[\\\\/]e2e[\\\\/](?:${MOBILE_SMOKE_VIEWPORT_NEUTRAL.join("|")})\\.spec\\.ts$`,
);
// Spec de real-play que só roda no desktop declara isso no nome (`<nome>.desktop.spec.ts`);
// o projeto mobile ignora todos com esta regra única (#1395).
const desktopOnlySpec = /\.desktop\.spec\.ts$/;
const mobileSkip = [
  ...skip,
  /real-play[\\/]hidden-battlefield-1387/,
  mobileRealPlayDuplicates,
  /real-play[\\/]auto-resolve-hold-1296/,
  /real-play[\\/]trigger-deflect-1388/,
  mobileSmokeDuplicates,
  desktopOnlySpec,
];
// Specs are independent (unique deck names in the shared Postgres, local drafts per browser context)
// and `fullyParallel` is on: CI runners have 4 vCPU, so leave one for the Next server and run 3
// workers instead of serializing (#882).
const mockSupabasePort = MOCK_SUPABASE_PORT;
const mockSupabaseUrl = MOCK_SUPABASE_URL;
const ciWorkers = Number(process.env.E2E_WORKERS ?? 3) || 3;
// Cada worker online sobe o seu servidor (porta 3001+índice) e usa contas próprias (#1226).
const onlineWorkers = ONLINE_E2E_WORKERS;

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
  // Falha com relatório antes de o job do CI (12 min) morrer sem nenhum.
  globalTimeout: process.env.CI && !online && !realPlay && !property ? 9 * 60_000 : 0,
  reporter: process.env.CI
    ? [["list"], ["github"], ["html", { open: "never" }]]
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
      testIgnore: mobileSkip,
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
          env: {
            MOCK_SUPABASE_PORT: String(mockSupabasePort),
            SUPABASE_SECRET_KEY: MOCK_SUPABASE_SECRET_KEY,
          },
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
            // Invites (#1320): server-only secret for the mock GoTrue admin API.
            SUPABASE_SECRET_KEY: MOCK_SUPABASE_SECRET_KEY,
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
