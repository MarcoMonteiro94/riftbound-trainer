import { expect, test, type Page } from "@playwright/test";
import { formatDeckText, STARTER_DECKS, TOURNAMENT_DECKS } from "../../src/lib/sim/cards";
import { closeSetup, openSetup, passSetup } from "./helpers";
import { chooseMatchOptions, chooseMode, deckTile, openDeckWindow, openPlay } from "./support/play";

const annie = STARTER_DECKS[0]!;
const unavailableCopy =
  "Saved decks are unavailable — the local database isn't connected. Built-in starters still work.";

const noGenericRetry = async (page: Page) => {
  await expect(page.getByText("Try again")).toHaveCount(0);
  await expect(page.getByText("Couldn't load your decks.")).toHaveCount(0);
  await expect(page.getByText("Couldn't load all saved decks.")).toHaveCount(0);
};

test("/decks and /decks/[id] show the unavailable state with Retry and README link", async ({
  page,
}) => {
  await page.goto("/decks");
  await expect(page.getByTestId("decks-unavailable")).toContainText(unavailableCopy);
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByRole("link", { name: "README" })).toBeVisible();
  await expect(page.getByRole("link", { name: ".env.example" })).toBeVisible();
  // A warning, not an error: the built-in starters are still listed and playable.
  await expect(page.getByTestId("starter-row")).toHaveCount(STARTER_DECKS.length);
  await expect(page.getByTestId("tournament-row")).toHaveCount(TOURNAMENT_DECKS.length);
  await expect(page.getByRole("link", { name: `Play ${annie.name}` })).toBeVisible();
  await expect(page.getByTestId("decks-empty")).toHaveCount(0);
  await noGenericRetry(page);

  await page.goto("/decks/00000000-0000-4000-8000-000000000000");
  await expect(page.getByTestId("deck-load-error")).toContainText(unavailableCopy);
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByTestId("deck-not-found")).toHaveCount(0);
  await noGenericRetry(page);
});

test("/decks/new saves a local draft that reopens after reload", async ({ page }) => {
  await page.goto("/decks/new");
  await page.getByLabel("Deck name").fill("Offline draft");
  await page.getByTestId("legend-select").selectOption(annie.legend);
  await page.getByTestId("champion-select").selectOption(annie.champion);
  // One click is enough without a database (#759): it saves the local draft right away.
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/local\/local-/);
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a local draft.");
  const localPath = new URL(page.url()).pathname;

  await page.reload();
  await expect(page.getByLabel("Deck name")).toHaveValue("Offline draft");
  await expect(page.getByTestId("legend-select")).toHaveValue(annie.legend);
  await expect(page.getByTestId("champion-select")).toHaveValue(annie.champion);

  await page.goto("/decks");
  const row = page.getByTestId("local-row").filter({ hasText: "Offline draft" });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(new RegExp(`${localPath}$`));
});

test("/decks/import can save a legal local draft and play it in practice", async ({ page }) => {
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(formatDeckText(annie));
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await page.getByLabel("Deck name").fill("Local Annie");
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/local\/local-/);
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a legal local draft.");
  const localId = new URL(page.url()).pathname.split("/").at(-1)!;

  await page.reload();
  await expect(page.getByTestId("legality")).toHaveAttribute("data-legal", "true");
  await page.getByRole("link", { name: "Play in practice" }).click();
  await expect(page).toHaveURL(new RegExp(`/practice\\?seed=\\d+&p1=${localId}`));
  await passSetup(page);
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck", { exact: true })).toHaveValue(localId);
  await closeSetup(page);
  const opening = page
    .getByRole("list", { name: "Opening hand" })
    .locator("button:not([data-view-card])");
  await expect(opening).toHaveCount(4);
  await noGenericRetry(page);
});

test("pasted list → local draft → equipped on /play → bot match on Hard", async ({ page }) => {
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(formatDeckText(annie));
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await page.getByLabel("Deck name").fill("Local Annie");
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/local\/local-/);
  const localId = new URL(page.url()).pathname.split("/").at(-1)!;

  await openPlay(page);
  const deckWindow = await openDeckWindow(page);
  await expect(deckWindow.locator('[data-testid^="deck-tile-"]')).toHaveCount(
    STARTER_DECKS.length + TOURNAMENT_DECKS.length + 1,
  );
  await deckTile(page, localId).click();
  await expect(page.getByTestId("play-you").getByRole("heading", { level: 2 })).toHaveText(
    "Local Annie",
  );
  await chooseMode(page, "Bot");
  await chooseMatchOptions(page, { level: "Hard", first: "Me" });
  await page.getByRole("link", { name: "Play vs Bot" }).click();

  await expect(page).toHaveURL(/\/practice\?/);
  const url = new URL(page.url());
  expect(url.searchParams.get("p1")).toBe(localId);
  expect(url.searchParams.get("vs")).toBe("bot");
  expect(url.searchParams.get("level")).toBe("dificil");
  expect(url.searchParams.get("first")).toBe("p1");
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck", { exact: true })).toHaveValue(localId);
  await expect(page.getByRole("button", { name: "Hard", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await closeSetup(page);
  await expect(
    page.getByRole("list", { name: "Opening hand" }).locator("button:not([data-view-card])"),
  ).toHaveCount(4);
});

test("/practice stays quiet with starters and explains a missing saved deck", async ({ page }) => {
  await page.goto("/practice?seed=1&setup=auto");
  await expect(
    page.getByRole("list", { name: "Opening hand" }).locator("button:not([data-view-card])"),
  ).toHaveCount(4);
  await expect(page.getByText("Couldn't load all saved decks.")).toHaveCount(0);
  await expect(page.getByText(unavailableCopy)).toHaveCount(0);
  await noGenericRetry(page);

  await page.goto("/practice?seed=1&p1=00000000-0000-4000-8000-000000000000&setup=auto");
  await expect(page.getByTestId("practice-decks-unavailable")).toContainText(unavailableCopy);
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByText(/Unknown deck/)).toHaveCount(0);
  await noGenericRetry(page);

  // #913: the error heading receives focus and the screen never scrolls sideways.
  const heading = page.getByRole("heading", { level: 1, name: "Can't load this saved deck" });
  await expect(heading).toBeVisible();
  await expect(heading).toHaveAttribute("tabindex", "-1");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.textContent?.trim()))
    .toBe("Can't load this saved deck");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});

test("/play Try again without a database confirms 'Still unavailable' (#700)", async ({ page }) => {
  await openPlay(page);
  await openDeckWindow(page);
  const notice = page.getByTestId("play-decks-unavailable");
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("Couldn’t load your saved decks.");
  const retry = notice.getByRole("button", { name: "Try again" });
  await retry.click();
  await expect(notice.getByText("Still unavailable")).toBeVisible();
  await expect(retry).toBeEnabled();
  await expect(notice.getByRole("button")).not.toHaveAttribute("aria-busy", "true");
});
