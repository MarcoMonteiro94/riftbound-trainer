import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { COSMETICS_ENABLED } from "../../src/lib/cosmetics";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const PREMIUM_ID = "22222222-2222-4222-8222-222222222222";
const SHELL_CACHE = "riftbound-shell-v3";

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

async function settlePage(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelectorAll("[hidden] [data-testid]").length === 0),
    )
    .toBe(true);
}

async function waitForCachedKey(page: Page, path: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          async ({ cacheName, key }) => {
            const names = await caches.keys();
            if (!names.includes(cacheName)) return false;
            const cache = await caches.open(cacheName);
            return (await cache.match(`${location.origin}${key}`)) !== undefined;
          },
          { cacheName: SHELL_CACHE, key: path },
        ),
      { timeout: 20_000 },
    )
    .toBe(true);
}

async function db(): Promise<postgres.Sql | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return postgres(url, { max: 1, onnotice: () => {} });
}

async function seedPremiumProfile(sql: postgres.Sql) {
  await sql`
    insert into auth.users (id, email, raw_user_meta_data)
    values (${PREMIUM_ID}, 'premium@riftbound.gg', '{"display_name":"Premium Patron"}'::jsonb)
    on conflict (id) do nothing`;
  await sql`
    update profiles
    set premium = true, display_name = 'Premium Patron'
    where id = ${PREMIUM_ID}`;
}

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill("correcthorse");
  await page.getByTestId("login-submit").click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("offline /cosmetics picker links open in place without a reload (#1182)", async ({
  page,
  context,
}, testInfo) => {
  test.skip(!COSMETICS_ENABLED, "cosmetics hidden by #1280");
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const sql = await db();
  test.skip(sql === null, "needs DATABASE_URL for the premium profile");
  await mockArtOrigin(context);

  try {
    await seedPremiumProfile(sql!);
    await signIn(page, "premium@riftbound.gg");
    await waitForServiceWorker(page);
    await page.goto("/cosmetics", { waitUntil: "networkidle" });
    await waitForServiceWorker(page);
    await expect(page.getByTestId("cosmetics-screen")).toBeVisible();
    await waitForCachedKey(page, "/cosmetics");

    await context.setOffline(true);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
    await page.evaluate(() => {
      (window as Window & { __i1182Marker?: string }).__i1182Marker = "kept";
    });

    // Change playmat: React's preventDefault + enterPicker must run, not a reload to the href.
    await page.getByTestId("change-playmat").click();
    await expect(page.getByTestId("cosmetics-screen")).toHaveAttribute("data-view", "playmat");
    await expect(page.getByTestId("picker-preview")).toBeVisible();
    await expect(page).toHaveURL(/\/cosmetics$/);
    expect(
      await page.evaluate(
        () => (window as Window & { __i1182Marker?: string }).__i1182Marker ?? null,
      ),
    ).toBe("kept");
    await testInfo.attach("offline-cosmetics-playmat.png", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    // Change card back follows the same path.
    await page.getByTestId("cosmetics-picker-back").click();
    await expect(page.getByTestId("cosmetics-screen")).not.toHaveAttribute("data-view", /.+/);
    await page.getByTestId("change-cardback").click();
    await expect(page.getByTestId("cosmetics-screen")).toHaveAttribute("data-view", "cardback");
    await expect(page).toHaveURL(/\/cosmetics$/);
    expect(
      await page.evaluate(
        () => (window as Window & { __i1182Marker?: string }).__i1182Marker ?? null,
      ),
    ).toBe("kept");
    await testInfo.attach("offline-cosmetics-cardback.png", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    expect(errors).toEqual([]);
  } finally {
    await sql!.end();
  }
});

test("offline card detail BackLink returns to the saved library search (#1182)", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockArtOrigin(context);

  // Open the library once so the worker claims the page, then open a search URL
  // while controlled so the service worker caches that exact query shell.
  await page.goto("/cards", { waitUntil: "networkidle" });
  await waitForServiceWorker(page);
  await waitForCachedKey(page, "/cards");
  await page.goto("/cards?q=Flash", { waitUntil: "networkidle" });
  await settlePage(page);
  await waitForCachedKey(page, "/cards?q=Flash");
  const search = page.getByRole("searchbox", { name: "Search" });
  await expect(search).toHaveValue("Flash");
  const tile = page.getByTestId("card-tile").filter({ hasText: "Flash" });
  await expect(tile).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("rt:cards:library-url")))
    .toBe("/cards?q=Flash");

  await tile.getByTestId("card-link").click();
  await expect(page).toHaveURL(/\/cards\/flash$/);
  await expect(page.getByRole("heading", { level: 1, name: "Flash" })).toBeVisible();
  await expect(page.getByTestId("back-to-library")).toHaveAttribute(
    "data-no-offline-intercept",
    "true",
  );

  await context.setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  await page.getByTestId("back-to-library").click();

  await expect(page).toHaveURL(/\/cards\?q=Flash$/);
  await settlePage(page);
  await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("Flash");
  await expect(page.getByTestId("active-filters")).toContainText("Search: Flash");
  await expect(page.getByTestId("card-tile")).toHaveCount(1);
  await expect(page.getByTestId("card-tile").filter({ hasText: "Flash" })).toBeVisible();
  await testInfo.attach("offline-card-library-back.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  expect(errors).toEqual([]);
});
