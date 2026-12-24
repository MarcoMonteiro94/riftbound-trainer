import { expect, test, type Page } from "@playwright/test";
import { formatDeckText, STARTER_DECKS, type DeckList } from "../../src/lib/sim/cards";

const annie = STARTER_DECKS[0]!;
const sideboard = [
  { name: "Abandon", count: 1 },
  { name: "Annie - Stubborn", count: 1 },
  { name: "Flash", count: 1 },
];
const withSideboard: DeckList = {
  legend: annie.legend,
  champion: annie.champion,
  mainDeck: annie.mainDeck.map((entry) => ({ ...entry })),
  runes: annie.runes.map((entry) => ({ ...entry })),
  battlefields: [...annie.battlefields],
  sideboard,
};

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const uniqueName = (label: string) => `${label} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function withArt(page: Page) {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
}

const sideboardEntry = (page: Page, name: string) =>
  page.locator(`[data-testid="sideboard-entry"][data-card-name="${name}"]`);

test.describe("Sideboard in the deck editor (#1486)", () => {
  test.skip(({ isMobile }) => isMobile, "one pass sets each viewport itself");

  test("imports a list with a sideboard, swaps a card in the editor, saves and reopens", async ({
    page,
  }) => {
    await withArt(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/decks/import");
    await page.getByTestId("import-text").fill(formatDeckText(withSideboard));
    await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
    await expect(page.getByTestId("import-counter-sideboard")).toHaveText("3/10");
    const previewSideboard = page.getByTestId("import-cards").locator('[data-section="sideboard"]');
    await expect(previewSideboard).toBeVisible();
    await expect(previewSideboard.locator('[data-card-name="Flash"]')).toContainText("×1");

    const name = uniqueName("Imported sideboard");
    await page.getByLabel("Deck name").fill(name);
    await page.getByRole("button", { name: "Save deck" }).click();
    await page.waitForURL(
      (url) =>
        url.pathname.startsWith("/decks/") &&
        url.pathname !== "/decks/import" &&
        url.pathname !== "/decks/new",
    );
    await expect(page.getByTestId("deck-editor")).toBeVisible();
    await expect(page.getByTestId("legality-status")).toHaveText("Legal deck");
    await expect(page.getByTestId("counter-sideboard")).toHaveText("3/10");
    await expect(bySideboardCount(page)).toHaveText("3/10");

    // Swap one card of the sideboard: remove Abandon and add Against the Odds.
    await page
      .getByRole("tablist", { name: "Deck section" })
      .getByRole("tab", { name: "Sideboard" })
      .click();
    const catalog = page.getByTestId("catalog");
    await catalog.getByRole("searchbox", { name: "Search" }).fill("Against the Odds");
    const tile = catalog.locator('[data-testid="card-tile"][data-card-name="Against the Odds"]');
    await expect(tile).toBeVisible();
    await tile.getByRole("button", { name: "Add Against the Odds" }).click();
    await expect(page.getByTestId("counter-sideboard")).toHaveText("4/10");

    await sideboardEntry(page, "Abandon")
      .getByRole("button", { name: "Remove one Abandon" })
      .click();
    await expect(sideboardEntry(page, "Abandon")).toHaveCount(0);
    await expect(sideboardEntry(page, "Against the Odds")).toHaveCount(1);
    await expect(page.getByTestId("counter-sideboard")).toHaveText("3/10");
    await expect(bySideboardCount(page)).toHaveText("3/10");

    await page.getByTestId("save-button").click();
    await expect(page.getByTestId("save-status")).toHaveText(/Saved as a legal/);

    // Reopen from the deck list and check the sideboard and the Main Deck survived.
    await page.goto("/decks");
    await page
      .locator('[data-testid="deck-row"], [data-testid="local-row"]')
      .filter({ hasText: name })
      .first()
      .click();
    await page.waitForURL((url) => url.pathname.startsWith("/decks/"));
    await expect(page.getByTestId("deck-editor")).toBeVisible();
    await expect(page.getByTestId("legality-status")).toHaveText("Legal deck");
    await expect(page.getByTestId("counter-main")).toHaveText("41 (min 40)");
    await expect(page.getByTestId("counter-sideboard")).toHaveText("3/10");
    await expect(bySideboardCount(page)).toHaveText("3/10");
    await expect(sideboardEntry(page, "Abandon")).toHaveCount(0);
    await expect(sideboardEntry(page, "Against the Odds")).toHaveCount(1);
    await expect(sideboardEntry(page, "Annie - Stubborn")).toHaveCount(1);
    await expect(sideboardEntry(page, "Flash")).toHaveCount(1);
  });

  test("the editor with a sideboard has no horizontal overflow in 1440x900, 390x844, 360x740 and 844x390", async ({
    page,
  }) => {
    await withArt(page);
    test.setTimeout(120_000);
    const query = encodeURIComponent(formatDeckText(withSideboard));
    const viewports = [
      { width: 1440, height: 900, name: "1440x900" },
      { width: 390, height: 844, name: "390x844" },
      { width: 360, height: 740, name: "360x740" },
      { width: 844, height: 390, name: "844x390" },
    ] as const;
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto(`/decks/new?list=${query}`);
      await expect(page.getByTestId("deck-editor")).toBeVisible();
      await expect(page.getByTestId("counter-sideboard")).toHaveText("3/10");
      const counterBox = await page.getByTestId("counter-sideboard").boundingBox();
      expect(counterBox).not.toBeNull();
      expect(counterBox!.x + counterBox!.width).toBeLessThanOrEqual(viewport.width);
      await expect(page.getByTestId("sideboard-group")).toBeVisible();
      await expect(page.getByTestId("sideboard-group")).toContainText("Flash");
      await expectNoHorizontalOverflow(page, `${viewport.name} deck pane`);

      // In the Cards pane the Sideboard slot tab is reachable at every size.
      if (viewport.width < 1024) {
        await page.getByRole("tab", { name: "Cards", exact: true }).click();
      }
      const slotTab = page
        .getByRole("tablist", { name: "Deck section" })
        .getByRole("tab", { name: "Sideboard" });
      await expect(slotTab).toBeVisible();
      await slotTab.click();
      const box = await slotTab.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
      await expectNoHorizontalOverflow(page, `${viewport.name} cards pane`);

      if (process.env.SIDEBOARD_SCREENSHOTS) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${process.env.SIDEBOARD_SCREENSHOTS}/${viewport.name}.png`,
          fullPage: false,
        });
      }
    }
  });
});

const bySideboardCount = (page: Page) => page.getByTestId("sideboard-count");
