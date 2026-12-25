import { expect, test, type Page } from "@playwright/test";
import { closeSetup, openSetup, passSetup, pinOneGame } from "./helpers";
import { STARTER_DECKS } from "../../src/lib/sim/cards";

test.beforeEach(({ page }) => pinOneGame(page));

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

async function expectAnnieOpeningHand(page: Page) {
  const opening = page
    .getByRole("list", { name: "Opening hand" })
    .locator("button:not([data-view-card])");
  await expect(opening).toHaveCount(4);
  for (const card of await opening.all()) {
    const label = await card.getAttribute("aria-label");
    expect(annie.mainDeck.some(({ name }) => name === label?.split(",")[0])).toBe(true);
  }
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
  test.setTimeout(60_000);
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
  const savedId = new URL(page.url()).pathname.split("/").at(-1)!;

  await page.reload();
  await expect(page.getByLabel("Deck name")).toHaveValue(name);
  await expect(page.getByTestId("legend-select")).toHaveValue(annie.legend);
  await expect(page.getByTestId("legality")).toHaveAttribute("data-legal", "true");
  await expect(page.getByTestId("counter-main")).toHaveText("40/40");
  await expect(page.getByTestId("counter-runes")).toHaveText("12/12");

  const play = page.getByRole("link", { name: "Play in practice" });
  await expect(play).toBeVisible();
  if (process.env.PRACTICE_SCREENSHOTS) {
    await play.scrollIntoViewIfNeeded();
    await play
      .locator("..")
      .screenshot({ path: test.info().outputPath("editor-play.png"), scale: "css" });
  }
  await play.click();
  await expect(page).toHaveURL(/\/practice\?seed=\d+&p1=/);
  await passSetup(page);
  await expect(page.getByTestId("match-source")).toContainText(name);
  await openSetup(page);
  const p1 = page.getByLabel("Player 1 deck", { exact: true });
  const p2 = page.getByLabel("Player 2 deck", { exact: true });
  await expect(p1).toHaveValue(savedId);
  await expect(page.getByTestId("deck-summary").first()).toContainText(
    `${annie.legend} · ${annie.champion} · 40 cards`,
  );
  await expect(page.getByText(/without scripts? plays? without rules text/)).toHaveCount(0);
  const practice = page.getByRole("region", { name: "Practice" });
  if (process.env.PRACTICE_SCREENSHOTS)
    await practice.screenshot({
      path: test.info().outputPath("practice-saved-deck.png"),
      scale: "css",
    });
  await closeSetup(page);
  await expectAnnieOpeningHand(page);
  await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(page.getByRole("button", { name: "Keep hand" })).toHaveCount(0);
  await openSetup(page);
  await practice.getByRole("button", { name: "Hot-seat" }).click();
  await page.getByRole("button", { name: "Abandon match" }).click();
  await expect(page).toHaveURL(/vs=hotseat/);
  await openSetup(page);
  await p1.selectOption("annie");
  await page.getByRole("button", { name: "Abandon match" }).click();
  await expect(page.getByTestId("match-source")).toContainText("Annie – Dark Child");
  await openSetup(page);
  await expect(p1).toHaveValue("annie");
  await p2.selectOption({ label: name });
  await page.getByRole("button", { name: "Abandon match" }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]p2=${savedId}`));
  await openSetup(page);
  await expect(p2).toHaveValue(savedId);
  await expect(page.getByText(/without scripts? plays? without rules text/)).toHaveCount(0);
  await page.reload();
  await openSetup(page);
  await expect(p2).toHaveValue(savedId);
  await closeSetup(page);
  const mulligan = page.locator("[data-mulligan-seat]");
  if ((await mulligan.getAttribute("data-mulligan-seat")) === "p1")
    await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(mulligan).toHaveAttribute("data-mulligan-seat", "p2");
  await expectAnnieOpeningHand(page);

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
  const draftCta = page.getByTestId("play-cta");
  await expect(draftCta).toHaveText("Play in practice");
  await expect(draftCta).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("play-missing")).toContainText("Fix");
  await expect(page.getByTestId("issues")).toContainText("minimum is 40");
  const id = new URL(page.url()).pathname.split("/").at(-1);
  await page.goto(`/practice?seed=4&p1=${id}&setup=auto`);
  await expect(page.getByRole("alert").filter({ hasText: "Unknown deck" })).toBeVisible();
  await page.goto("/practice?seed=4&setup=auto");
  await expect(page.getByRole("option", { name, exact: true })).toHaveCount(0);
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
