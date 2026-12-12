import { defineConfig, devices } from "@playwright/test";

/**
 * `E2E_BASE_URL` points the suite at a server that is already running; nothing
 * is started then. Otherwise Playwright serves the production build
 * (`pnpm build` first) on port 3100 so it never clashes with `pnpm dev`.
 */
const customBaseURL = process.env.E2E_BASE_URL;
const port = 3100;
const baseURL = customBaseURL ?? `http://localhost:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  // Every spec runs on both: the board is first-class on laptop and phone.
  // Both use Chromium (the only browser CI installs); mobile is a Pixel 7 at 390x844.
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "mobile",
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: customBaseURL
    ? undefined
    : {
        command: `pnpm start --port ${port}`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
        // Turns on the dev-only pages (/dev/table) the specs render, read per request.
        env: { NEXT_PUBLIC_E2E: "1" },
      },
});
