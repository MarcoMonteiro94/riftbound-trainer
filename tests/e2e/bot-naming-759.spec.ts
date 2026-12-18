import { expect, test } from "@playwright/test";

// #759: against the bot, the side panel, the scoreboard and the plates say "Bot", never "Opponent".
const SHOTS = process.env.SHOTS_DIR;

test("a bot match names the other seat 'Bot' everywhere", async ({ page }) => {
  await page.goto("/practice?scenario=showdown&vs=bot");
  const table = page.getByTestId("match-table");
  await expect(table).toBeVisible();
  await expect(page.getByTestId("showdown-detail")).toHaveText("Focus: You");
  await page.getByTestId("chain-action").click();
  await expect(page.getByTestId("showdown-detail")).not.toContainText("Opponent");
  // Nothing visible or announced says "Opponent" (the Setup menu's "Opponent" picker aside).
  await expect(page.getByTestId("player-plate-opponent")).toHaveAttribute("aria-label", /^Bot:/);
  await expect(page.getByLabel("Score", { exact: true })).toContainText("Bot");
  await expect(page.getByTestId("player-plate-opponent")).not.toContainText("Opponent");
  await expect(page.getByLabel("Score", { exact: true })).not.toContainText("Opponent");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bot-naming-desktop.png` });
});

test("a hot-seat match keeps 'Opponent'", async ({ page }) => {
  await page.goto("/practice?scenario=showdown");
  await expect(page.getByLabel("Score", { exact: true })).toContainText("Opponent");
});
