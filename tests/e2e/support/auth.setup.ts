import fs from "node:fs";
import path from "node:path";
import { expect, test as setup } from "@playwright/test";
import {
  ALLOWLISTED_AUTH_STATE_PATH,
  AUTH_STATE_PATH,
  AUTH_STATE_PATHS,
  E2E_ALLOWLISTED_EMAIL,
  E2E_EXTRA_ACCOUNTS,
  E2E_ONLINE_ACCOUNT_OFFSET,
  E2E_NON_BETA_EMAIL,
  E2E_PLAYER_EMAIL,
  E2E_PLAYER_PASSWORD,
  NON_BETA_AUTH_STATE_PATH,
} from "./auth-state";

setup.use({ storageState: { cookies: [], origins: [] } });

const ACCOUNTS = [
  { email: E2E_PLAYER_EMAIL, password: E2E_PLAYER_PASSWORD, statePath: AUTH_STATE_PATH },
  ...E2E_EXTRA_ACCOUNTS.filter(
    (_, index) => index < E2E_ONLINE_ACCOUNT_OFFSET || process.env.E2E_ONLINE === "1",
  ).map((account) => {
    const index = E2E_EXTRA_ACCOUNTS.indexOf(account);
    return {
      email: account.email,
      password: account.password,
      statePath: AUTH_STATE_PATHS[index + 1]!,
    };
  }),
  { email: E2E_NON_BETA_EMAIL, password: E2E_PLAYER_PASSWORD, statePath: NON_BETA_AUTH_STATE_PATH },
  {
    email: E2E_ALLOWLISTED_EMAIL,
    password: E2E_PLAYER_PASSWORD,
    statePath: ALLOWLISTED_AUTH_STATE_PATH,
  },
];

setup("sign in the E2E test accounts through the real login flow", async ({ page }) => {
  setup.setTimeout(120_000);
  for (const account of ACCOUNTS) {
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByTestId("login-email").fill(account.email);
    await page.getByTestId("login-password").fill(account.password);
    await page.getByTestId("login-submit").click();
    await expect(page).not.toHaveURL(/\/login/);
    await expect
      .poll(async () =>
        (await page.context().cookies()).some(
          (cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"),
        ),
      )
      .toBe(true);
    const state = await page.context().storageState();
    fs.mkdirSync(path.dirname(account.statePath), { recursive: true });
    fs.writeFileSync(account.statePath, `${JSON.stringify(state, null, 2)}\n`);
  }
});
