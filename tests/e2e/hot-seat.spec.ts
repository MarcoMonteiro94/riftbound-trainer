import { expect, test, type Page } from "@playwright/test";
import { STARTER_DECKS } from "../../src/lib/sim/cards";
import { clickHeaderButton, closeSetup, openSetup } from "./helpers";

// Hot-seat practice (#123): the seat switch, the reveal toggle, restart with
// the same seed or a new one, and a deck per side.

const table = (page: Page) => page.getByTestId("table");
const controls = (page: Page) => page.getByRole("region", { name: "Practice" });
const autoSwitch = (page: Page) => controls(page).getByLabel("Switch to the player who acts");
const reveal = (page: Page) => controls(page).getByLabel("Reveal the opponent's hand and deck");

/** Accessible names of the cards in a hand list. */
async function names(page: Page, list: string): Promise<string[]> {
  const cards = page.getByRole("list", { name: list, exact: true }).locator('[role="img"]');
  // evaluateAll does not wait for the client-rendered hand to mount.
  await expect(cards.first()).toBeVisible();
  return cards.evaluateAll((items) =>
    items.map((card) => card.getAttribute("aria-label")!.split(",")[0]!),
  );
}

const openingHand = async (page: Page) => {
  const buttons = page
    .getByRole("list", { name: "Opening hand" })
    .locator("button:not([data-view-card])");
  await expect(buttons.first()).toBeVisible();
  return buttons.evaluateAll((items) => items.map((b) => b.getAttribute("data-card-id")!));
};

