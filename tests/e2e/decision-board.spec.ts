import { expect, test, type Page } from "@playwright/test";
import { openChainList } from "./helpers";

// Decisions that point at things on the table (#119), seed 7, p1 at the screen:
// "decision-choose-objects": a spell exhausts up to 2 of 4 units on the table;
// "decision-order-items": two triggers to put in order; "decision-distribute":
// a split of 3 among 2 units.
const decision = (page: Page) => page.getByTestId("decision");
const chain = (page: Page) => page.getByRole("region", { name: "Chain", exact: true });

test("chooseObjects up to 2: tap two units on the table, a third won't select, confirm", async ({
  page,
}) => {
  await page.goto("/practice?scenario=decision-choose-objects");
  const table = page.getByTestId("match-table");
  const seq = Number(await table.getAttribute("data-seq"));
  await expect(decision(page)).toContainText("a-exhaust-two: exhaust up to 2 units");
  const counter = decision(page).getByTestId("objects-counter");
  await expect(counter).toHaveText("0 of up to 2 chosen");
  const confirm = decision(page).getByRole("button", { name: "Confirm" });

  // #1163: the centred decision covers part of the row; Minimize is the path to
  // the table targets, and restoring shows the counter/Confirm again.
  await decision(page).getByRole("button", { name: "Minimize" }).click();
  await expect(decision(page)).toHaveAttribute("data-collapsed", "true");

  // The eligible units are buttons on the table itself.
  const units = page.locator('[data-area="battlefield"], main').getByRole("button", {
    name: /^Choose /,
  });
  await expect(units).toHaveCount(4);
  await units.nth(0).scrollIntoViewIfNeeded();
  await units.nth(0).click();
  await units.nth(1).click();
  await expect(units.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(units.nth(1)).toHaveAttribute("aria-pressed", "true");
  // A third does not select.
  await expect(units.nth(2)).toBeDisabled();
  await expect(units.nth(2)).toHaveAttribute("aria-pressed", "false");
  await decision(page).getByRole("button", { name: "Show decision" }).click();
  await expect(counter).toHaveText("2 of up to 2 chosen");

  await confirm.click();
  await expect(decision(page)).toContainText("No decision pending.");
  await expect(table).toHaveAttribute("data-seq", String(seq + 1));
  // The spell is on the chain with the two targets.
  await openChainList(page);
  await expect(chain(page).getByRole("list", { name: "Chain items" })).toContainText(
    /Targets: [^,]+, [^,]+$/m,
  );
});

test("chooseObjects: the panel list chooses too (keyboard and screen readers)", async ({
  page,
}) => {
  await page.goto("/practice?scenario=decision-choose-objects");
  // On a phone the list folds behind "List" so the sheet stays a bar (#533).
  // Wait for the panel before asking whether "List" shows; a click before hydration is lost,
  // so retry it until the list opens.
  await expect(decision(page)).toContainText("a-exhaust-two: exhaust up to 2 units");
  const toggle = decision(page).getByRole("button", { name: "List", exact: true });
  const list = decision(page).getByRole("list").getByRole("button");
  await expect(async () => {
    if (await toggle.isVisible()) await toggle.click();
    await expect(list).toHaveCount(4, { timeout: 1000 });
  }).toPass();
  await list.nth(2).click();
  await expect(decision(page).getByTestId("objects-counter")).toHaveText("1 of up to 2 chosen");
  // The same unit is pressed on the table.
  await expect(page.locator('[data-pick="chosen"]')).toHaveCount(1);
  await list.nth(2).click();
  await expect(decision(page).getByTestId("objects-counter")).toHaveText("0 of up to 2 chosen");
  await expect(page.locator('[data-pick="chosen"]')).toHaveCount(0);
});

test("orderItems: reordering and confirming resolves the triggers in the order chosen", async ({
  page,
}, testInfo) => {
  await page.goto("/practice?scenario=decision-order-items");
  const rows = decision(page).getByRole("list", { name: "Items in order" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("a-trigger-x");
  await expect(rows.nth(1)).toContainText("a-trigger-y");
  if (testInfo.project.name === "desktop") {
    await rows.nth(1).dragTo(rows.nth(0));
  } else {
    await decision(page)
      .getByRole("button", { name: /^Move a-trigger-y · Triggered ability up$/ })
      .click();
  }
  await expect(rows.nth(0)).toContainText("a-trigger-y");
  await decision(page).getByRole("button", { name: "Confirm order" }).click();
  await expect(decision(page)).toContainText("No decision pending.");

  // The chain lists the top first; the one put on first (y) is at the bottom, x resolves first.
  await openChainList(page);
  const items = chain(page).getByRole("list", { name: "Chain items" }).getByRole("listitem");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText("a-trigger-x");
  await expect(items.nth(1)).toContainText("a-trigger-y");
});

test("orderItems: keeping the order resolves the other way", async ({ page }) => {
  await page.goto("/practice?scenario=decision-order-items");
  const confirmOrder = decision(page).getByRole("button", { name: "Confirm order" });
  // A click before hydration is lost: retry until the decision answers (#882 parallel runs).
  await expect(async () => {
    if ((await confirmOrder.count()) > 0)
      await confirmOrder.click({ timeout: 1_000 }).catch(() => {});
    await expect(decision(page)).toContainText("No decision pending.", { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await openChainList(page);
  const items = chain(page).getByRole("list", { name: "Chain items" }).getByRole("listitem");
  await expect(items.nth(0)).toContainText("a-trigger-y");
  await expect(items.nth(1)).toContainText("a-trigger-x");
});

test("distribute 3: Confirm only enables when the parts add up to 3", async ({ page }) => {
  await page.goto("/practice?scenario=decision-distribute");
  const confirm = decision(page).getByRole("button", { name: "Confirm" });
  const left = decision(page).getByTestId("distribute-left");
  await expect(decision(page)).toContainText("Split 3 among the targets.");
  await expect(left).toContainText("1 left to assign.");
  await expect(confirm).toBeDisabled();
  const more = decision(page).getByRole("button", { name: /^More: / });
  await more.nth(0).click();
  await expect(left).toHaveText("Ready to confirm.");
  await expect(confirm).toBeEnabled();
  await more.nth(1).click();
  await expect(left).toContainText("1 too many.");
  await expect(confirm).toBeDisabled();
  await decision(page)
    .getByRole("button", { name: /^Less: / })
    .nth(1)
    .click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("phone: the decision is a centred modal with Confirm inside it", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the phone layout");
  await page.goto("/practice?scenario=decision-choose-objects");
  const sheet = decision(page);
  await expect(sheet).toBeInViewport();
  await expect(sheet).toHaveAttribute("role", "dialog");
  await expect(sheet).not.toHaveAttribute("aria-modal", "true");
  const viewport = page.viewportSize()!;
  const box = (await sheet.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(viewport.width / 2, 0);
  expect(box.y + box.height / 2).toBeCloseTo(viewport.height / 2, 0);
  expect(box.height).toBeLessThanOrEqual(viewport.height * 0.5);
  await expect(sheet.getByRole("button", { name: "Confirm" })).toBeAttached();
});
