import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { stayOffline } from "./helpers";
import { chooseDeck, chooseMode, dismissFirstTimeNotice, goButton } from "./support/play";

/** 1x1 PNG for the remote art origin so the offline pack test never depends on the internet. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  // The production E2E build keeps the service worker off unless the offline spec opts in.
  await page.addInitScript(() => {
    (window as Window & { __RIFTBOUND_E2E_SW__?: boolean }).__RIFTBOUND_E2E_SW__ = true;
  });
});

const horizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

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

/**
 * Next streams server pages into hidden Suspense segments and swaps them in;
 * offline cached HTML can briefly contain the hidden copy during hydration.
 * Wait until no hidden segment still carries page testids before asserting.
 */
async function settlePage(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelectorAll("[hidden] [data-testid]").length === 0),
    )
    .toBe(true);
}

async function waitVisibleSingle(page: Page, testId: string): Promise<void> {
  await settlePage(page);
  await expect
    .poll(() =>
      page.evaluate((id) => document.querySelectorAll(`[data-testid="${id}"]`).length, testId),
    )
    .toBe(1);
  await expect(page.getByTestId(testId)).toBeVisible();
}

test("PWA manifest, install metadata and service worker are wired in production", async ({
  page,
  context,
}) => {
  await mockArtOrigin(context);
  await page.goto("/play");
  await waitForServiceWorker(page);
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref).toBe("/manifest.webmanifest");
  const themeMeta = await page.locator('meta[name="theme-color"]').count();
  expect(themeMeta).toBeGreaterThan(0);
  const appleIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect(appleIcon).toBe("/icons/apple-touch-icon.png");

  const manifest = await page.evaluate(async () => {
    const response = await fetch("/manifest.webmanifest");
    return response.json();
  });
  expect(manifest.name).toBe("Riftbound Trainer");
  expect(manifest.short_name).toBeTruthy();
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/play");
  expect(manifest.scope).toBe("/");
  expect(manifest.background_color).toBe("#0f171c");
  expect(manifest.theme_color).toBe("#0f171c");
  const icons = manifest.icons as { src: string; sizes: string; type: string; purpose?: string }[];
  expect(icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192", type: "image/png" }),
      expect.objectContaining({ sizes: "512x512", type: "image/png" }),
      expect.objectContaining({ sizes: "512x512", type: "image/png", purpose: "maskable" }),
    ]),
  );
  for (const icon of icons) {
    const response = await context.request.get(new URL(icon.src, page.url()).href);
    expect(response.status(), icon.src).toBe(200);
    expect(response.headers()["content-type"]).toContain("image/png");
    const bytes = await response.body();
    expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`).toBe(icon.sizes);
  }
  const sw = await page.evaluate(async () => ({
    controller: navigator.serviceWorker.controller?.scriptURL ?? null,
    caches: await caches.keys(),
  }));
  expect(sw.controller).toContain("/sw.js");
  expect(sw.caches).toEqual(expect.arrayContaining(["riftbound-shell-v3", "riftbound-assets-v3"]));

  // #1118: the user-specific pack is private/no-store while the public catalog stays cacheable.
  const pack = await page.request.get("/api/offline/pack?p1=annie");
  expect(pack.status()).toBe(200);
  expect(pack.headers()["cache-control"]).toBe("private, no-store");
  const catalog = await page.request.get("/api/offline/catalog");
  expect(catalog.status()).toBe(200);
  expect(catalog.headers()["cache-control"]).toBe("public, max-age=300");
});

test("offline PWA: shell reload, catalog, deck builder, practice play and persistence", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockArtOrigin(context);

  // Online: install the app shell and download the offline pack for the equipped vs default decks.
  // The pack lives on /account since #1301.
  await page.goto("/play", { waitUntil: "networkidle" });
  await waitForServiceWorker(page);
  await page.goto("/account", { waitUntil: "networkidle" });
  await expect(page.getByTestId("offline-pack")).toHaveAttribute("data-state", "empty");
  await page.getByTestId("offline-pack-download").click();
  await expect(page.getByTestId("offline-pack-status")).toContainText("Offline pack ready", {
    timeout: 60_000,
  });
  await expect(page.getByTestId("offline-pack")).toHaveAttribute("data-state", "ready");
  await expect(page.getByTestId("offline-pack-storage")).toContainText(/used of/);

  // IndexedDB has the deck snapshot + pack metadata before going offline.
  const stored = await page.evaluate(async () => {
    const request = indexedDB.open("riftbound-offline");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = (store: string, key: string) =>
      new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const snapshot = await read("decks", "savedDecks.v1");
    const catalog = await read("catalog", "catalog.v1");
    const pack = await read("meta", "offlinePack.v1");
    db.close();
    return { snapshot, catalog, pack };
  });
  expect(stored.snapshot).not.toBeNull();
  expect((stored.catalog as { cards?: unknown[] })?.cards?.length ?? 0).toBeGreaterThan(100);
  expect(stored.pack).not.toBeNull();

  await context.setOffline(true);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await stayOffline(context);

  // Offline reload works from the cached app shell and shows the status banner.
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitVisibleSingle(page, "account-screen");
  await expect(page.getByTestId("offline-pack")).toHaveAttribute("data-online", "false");
  await expect(page.getByTestId("offline-pack")).toHaveAttribute("data-state", "ready");
  const packButton = await page.getByTestId("offline-pack-download").boundingBox();
  expect(packButton?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(page.getByTestId("offline-pack-download")).toBeDisabled();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto("/play", { waitUntil: "domcontentloaded" });
  await waitVisibleSingle(page, "play-hub");
  await expect(page.getByRole("heading", { level: 1, name: "Play" })).toBeAttached();
  await dismissFirstTimeNotice(page);
  const banner = page.getByTestId("offline-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toHaveCount(1);
  await expect(banner).toHaveAttribute("role", "status");
  await expect(banner).toContainText("offline");
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Online play says why it cannot start; Bot and Same device keep working.
  await expect(goButton(page)).toBeDisabled();
  await expect(page.getByTestId("play-opponent")).toContainText("Needs a connection");

  // Offline preference and deck persistence: toggle theme and pick Garen, reload, still there.
  await page.getByTestId("theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await chooseDeck(page, "garen");
  await chooseMode(page, "Bot");
  await expect(page.getByRole("link", { name: "Play vs Bot" })).toHaveAttribute("href", /p1=garen/);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitVisibleSingle(page, "play-hub");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("link", { name: "Play vs Bot" })).toHaveAttribute("href", /p1=garen/);
  await chooseMode(page, "Same device");
  await expect(page.getByRole("link", { name: "Start game" })).toHaveAttribute("href", /p1=garen/);
  expect(await page.evaluate(() => localStorage.getItem("riftbound.theme"))).toBe("light");
  expect(await page.evaluate(() => localStorage.getItem("riftbound.play.equippedDeck"))).toBe(
    "garen",
  );

  // Offline /online: the honest offline state, nothing to start.
  await page.goto("/online");
  await settlePage(page);
  await expect(page.getByTestId("offline-banner")).toBeVisible();
  await expect(page.getByTestId("play-go")).toBeDisabled();
  await page.goto("/play", { waitUntil: "domcontentloaded" });
  await waitVisibleSingle(page, "play-hub");
  await chooseMode(page, "Bot");
  await expect(page.getByRole("link", { name: "Play vs Bot" })).toHaveAttribute("href", /p1=garen/);

  // Offline card library: initial shell renders, search falls back to the IndexedDB catalog.
  await page.goto("/cards");
  await settlePage(page);
  await expect(page.getByRole("heading", { level: 1, name: "Card library" })).toBeVisible();
  await expect(page.getByTestId("offline-banner")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search" }).fill("Incinerate");
  const tile = page.getByTestId("card-tile").filter({ hasText: "Incinerate" });
  await expect(tile).toHaveCount(1);
  await expect(tile).toBeVisible();
  await expect(tile.getByTestId("card-type")).toHaveText("Spell");
  await expect(tile.getByTestId("card-art-fallback")).toHaveCount(0);
  const artSrc = await tile
    .locator('img[data-testid="card-art"]')
    .evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return img.currentSrc;
    });
  expect(artSrc).toContain("/_next/image");
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Offline deck builder: catalog comes from IndexedDB, a local draft saves and persists.
  await page.goto("/decks/new");
  await settlePage(page);
  await expect(page.getByTestId("deck-editor")).toBeVisible();
  await expect(page.getByTestId("offline-banner")).toBeVisible();
  await page.getByTestId("legend-select").selectOption("Annie - Dark Child");
  await page.getByTestId("champion-select").selectOption("Annie - Fiery");
  const catalog = page.getByTestId("catalog");
  await expect(catalog.getByTestId("card-tile").first()).toBeVisible({ timeout: 15_000 });
  await catalog.getByRole("searchbox", { name: "Search" }).fill("Incinerate");
  const editorTile = catalog.locator('[data-testid="card-tile"][data-card-name="Incinerate"]');
  await expect(editorTile).toBeVisible();
  await editorTile.getByRole("button", { name: "Add Incinerate" }).click();
  await expect(page.getByTestId("counter-main")).toHaveText("2/40");
  const deckName = `Offline draft ${testInfo.project.name}`;
  await page.getByLabel("Deck name").fill(deckName);
  await page.getByTestId("save-button").click();
  await expect(page.getByTestId("save-status")).toContainText("Saved as a local draft.");
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto("/decks");
  await settlePage(page);
  await expect(page.getByTestId("local-drafts")).toBeVisible();
  await expect(page.getByTestId("local-drafts")).toContainText(deckName);
  await expect(page.getByTestId("offline-banner")).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Offline practice vs bot: start from a fixed seed, play Pouty Poro from the hand.
  await page.goto("/practice?seed=4&p1=annie&p2=garen&vs=bot&first=p1&setup=auto&level=facil");
  await waitVisibleSingle(page, "match-table");
  const practiceBanner = page.getByTestId("practice-offline-banner");
  await expect(practiceBanner).toBeVisible();
  await expect(practiceBanner).toContainText("Offline");
  await expect(page.locator('img[data-testid="card-art"]').first()).toBeVisible();
  const practiceArt = await page
    .locator('img[data-testid="card-art"]')
    .first()
    .evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return img.currentSrc;
    });
  expect(practiceArt).toContain("/_next/image");

  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = page.getByTestId("match-header").getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible({ timeout: 10_000 });
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();

  const base = page.getByRole("region", { name: "Your Base" });
  const beforeBase = await base.innerText();
  const seqBefore = await page.getByTestId("match-table").getAttribute("data-seq");
  await page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: /^Select Pouty Poro,/ })
    .first()
    .click();
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  else await page.getByRole("button", { name: "Play here: Your Base" }).first().click();
  await expect(base).toContainText("Pouty Poro");
  await expect(base).toContainText("2");
  await expect(page.getByTestId("match-table")).not.toHaveAttribute("data-seq", seqBefore!);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  const noVerticalScroll = await page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
  expect(noVerticalScroll).toBeLessThanOrEqual(0);
  testInfo.annotations.push({
    type: "offline-practice-proof",
    description: `Base before: ${beforeBase.replace(/\s+/g, " ").trim()}; after: ${(
      await base.innerText()
    )
      .replace(/\s+/g, " ")
      .trim()}`,
  });
  testInfo.attach("offline-practice.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  // Offline /online: the table says so once, actions blocked, no error or reconnect loop.
  await page.goto("/online");
  await settlePage(page);
  const offlineTable = page.getByTestId("offline-banner");
  await expect(offlineTable).toHaveCount(1);
  await expect(offlineTable).toHaveAttribute("role", "status");
  await expect(offlineTable).toContainText("Bot and Same device still work.");
  await expect(page.getByTestId("play-go")).toBeDisabled();
  await chooseMode(page, "Friend");
  // No celular, Join e Watch ficam dentro da janela "I have a code".
  const roomButtons = page.viewportSize()!.width < 980 ? ["I have a code"] : ["Join", "Watch"];
  for (const name of roomButtons) {
    await expect(page.getByTestId("play-opponent").getByRole("button", { name })).toBeDisabled();
  }
  await expect(page.getByTestId("play-notice")).toHaveCount(0);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Direct online room navigation offline shows the honest offline state, never a stuck join.
  await page.goto("/online/room/ABCD2345");
  await expect(
    page.getByTestId("offline-page").or(page.getByTestId("online-room-offline")),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();

  // Direct watch navigation offline also explains the state instead of failing.
  await page.goto("/online/watch/ABCD2345");
  await expect(
    page.getByTestId("offline-page").or(page.getByTestId("online-watch-offline")),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();

  expect(errors).toEqual([]);
});
