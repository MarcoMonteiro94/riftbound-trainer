import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const SHELL_CACHE = "riftbound-shell-v3";
const AUTH_ROOT_PATH = "/__auth_shell__";
const PLAYER_EMAIL = "player@riftbound.gg";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __RIFTBOUND_E2E_SW__?: boolean }).__RIFTBOUND_E2E_SW__ = true;
  });
});

async function mockArtOrigin(context: BrowserContext) {
  await context.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

async function waitForServiceWorker(page: Page): Promise<void> {
  await page.waitForFunction(async () => {
    if (!("serviceWorker" in navigator)) return false;
    const registration = await navigator.serviceWorker.ready;
    return (
      registration.active?.state === "activated" && navigator.serviceWorker.controller !== null
    );
  });
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

async function settlePage(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelectorAll("[hidden] [data-testid]").length === 0),
    )
    .toBe(true);
}

async function waitForProtectedShell(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async (cacheName) => {
          const cache = await caches.open(cacheName);
          return (await cache.match(`${location.origin}/play`)) !== undefined;
        }, SHELL_CACHE),
      { timeout: 15_000 },
    )
    .toBe(true);
}

async function waitForProtectedShellCleared(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          async ({ cacheName, authRootPath }) => {
            const names = await caches.keys();
            if (!names.includes(cacheName)) return true;
            const cache = await caches.open(cacheName);
            const keys = await cache.keys();
            return !keys.some((key) => {
              const url = new URL(typeof key === "string" ? key : key.url);
              return url.pathname === "/play" || url.pathname === authRootPath;
            });
          },
          { cacheName: SHELL_CACHE, authRootPath: AUTH_ROOT_PATH },
        ),
      { timeout: 15_000 },
    )
    .toBe(true);
}

async function shellLeaksSignedInRoot(page: Page): Promise<string[]> {
  return page.evaluate(async (email) => {
    const origin = location.origin;
    const names = await caches.keys();
    const found: string[] = [];
    for (const name of names) {
      if (!name.startsWith("riftbound-shell-")) continue;
      const cache = await caches.open(name);
      for (const key of await cache.keys()) {
        const url = new URL(typeof key === "string" ? key : key.url);
        if (url.origin !== origin) continue;
        const response = await cache.match(key);
        if (!response) continue;
        const text = await response.clone().text();
        if (text.includes(email) || text.includes("shell-account")) found.push(url.href);
      }
    }
    return found;
  }, PLAYER_EMAIL);
}

test("sign out clears the signed-in root cache and offline / shows the public landing", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await mockArtOrigin(context);
  await page.goto("/play", { waitUntil: "networkidle" });
  await waitForServiceWorker(page);
  await expect(page.getByTestId("shell-account")).toContainText(PLAYER_EMAIL);
  await waitForProtectedShell(page);

  const desktopSignOut = page.getByTestId("shell-sign-out");
  if (await desktopSignOut.isVisible().catch(() => false)) {
    await desktopSignOut.click();
  } else {
    await page.goto("/account");
    await expect(page.getByTestId("account-screen")).toBeVisible();
    await page.getByTestId("account-sign-out").click();
  }
  await expect(page.getByTestId("public-landing")).toBeVisible({ timeout: 15_000 });
  await waitForProtectedShellCleared(page);
  await expect(page.getByTestId("shell-account")).toHaveCount(0);
  expect(await shellLeaksSignedInRoot(page)).toEqual([]);

  await context.setOffline(true);
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 15_000 });
  await settlePage(page);
  await expect(page.getByTestId("public-landing")).toBeVisible();
  await expect(page.getByTestId("public-landing-hero")).toBeVisible();
  await expect(page.getByTestId("shell-account")).toHaveCount(0);
  await expect(page.getByTestId("landing-hero")).toHaveCount(0);
  await expect(page.getByTestId("shell-sign-out")).toHaveCount(0);
  expect(
    await page.evaluate((email) => document.body.innerText.includes(email), PLAYER_EMAIL),
  ).toBe(false);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  expect(await shellLeaksSignedInRoot(page)).toEqual([]);
});

test.describe("guest install", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a later sign-in never serves the guest landing offline at /", async ({ page, context }) => {
    test.setTimeout(120_000);
    await mockArtOrigin(context);
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByTestId("public-landing")).toBeVisible();
    await waitForServiceWorker(page);

    await page.getByTestId("landing-header-sign-in").click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByTestId("login-email").fill(PLAYER_EMAIL);
    await page.getByTestId("login-password").fill("correcthorse");
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("landing-hero")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("public-landing")).toHaveCount(0);
    await waitForProtectedShell(page);

    await context.setOffline(true);
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 15_000 });
    await settlePage(page);
    await expect(page.getByTestId("landing-hero")).toBeVisible();
    await expect(page.getByTestId("public-landing")).toHaveCount(0);
    await expect(page.getByTestId("shell-account")).toContainText(PLAYER_EMAIL);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});
