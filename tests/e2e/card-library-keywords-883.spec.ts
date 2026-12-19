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
const tileNamed = (page: Page, name: string) => tiles(page).filter({ hasText: name });

test("keyword filter includes keywords printed without brackets and skips Risen Altar's Empower (#883)", async ({
  page,
}) => {
  const showMore = page.getByRole("button", { name: /Show more/ });

  await page.goto("/cards?keyword=Equip");
  await expect(page.getByTestId("result-count")).toHaveText("43");
  await expect(tileNamed(page, "Jagged Cutlass")).toHaveCount(1);
  await showMore.click();
  await expect(tiles(page)).toHaveCount(43);
  await expect(tileNamed(page, "Nazuman Ntofo")).toHaveCount(1);

  await page.goto("/cards?keyword=Hidden");
  await expect(page.getByTestId("result-count")).toHaveText("45");
  await showMore.click();
  await expect(tiles(page)).toHaveCount(45);
  await expect(tileNamed(page, "Windsinger")).toHaveCount(1);

  await page.goto("/cards?keyword=Ganking");
  await expect(page.getByTestId("result-count")).toHaveText("21");
  await expect(tiles(page)).toHaveCount(21);
  await expect(tileNamed(page, "Laurent Bladekeeper")).toHaveCount(1);

  await page.goto("/cards?keyword=Empower");
  await expect(page.getByTestId("result-count")).toHaveText("39");
  await showMore.click();
  await expect(tiles(page)).toHaveCount(39);
  await expect(tileNamed(page, "Risen Altar")).toHaveCount(0);

  await page.goto("/cards?q=Risen%20Altar&keyword=Empower");
  await expect(page.getByTestId("result-count")).toHaveText("0");
  await expect(page.getByTestId("no-results")).toBeVisible();
  await expect(tiles(page)).toHaveCount(0);
});
