import { expect, test, type Page } from "@playwright/test";

// The "accelerate" scenario: p2 at the screen, turn 2, 3 ready Calm runes and
// a-unit-2 (cost 2) with [Accelerate]. Total with it: 3 Energy and 1 Calm Power.
const decision = (page: Page) => page.getByRole("region", { name: "Decision", exact: true });
const runes = (page: Page) => page.getByRole("region", { name: /: Runes$/ }).last();
const base = (page: Page) => page.getByRole("region", { name: "Your Base" });

async function playAccelerator(page: Page) {
  await page.goto("/practice?scenario=accelerate");
  await expect(runes(page)).toContainText("3 ready · 0 exhausted");
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  // Nothing happens until the choice is made (355.1.a).
  await expect(base(page).getByRole("img", { name: /^a-unit-2/ })).toHaveCount(0);
  await expect(decision(page)).toContainText(
    "Pay 3 Energy and 1 Calm Power in total to use Accelerate?",
  );
}

test("Yes pays {1}[C] more and the unit enters ready", async ({ page }) => {
  await playAccelerator(page);
  await decision(page).getByRole("button", { name: "Yes" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
  const unit = base(page).getByRole("img", { name: /^a-unit-2/ });
  await expect(unit).toHaveCount(1);
  await expect(unit).not.toHaveAttribute("data-exhausted");
});

test("No plays it for its cost and the unit enters exhausted", async ({ page }) => {
  await playAccelerator(page);
  await decision(page).getByRole("button", { name: "No" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
  const unit = base(page).getByRole("img", { name: /^a-unit-2/ });
  await expect(unit).toHaveCount(1);
  await expect(unit).toHaveAttribute("data-exhausted", "true");
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
});
