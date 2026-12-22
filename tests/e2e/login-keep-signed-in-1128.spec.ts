import { expect, test, type Page } from "@playwright/test";

// Guest browser: reproduz o bug #1128 (checkbox Keep me signed in sem efeito).
test.use({ storageState: { cookies: [], origins: [] } });

async function authCookies(page: Page) {
  const cookies = await page.context().cookies();
  return cookies.filter(
    (cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"),
  );
}

async function fillValidForm(page: Page, email = "player@riftbound.gg") {
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill("correcthorse");
}

test("unchecked Keep me signed in creates a session cookie that still authenticates", async ({
  page,
}) => {
  await page.goto("/login");
  const keep = page.getByTestId("login-keep-signed-in");
  await expect(keep).toBeChecked();
  await keep.uncheck();
  await expect(keep).not.toBeChecked();

  await fillValidForm(page);
  await page.getByTestId("login-submit").click();
  await expect(page).not.toHaveURL(/\/login/);

  const cookies = await authCookies(page);
  expect(cookies.length).toBeGreaterThan(0);
  for (const cookie of cookies) {
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.expires).toBe(-1);
  }

  await page.goto("/account");
  await expect(page.getByTestId("account-screen")).toContainText("player@riftbound.gg");
  await page.getByTestId("account-sign-out").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  const after = await page.context().cookies();
  expect(after.some((cookie) => cookie.name === "rb-session-only")).toBe(false);
});

test("checked Keep me signed in keeps a persistent cookie", async ({ page }) => {
  await page.goto("/login");
  const keep = page.getByTestId("login-keep-signed-in");
  await expect(keep).toBeChecked();

  await fillValidForm(page);
  await page.getByTestId("login-submit").click();
  await expect(page).not.toHaveURL(/\/login/);

  const cookies = await authCookies(page);
  expect(cookies.length).toBeGreaterThan(0);
  const minimumExpiry = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
  for (const cookie of cookies) {
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.expires).toBeGreaterThan(minimumExpiry);
  }
  const all = await page.context().cookies();
  expect(all.some((cookie) => cookie.name === "rb-session-only")).toBe(false);
});

test("Google sign-in respects unchecked Keep me signed in", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("login-keep-signed-in").uncheck();
  await page.getByTestId("login-google").click();
  await expect(page).not.toHaveURL(/\/login/);

  const cookies = await authCookies(page);
  expect(cookies.length).toBeGreaterThan(0);
  for (const cookie of cookies) {
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.expires).toBe(-1);
  }
});