test("with auto-switch, ending p1's turn moves the table to p2's view", async ({ page }) => {
  await page.goto("/practice?scenario=main-phase");
  await openSetup(page);
  await expect(table(page)).toHaveAttribute("data-viewer", "p1");
  await expect(autoSwitch(page)).toBeChecked();
  await closeSetup(page);
  await page.getByTestId("chain-action").click();
  await expect(table(page)).toHaveAttribute("data-viewer", "p2");
  await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
  await expect(page.locator("header").getByText(/^Turn \d/)).toContainText("Your turn");
  await expect(page.getByTestId("chain-action")).toBeEnabled();
  await openSetup(page);
  await expect(controls(page).getByRole("button", { name: "Player 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("the seat switch changes the view by hand", async ({ page }) => {
  await page.goto("/practice?scenario=main-phase");
  await openSetup(page);
  await autoSwitch(page).uncheck();
  await controls(page).getByRole("button", { name: "Player 2" }).click();
  await closeSetup(page);
  await expect(table(page)).toHaveAttribute("data-viewer", "p2");
  await expect(page.getByTestId("chain-action")).toBeDisabled();
});

test("reveal off shows p2's hand face down; on, it shows the names", async ({ page }) => {
  await page.goto("/practice?scenario=main-phase");
  const hand = "Cards in the opponent's hand";
  const hidden = await names(page, hand);
  expect(hidden.length).toBeGreaterThan(0);
  expect(new Set(hidden)).toEqual(new Set(["Hidden card"]));
  await openSetup(page);
  await reveal(page).check();
  await closeSetup(page);
  const shown = await names(page, hand);
  expect(shown).toHaveLength(hidden.length);
  for (const name of shown) expect(name).toMatch(/^b-/);
  await page.locator('[data-pile="main-deck"][aria-label^="Opponent: Main Deck"]').click();
  const deckViewer = page.getByTestId("pile-viewer");
  await expect(deckViewer).toBeVisible();
  await expect(
    deckViewer.getByRole("list", { name: "Opponent: Main Deck, top first" }).getByRole("listitem"),
  ).not.toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(deckViewer).toHaveCount(0);
  await openSetup(page);
  await reveal(page).uncheck();
  await closeSetup(page);
  expect(new Set(await names(page, hand))).toEqual(new Set(["Hidden card"]));
});

test("restarting with the same seed brings back the same opening hand", async ({ page }) => {
  await page.goto("/practice?seed=5&vs=hotseat");
  const seat = await page.locator("section[data-mulligan-seat]").getAttribute("data-mulligan-seat");
  const opening = await openingHand(page);
  expect(opening.length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(page.locator("section[data-mulligan-seat]")).not.toHaveAttribute(
    "data-mulligan-seat",
    seat!,
  );
  await openSetup(page);
  await controls(page).getByRole("button", { name: "Replay same shuffle" }).click();
  await page.getByRole("button", { name: "Abandon match" }).click();
  await closeSetup(page);
  await expect(page.locator("section[data-mulligan-seat]")).toHaveAttribute(
    "data-mulligan-seat",
    seat!,
  );
  expect(await openingHand(page)).toEqual(opening);
  await expect(page).toHaveURL(/\/practice\?seed=5&vs=hotseat$/);
});

test("New game starts another match and the link can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/practice?seed=5&vs=hotseat");
  await openSetup(page);
  await expect(controls(page)).toContainText("Seed 5");
  await controls(page).getByRole("button", { name: "Copy link" }).click();
  await expect(
    controls(page).getByRole("status").filter({ hasText: "Link copied." }),
  ).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/\/practice\?seed=5&vs=hotseat$/);
  await controls(page).getByRole("button", { name: "New game" }).click();
  await page.getByRole("button", { name: "Abandon match" }).click();
  await expect(page).toHaveURL(/\/practice\?seed=\d+&vs=hotseat$/);
  await expect(page).not.toHaveURL(/\/practice\?seed=5&vs=hotseat$/);
});

test("a different deck per side shows in each side's hand", async ({ page }) => {
  const deckNames = (id: string) => {
    const deck = STARTER_DECKS.find((candidate) => candidate.id === id)!;
    return new Set([deck.legend, deck.champion, ...deck.mainDeck.map((entry) => entry.name)]);
  };
  const annie = deckNames("annie");
  const garen = deckNames("garen");
  await page.goto("/practice?seed=5&vs=hotseat");
  await openSetup(page);
  await controls(page).getByLabel("Player 1 deck").selectOption("garen");
  await page.getByRole("button", { name: "Abandon match" }).click();
  await expect(page).toHaveURL(/\/practice\?seed=5&vs=hotseat&p1=garen$/);
  await openSetup(page);
  await controls(page).getByLabel("Player 2 deck").selectOption("annie");
  await page.getByRole("button", { name: "Abandon match" }).click();
  await expect(page).toHaveURL(/\/practice\?seed=5&vs=hotseat&p1=garen&p2=annie$/);
  await openSetup(page);
  await autoSwitch(page).uncheck();
  await controls(page).getByRole("button", { name: "Player 1" }).click();
  await closeSetup(page);
  await expect(table(page)).toHaveAttribute("data-viewer", "p1");
  const p1 = await names(page, "Cards in your hand");
  expect(p1.length).toBeGreaterThan(0);
  for (const name of p1) expect(garen.has(name)).toBe(true);
  await openSetup(page);
  await controls(page).getByRole("button", { name: "Player 2" }).click();
  await closeSetup(page);
  await expect(table(page)).toHaveAttribute("data-viewer", "p2");
  const p2 = await names(page, "Cards in your hand");
  expect(p2.length).toBeGreaterThan(0);
  for (const name of p2) expect(annie.has(name)).toBe(true);
});

test("the practice controls fit a phone without horizontal scroll", async ({ page }) => {
  await page.goto("/practice?seed=5&vs=hotseat&p1=garen");
  await openSetup(page);
  await expect(controls(page)).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the combat damage decision shows only for the seat that decides", async ({ page }) => {
  await page.goto("/practice?scenario=assign-damage");
  const panel = page.getByRole("form", { name: "Assign combat damage" });
  await expect(panel).toBeVisible();
  const deciding = await page.getByTestId("active-seat").textContent();
  const other = deciding === "Player 1" ? "Player 2" : "Player 1";
  await openSetup(page);
  await autoSwitch(page).uncheck();
  await controls(page).getByRole("button", { name: other }).click();
  await closeSetup(page);
  await expect(panel).toBeHidden();
  await openSetup(page);
  await controls(page).getByRole("button", { name: deciding! }).click();
  await closeSetup(page);
  await expect(panel).toBeVisible();
});

test("Concede and the result follow the seat at the screen", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await openSetup(page);
  await autoSwitch(page).uncheck();
  await controls(page).getByRole("button", { name: "Player 2" }).click();
  await closeSetup(page);
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  const result = page.getByTestId("game-result");
  await expect(result.getByRole("heading", { name: "Opponent wins" })).toBeVisible();
  await expect(result.getByText("You conceded.")).toBeVisible();
});
