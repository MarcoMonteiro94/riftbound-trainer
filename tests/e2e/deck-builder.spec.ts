import { expect, test, type Page } from "@playwright/test";
import { STARTER_DECKS } from "../../src/lib/sim/cards";

const annie = STARTER_DECKS[0]!;
const isMobile = (project: string) => project === "mobile";

// A 1x1 PNG: the Next image optimizer fetches the remote art server-side, so answer it locally.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

async function withArt(page: Page) {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

const pickLegendAndChampion = async (page: Page) => {
  await page.getByTestId("legend-select").selectOption(annie.legend);
  await page.getByTestId("champion-select").selectOption(annie.champion);
};

test("catalog shows real art, filters by domain and updates counts and curve live", async ({
  page,
}, testInfo) => {
  await withArt(page);
  await page.goto("/decks/new");
  await pickLegendAndChampion(page);

  const catalog = page.getByTestId("catalog");
  await expect(catalog.getByTestId("card-tile").first()).toBeVisible();
  const art = catalog.getByTestId("card-art").first();
  await expect(art).toBeVisible();
  await expect(art).toHaveAttribute("loading", "eager");
  await expect(art).toHaveAttribute("width", "500");
  await expect(art).toHaveAttribute("height", "700");
  const later = catalog.getByTestId("card-art").nth(10);
  await expect(later).toHaveAttribute("loading", "lazy");

  const fury = catalog.getByRole("button", { name: "Fury", exact: true });
  await fury.click();
  await expect(fury).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () => {
      const domains = await catalog
        .getByTestId("card-tile")
        .evaluateAll((els) => els.map((el) => el.getAttribute("data-card-domains") ?? ""));
      return domains.length > 0 && domains.every((d) => d.includes("fury"));
    })
    .toBe(true);

  await catalog.getByRole("searchbox", { name: "Search" }).fill("Incinerate");
  const tile = catalog.locator('[data-testid="card-tile"][data-card-name="Incinerate"]');
  await expect(tile).toBeVisible();
  await expect(tile.getByTestId("card-art")).toBeVisible();

  await tile.getByRole("button", { name: "Add Incinerate" }).click();
  await expect(page.getByTestId("counter-main")).toHaveText("2/40");
  const bar2 = page.locator('[data-testid="curve-bar"][data-cost="2"]');
  await expect(bar2).toHaveAttribute("data-count", "1");

  if (isMobile(testInfo.project.name)) {
    await page.getByRole("tab", { name: "Deck", exact: true }).click();
    await expect(page.getByTestId("curve")).toBeVisible();
    await expect(page.getByTestId("breakdown-fury")).toContainText("2");
  } else {
    await expect(page.getByTestId("curve")).toBeVisible();
    await expect(page.getByTestId("breakdown-fury")).toContainText("2");
  }

  if (isMobile(testInfo.project.name))
    await page.getByRole("tab", { name: "Cards", exact: true }).click();
  await tile.getByRole("button", { name: "Add Incinerate" }).click();
  await expect(page.getByTestId("counter-main")).toHaveText("3/40");
  await expect(bar2).toHaveAttribute("data-count", "2");

  if (isMobile(testInfo.project.name))
    await page.getByRole("tab", { name: "Deck", exact: true }).click();
  await expect(bar2).toBeVisible();
  await expect(bar2).toHaveAttribute("data-count", "2");
  await expect(page.getByTestId("breakdown-fury")).toContainText("3");

  if (isMobile(testInfo.project.name))
    await page.getByRole("tab", { name: "Cards", exact: true }).click();
  await tile.getByRole("button", { name: "Remove Incinerate" }).click();
  await expect(page.getByTestId("counter-main")).toHaveText("2/40");
  await expect(bar2).toHaveAttribute("data-count", "1");
});

test("validation chips show missing setup and blocked copies while Save respects them", async ({
  page,
}) => {
  await page.goto("/decks/new");
  await expect(page.getByTestId("catalog-empty")).toBeVisible();
  await expect(page.getByTestId("legality")).toHaveAttribute("data-legal", "false");
  await expect(page.getByTestId("legality-status")).toContainText("Draft");
  const save = page.getByRole("button", { name: "Save deck" });
  await expect(save).toHaveAttribute("aria-disabled", "true");

  await page.getByTestId("legend-select").selectOption(annie.legend);
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("champion-select").selectOption(annie.champion);
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("Deck name").fill(`Chips ${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
  await expect(save).toHaveAttribute("aria-disabled", "false");

  await page.getByRole("searchbox", { name: "Search" }).fill("Incinerate");
  const tile = page
    .getByTestId("catalog")
    .locator('[data-testid="card-tile"][data-card-name="Incinerate"]');
  for (let i = 0; i < 3; i++) await tile.getByRole("button", { name: "Add Incinerate" }).click();
  await tile.getByRole("button", { name: "Add Incinerate" }).click();
  await expect(page.getByTestId("deck-notice")).toContainText("at most 3 copies");
  await expect(page.getByTestId("counter-main")).toHaveText("4/40");
  await expect(page.getByTestId("legality-status")).toContainText("Draft");
  await expect(page.getByTestId("issues")).toContainText("minimum is 40");
});

test("mobile: Cards and Deck switch the workspace with 44px targets and no overflow", async ({
  page,
}, testInfo) => {
  test.skip(!isMobile(testInfo.project.name), "mobile composition only");
  await page.goto("/decks/new");
  await pickLegendAndChampion(page);

  const cardsTab = page.getByRole("tab", { name: "Cards", exact: true });
  const deckTab = page.getByRole("tab", { name: "Deck", exact: true });
  await expect(cardsTab).toBeVisible();
  await expect(deckTab).toBeVisible();
  await expect(page.getByTestId("catalog")).toBeVisible();
  await expect(page.getByTestId("deck-contents")).toBeHidden();

  await deckTab.click();
  await expect(page.getByTestId("deck-contents")).toBeVisible();
  await expect(page.getByTestId("catalog")).toBeHidden();

  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await overflow()).toBeLessThanOrEqual(0);

  const smallTargets = await page
    .getByTestId("deck-editor")
    .locator("button, a, select, input")
    .evaluateAll((els) =>
      els
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return (
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            rect.width > 0 &&
            rect.height > 0 &&
            (rect.height < 44 || (el.tagName === "BUTTON" && rect.width < 44))
          );
        })
        .map(
          (el) =>
            `${el.tagName}:${el.getAttribute("aria-label") ?? el.textContent?.trim()}:${Math.round(
              el.getBoundingClientRect().height,
            )}x${Math.round(el.getBoundingClientRect().width)}`,
        ),
    );
  expect(smallTargets).toEqual([]);

  await cardsTab.click();
  await expect(page.getByTestId("catalog")).toBeVisible();
  await expect(page.getByTestId("deck-contents")).toBeHidden();
  expect(await overflow()).toBeLessThanOrEqual(0);
});
