import { expect, test } from "@playwright/test";

// #749: against the bot the log and the Showdown chip name it "Bot", never "Opponent".
test("the log and the Showdown line name the bot 'Bot'", async ({ page }) => {
  await page.goto("/practice?scenario=showdown&vs=bot");
  const detail = page.getByTestId("showdown-detail");
  await expect(detail).toHaveText("Focus: You");
  await page.getByTestId("chain-action").click();
  await expect(
    page.getByTestId("turn-log").getByText("You passed Focus to Bot").first(),
  ).toBeAttached();
  await expect(page.getByText(/Opponent passed/)).toHaveCount(0);
  // While the Showdown lasts the chip names the bot, never "Opponent".
  if (await detail.count()) await expect(detail).not.toContainText("Opponent");
});
