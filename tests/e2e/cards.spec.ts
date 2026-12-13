import { expect, test, type Page } from "@playwright/test";

const tiles = (page: Page) => page.getByTestId("card-tile");
const noHorizontalScroll = async (page: Page) => {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
};

test("the home links to /cards", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Cards" }).click();
  await expect(page).toHaveURL(/\/cards$/);
  await expect(tiles(page).first()).toBeVisible();
});

test("searching Incinerate shows the card with cost and text", async ({ page }) => {
  await page.goto("/cards");
  await page.getByRole("searchbox", { name: "Search" }).fill("Incinerate");
  const tile = tiles(page).filter({ hasText: "Incinerate" });
  await expect(tile).toHaveCount(1);
  await expect(tile.getByTestId("card-cost")).toHaveAccessibleName(/Cost: 2 Energy/);
  await expect(tile.getByTestId("card-text")).toContainText("Deal 2 to a unit at a battlefield.");
  await expect(page).toHaveURL(/q=Incinerate/);
});

test("Fury + spell only shows Fury spells", async ({ page }) => {
  await page.goto("/cards");
  await page.getByRole("button", { name: "Fury" }).click();
  // Each filter commits against the URL it last saw: let the first one land.
  await expect(page).toHaveURL(/domain=fury/);
  await page.getByLabel("Type").selectOption("spell");
  await expect(page).toHaveURL(/domain=fury/);
  await expect(page).toHaveURL(/type=spell/);
  await expect(tiles(page).first()).toBeVisible();
  // The URL changes before the grid re-renders: poll until every tile matches.
  await expect
    .poll(async () => {
      const sample = await tiles(page).evaluateAll((els) =>
        els.map((el) => ({
          type: el.getAttribute("data-card-type"),
          domains: el.getAttribute("data-card-domains") ?? "",
        })),
      );
      return (
        sample.length > 5 && sample.every((c) => c.type === "spell" && c.domains.includes("fury"))
      );
    })
    .toBe(true);
});

test("reloading with filters in the URL keeps them", async ({ page }) => {
  await page.goto("/cards?domain=fury&type=spell&cost=2&q=deal");
  await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("deal");
  await expect(page.getByRole("button", { name: "Fury" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Cost 2", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByLabel("Type")).toHaveValue("spell");
  const before = await page.getByTestId("result-count").innerText();
  await page.reload();
  await expect(page.getByLabel("Type")).toHaveValue("spell");
  await expect(page.getByRole("button", { name: "Fury" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("result-count")).toHaveText(before);
});

test("no matches explains itself and Clear filters resets", async ({ page }) => {
  await page.goto("/cards?q=zzzzqqxx");
  await expect(page.getByTestId("no-results")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/cards$/);
  await expect(tiles(page).first()).toBeVisible();
});

test("Show more reveals more tiles", async ({ page }) => {
  await page.goto("/cards");
  const first = await tiles(page).count();
  await page.getByRole("button", { name: /Show more/ }).click();
  expect(await tiles(page).count()).toBeGreaterThan(first);
});

test("/cards has no horizontal scroll", async ({ page }) => {
  await page.goto("/cards");
  await expect(tiles(page).first()).toBeVisible();
  await noHorizontalScroll(page);
  await page.goto("/cards?q=a&domain=fury,calm,mind,body,chaos,order&cost=0,1,2,3,4,5,6,7");
  await expect(page.getByTestId("result-count")).toBeVisible();
  await noHorizontalScroll(page);
});

test("the Set menu spells out set names", async ({ page }) => {
  await page.goto("/cards");
  const options = page.getByLabel("Set").locator("option");
  await expect(options.filter({ hasText: "Origins (OGN)" })).toHaveCount(1);
  await page.getByLabel("Set").selectOption({ label: "Origins (OGN)" });
  await expect(page).toHaveURL(/set=OGN/);
  await expect(tiles(page).first().getByTestId("card-sets")).toContainText("Origins");
});

test("rules symbols and domains are icons with a name", async ({ page }) => {
  await page.goto("/cards?q=Akali");
  const tile = tiles(page).filter({ hasText: "Akali - Deadly Weapon" });
  await expect(tile).toHaveCount(1);
  await expect(tile.getByRole("img", { name: "Fury Rune" }).first().locator("svg")).toBeVisible();
  await expect(tile.getByRole("img", { name: "Might" }).first().locator("svg")).toBeVisible();
  await expect(page.getByRole("button", { name: "Fury" }).locator("svg")).toBeVisible();
  if (process.env.PRACTICE_SCREENSHOTS)
    await tile.screenshot({ path: test.info().outputPath("tile.png"), scale: "css" });
});
