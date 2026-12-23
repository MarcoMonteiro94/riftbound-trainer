import { expect, test, type Page } from "@playwright/test";

// Issue #605. The "hidden-card" scenario: turn 3, p1 (the viewer) controls a
// battlefield and holds a-unit-2 with [Hidden]. Hide it there, pass the turn
// around (hot-seat auto-switch follows the acting seat) and play it from the
// Facedown Zone.
const table = (page: Page) => page.getByTestId("match-table");
const facedownZone = (page: Page) => page.getByRole("region", { name: /^Facedown Zone at/ });
const endTurn = async (page: Page, viewer: "p1" | "p2") => {
  await expect(page.getByTestId("table")).toHaveAttribute("data-viewer", viewer);
  const action = page.getByTestId("chain-action");
  await expect(action).toHaveText("End Turn");
  await action.click();
};

test("hides a Hidden card, keeps it secret from the opponent and plays it on a later turn", async ({
  page,
}) => {
  await page.goto("/practice?scenario=hidden-card");
  await expect(table(page)).toBeVisible();

  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  // Hide is offered in the hand, next to Play, before the card is played anywhere.
  const hide = page.getByRole("button", { name: "Hide card" });
  await expect(hide).toBeVisible();
  await expect(page.getByRole("button", { name: "Play here: Your Base" })).toBeVisible();
  const runes = page.getByRole("region", { name: /: Runes$/ }).last();
  await expect(runes).toContainText("4 ready · 0 exhausted");
  await hide.click();
  // Only Hide's [A] was paid (one rune recycled), not the card's own cost of 2.
  await expect(runes).toContainText("3 ready · 0 exhausted");

  // The card left the hand and sits facedown at the battlefield.
  await expect(
    page.getByRole("list", { name: "Cards in your hand" }).getByRole("button", {
      name: /^Select a-unit-2/,
    }),
  ).toHaveCount(0);
  const mine = facedownZone(page).getByRole("img", { name: /a-unit-2.*facedown$/ });
  await expect(mine).toHaveCount(1);

  // Same turn: it cannot be played yet.
  await expect(facedownZone(page)).toContainText("Hidden this turn: play it on a later turn");
  await expect(facedownZone(page).getByRole("button")).toBeDisabled();

  // The opponent's view does not name it.
  await endTurn(page, "p1");
  await expect(page.getByTestId("table")).toHaveAttribute("data-viewer", "p2");
  await expect(facedownZone(page)).toHaveCount(1);
  await expect(facedownZone(page).getByRole("img", { name: /a-unit-2/ })).toHaveCount(0);
  await expect(page.getByRole("img", { name: /a-unit-2.*facedown/ })).toHaveCount(0);

  // A later turn: the owner plays it from the Facedown Zone.
  await endTurn(page, "p2");
  await expect(page.getByTestId("table")).toHaveAttribute("data-viewer", "p1");
  const facedown = facedownZone(page).getByRole("button", { name: /^Select a-unit-2/ });
  await expect(facedown).toBeEnabled();
  await facedown.click();
  // CR 811.1.d: played from face down, it only goes to the battlefield where it was hidden.
  await expect(page.getByRole("button", { name: "Play here: Your Base" })).toHaveCount(0);
  await page.getByRole("button", { name: "Play here: b-bf-3" }).click();
  await expect(facedownZone(page).getByRole("img")).toHaveCount(0);
  await expect(
    page.getByRole("list", { name: "You's units at b-bf-3" }).getByRole("img", {
      name: /^a-unit-2/,
    }),
  ).toHaveCount(2);
});
