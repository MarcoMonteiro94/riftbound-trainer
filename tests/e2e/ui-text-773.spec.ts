import { expect, test } from "@playwright/test";
import { clickHeaderButton } from "./helpers";

// #773 / #775: one turn number in the panel and the log, and "Bot" (not "Opponent") on the
// setup and result screens against the bot. Hot-seat keeps "Opponent".
const SHOTS = process.env.SHOTS_DIR;

test("the log header and the panel share one turn number", async ({ page }, testInfo) => {
  await page.goto("/practice?scenario=main-phase&vs=bot");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByTestId("turn-block")).toHaveAttribute("data-title", "Turn 1");
  await page.getByTestId("chain-action").click();
  // The opponent's turn is its own Turn 1, as in the panel, not the global "Turn 2".
  await expect(page.getByTestId("turn-block")).toHaveAttribute("data-title", "Turn 1");
  await expect(page.getByTestId("turn-block")).toHaveAttribute("data-detail", /^Bot's turn/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/turn-number-${testInfo.project.name}.png` });
});

test("against the bot the result says Bot wins", async ({ page }, testInfo) => {
  await page.goto("/practice?seed=1&vs=bot");
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  const result = page.getByTestId("game-result");
  await expect(result.getByRole("heading", { name: "Bot wins" })).toBeVisible();
  await expect(result.getByLabel("Final score")).toContainText("Bot");
  await expect(result).not.toContainText("Opponent");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/result-bot-${testInfo.project.name}.png` });
});

test("hot-seat keeps Opponent on the result", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(
    page.getByTestId("game-result").getByRole("heading", { name: "Opponent wins" }),
  ).toBeVisible();
});
