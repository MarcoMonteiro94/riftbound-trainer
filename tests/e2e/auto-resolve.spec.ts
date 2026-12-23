import { expect, test, type Page } from "@playwright/test";
import { answerChainWindow } from "../../scripts/play/driver";
import { chooseAutoResolve } from "./helpers";

// #641: your own mandatory trigger (Annie - Dark Child at the end of your turn) no longer
// waits for a Resolve click against the bot; "Auto resolve" turns it off.
const header = (page: Page) => page.locator("header");
const action = (page: Page) => page.getByTestId("chain-action");
const stored = (page: Page) =>
  page.evaluate(() => window.localStorage.getItem("riftbound.autoResolveTriggers"));

async function openGame(page: Page) {
  await page.goto("/practice?seed=1&vs=bot&setup=auto");
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = header(page).getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
}

async function waitForMyTurn(page: Page) {
  await expect(async () => {
    const mine = await header(page)
      .getByText(/Your turn · Main/)
      .isVisible();
    const button = action(page);
    if (mine && (await button.isEnabled()) && (await button.textContent()) === "End Turn") return;
    if (!mine) await answerChainWindow(page);
    throw new Error("not my turn yet");
  }).toPass({ timeout: 30_000 });
}

test.describe("auto-resolve own triggers (#641)", () => {
  test.skip(({ isMobile }) => isMobile, "the toggle and the chain logic are viewport independent");
  test.setTimeout(90_000);

  test("is on by default and the end-of-turn trigger needs no Resolve click", async ({ page }) => {
    await openGame(page);
    expect(await stored(page)).toBeNull();
    await waitForMyTurn(page);
    await action(page).click();
    await expect(header(page).getByText(/Bot's turn/)).toBeVisible();
    await waitForMyTurn(page);
  });

  test("off: the trigger waits for Resolve, and the choice survives a reload", async ({ page }) => {
    await openGame(page);
    await chooseAutoResolve(page, "Off");
    await waitForMyTurn(page);
    await action(page).click();
    await expect(action(page)).toHaveText("Resolve");
    await page.reload();
    expect(await stored(page)).toBe("off");
  });
});
