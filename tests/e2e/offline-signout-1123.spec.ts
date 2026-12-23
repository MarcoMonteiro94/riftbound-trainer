import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { dismissFirstTimeNotice } from "./support/play";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const SHELL_CACHE = "riftbound-shell-v3";
const AUTH_ROOT_PATH = "/__auth_shell__";
const PLAYER_EMAIL = "player@riftbound.gg";
const OFFLINE_SIGN_OUT_ERROR =
  "You're offline. Connect to the internet to sign out — you're still signed in.";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __RIFTBOUND_E2E_SW__?: boolean }).__RIFTBOUND_E2E_SW__ = true;
  });
});

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 980;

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
              return (
                url.pathname === "/play" ||
                url.pathname === "/account" ||
                url.pathname === authRootPath
              );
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

async function authCookies(context: BrowserContext) {
  return (await context.cookies()).filter(
    (cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"),
  );
}

/**
 * Opens the signed-in surface that owns the Sign out button: the shell sidebar on
 * desktop, /account on phones (the sidebar is hidden there).
 */
async function openSignOutSurface(
  page: Page,
): Promise<{ button: ReturnType<Page["getByTestId"]>; path: string }> {
  if (isMobile(page)) {
    await page.goto("/account", { waitUntil: "networkidle" });
    await expect(page.getByTestId("account-screen")).toBeVisible();
    await expect(page.getByTestId("account-screen")).toContainText(PLAYER_EMAIL);
    return { button: page.getByTestId("account-sign-out"), path: "/account" };
  }
  await page.goto("/play", { waitUntil: "networkidle" });
  await expect(page.getByTestId("play-hub")).toBeVisible();
  await expect(page.getByTestId("shell-account")).toContainText(PLAYER_EMAIL);
  // Without the first-time notice, /play shows its own offline one (#1301).
  await dismissFirstTimeNotice(page);
  return { button: page.getByTestId("shell-sign-out"), path: "/play" };
}

test("sign out offline shows an error, stays signed in and keeps the session cookie", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await mockArtOrigin(context);

  const { button, path } = await openSignOutSurface(page);
  await waitForServiceWorker(page);
  await waitForProtectedShell(page);
  const cookiesBefore = await authCookies(context);
  expect(cookiesBefore.length).toBeGreaterThan(0);
  const errorTestId = `${await button.getAttribute("data-testid")}-error`;

  await context.setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  if (!isMobile(page)) await expect(page.getByTestId("offline-banner")).toBeVisible();

  await button.click();

  const error = page.getByTestId(errorTestId);
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute("role", "alert");
  await expect(error).toHaveText(OFFLINE_SIGN_OUT_ERROR);
  await expect(button).toBeEnabled();
  await expect(button).toHaveText("Sign out");
  await expect(button).toHaveAttribute("aria-describedby", (await error.getAttribute("id")) ?? "");

  expect(new URL(page.url()).pathname).toBe(path);
  await expect(page).not.toHaveURL(/\/$/);
  await expect(page.getByTestId("login-screen")).toHaveCount(0);
  if (isMobile(page)) {
    await expect(page.getByTestId("account-screen")).toContainText(PLAYER_EMAIL);
  } else {
    await expect(page.getByTestId("shell-account")).toContainText(PLAYER_EMAIL);
  }
  expect(await authCookies(context)).toEqual(cookiesBefore);
  expect(pageErrors).toEqual([]);

  await context.setOffline(false);
  await expect(page.getByTestId("offline-banner")).toHaveCount(0);
  await button.click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-screen")).toBeVisible({ timeout: 15_000 });
});

test("sign out online clears the session, the signed-in shell cache and lands on the guest page", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await mockArtOrigin(context);

  const { button } = await openSignOutSurface(page);
  await waitForServiceWorker(page);
  await waitForProtectedShell(page);
  expect((await authCookies(context)).length).toBeGreaterThan(0);

  await button.click();

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-screen")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("shell-account")).toHaveCount(0);
  await expect(page.getByTestId("shell-sign-out")).toHaveCount(0);
  await expect(page.getByTestId("sign-out-error")).toHaveCount(0);
  expect(await authCookies(context)).toHaveLength(0);
  await waitForProtectedShellCleared(page);
  expect(await shellLeaksSignedInRoot(page)).toEqual([]);
  expect(
    await page.evaluate(async () => ({
      api: await caches.has("riftbound-api-v3"),
      images: await caches.has("riftbound-images-v3"),
    })),
  ).toEqual({ api: false, images: false });

  await page.goto("/decks");
  await expect(page).toHaveURL(/\/login\?next=%2Fdecks$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByTestId("account-sign-out-error")).toHaveCount(0);

  // Offline after sign out (#1307): login or neutral offline, never a protected
  // page, offline pack or cached API response.
  await context.setOffline(true);
  for (const path of ["/", "/play", "/account", "/online"]) {
    await page.goto(path).catch(() => undefined);
    await expect(page, `offline ${path}`).toHaveURL((url) => url.pathname === "/login");
    await expect(page.getByTestId("login-screen")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
    await expect(page.getByTestId("shell-account")).toHaveCount(0);
    await expect(page.getByTestId("play-hub")).toHaveCount(0);
    await expect(page.getByTestId("account-screen")).toHaveCount(0);
    expect(await page.locator("body").innerText()).not.toContain(PLAYER_EMAIL);
  }
  const offlineResponses = await page.evaluate(async () => {
    const pack = await fetch("/api/offline/pack?p1=annie&p2=garen");
    const catalog = await fetch("/api/offline/catalog");
    return {
      pack: { status: pack.status, body: await pack.text() },
      catalog: { status: catalog.status, body: await catalog.text() },
    };
  });
  for (const [name, response] of Object.entries(offlineResponses)) {
    expect(response.status, `${name} status`).toBe(401);
    expect(response.body, `${name} body`).toContain("unauthorized");
    expect(response.body, `${name} body`).not.toMatch(/Annie|deckIds|imageUrls|\/_next\/static/);
  }
  expect(
    await page.evaluate(async () => ({
      api: await caches.has("riftbound-api-v3"),
      images: await caches.has("riftbound-images-v3"),
    })),
  ).toEqual({ api: false, images: false });
  await context.setOffline(false);
});
