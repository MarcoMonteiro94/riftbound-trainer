import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { COSMETICS_ENABLED } from "../../src/lib/cosmetics";
import { dismissFirstTimeNotice } from "./support/play";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const SHELL_CACHE = "riftbound-shell-v3";
const ROUTES = [
  "/you",
  "/stats",
  "/leaderboard",
  ...(COSMETICS_ENABLED ? ["/cosmetics"] : []),
] as const;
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

async function waitForProtectedRoutes(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          async ({ cacheName, routes }) => {
            const names = await caches.keys();
            if (!names.includes(cacheName)) return false;
            const cache = await caches.open(cacheName);
            const matches = await Promise.all(
              routes.map(
                async (route) => (await cache.match(`${location.origin}${route}`)) !== undefined,
              ),
            );
            return matches.every(Boolean);
          },
          { cacheName: SHELL_CACHE, routes: [...ROUTES] },
        ),
      { timeout: 20_000 },
    )
    .toBe(true);
}

async function cachedProtectedRoutes(page: Page): Promise<string[]> {
  return page.evaluate(
    async ({ cacheName, routes }) => {
      const cache = await caches.open(cacheName);
      const found: string[] = [];
      for (const route of routes) {
        if (await cache.match(`${location.origin}${route}`)) found.push(route);
      }
      return found;
    },
    { cacheName: SHELL_CACHE, routes: [...ROUTES] },
  );
}

async function expectRouteShell(page: Page, route: (typeof ROUTES)[number], mobile: boolean) {
  await expect(page).toHaveURL(new RegExp(`${route}$`));
  if (mobile) {
    await expect(page.getByTestId("mobile-tab-bar")).toBeVisible();
  } else {
    await expect(page.getByTestId("site-sidebar")).toBeVisible();
  }
  await expect(page.getByTestId("offline-page")).toHaveCount(0);
  if (route === "/you") {
    await expect(page.getByTestId("you-page")).toBeVisible();
    // Offline, a tela diz isso. O documento que vem do service worker pode informar
    // `navigator.onLine` verdadeiro (visto local, não no CI): aí é a tela de erro.
    await expect(page.getByTestId("you-offline").or(page.getByTestId("you-error"))).toBeVisible({
      timeout: 15_000,
    });
  } else if (route === "/stats") {
    await expect(page.getByTestId("stats-page")).toBeVisible();
    await expect(page.getByTestId("stats-error")).toBeVisible({ timeout: 15_000 });
  } else if (route === "/leaderboard") {
    await expect(page.getByTestId("leaderboard-page")).toBeVisible();
    await expect(page.getByTestId("leaderboard-error")).toBeVisible({ timeout: 15_000 });
  } else if (COSMETICS_ENABLED) {
    await expect(page.getByTestId("cosmetics-screen")).toBeVisible();
  }
}

test("offline shell keeps sidebar and mobile tabs on S9 routes and /cosmetics", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await mockArtOrigin(context);
  await page.goto("/play", { waitUntil: "networkidle" });
  await waitForServiceWorker(page);
  await expect(page.getByTestId("shell-account")).toContainText(PLAYER_EMAIL);
  await waitForProtectedRoutes(page);
  // Without the first-time notice, /play shows its own offline one (#1301).
  await dismissFirstTimeNotice(page);

  const mobile = (page.viewportSize()?.width ?? 1440) < 980;
  await context.setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  await expect(page.getByTestId("offline-banner")).toBeVisible();

  if (mobile) {
    await page
      .getByTestId("mobile-tab-bar")
      .getByRole("link", { name: "You", exact: true })
      .click();
    await expectRouteShell(page, "/you", true);
    await expect(
      page.getByTestId("mobile-tab-bar").getByRole("link", { name: "You", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    for (const route of [
      "/stats",
      "/leaderboard",
      ...(COSMETICS_ENABLED ? (["/cosmetics"] as const) : []),
    ] as const) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expectRouteShell(page, route, true);
    }
  } else {
    const sidebar = page.getByTestId("site-sidebar");
    for (const [route, linkName] of [
      ["/you", "You"],
      ["/stats", "Stats"],
      ["/leaderboard", "Leaderboard"],
    ] as const) {
      await sidebar.getByRole("link", { name: linkName, exact: true }).click();
      await expectRouteShell(page, route, false);
    }
    if (COSMETICS_ENABLED) {
      await sidebar.getByTestId("shell-cosmetics").click();
      await expectRouteShell(page, "/cosmetics", false);
    } else {
      await expect(sidebar.getByTestId("shell-cosmetics")).toHaveCount(0);
    }
  }
});

test.describe("guest offline", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("guest offline never receives cached S9 shells and lands on login", async ({
    page,
    context,
  }) => {
    test.setTimeout(60_000);
    await mockArtOrigin(context);
    await page.goto("/login", { waitUntil: "networkidle" });
    await waitForServiceWorker(page);
    expect(await cachedProtectedRoutes(page)).toEqual([]);

    await context.setOffline(true);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
    for (const route of ROUTES) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(route)}$`));
      await expect(page.getByTestId("login-screen")).toBeVisible();
      await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
      await expect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);
      await expect(page.getByTestId("shell-account")).toHaveCount(0);
      await expect(page.getByTestId("offline-page")).toHaveCount(0);
    }
  });
});
