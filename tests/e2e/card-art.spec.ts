import { expect, test, type Page } from "@playwright/test";

// A 1x1 PNG: the Next image optimizer is a server-side fetch of the remote art,
// so the specs answer the browser's /_next/image request instead of the network.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

async function withArt(page: Page) {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

async function withoutArt(page: Page) {
  await page.route("**/_next/image*", (route) => route.abort());
}

const noHorizontalScroll = async (page: Page) => {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
};

test("/cards tiles show the official art, the first row eager and the rest lazy, beside the text", async ({
  page,
}) => {
  await withArt(page);
  await page.goto("/cards");
  const tile = page.getByTestId("card-tile").first();
  const art = tile.getByTestId("card-art");
  await expect(art).toBeVisible();
  await expect(art).toHaveAttribute("loading", "eager");
  await expect(art).toHaveAttribute("fetchpriority", "high");
  await expect(art).toHaveAttribute("width", "500");
  await expect(art).toHaveAttribute("height", "700");
  const frame = tile.getByTestId("card-art-frame");
  expect(await frame.evaluate((el) => getComputedStyle(el).aspectRatio)).toBe("5 / 7");
  const later = page.getByTestId("card-tile").nth(10);
  await expect(later.getByTestId("card-art")).toHaveAttribute("loading", "lazy");
  await expect(later.getByTestId("card-art")).toHaveAttribute("width", "500");
  await expect(later.getByTestId("card-art")).toHaveAttribute("height", "700");
  await expect
    .poll(() =>
      // naturalWidth is density-corrected: a 1x1 mock reads 0 at a 2.6x srcset.
      art.evaluate(
        (img: HTMLImageElement) => img.complete && img.currentSrc.includes("/_next/image"),
      ),
    )
    .toBe(true);
  await expect(tile.locator("h3")).not.toBeEmpty();
  await noHorizontalScroll(page);
});

test("/cards falls back to the text tile when the art fails", async ({ page }) => {
  await withoutArt(page);
  await page.goto("/cards");
  const tile = page.getByTestId("card-tile").first();
  await expect(tile.locator("h3")).not.toBeEmpty();
  await expect(tile.getByTestId("card-art")).toHaveCount(0);
  await expect(tile.getByTestId("card-type")).toBeVisible();
  await noHorizontalScroll(page);
});

test("the table draws art on your cards, never on the opponent's hidden hand", async ({ page }) => {
  await withArt(page);
  await page.goto("/dev/table?scenario=full-board");
  const hand = page.locator('[data-area="hand"]');
  await expect(hand.getByTestId("card-art").first()).toBeVisible();
  // Placeholders (the opponent's hand) have no art and keep the card back.
  const opponent = page.locator('[data-area="opponent"]');
  await expect(opponent.locator('[data-hidden="true"]').first()).toBeVisible();
  await expect(opponent.locator('[data-hidden="true"] img')).toHaveCount(0);
  await noHorizontalScroll(page);
});

test("the table keeps the text card when the art fails", async ({ page }) => {
  await withoutArt(page);
  await page.goto("/dev/table?scenario=full-board");
  const hand = page.locator('[data-area="hand"]');
  await expect(hand.locator('[role="img"]').first()).toBeVisible();
  await expect(hand.getByTestId("card-art")).toHaveCount(0);
  await noHorizontalScroll(page);
});
