import { expect, test, type Page } from "@playwright/test";
import { formatDeckText, STARTER_DECKS } from "../../src/lib/sim/cards";
import { clickHeaderButton, closeSetup, openSetup, pinOneGame } from "./helpers";

const annie = STARTER_DECKS[0]!;
const annieList = {
  legend: annie.legend,
  champion: annie.champion,
  mainDeck: annie.mainDeck.filter((entry) => entry.name !== annie.champion),
  runes: annie.runes,
  battlefields: annie.battlefields,
};
const uniqueName = (label: string) => `${label} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

// A 1x1 PNG answers the Next image optimizer, so no spec touches the network.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await pinOneGame(page);
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

/** Saves a legal Annie deck through the Import list screen and returns its id. */
async function createLegalDeck(page: Page, name: string): Promise<string> {
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(formatDeckText(annieList));
  await expect(page.getByTestId("import-status")).toHaveText("Legal deck");
  await page.getByLabel("Deck name").fill(name);
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("save-status")).toHaveText("Saved as a legal deck.");
  return new URL(page.url()).pathname.split("/").at(-1)!;
}

test("cards → add to deck → editor count → Save & play → practice with the saved deck", async ({
  page,
}) => {
  const name = uniqueName("Flow Annie");
  const id = await createLegalDeck(page, name);

  await page.goto("/cards?q=Flash");
  const tile = page.locator('[data-testid="card-tile"][data-card-name="Flash"]');
  await expect(tile).toBeVisible();
  await tile.getByRole("button", { name: "Preview Flash" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByTestId("add-to-deck-open").click();
  const add = page.getByRole("link", { name: `Add Flash to ${name}` });
  await expect(add).toBeVisible();
  await add.click();

  await expect(page).toHaveURL(new RegExp(`/decks/${id}(\\?|$)`));
  await expect(page.getByTestId("counter-main")).toHaveText("41 (min 40)");
  const flashRow = page.locator('[data-testid="deck-entry"][data-card-name="Flash"]');
  await expect(flashRow.getByTestId("entry-count")).toHaveText("3");

  const cta = page.getByTestId("play-cta");
  await expect(cta).toHaveText("Save & play");
  await cta.click();
  await expect(page).toHaveURL(new RegExp(`/practice\\?seed=\\d+&p1=${id}`));
  await expect(page.getByTestId("match-source")).toContainText(name);
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck", { exact: true })).toHaveValue(id);

  // The dirty deck was saved before the match started.
  await page.goto(`/decks/${id}`);
  await expect(page.getByTestId("counter-main")).toHaveText("41 (min 40)");
  await expect(
    page.locator('[data-testid="deck-entry"][data-card-name="Flash"]').getByTestId("entry-count"),
  ).toHaveText("3");
});

test("a Legend in the library starts a new deck with that Legend", async ({ page }) => {
  await page.goto(`/cards?q=${encodeURIComponent("Annie - Dark Child")}`);
  const tile = page.locator(`[data-testid="card-tile"][data-card-name="${annie.legend}"]`);
  await expect(tile).toBeVisible();
  await tile.getByRole("button", { name: `Preview ${annie.legend}` }).click();
  await page.getByTestId("add-to-deck-open").click();
  const newDeck = page.getByTestId("new-deck-link");
  await expect(newDeck).toHaveText("New deck with this Legend");
  await newDeck.click();
  await expect(page).toHaveURL(/\/decks\/new\?add=/);
  await expect(page.getByTestId("legend-select")).toHaveValue(annie.legend);
});

test("direct Play, deep link and result Change deck keep the saved deck context", async ({
  page,
}) => {
  const name = uniqueName("Direct Annie");
  const id = await createLegalDeck(page, name);

  await page.goto("/decks");
  const playLink = page.getByRole("link", { name: `Play ${name}` });
  await expect(playLink).toBeVisible();
  await playLink.click();
  await expect(page).toHaveURL(new RegExp(`/practice\\?seed=\\d+&p1=${id}`));
  await expect(page.getByTestId("match-source")).toContainText(name);
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck", { exact: true })).toHaveValue(id);
  await closeSetup(page);

  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(page.getByTestId("game-result")).toBeVisible();
  await page.getByRole("link", { name: "Change deck" }).click();
  await expect(page).toHaveURL(/\/play#saved-decks$/);
  // "Change deck" lands on the deck window, with the deck of the match chosen (#1301).
  const deckWindow = page.getByTestId("deck-window");
  await expect(deckWindow.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
  await deckWindow.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("play-you")).toContainText(name);

  await page.goto(`/practice?seed=4&p1=${id}&setup=auto`);
  await expect(page.getByTestId("match-source")).toContainText(name);
  await openSetup(page);
  await expect(page.getByLabel("Player 1 deck", { exact: true })).toHaveValue(id);
});
