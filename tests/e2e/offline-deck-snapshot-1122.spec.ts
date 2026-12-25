import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { stayOffline } from "./helpers";
import { dismissFirstTimeNotice, openDeckWindow } from "./support/play";
import { formatDeckText, STARTER_DECKS } from "../../src/lib/sim/cards";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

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

test("offline /play keeps a saved deck from the snapshot instead of cached HTML (#1122)", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockArtOrigin(context);
  const deckName = `Offline snapshot ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

  // Online: cache /play (and the rest of the app shell) before this saved deck exists.
  await page.goto("/play", { waitUntil: "networkidle" });
  await waitForServiceWorker(page);
  await expect
    .poll(
      async () => (await cachedShellHtml(page, "/play"))?.includes("Loading your decks") ?? false,
    )
    .toBe(true);
  expect(await cachedShellHtml(page, "/play")).not.toContain(deckName);

  // Save a legal deck online through the Import list screen, then open /decks so
  // DeckSnapshotSync mirrors the fresh server list (including the deck) into IndexedDB.
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(formatDeckText(annieList));
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await page.getByLabel("Deck name").fill(deckName);
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a legal deck.");
  const savedId = new URL(page.url()).pathname.split("/").at(-1)!;

  await page.goto("/decks", { waitUntil: "networkidle" });
  await expect(page.getByTestId("deck-list")).toContainText(deckName);
  await expect
    .poll(async () => (await readSnapshot(page))?.map((deck) => deck.name))
    .toContain(deckName);
  const cachedPlayBeforeOffline = await cachedShellHtml(page, "/play");
  expect(cachedPlayBeforeOffline).not.toContain(deckName);

  // Offline: /play is served from the cached HTML that predates the deck, but the
  // saved deck comes from the IndexedDB snapshot and the snapshot must survive.
  await context.setOffline(true);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await stayOffline(context);
  await page.goto("/play", { waitUntil: "domcontentloaded" });
  await settlePage(page);
  await expect(page.getByTestId("play-hub")).toBeVisible();
  // A first-time player sees the tutorial notice first; without it, the offline one.
  await dismissFirstTimeNotice(page);
  await expect(page.getByTestId("offline-banner")).toBeVisible();
  await expect(await openDeckWindow(page)).toContainText(deckName);
  await expect
    .poll(async () => (await readSnapshot(page))?.map((deck) => deck.name))
    .toContain(deckName);

  // Offline /decks must also keep the snapshot intact.
  await page.goto("/decks", { waitUntil: "domcontentloaded" });
  await settlePage(page);
  await expect(page.getByRole("heading", { level: 1, name: "Decks" })).toBeVisible();
  await expect(page.getByTestId("deck-list")).toContainText(deckName);
  await expect
    .poll(async () => (await readSnapshot(page))?.map((deck) => deck.name))
    .toContain(deckName);

  testInfo.annotations.push({
    type: "offline-snapshot-proof",
    description: `deck ${deckName} (${savedId}) cached /play has deck: ${cachedPlayBeforeOffline?.includes(deckName)}; offline /play and /decks kept it in the snapshot`,
  });
  expect(errors).toEqual([]);
});
