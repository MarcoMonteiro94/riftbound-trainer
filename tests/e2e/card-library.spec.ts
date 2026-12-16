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

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** On phones the filters start collapsed: open them (a no-op on desktop). */
const openFilters = async (page: Page) => {
  if ((page.viewportSize()?.width ?? 1440) >= 720) return;
  const toggle = page.getByRole("button", { name: /^Filters/ });
  // Wait for the client browser to replace the static loading skeleton.
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "true") return;
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
};

test("the library is an art-first shelf with short facts and a live count", async ({
  page,
  isMobile: mobileProject,
}) => {
  await page.goto("/cards");
  const first = tiles(page).first();
  await expect(first).toBeVisible();
  await expect(first.getByTestId("card-art")).toBeVisible();
  await expect(first.getByTestId("card-art")).toHaveAttribute("loading", "eager");
  await expect(first.getByTestId("card-art")).toHaveAttribute("sizes", /vw/);
  await expect(tiles(page).nth(10).getByTestId("card-art")).toHaveAttribute("loading", "lazy");
  await expect(first.locator("h3")).not.toBeEmpty();
  await expect(first.getByTestId("card-type")).toBeVisible();
  await expect(first.getByTestId("card-sets")).toBeVisible();
  // Rules text stays out of the dense grid; the preview carries it.
  await expect(first.getByTestId("card-text")).toHaveCount(0);

  const columns = await page
    .getByTestId("card-grid")
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(columns).toBe(mobileProject ? 2 : 6);

  await expect(page.getByTestId("result-count")).toHaveText("1121");
  await page.getByRole("searchbox", { name: "Search" }).fill("Incinerate");
  await expect(page.getByTestId("result-count")).toHaveText("1");
  const incinerate = tiles(page).filter({ hasText: "Incinerate" });
  await expect(incinerate).toHaveCount(1);
  await expect(incinerate.getByTestId("card-cost")).toHaveAccessibleName(/Cost: 2 Energy/);
  await expect(incinerate.getByTestId("card-type")).toHaveText("Spell");
  await expect(incinerate.getByTestId("card-sets")).toContainText("Proving Grounds (OGS)");
});

test("search and every filter work, and phones collapse the filters", async ({ page }) => {
  await page.goto("/cards");
  await expect(tiles(page).first()).toBeVisible();

  const toggle = page.getByRole("button", { name: /^Filters/ });
  if (isMobile(page)) {
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByLabel("Type")).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  } else {
    await expect(toggle).toBeHidden();
  }
  await expect(page.getByLabel("Type")).toBeVisible();

  // Domain
  await page.getByRole("button", { name: "Fury" }).click();
  await expect(page).toHaveURL(/domain=fury/);
  await expect(page.getByTestId("result-count")).toHaveText("190");
  await expect(page.getByTestId("active-filters")).toContainText("Fury");
  await expect
    .poll(async () =>
      tiles(page).evaluateAll((els) =>
        els.every((el) => el.getAttribute("data-card-domains")?.includes("fury")),
      ),
    )
    .toBe(true);

  // Type + cost narrow the same shelf and the active filter state follows
  await page.getByLabel("Type").selectOption("spell");
  await expect(page).toHaveURL(/type=spell/);
  await expect(page.getByTestId("result-count")).toHaveText("53");
  await page.getByRole("button", { name: "Cost 2", exact: true }).click();
  await expect(page).toHaveURL(/cost=2/);
  await expect(page.getByTestId("result-count")).toHaveText("22");
  await expect(page.getByTestId("active-filters")).toContainText("Spell");
  await expect(page.getByTestId("active-filters")).toContainText("Cost 2");
  await expect
    .poll(async () =>
      tiles(page).evaluateAll((els) =>
        els.every(
          (el) =>
            el.getAttribute("data-card-type") === "spell" &&
            el.getAttribute("data-card-domains")?.includes("fury") &&
            el.getAttribute("data-card-cost") === "2",
        ),
      ),
    )
    .toBe(true);

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/cards$/);
  await expect(page.getByTestId("result-count")).toHaveText("1121");

  // Keyword
  await openFilters(page);
  await page.getByLabel("Keyword").selectOption("Action");
  await expect(page).toHaveURL(/keyword=Action/);
  await expect(page.getByTestId("result-count")).toHaveText("92");

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/cards$/);

  // Set
  await openFilters(page);
  await page.getByLabel("Set").selectOption("OGN");
  await expect(page).toHaveURL(/set=OGN/);
  await expect(page.getByTestId("result-count")).toHaveText("296");
  await expect(tiles(page).first().getByTestId("card-sets")).toContainText("Origins (OGN)");

  if (isMobile(page)) {
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByLabel("Type")).toBeHidden();
  }
});

test("opening a card shows real art and the complete rules text, desktop and phone", async ({
  page,
}) => {
  await page.goto("/cards?q=Incinerate");
  const tile = tiles(page).filter({ hasText: "Incinerate" });
  await expect(tile).toHaveCount(1);
  await tile.getByRole("button", { name: "Preview Incinerate" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const preview = page.getByTestId("card-preview");
  await expect(preview.getByTestId("card-art")).toBeVisible();
  await expect(preview.getByTestId("card-text")).toContainText(
    "Deal 2 to a unit at a battlefield.",
  );
  await expect(preview.getByTestId("card-text")).not.toContainText(":rb_");
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
});

test("empty and filtered states keep their frame without horizontal overflow", async ({ page }) => {
  await page.goto("/cards");
  await expect(tiles(page).first()).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await page.goto("/cards?q=zzzzqqxx");
  const empty = page.getByTestId("no-results");
  await expect(empty).toBeVisible();
  await expect(empty).toContainText("No cards match");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/cards$/);
  await expect(tiles(page).first()).toBeVisible();

  await page.goto("/cards?domain=fury,calm,mind,body,chaos,order&cost=0,1,2,3,4,5,6,7");
  await expect(page.getByTestId("result-count")).toHaveText("958");
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  if (isMobile(page)) {
    await openFilters(page);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  }
});

test("no broken images and stable card art boxes", async ({ page }) => {
  await page.goto("/cards?type=spell");
  await expect(tiles(page).first()).toBeVisible();
  await expect
    .poll(() =>
      tiles(page)
        .first()
        .getByTestId("card-art")
        .evaluate(
          (img: HTMLImageElement) => img.complete && img.currentSrc.includes("/_next/image"),
        ),
    )
    .toBe(true);
  const frames = tiles(page).locator('[data-testid="card-art-frame"]');
  const first = await frames.nth(0).boundingBox();
  const second = await frames.nth(1).boundingBox();
  expect(first!.width).toBeCloseTo(second!.width, 1);
  expect(first!.height / first!.width).toBeCloseTo(7 / 5, 1);
  const broken = await page
    .locator('[data-testid="card-art"]')
    .evaluateAll(
      (imgs) =>
        (imgs as HTMLImageElement[]).filter((img) => img.complete && !img.currentSrc).length,
    );
  expect(broken).toBe(0);
});
