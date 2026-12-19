import { expect, test } from "@playwright/test";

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

test("#888 the Teemo library tile names the RFTB set", async ({ page }) => {
  await page.goto("/cards?q=Teemo%20-%20Swift%20Scout");
  const tile = page.locator('[data-testid="card-tile"][data-card-name="Teemo - Swift Scout"]');
  await expect(tile).toHaveCount(1);
  await expect(tile.getByTestId("card-sets")).toContainText("Riftbound Bundles (RFTB)");
  await expect(tile.getByTestId("card-sets")).not.toHaveText(/^RFTB$/);
});

test("#888 the Teemo detail lists the RFTB printing by its full set name", async ({ page }) => {
  await page.goto("/cards/teemo-swift-scout");
  const prints = page.getByTestId("detail-prints");
  await expect(prints).toContainText("Riftbound Bundles (RFTB) · 263a");
  await expect(prints).not.toContainText("RFTB ·");
});
