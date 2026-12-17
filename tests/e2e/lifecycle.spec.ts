import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton, openSetup, toggleSetup } from "./helpers";

/** The opening hand of the mulligan on screen, as card ids. */
const mulliganCards = (page: Page) =>
  page.getByRole("list", { name: "Opening hand" }).locator("button:not([data-view-card])");

async function cardIds(page: Page): Promise<string[]> {
  return mulliganCards(page).evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute("data-card-id")!),
  );
}

/** Which seat's mulligan is on screen. */
const mulliganSeat = (page: Page) =>
  page.locator("section[data-mulligan-seat]").getAttribute("data-mulligan-seat");

/** Turn off the hot-seat auto-switch (#123) so this screen stays Player 1. */
async function stayAsPlayer1(page: Page) {
  await openSetup(page);
  const controls = page.getByRole("region", { name: "Practice" });
  await controls.getByLabel("Switch to the player who acts").uncheck();
  await controls.getByRole("button", { name: "Player 1" }).click();
  await toggleSetup(page);
}

test("a mulligan of 2 replaces exactly those 2 cards", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await stayAsPlayer1(page);
  await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
  // Keep the opponent's hand if it goes first; p1 is the seat at this screen.
  if ((await mulliganSeat(page)) === "p2")
    await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
  const original = await cardIds(page);
  await mulliganCards(page).nth(0).click();
  await mulliganCards(page).nth(1).click();
  await expect(page.getByText("2 of 2 selected")).toBeVisible();
  await page.getByRole("button", { name: "Confirm mulligan" }).click();
  const next = page.getByRole("heading", { name: /Opponent's mulligan|Ready to start/ });
  await expect(next).toBeVisible();
  if ((await next.textContent()) === "Opponent's mulligan") {
    await page.getByRole("button", { name: "Keep hand" }).click();
  }
  await expect(page.getByRole("heading", { name: "Ready to start" })).toBeVisible();
  const hand = page.getByRole("list", { name: "Your hand", exact: true }).locator("[data-card-id]");
  const kept = await hand.evaluateAll((items) =>
    items.map((item) => item.getAttribute("data-card-id")!),
  );
  expect(kept).toHaveLength(original.length);
  for (const id of original.slice(2)) expect(kept).toContain(id);
  expect(kept).not.toContain(original[0]);
  expect(kept).not.toContain(original[1]);
});

test("a third card can't be selected", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await mulliganCards(page).nth(0).click();
  await mulliganCards(page).nth(1).click();
  await expect(mulliganCards(page).nth(2)).toBeDisabled();
  await expect(mulliganCards(page).and(page.locator('[aria-pressed="true"]'))).toHaveCount(2);
  await mulliganCards(page).nth(0).click();
  await expect(mulliganCards(page).nth(2)).toBeEnabled();
});

test("after both mulligans, Start game goes to the First Player's Main phase", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await stayAsPlayer1(page);
  const firstIsYou =
    (await page.locator("section[data-mulligan-seat] strong").first().textContent()) === "You";
  await page.getByRole("button", { name: "Keep hand" }).click();
  await page.getByRole("button", { name: "Keep hand" }).click();
  await expect(page.getByRole("heading", { name: "Ready to start" })).toBeVisible();
  await page.getByRole("button", { name: "Start game" }).click();
  const who = firstIsYou ? "Your turn" : "Opponent's turn";
  await expect(page.getByText(new RegExp(`Turn 1 · ${who}`)).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ready to start" })).toHaveCount(0);
});

test("conceding shows the opponent as winner; Replay same shuffle returns to the same opening hand", async ({
  page,
}) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(mulliganCards(page)).not.toHaveCount(0);
  const opening = await cardIds(page);
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  const result = page.getByTestId("game-result");
  await expect(result.getByRole("heading", { name: "Opponent wins" })).toBeVisible();
  await expect(result.getByText("You conceded.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Concede", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Replay same shuffle" }).click();
  await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
  expect(await cardIds(page)).toEqual(opening);
  await expect(page).toHaveURL(/\/practice\?seed=1&vs=hotseat$/);
});

test("New game draws a new seed each time and a reload keeps it (#677)", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(mulliganCards(page)).not.toHaveCount(0);
  const seeds = [1];
  for (let round = 0; round < 2; round++) {
    await clickHeaderButton(page, "Concede");
    await page.getByRole("button", { name: "Concede game" }).click();
    const result = page.getByTestId("game-result");
    await expect(result.getByRole("heading", { name: "Opponent wins" })).toBeVisible();
    await expect(result.getByText("You conceded.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Concede", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "New game" }).click();
    await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
    await expect(page).toHaveURL(/\/practice\?seed=\d+&vs=hotseat$/);
    seeds.push(Number(new URL(page.url()).searchParams.get("seed")));
  }
  expect(new Set(seeds).size).toBe(3);
  // A reload keeps the seed of the match in progress.
  await page.reload();
  expect(Number(new URL(page.url()).searchParams.get("seed"))).toBe(seeds[2]);
});

test("New game starts a match with a new seed", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await page.getByRole("button", { name: "New game" }).click();
  await expect(page).toHaveURL(/\/practice\?seed=\d+&vs=hotseat$/);
  await expect(page).not.toHaveURL(/\/practice\?seed=1&vs=hotseat$/);
  await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
});

test("the mulligan and the result screen fit without horizontal scroll", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(page.getByRole("list", { name: "Opening hand" })).toBeVisible();
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await overflow()).toBeLessThanOrEqual(0);
  await clickHeaderButton(page, "Concede");
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Concede game" }).click();
  expect(await overflow()).toBeLessThanOrEqual(0);
});
