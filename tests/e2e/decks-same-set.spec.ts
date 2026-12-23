import { expect, test } from "@playwright/test";
import { findCatalogCard, formatDeckText, STARTER_DECKS } from "../../src/lib/sim/cards";
import { openDeckWindow, openPlay } from "./support/play";

const annie = STARTER_DECKS[0]!;
const garen = STARTER_DECKS[1]!;
const annieDomains = findCatalogCard(annie.legend)!
  .domains.map((domain) => domain[0]!.toUpperCase() + domain.slice(1))
  .join(" / ");
const uniqueName = (label: string) => `${label} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

test("a saved deck shows up in /decks and in the /play deck window, with the starters", async ({
  page,
}) => {
  const name = uniqueName("A6 Annie");
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(formatDeckText(annie));
  await page.getByLabel("Deck name").fill(name);
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);

  await page.goto("/decks");
  const list = page.getByTestId("deck-list");
  for (const starter of [annie, garen]) {
    await expect(list.getByTestId("starter-row").filter({ hasText: starter.name })).toBeVisible();
  }
  const row = list.getByTestId("deck-row").filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(row).toContainText(annieDomains);
  await expect(row.locator("img").first()).toBeVisible();
  await expect(page.getByTestId("decks-empty")).toHaveCount(0);

  await openPlay(page);
  const deckWindow = await openDeckWindow(page);
  // No /play os decks do catálogo se leem "nome, epíteto" (#1301).
  for (const shown of ["Annie, Dark Child", "Garen, Might of Demacia"]) {
    await expect(deckWindow.getByText(shown, { exact: true })).toBeVisible();
  }
  await deckWindow.getByRole("button", { name: "Yours", exact: true }).click();
  await expect(deckWindow.getByText(name, { exact: true })).toBeVisible();
});
