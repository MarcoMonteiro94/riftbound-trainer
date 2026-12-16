import { expect, test, type Page } from "@playwright/test";
import { openSetup } from "./helpers";

const chain = (page: Page) => page.getByRole("region", { name: "Chain", exact: true });
const action = (page: Page) => page.getByTestId("chain-action");
const items = (page: Page) => chain(page).getByRole("list", { name: "Chain items" });
/** On a phone the list sits behind the chain card's toggle; open it first. */
async function openList(page: Page) {
  const show = chain(page).getByRole("button", { name: "Show chain" });
  if (await show.isVisible()) await show.click();
}
/** Turn off the hot-seat auto-switch (#123) and play as `seat`. */
async function stayAs(page: Page, seat: "Player 1" | "Player 2") {
  await openSetup(page);
  const controls = page.getByRole("region", { name: "Practice" });
  await controls.getByLabel("Switch to the player who acts").uncheck();
  await controls.getByRole("button", { name: seat }).click();
}

test("a spell on the chain resolves after both seats pass Priority", async ({ page }) => {
  await page.goto("/practice?scenario=spell-on-chain");
  await expect(page.getByTestId("chain-state")).toBeVisible();
  await openList(page);
  await expect(items(page).getByRole("listitem")).toHaveCount(1);
  await expect(items(page)).toContainText("Controller: You");
  await expect(page.getByTestId("chain-state")).toHaveText("Closed · Neutral");
  await expect(action(page)).toHaveText("Pass");
  await expect(action(page)).toBeEnabled();

  await action(page).click();
  // Hot-seat: Priority went to p2 and the screen followed it.
  await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
  await expect(page.getByTestId("chain-priority")).toHaveText("Priority: You");
  await openList(page);
  await expect(items(page)).toContainText("Controller: Opponent");
  await expect(action(page)).toBeEnabled();
  await action(page).click();

  await expect(items(page)).toHaveCount(0);
  await expect(chain(page)).toContainText("Nothing on the chain.");
  await expect(page.getByTestId("chain-state")).toHaveText("Open · Neutral");
});

test("with no chain in the Main Phase the button ends the turn", async ({ page }) => {
  await page.goto("/practice?scenario=main-phase");
  await stayAs(page, "Player 1");
  const status = page.locator("header").getByText(/^Turn \d/);
  await expect(status).toContainText("Your turn");
  await expect(action(page)).toHaveText("End Turn");
  await action(page).click();
  await expect(status).toContainText("Opponent's turn");
  await expect(action(page)).toBeDisabled();
});

test("in a Showdown the button passes Focus", async ({ page }) => {
  await page.goto("/practice?scenario=showdown");
  await stayAs(page, "Player 1");
  await expect(page.getByTestId("chain-state")).toHaveText("Open · Showdown");
  await expect(page.getByTestId("chain-priority")).toContainText("Focus: You");
  await expect(action(page)).toHaveText("Pass Focus");
  await action(page).click();
  await expect(page.getByTestId("chain-priority")).toContainText("Focus: Opponent");
  await expect(action(page)).toBeDisabled();
});

test("without Priority the button is disabled", async ({ page }) => {
  await page.goto("/practice?scenario=opponent-turn");
  await stayAs(page, "Player 1");
  await expect(action(page)).toHaveText("End Turn");
  await expect(action(page)).toBeDisabled();
});

test("the chain card opens its list on demand and collapses on a phone", async ({
  page,
  isMobile,
}) => {
  await page.goto("/practice?scenario=spell-on-chain");
  const toggle = chain(page).getByRole("button", { name: /chain$/ });
  if (!isMobile) {
    // Desktop: the list is always shown beside the board; no toggle.
    await expect(items(page)).toBeVisible();
    await expect(toggle).toBeHidden();
    return;
  }
  // Phone: a small floating card, never a modal; the list stays closed until asked for.
  await expect(toggle).toHaveText("Show chain");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(items(page)).toBeVisible();
  await expect(toggle).toHaveText("Hide chain");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(items(page)).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // The action stays reachable with the sheet closed.
  await expect(action(page)).toBeEnabled();
});
