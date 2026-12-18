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

/** On phones the filters start collapsed: open them (a no-op on desktop). */
const openFilters = async (page: Page) => {
  if ((page.viewportSize()?.width ?? 1440) >= 720) return;
  const toggle = page.getByRole("button", { name: /^Filters/ });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "true") return;
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
};

test("Try again after a failed Show more refetches the same offset and grows the grid", async ({
  page,
}) => {
  let failNextPage = true;
  const offsets: string[] = [];
  await page.route("**/api/cards*", async (route) => {
    const url = new URL(route.request().url());
    const offset = url.searchParams.get("offset") ?? "0";
    offsets.push(offset);
    if (failNextPage && Number(offset) > 0) {
      await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
      return;
    }
    await route.continue();
  });

  await page.goto("/cards");
  await expect(tiles(page).first()).toBeVisible();
  const before = await tiles(page).count();
  const more = page.getByRole("button", { name: /Show more/ });
  await more.scrollIntoViewIfNeeded();
  await more.click();

  const alert = page.getByRole("alert").filter({ hasText: "Couldn't load cards." });
  await expect(alert).toContainText("Couldn't load cards.");
  await expect.poll(() => offsets.filter((o) => o === String(before))).toHaveLength(1);

  failNextPage = false;
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => offsets.filter((o) => o === String(before))).toHaveLength(2);
  await expect.poll(() => tiles(page).count()).toBeGreaterThan(before);
  await expect(alert).toHaveCount(0);
});

test("a failed filter change clears the old grid and Try again recovers the new results", async ({
  page,
}) => {
  await page.goto("/cards");
  await expect(tiles(page).first()).toBeVisible();
  expect(await tiles(page).count()).toBe(24);

  let fail = true;
  await page.route("**/api/cards*", async (route) => {
    if (fail) {
      await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
      return;
    }
    await route.continue();
  });

  await openFilters(page);
  await page.getByLabel("Type").selectOption("spell");
  await expect(page).toHaveURL(/type=spell/);

  const alert = page.getByRole("alert").filter({ hasText: "Couldn't load cards." });
  await expect(alert).toContainText("Couldn't load cards.");
  const grid = page.getByTestId("card-grid");
  await expect(grid).toHaveAttribute("aria-busy", "false");
  await expect(tiles(page)).toHaveCount(0);

  fail = false;
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByTestId("result-count")).toHaveText("273");
  await expect(grid).toHaveAttribute("aria-busy", "false");
  await expect(tiles(page).first()).toBeVisible();
  await expect
    .poll(() =>
      tiles(page).evaluateAll(
        (els) => els.length > 0 && els.every((el) => el.getAttribute("data-card-type") === "spell"),
      ),
    )
    .toBe(true);
});
