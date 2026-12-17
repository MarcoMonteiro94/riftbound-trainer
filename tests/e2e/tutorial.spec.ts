import { expect, test, type Page } from "@playwright/test";

const coach = (page: Page) => page.locator('[data-testid="coach-mark"][data-kind="tutorial"]');

const noScroll = (page: Page) =>
  page.evaluate(() => ({
    x: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    y: document.documentElement.scrollHeight - document.documentElement.clientHeight,
  }));

test("the guided tutorial starts from /play, moves on with the right action and resumes where it was left", async ({
  page,
}) => {
  await page.goto("/play");
  await page.evaluate(() => {
    localStorage.removeItem("riftbound.tutorial.progress");
    localStorage.removeItem("riftbound.tutorial.done");
  });
  await page.reload();
  const block = page.getByTestId("guided-tutorial");
  await expect(block).toContainText("Guided tutorial");
  await block.getByRole("link", { name: "Start tutorial" }).click();
  await expect(page).toHaveURL(/\/tutorial$/);

  // Step 1: keep the hand. The step marks its zone and nothing else moves the script.
  await expect(coach(page)).toHaveAttribute("data-tip", "keep");
  await expect(page.getByTestId("tutorial-step-chip")).toContainText("Keep your opening hand");
  expect(await noScroll(page)).toEqual({ x: 0, y: 0 });
  await page.getByTestId("mulligan").getByRole("button", { name: "Keep hand" }).click();

  // Step 2: start the match, once the opponent has kept too.
  await expect(coach(page)).toHaveAttribute("data-tip", "start");
  await page.getByTestId("ready-to-start").getByRole("button", { name: "Start game" }).click();
  await expect(coach(page)).toHaveAttribute("data-tip", "energy");
  // End turn is not this step's action: the button is not offered.
  await expect(page.getByTestId("chain-action")).toHaveText("End Turn");
  await expect(page.getByTestId("chain-action")).toBeDisabled();
  expect(await noScroll(page)).toEqual({ x: 0, y: 0 });

  // Leave and come back: the tutorial resumes at the same step.
  await page.goto("/play");
  await expect(page.getByTestId("guided-tutorial-cta")).toHaveText("Resume tutorial");
  await page.getByTestId("guided-tutorial-cta").click();
  await expect(coach(page)).toHaveAttribute("data-tip", "energy");

  // The step card opens from its chip, and Exit goes back to /play.
  const chip = page.getByTestId("tutorial-step-chip");
  if (await chip.isVisible()) await chip.click();
  const card = page.getByTestId("tutorial-step");
  await expect(card).toContainText("Step 3 of 18");
  await card.getByRole("link", { name: "Exit tutorial" }).click();
  await expect(page).toHaveURL(/\/play$/);
});
