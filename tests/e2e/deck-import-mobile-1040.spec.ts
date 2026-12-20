import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// #1040: on phones the Import list screen keeps Deck name, Save deck and the back link
// in the first viewport, before the long list preview (Cards read). Pasting a full list
// with a Sideboard never needs scrolling to reach Name and Save.
const LONG_LIST = readFileSync(
  "tests/unit/cards/fixtures/deck-text/vex-gloomist-rune-pool.txt",
  "utf8",
);

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const uniqueName = (label: string) => `${label} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

/** Asserts the element is fully inside the initial viewport (no page scroll). */
async function expectInFirstViewport(
  page: Page,
  label: string,
  locator: ReturnType<Page["getByTestId"]>,
) {
  const viewport = page.viewportSize()!;
  const box = await locator.boundingBox();
  expect(box, `${label}: missing box`).not.toBeNull();
  expect(box!.y, `${label}: above viewport`).toBeGreaterThanOrEqual(0);
  expect(box!.x, `${label}: left of viewport`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${label}: overflows viewport right`).toBeLessThanOrEqual(
    viewport.width,
  );
  expect(
    box!.y + box!.height,
    `${label}: below first viewport (${viewport.height})`,
  ).toBeLessThanOrEqual(viewport.height);
  const scrollY = await page.evaluate(() => window.scrollY);
  expect(scrollY, `${label}: page scrolled`).toBe(0);
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
}

test.describe("Import list on phone and desktop (#1040)", () => {
  test.skip(({ isMobile }) => isMobile, "one pass sets each viewport itself");
  test.setTimeout(120_000);

  const viewports = [
    { width: 390, height: 844, name: "390x844" },
    { width: 360, height: 740, name: "360x740" },
    { width: 844, height: 390, name: "844x390" },
    { width: 1440, height: 900, name: "1440x900" },
  ] as const;

  for (const viewport of viewports) {
    test(`Name, Save and back are in the first viewport at ${viewport.name} and save a deck`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto("/decks/import");

      const nameInput = page.getByLabel("Deck name");
      const save = page.getByRole("button", { name: "Save deck" });
      const back = page.getByRole("link", { name: /Deck list/ });
      await expectInFirstViewport(page, "Deck name (empty)", nameInput);
      await expectInFirstViewport(page, "Save deck (empty)", save);
      await expectInFirstViewport(page, "back link", back);
      await expect(save).toHaveAttribute("aria-disabled", "true");
      await expectNoHorizontalOverflow(page, `${viewport.name} empty`);

      await page.getByTestId("import-text").fill(LONG_LIST);
      await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
      // Playwright scrolls the list box into view when filling; measure the opening screen.
      await page.evaluate(() => window.scrollTo(0, 0));
      await expectInFirstViewport(page, "Deck name (pasted)", nameInput);
      await expectInFirstViewport(page, "Save deck (pasted)", save);
      await expectInFirstViewport(page, "back link (pasted)", back);
      await expectNoHorizontalOverflow(page, `${viewport.name} pasted`);

      // The input is editable and the primary action reflects validation.
      const deckName = uniqueName(`Import ${viewport.name}`);
      await nameInput.fill(deckName);
      await expect(nameInput).toHaveValue(deckName);
      await expect(save).toHaveAttribute("aria-disabled", "false");

      // The long preview and sideboard stay accessible below the action bar.
      const cards = page.getByTestId("import-cards");
      await cards.scrollIntoViewIfNeeded();
      await expect(cards).toBeVisible();
      await expect(
        cards.locator('[data-section="sideboard"] [data-card-name="Decree of Focus"]'),
      ).toContainText("×2");
      await expectNoHorizontalOverflow(page, `${viewport.name} cards read`);

      if (process.env.IMPORT_SCREENSHOTS) {
        const dir = process.env.IMPORT_SCREENSHOTS;
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: `${dir}/after-${viewport.name}-dark.png` });
        await page.evaluate(() => {
          document.documentElement.dataset.theme = "light";
        });
        await page.waitForTimeout(50);
        await page.screenshot({ path: `${dir}/after-${viewport.name}-light.png` });
        await page.evaluate(() => {
          delete document.documentElement.dataset.theme;
        });
      }

      await page.evaluate(() => window.scrollTo(0, 0));
      await save.click();
      await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
      await expect(page.getByLabel("Deck name")).toHaveValue(deckName);
      await expect(page.getByTestId("legality-status")).toHaveText("Legal deck");
      await expect(page.locator('[data-testid="deck-entry"][data-card-name="Defy"]')).toBeVisible();
    });
  }

  test("going back without saving leaves the list unsaved", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const deckName = uniqueName("Not saved");
    await page.goto("/decks/import");
    await page.getByTestId("import-text").fill(LONG_LIST);
    await page.getByLabel("Deck name").fill(deckName);
    await page.getByRole("link", { name: /Deck list/ }).click();
    await expect(page).toHaveURL(/\/decks$/);
    await expect(page.getByTestId("deck-list")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("deck-row").filter({ hasText: deckName })).toHaveCount(0);
  });
});
