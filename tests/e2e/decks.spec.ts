import { expect, test, type Page } from "@playwright/test";
import { STARTER_DECKS } from "../../src/lib/sim/cards";

const annie = STARTER_DECKS[0]!;
const catalog = (page: Page) => page.getByTestId("catalog");
const tile = (page: Page, name: string) =>
  catalog(page).locator(`[data-testid="card-tile"][data-card-name="${name}"]`);

/** Creates a deck name unique to this run (specs run in parallel on one database). */
const uniqueName = (label: string) => `${label} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function chooseLegendAndChampion(page: Page) {
  await page.getByTestId("legend-select").selectOption(annie.legend);
  await page.getByTestId("champion-select").selectOption(annie.champion);
}

async function addCopies(page: Page, tab: string, name: string, copies: number) {
  await page.getByRole("tab", { name: tab }).click();
  await page.getByRole("searchbox", { name: "Search" }).fill(name);
  const target = tile(page, name);
  await expect(target).toBeVisible();
  for (let i = 0; i < copies; i++)
    await target.getByRole("button", { name: `Add ${name}` }).click();
  await expect(target.getByTestId("copies")).toHaveText(String(copies));
}

test("the 4th copy of a card is blocked and the panel says why", async ({ page }) => {
  await page.goto("/decks/new");
  await expect(page.getByTestId("catalog-empty")).toBeVisible();
  await chooseLegendAndChampion(page);
  await addCopies(page, "Main Deck", "Incinerate", 3);
  await tile(page, "Incinerate").getByRole("button", { name: "Add Incinerate" }).click();
  await expect(tile(page, "Incinerate").getByTestId("copies")).toHaveText("3");
  await expect(page.getByTestId("deck-notice")).toContainText("at most 3 copies");
  await expect(page.getByTestId("counter-main")).toHaveText("4/40");
  await expect(page.getByTestId("legality-status")).toContainText("Draft");
  await expect(page.getByTestId("issues")).toContainText("minimum is 40");
});

test("cards outside the Legend's domain identity are not offered", async ({ page }) => {
  await page.goto("/decks/new");
  await chooseLegendAndChampion(page);
  await page.getByRole("searchbox", { name: "Search" }).fill("a");
  await expect(catalog(page).getByTestId("card-tile").first()).toBeVisible();
  const domains = await catalog(page)
    .getByTestId("card-tile")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-card-domains") ?? ""));
  expect(domains.length).toBeGreaterThan(5);
  for (const d of domains) expect(d).not.toMatch(/body|order|calm|mind/);
});

test("a legal deck turns the panel green, saves and survives a reload, then deletes", async ({
  page,
}) => {
  const name = uniqueName("Annie E2E");
  await page.goto("/decks/new");
  await page.getByLabel("Deck name").fill(name);
  await chooseLegendAndChampion(page);
  for (const { name: card, count } of annie.mainDeck.filter(({ name }) => name !== annie.champion))
    await addCopies(page, "Main Deck", card, count);
  for (const { name: rune, count } of annie.runes) await addCopies(page, "Runes", rune, count);
  for (const bf of annie.battlefields) await addCopies(page, "Battlefields", bf, 1);

  const legality = page.getByTestId("legality");
  await expect(page.getByTestId("counter-main")).toHaveText("40/40");
  await expect(page.getByTestId("counter-runes")).toHaveText("12/12");
  await expect(page.getByTestId("counter-battlefields")).toHaveText("3/3");
  await expect(legality).toHaveAttribute("data-legal", "true");
  await expect(page.getByTestId("legality-status")).toHaveText("Legal deck");

  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a legal deck.");

  await page.reload();
  await expect(page.getByLabel("Deck name")).toHaveValue(name);
  await expect(page.getByTestId("legend-select")).toHaveValue(annie.legend);
  await expect(page.getByTestId("legality")).toHaveAttribute("data-legal", "true");
  await expect(page.getByTestId("counter-main")).toHaveText("40/40");
  await expect(page.getByTestId("counter-runes")).toHaveText("12/12");

  await page.goto("/decks");
  const row = page.getByTestId("deck-row").filter({ hasText: name });
  await expect(row.getByTestId("deck-status")).toHaveText("Legal");

  await row.click();
  const renamed = `${name} renamed`;
  await page.getByLabel("Deck name").fill(renamed);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a legal deck.");
  await page.getByRole("link", { name: "Decks" }).click();
  const renamedRow = page.getByTestId("deck-row").filter({ hasText: renamed });
  await expect(renamedRow).toBeVisible();
  await renamedRow.click();
  await page.getByRole("button", { name: "Delete deck" }).click();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page).toHaveURL(/\/decks$/);
  await expect(renamedRow).toHaveCount(0);
});

test("an incomplete deck saves as a draft", async ({ page }) => {
  const name = uniqueName("Draft E2E");
  await page.goto("/decks/new");
  await expect(page.getByRole("button", { name: "Save deck" })).toBeDisabled();
  await chooseLegendAndChampion(page);
  await page.getByLabel("Deck name").fill(name);
  await addCopies(page, "Main Deck", "Gust", 2);
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a draft.");
  await page.goto("/decks");
  await expect(
    page.getByTestId("deck-row").filter({ hasText: name }).getByTestId("deck-status"),
  ).toHaveText("Draft");
});

test("an unknown deck id shows the not-found state", async ({ page }) => {
  await page.goto("/decks/00000000-0000-4000-8000-000000000000");
  await expect(page.getByTestId("deck-not-found")).toBeVisible();
});

test("the editor has no horizontal scroll", async ({ page }) => {
  await page.goto("/decks/new");
  await chooseLegendAndChampion(page);
  await expect(catalog(page).getByTestId("card-tile").first()).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
