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
const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 720;

test("/cards/<slug> opens the card directly with set, number, rarity and artist", async ({
  page,
}) => {
  await page.goto("/cards/incinerate");
  await expect(page.getByRole("heading", { level: 1, name: "Incinerate" })).toBeVisible();
  await expect(page).toHaveTitle(/Incinerate/);
  await expect(page.getByTestId("detail-set")).toContainText("Proving Grounds");
  await expect(page.getByTestId("detail-number")).toHaveText(/^\d+/);
  await expect(page.getByTestId("detail-rarity")).not.toBeEmpty();
  await expect(page.getByTestId("detail-artist")).not.toBeEmpty();
  await expect(page.getByTestId("detail-rules")).toContainText(
    "Deal 2 to a unit at a battlefield.",
  );
  await expect(page.getByTestId("add-to-deck-open")).toBeVisible();
});

test("the detail art is at least 420px wide on a laptop and fits a phone", async ({ page }) => {
  await page.goto("/cards/incinerate");
  const frame = page.getByTestId("detail-art").getByTestId("card-art-frame");
  await expect(frame).toBeVisible();
  const box = (await frame.boundingBox())!;
  if (isMobile(page)) {
    expect(box.width).toBeGreaterThan(300);
    expect(box.width).toBeLessThanOrEqual(390);
  } else {
    expect(box.width).toBeGreaterThanOrEqual(420);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});

test("an unknown slug is a 404", async ({ page }) => {
  await page.goto("/cards/not-a-card");
  // The loading skeleton streams first, so the HTTP status is already 200: assert the screen.
  await expect(page.getByTestId("not-found")).toBeVisible();
});

test("back returns to the search with the filters kept", async ({ page }) => {
  await page.goto("/cards?type=spell&q=Incinerate");
  const tile = tiles(page).filter({ hasText: "Incinerate" });
  await expect(tile).toHaveCount(1);
  await tile.getByTestId("card-link").click();
  await expect(page).toHaveURL(/\/cards\/incinerate$/);
  await expect(page.getByRole("heading", { level: 1, name: "Incinerate" })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/cards\?(?=.*type=spell)(?=.*q=Incinerate)/);
  await expect(tiles(page).filter({ hasText: "Incinerate" })).toHaveCount(1);

  // The on-page link does the same.
  await tiles(page).filter({ hasText: "Incinerate" }).getByTestId("card-link").click();
  await expect(page).toHaveURL(/\/cards\/incinerate$/);
  await page.getByTestId("back-to-library").click();
  await expect(page).toHaveURL(/\/cards\?(?=.*type=spell)(?=.*q=Incinerate)/);
});

test("a deep link's back link goes to the plain library", async ({ page }) => {
  await page.goto("/cards/incinerate");
  await page.getByTestId("back-to-library").click();
  await expect(page).toHaveURL(/\/cards$/);
  await expect(tiles(page).first()).toBeVisible();
});

test("the preview dialog links to the full details", async ({ page }) => {
  await page.goto("/cards?q=Incinerate");
  await tiles(page)
    .filter({ hasText: "Incinerate" })
    .getByRole("button", { name: "Preview Incinerate" })
    .click();
  await page.getByTestId("open-details").click();
  await expect(page).toHaveURL(/\/cards\/incinerate$/);
});

test("token variants share one grid item and list each other on the detail page", async ({
  page,
}) => {
  await page.goto("/cards?q=Bird");
  const birds = page.locator('[data-testid="card-tile"][data-card-name^="Bird"]');
  await expect(birds).toHaveCount(1);
  await expect(birds.getByTestId("card-variants")).toHaveText("+3 variants");

  await birds.getByTestId("card-link").click();
  await expect(page).toHaveURL(/\/cards\/bird$/);
  const variants = page.getByTestId("detail-variants");
  await expect(variants.getByRole("link")).toHaveText([
    "Bird // Bomb",
    "Bird // Buff",
    "Bird // Recruit",
  ]);
  await variants.getByRole("link", { name: "Bird // Bomb" }).click();
  await expect(page).toHaveURL(/\/cards\/bird-bomb$/);
  await expect(page.getByRole("heading", { level: 1, name: "Bird // Bomb" })).toBeVisible();
});

test("battlefields keep the rows of the grid level", async ({ page }) => {
  // Same column width on both pages, so the art slot must have the same height for both shapes.
  await page.goto("/cards?type=battlefield");
  await expect(tiles(page).first()).toBeVisible();
  const wide = await tiles(page).first().getByRole("button").boundingBox();
  await page.goto("/cards?type=unit");
  await expect(tiles(page).first()).toBeVisible();
  const portrait = await tiles(page).first().getByRole("button").boundingBox();
  expect(Math.abs(wide!.height - portrait!.height)).toBeLessThanOrEqual(1);

  // In a mixed row (Battlefields beside units) every tile starts and every name sits at the same height.
  await page.goto("/cards?q=a");
  await expect(tiles(page).first()).toBeVisible();
  const boxes = await tiles(page).evaluateAll((els) =>
    els.map((el) => {
      const tile = el.getBoundingClientRect();
      const name = el.querySelector("h3")!.getBoundingClientRect();
      return {
        top: Math.round(tile.top),
        nameTop: Math.round(name.top),
        type: el.getAttribute("data-card-type"),
      };
    }),
  );
  const rows = Map.groupBy(boxes, (b) => b.top);
  for (const row of rows.values()) {
    expect(new Set(row.map((b) => b.nameTop)).size).toBe(1);
  }
});

test("an errata'd card shows its current text, the date and the official source", async ({
  page,
}, testInfo) => {
  await page.goto("/cards/zhonya-s-hourglass");
  await expect(page.getByTestId("detail-rules")).toContainText(
    "kill this instead. Heal that unit, exhaust it, and recall it.",
  );
  const errata = page.getByTestId("detail-errata");
  await expect(errata).toHaveText(/^Text updated on \d{4}-\d{2}-\d{2} by official errata$/);
  await expect(errata.getByRole("link", { name: "official errata" })).toHaveAttribute(
    "href",
    /^https:\/\/playriftbound\.com\//,
  );
  await testInfo.attach("errata-card-page", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  await page.screenshot({ path: testInfo.outputPath("errata-card-page.png") });
});
