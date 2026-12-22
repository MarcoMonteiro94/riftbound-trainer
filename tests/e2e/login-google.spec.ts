/**
 * E2E do login com Google (#1024): fluxo OAuth PKCE real pelo Next contra o
 * mock local do GoTrue (sem rede/segredos), callback `/auth/callback`, sessão
 * httpOnly, `next` seguro, conta free, logout e erros claros sem ecoar detalhes.
 */
import { expect, test, type Page } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 720;

async function sessionCookies(page: Page) {
  const cookies = await page.context().cookies();
  return cookies.filter(
    (cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"),
  );
}

test("Google OAuth signs in through the PKCE callback, keeps next and signs out", async ({
  page,
}) => {
  await page.goto("/login?next=/decks");
  const google = page.getByTestId("login-google");
  await expect(google).toBeEnabled();
  await expect(google).toContainText("Continue with Google");
  await expect(page.getByTestId("login-google-status")).toHaveCount(0);

  await google.click();
  await expect(page).toHaveURL((url) => url.pathname === "/decks");
  await expect(page.getByTestId("site-sidebar")).toBeAttached();

  const cookies = await sessionCookies(page);
  expect(cookies.length).toBeGreaterThan(0);
  for (const cookie of cookies) expect(cookie.httpOnly).toBe(true);
  const allCookies = await page.context().cookies();
  expect(allCookies.some((cookie) => cookie.name.includes("-code-verifier"))).toBe(false);

  if (!isMobile(page)) {
    await expect(page.getByTestId("shell-account")).toContainText("Google Player");
    await expect(page.getByTestId("shell-account")).toContainText("google@riftbound.gg");
  }

  await page.goto("/account");
  const account = page.getByTestId("account-screen");
  await expect(account).toBeVisible();
  await expect(account).toContainText("Google Player");
  await expect(account).toContainText("google@riftbound.gg");
  await expect(page.getByTestId("account-free-badge")).toContainText("Free account");

  await page.getByTestId("account-sign-out").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("account-screen")).toHaveCount(0);
  expect(await sessionCookies(page)).toHaveLength(0);

  await page.goto("/login");
  await expect(page.getByTestId("login-screen")).toBeVisible();
});

test("Google OAuth ignores an external next destination and stays on the site", async ({
  page,
}) => {
  await page.goto("/login?next=https://evil.example/phish");
  await page.getByTestId("login-google").click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  expect(new URL(page.url()).search).toBe("");
});

test("Google OAuth callback errors show clear messages without a guest bypass", async ({
  page,
}) => {
  await page.goto("/auth/callback?next=%2Fonline");
  await expect(page).toHaveURL(/\/login\?authError=missing_code&next=%2Fonline$/);
  const missing = page.getByTestId("login-auth-error");
  await expect(missing).toBeVisible();
  await expect(missing).toHaveAttribute("role", "alert");
  await expect(missing).toContainText("Google sign-in didn't complete.");
  await expect(page.getByTestId("login-guest")).toHaveCount(0);
  await expect(page.getByTestId("login-google")).toBeEnabled();

  await page.goto("/auth/callback?error=access_denied&next=%2Fdecks");
  await expect(page).toHaveURL(/\/login\?authError=cancelled&next=%2Fdecks$/);
  await expect(page.getByTestId("login-auth-error")).toContainText("Google sign-in was cancelled.");

  await page.goto(
    "/auth/callback?error=server_error&error_code=validation_failed&error_description=Unsupported+provider%3A+provider+is+not+enabled",
  );
  await expect(page).toHaveURL(/\/login\?authError=provider_disabled$/);
  await expect(page.getByTestId("login-auth-error")).toContainText(
    "Google sign-in isn't enabled yet",
  );
  await expect(page).not.toHaveURL(/Unsupported|provider\+is\+not\+enabled/);

  await page.goto("/auth/callback?code=expired-code&next=%2Fdecks");
  await expect(page).toHaveURL(/\/login\?authError=expired&next=%2Fdecks$/);
  await expect(page.getByTestId("login-auth-error")).toContainText("Google sign-in expired.");
});
