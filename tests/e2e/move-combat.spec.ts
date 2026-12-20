import { expect, test, type Page } from "@playwright/test";
import { closeSetup, openSetup } from "./helpers";

// Scenarios (seed 7, p1 at the screen): "two-units" has two ready a-unit-2 in
// the Base and both battlefields empty; "occupied-battlefield" has the
// Opponent holding b-bf-3 with two b-unit-1, plus one ready and one exhausted
// a-unit-2 of yours; "assign-damage" is that attack in its Combat Damage Step.
const battlefield = (page: Page, name: string) =>
  page.getByRole("region", { name: `Battlefield ${name}` });
const action = (page: Page) => page.getByTestId("chain-action");
const controls = (page: Page) => page.getByRole("region", { name: "Practice" });
/** Hot-seat by hand (#123): auto-switch off, then the screen plays `who`. */
async function playAs(page: Page, who: "Player 1" | "Player 2") {
  await openSetup(page);
  const auto = controls(page).getByLabel("Switch to the player who acts");
  if (await auto.isChecked()) await auto.uncheck();
  await controls(page).getByRole("button", { name: who }).click();
  await closeSetup(page);
}

test("two units in the Base move together and Conquer the battlefield", async ({ page }) => {
  await page.goto("/practice?scenario=two-units");
  const units = page.getByRole("button", { name: /^Move a-unit-2/ });
  await expect(units).toHaveCount(2);
  await units.nth(0).click();
  await units.nth(1).click();
  await expect(units.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(units.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status").filter({ hasText: "2 units selected" })).toBeVisible();

  await page.getByRole("button", { name: "Move here: a-bf-2" }).click();
  const bf = battlefield(page, "a-bf-2");
  await expect(bf.getByRole("img", { name: /^a-unit-2/ })).toHaveCount(2);
  await expect(bf.getByTestId("showdown-detail")).toHaveText("Focus: You");

  // Nobody answers the Showdown: both pass Focus and the battlefield is Conquered.
  await playAs(page, "Player 1");
  await action(page).click();
  await playAs(page, "Player 2");
  await action(page).click();
  await playAs(page, "Player 1");
  await action(page).click(); // End Turn
  await expect(bf.getByTestId("battlefield-status")).toHaveText("Controlled by you");
  await expect(page.getByRole("group", { name: /^You: 1 of \d+ points$/ })).toBeVisible();
});

test("moving onto the Opponent's battlefield opens a Combat and shows Focus", async ({ page }) => {
  await page.goto("/practice?scenario=occupied-battlefield");
  const bf = battlefield(page, "b-bf-3");
  await expect(bf.getByTestId("battlefield-status")).toHaveText("Controlled by the opponent");
  await page.getByRole("button", { name: /^Move a-unit-2/ }).click();
  await page.getByRole("button", { name: "Move here: b-bf-3" }).click();

  await expect(bf.getByTestId("battlefield-status")).toHaveText("Contested");
  await expect(bf.getByText("Combat", { exact: true })).toBeVisible();
  await expect(bf.getByTestId("showdown-detail")).toHaveText(
    "Attacker: You · Defender: Opponent · Focus: You",
  );
  await expect(page.getByTestId("chain-priority")).toContainText("Focus: You");
});

test("an exhausted unit can't be selected to move", async ({ page }) => {
  await page.goto("/practice?scenario=occupied-battlefield");
  const base = page.getByRole("region", { name: "Your Base" });
  const exhausted = base.getByRole("img", { name: /^a-unit-2, unit, cost 2, 2 Might, exhausted/ });
  await expect(exhausted).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: /^Move a-unit-2, unit, cost 2, 2 Might, exhausted/ }),
  ).toHaveCount(0);
  const seq = await page.getByTestId("match-table").getAttribute("data-seq");
  await exhausted.click();
  // Clicking an inert card opens the large preview (#725); its modal inerts and
  // aria-hides the table (#1068), so close it before reading the board again.
  if ((await page.getByRole("dialog").count()) > 0) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: /^Move here:/ })).toHaveCount(0);
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-seq", seq!);
  // The ready one is selectable.
  await expect(page.getByRole("button", { name: /^Move a-unit-2/ })).toHaveCount(1);
});

test("an illegal damage assignment keeps Confirm disabled; a legal one resolves the Combat", async ({
  page,
}) => {
  await page.goto("/practice?scenario=assign-damage");
  const panel = page.getByRole("form", { name: "Assign combat damage" });
  const confirm = panel.getByRole("button", { name: "Confirm damage" });
  await expect(panel).toContainText("Assign 2 damage");
  await expect(confirm).toBeDisabled();
  await expect(panel.getByTestId("damage-problem")).toHaveText("Assign all 2 damage: 0 assigned.");

  const more = panel.getByRole("button", { name: "More damage to b-unit-1" });
  await more.nth(0).click();
  await expect(panel.getByTestId("damage-assigned")).toHaveText("Assigned 1 of 2");
  await more.nth(1).click();
  await expect(panel.getByTestId("damage-assigned")).toHaveText("Assigned 2 of 2");
  await expect(panel.getByTestId("damage-problem")).toHaveText(
    "Assign lethal damage to one unit before damaging another.",
  );
  await expect(confirm).toBeDisabled();

  await panel.getByRole("button", { name: "Less damage to b-unit-1" }).nth(1).click();
  await more.nth(0).click();
  await expect(panel.getByTestId("damage-problem")).toHaveText("Ready to confirm.");
  await expect(confirm).toBeEnabled();
  await confirm.click();

  const bf = battlefield(page, "b-bf-3");
  await expect(panel).toBeHidden();
  await expect(bf.getByRole("img", { name: /^b-unit-1/ })).toHaveCount(1);
  await expect(bf.getByTestId("showdown-detail")).toBeHidden();
});
