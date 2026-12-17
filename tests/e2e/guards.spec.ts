import { expect, test, type Page } from "@playwright/test";
import { STARTER_DECKS } from "../../src/lib/sim/cards";
import { openSetup } from "./helpers";

const annie = STARTER_DECKS[0]!;
const table = (page: Page) => page.getByTestId("match-table");
const abandon = (page: Page) => page.getByRole("group", { name: "Confirm abandon match" });

test("changing the deck mid-match asks first and cancel keeps the table", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(table(page)).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  const seq = await table(page).getAttribute("data-seq");
  const hand = page.getByRole("list", { name: "Opening hand" });
  const beforeHand = await hand.textContent();
  await openSetup(page);
  const p1 = page.getByLabel("Player 1 deck", { exact: true });

  await p1.selectOption("garen");
  const confirm = abandon(page);
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("Abandon current match?");
  await expect(confirm.getByRole("button", { name: "Keep playing" })).toBeFocused();
  await expect(page).toHaveURL(/\/practice\?seed=1&vs=hotseat$/);
  await expect(table(page)).toHaveAttribute("data-seq", seq!);
  await expect(p1).toHaveValue("annie");

  await confirm.getByRole("button", { name: "Keep playing" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(p1).toHaveValue("annie");
  await expect(page).toHaveURL(/\/practice\?seed=1&vs=hotseat$/);
  await expect(table(page)).toHaveAttribute("data-seq", seq!);
  await expect(hand).toHaveText(beforeHand!);

  await p1.selectOption("garen");
  await abandon(page).getByRole("button", { name: "Abandon match" }).click();
  await expect(page).toHaveURL(/\/practice\?seed=1&vs=hotseat&p1=garen$/);
});

test("leaving practice with a live match asks before going home or back", async ({ page }) => {
  await page.goto("/practice?seed=1&setup=auto");
  // On a phone the header's Play link yields to Leave in the board rail (#504).
  const play = page
    .getByRole("link", { name: /^(Play|Leave)$/ })
    .filter({ visible: true })
    .first();
  await play.click();
  const confirm = abandon(page);
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Keep playing" }).click();
  await expect(page).toHaveURL(/\/practice\?seed=1(&setup=auto)?$/);

  await play.click();
  await abandon(page).getByRole("button", { name: "Leave match" }).click();
  await expect(page).toHaveURL(/\/play$/);

  await page.getByRole("link", { name: "Play vs Bot" }).click();
  await expect(table(page)).toBeVisible();
  await page.waitForTimeout(200);
  await page.goBack();
  await expect(abandon(page)).toBeVisible();
  await expect(page).toHaveURL(/\/practice\?/);
  await abandon(page).getByRole("button", { name: "Keep playing" }).click();
  await expect(abandon(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/practice\?/);
});

test("deck edits ask before leaving and survive a reload as a restoreable draft", async ({
  page,
}) => {
  await page.goto("/decks/new");
  const name = `Guard draft ${Date.now()}`;
  await page.getByLabel("Deck name").fill(name);
  await expect(page.getByTestId("unsaved-indicator")).toHaveText("Unsaved changes");

  await page.getByRole("link", { name: "Cards", exact: true }).filter({ visible: true }).click();
  const confirm = page.getByRole("group", { name: "Confirm leave deck" });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("Discard unsaved changes?");
  await expect(confirm.getByRole("button", { name: "Stay" })).toBeFocused();
  await expect(page).toHaveURL(/\/decks\/new$/);
  await expect(page.getByLabel("Deck name")).toHaveValue(name);
  await confirm.getByRole("button", { name: "Stay" }).click();
  await expect(confirm).toHaveCount(0);

  await page.getByTestId("legend-select").selectOption(annie.legend);
  await page.getByTestId("champion-select").selectOption(annie.champion);
  await page.reload();
  const banner = page.getByTestId("draft-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Restore draft");
  await expect(banner).toContainText("Discard");
  await expect(page.getByLabel("Deck name")).toHaveValue("");

  await banner.getByRole("button", { name: "Restore draft" }).click();
  await expect(page.getByLabel("Deck name")).toHaveValue(name);
  await expect(page.getByTestId("legend-select")).toHaveValue(annie.legend);
  await expect(page.getByTestId("champion-select")).toHaveValue(annie.champion);
  await expect(banner).toHaveCount(0);
  await expect(page.getByTestId("unsaved-indicator")).toBeVisible();

  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("draft-banner")).toHaveCount(0);
  const keys = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith("riftbound.deck-draft.")),
  );
  expect(keys).toEqual([]);
});
