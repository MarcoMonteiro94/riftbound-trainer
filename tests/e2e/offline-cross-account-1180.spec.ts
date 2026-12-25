import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { stayOffline } from "./helpers";
import { dismissFirstTimeNotice, openDeckWindow } from "./support/play";
import { formatDeckText, STARTER_DECKS } from "../../src/lib/sim/cards";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const SHELL_CACHE = "riftbound-shell-v3";
const AUTH_ROOT_PATH = "/__auth_shell__";
const PREMIUM_EMAIL = "premium@riftbound.gg";
const PLAYER_EMAIL = "player@riftbound.gg";

const annie = STARTER_DECKS[0]!;
const annieList = {
  legend: annie.legend,
  champion: annie.champion,
  mainDeck: annie.mainDeck.filter((entry) => entry.name !== annie.champion),
  runes: annie.runes,
  battlefields: annie.battlefields,
};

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

async function cachedShellHtml(page: Page, pathname: string): Promise<string | null> {
  return page.evaluate(async (path) => {
    const keys = (await caches.keys()).filter((key) => key.startsWith("riftbound-shell-"));
    for (const key of keys) {
      const cache = await caches.open(key);
      const response = await cache.match(`${location.origin}${path}`);
      if (response) return response.text();
    }
    return null;
  }, pathname);
}

async function readSnapshot(page: Page): Promise<{ name: string }[] | null> {
  return page.evaluate(async () => {
    const request = indexedDB.open("riftbound-offline");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction("decks", "readonly");
    const read = tx.objectStore("decks").get("savedDecks.v1");
    const snapshot = await new Promise<{ decks?: { name: string }[] } | undefined>(
      (resolve, reject) => {
        read.onsuccess = () => resolve(read.result as { decks?: { name: string }[] } | undefined);
        read.onerror = () => reject(read.error);
      },
    );
    db.close();
    return snapshot?.decks?.map((deck) => ({ name: deck.name })) ?? null;
  });
}

async function settlePage(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelectorAll("[hidden] [data-testid]").length === 0),
    )
    .toBe(true);
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill("correcthorse");
  await page.getByTestId("login-submit").click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function saveDeck(page: Page, name: string): Promise<string> {
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(formatDeckText(annieList));
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await page.getByLabel("Deck name").fill(name);
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a legal deck.");
  return new URL(page.url()).pathname.split("/").at(-1)!;
}

test("offline /play after an account switch shows only the new account's decks (#1180)", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockArtOrigin(context);
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const premiumDeck = `R1 Premium Deck ${suffix}`;
  const playerDeck = `R1 Player Deck ${suffix}`;

  // Account A (premium): save a deck and visit /play so the snapshot mirrors it.
  await signIn(page, PREMIUM_EMAIL);
  await page.goto("/play", { waitUntil: "networkidle" });
  await waitForServiceWorker(page);
  await waitForProtectedShell(page);
  const premiumDeckId = await saveDeck(page, premiumDeck);
  await page.goto("/play", { waitUntil: "networkidle" });
  await expect
    .poll(async () => (await readSnapshot(page))?.map((deck) => deck.name))
    .toContain(premiumDeck);

  // Sign out: the account snapshot is cleared and the protected shell goes away.
  await page.goto("/account", { waitUntil: "networkidle" });
  await page.getByTestId("account-sign-out").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-screen")).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => (await readSnapshot(page)) === null).toBe(true);
  await waitForProtectedShellCleared(page);

  // Account B (player): fresh protected shell, then save its own deck and mirror it.
  await signIn(page, PLAYER_EMAIL);
  await waitForServiceWorker(page);
  await waitForProtectedShell(page);
  const cachedPlayForPlayer = await cachedShellHtml(page, "/play");
  expect(cachedPlayForPlayer).not.toBeNull();
  expect(cachedPlayForPlayer).not.toContain(premiumDeck);
  const playerDeckId = await saveDeck(page, playerDeck);
  await page.goto("/decks", { waitUntil: "networkidle" });
  await expect(page.getByTestId("deck-list")).toContainText(playerDeck);
  await expect
    .poll(async () => (await readSnapshot(page))?.map((deck) => deck.name))
    .toContain(playerDeck);
  expect((await readSnapshot(page))?.map((deck) => deck.name)).not.toContain(premiumDeck);

  // Offline: cached /play (which predates B's saved deck) is completed from B's snapshot only.
  await context.setOffline(true);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await stayOffline(context);
  await page.goto("/play", { waitUntil: "domcontentloaded" });
  await settlePage(page);
  await expect(page.getByTestId("play-hub")).toBeVisible();
  // A first-time player sees the tutorial notice first; without it, the offline one.
  await dismissFirstTimeNotice(page);
  await expect(page.getByTestId("offline-banner")).toBeVisible();
  const deckWindow = await openDeckWindow(page);
  await expect(deckWindow).toContainText(playerDeck);
  await expect(page.locator("body")).not.toContainText(premiumDeck);
  const offlineSnapshot = (await readSnapshot(page))?.map((deck) => deck.name) ?? [];
  expect(offlineSnapshot).toContain(playerDeck);
  expect(offlineSnapshot).not.toContain(premiumDeck);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const savedTargetHeights = await deckWindow
    .locator("button, a[href]")
    .evaluateAll((elements) =>
      elements
        .map((element) => Math.round(element.getBoundingClientRect().height))
        .filter((height) => height > 0),
    );
  expect(savedTargetHeights.length).toBeGreaterThan(0);
  for (const height of savedTargetHeights) expect(height).toBeGreaterThanOrEqual(44);

  testInfo.annotations.push({
    type: "cross-account-snapshot-proof",
    description: `premium deck ${premiumDeck} (${premiumDeckId}) cleared on sign out; player deck ${playerDeck} (${playerDeckId}) kept offline; cached /play had premium deck: ${cachedPlayForPlayer?.includes(premiumDeck)}`,
  });
  expect(errors).toEqual([]);
});
