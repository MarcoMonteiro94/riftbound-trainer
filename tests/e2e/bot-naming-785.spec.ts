import { expect, test } from "@playwright/test";
import { clickHeaderButton, pickBattlefield } from "./helpers";

// #785: against the bot, the turn banner, the secret-pick hint, the opponent hand
// aria-label and the concede confirmation say "Bot", never "Opponent". Hot-seat keeps "Opponent".

test("interactive setup and mulligan against the bot say Bot", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=bot");
  const pick = page.getByTestId("battlefield-pick");
  await expect(pick).toBeVisible();
  await expect(pick).toContainText("Bot picks in secret too. Both are revealed together.");
  await expect(pick).not.toContainText("Opponent");
  await pickBattlefield(page, 1);

  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole("list", { name: /^Bot's hand: \d+ cards$/ })).toBeVisible();
  await expect(page.getByTestId("mulligan")).not.toContainText("Opponent");
});

test("in-game against the bot the hand aria-label and turn banner say Bot", async ({ page }) => {
  await page.goto("/practice?scenario=main-phase&vs=bot");
  const table = page.getByTestId("match-table");
  await expect(table).toBeVisible();
  await expect(page.getByRole("list", { name: "Cards in Bot's hand" })).toBeVisible();
  const hand = page.locator('[data-area="opponent-hand"]');
  await expect(hand).toHaveAttribute("aria-label", "Bot's hand");
  await expect(hand).not.toContainText("Opponent");

  await page.getByTestId("chain-action").click();
  const notice = page.getByTestId("match-notice");
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText("Bot's turn");
  await expect(notice).not.toContainText("Opponent");
});

test("concede confirmation against the bot says Bot wins", async ({ page }) => {
  await page.goto("/practice?scenario=main-phase&vs=bot");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await clickHeaderButton(page, "Concede");
  const group = page.getByRole("dialog", { name: "Confirm concede" });
  await expect(group).toContainText("Concede this game? Bot wins.");
  await expect(group).not.toContainText("Opponent");
});

test("hot-seat keeps Opponent in the hand label, turn banner, secret hint and concede", async ({
  page,
}) => {
  await page.goto("/practice?seed=1&vs=hotseat&setup=interactive");
  await expect(page.getByTestId("battlefield-pick")).toContainText(
    "Your opponent picks in secret too. Both are revealed together.",
  );

  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
  await expect(page.getByRole("list", { name: /^Opponent's hand: \d+ cards$/ })).toBeVisible();

  await page.goto("/practice?scenario=main-phase&vs=hotseat");
  await expect(page.getByRole("list", { name: "Cards in the opponent's hand" })).toBeVisible();
  await page.getByTestId("chain-action").click();
  await expect(page.getByTestId("match-notice")).toHaveText(/^(Your turn|Opponent's turn)$/);
  await clickHeaderButton(page, "Concede");
  await expect(page.getByRole("dialog", { name: "Confirm concede" })).toContainText(
    "Concede this game? Your opponent wins.",
  );
});
