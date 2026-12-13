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
  await page.getByLabel("Type").selectOption("spell");
  await expect(page).toHaveURL(/domain=fury/);
  await expect(page).toHaveURL(/type=spell/);
  await expect(tiles(page).first()).toBeVisible();
  const sample = await tiles(page).evaluateAll((els) =>
    els.map((el) => ({
      type: el.getAttribute("data-card-type"),
      domains: el.getAttribute("data-card-domains"),
    })),
  );
  expect(sample.length).toBeGreaterThan(5);
  for (const card of sample) {
    expect(card.type).toBe("spell");
    expect(card.domains).toContain("fury");
  }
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
