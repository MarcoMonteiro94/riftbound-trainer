import { expect, test, type Page } from "@playwright/test";

// A 1x1 PNG answers the Next image optimizer, so no spec touches the network.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const tiles = (page: Page) => page.getByTestId("card-tile");

test("/cards searches the Radiance set, shows Ziggs and opens its rules text", async ({ page }) => {
  await page.goto("/cards?q=Ziggs");
  await expect(page.getByTestId("result-count")).toHaveText("3");
  const ziggs = tiles(page).filter({ hasText: "Ziggs - Short-Fused" });
  await expect(ziggs).toHaveCount(1);
  await expect(ziggs.getByTestId("card-sets")).toContainText("Radiance (RAD)");
  await expect(ziggs.getByTestId("rules-support")).toHaveText("Trainer-ready");
  await expect(ziggs).toHaveAttribute("data-rules-support", "ready");

  await ziggs.getByRole("button", { name: "Preview Ziggs - Short-Fused" }).click();
  const preview = page.getByTestId("card-preview");
  await expect(preview.getByTestId("card-text")).toContainText("play a Bomb gear token");
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
});

test("deck builder offers Radiance cards for a Radiance legend and warns about one with no script", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("/decks/new");
  await page.getByTestId("legend-select").selectOption("Ziggs - Hexplosives Expert");
  await page.getByTestId("champion-select").selectOption("Ziggs - Short-Fused");

  await page.getByRole("searchbox", { name: "Search" }).fill("Hexplosive Minefield");
  const explosive = page
    .getByTestId("catalog")
    .locator('[data-testid="card-tile"][data-card-name="Hexplosive Minefield"]');
  await expect(explosive).toBeVisible();
  await expect(explosive.getByTestId("rules-support")).toHaveText("No rules script");
  await explosive.getByRole("button", { name: "Add Hexplosive Minefield" }).click();
  await expect(page.getByTestId("deck-notice")).toContainText(
    "Hexplosive Minefield has no rules script yet",
  );
  await expect(page.getByTestId("counter-main")).toHaveText("2/40");
});
