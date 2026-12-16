import { expect, test, type Page } from "@playwright/test";
import { openSetup } from "./helpers";

// Decision scenarios (seed 7, p1 at the screen): a spell of the fixtures asks
// its decision. "decision-yes-no": you may draw 1; "decision-choose-number":
// pay any amount from 0 to 2; "decision-opponent": p2 decides a yesNo. The
// fallback of a kind without a panel is covered in tests/unit/app/decision-host.test.tsx
// (every kind the engine can ask has a panel now).
const decision = (page: Page) => page.getByTestId("decision");
const chain = (page: Page) => page.getByRole("region", { name: "Chain", exact: true });
const controls = (page: Page) => page.getByRole("region", { name: "Practice" });

test("yesNo: the panel asks and Yes sends decide and closes it", async ({ page }) => {
  await page.goto("/practice?scenario=decision-yes-no");
  const table = page.getByTestId("match-table");
  const seq = Number(await table.getAttribute("data-seq"));
  await expect(decision(page)).toContainText("Use this optional effect?");
  await decision(page).getByRole("button", { name: "Yes" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
  await expect(decision(page).getByRole("button")).toHaveCount(0);
  await expect(table).toHaveAttribute("data-seq", String(seq + 1));
});

for (const answer of ["Yes", "No"] as const) {
  test(`replacement: ${answer} determines whether the unit enters ready`, async ({ page }) => {
    await page.goto("/practice?scenario=replacement-enter-ready");
    await page
      .getByRole("button", { name: /^Select a-unit-2/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Play here: Your Base" }).click();
    const unit = page
      .getByRole("region", { name: "Your Base" })
      .getByRole("img", { name: /^a-unit-2/ });
    await expect(unit).toHaveCount(0);
    await expect(decision(page)).toContainText("Apply the replacement effect?");
    await decision(page).getByRole("button", { name: answer }).click();
    await expect(decision(page)).toContainText("No decision pending.");
    await expect(unit).toHaveCount(1);
    if (answer === "Yes") await expect(unit).not.toHaveAttribute("data-exhausted");
    else await expect(unit).toHaveAttribute("data-exhausted", "true");
  });
}

for (const [pick, exhausted] of [
  ["a-unit-2 #1", true],
  ["a-unit-2 #2", false],
] as const) {
  test(`replacement order: applying ${pick} first decides how the unit enters`, async ({
    page,
  }) => {
    await page.goto("/practice?scenario=replacement-order");
    await page
      .getByRole("button", { name: /^Select a-unit-2/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Play here: Your Base" }).click();
    const unit = page
      .getByRole("region", { name: "Your Base" })
      .getByRole("img", { name: /^a-unit-2/ });
    await expect(unit).toHaveCount(0);
    await expect(decision(page)).toContainText("Choose which replacement effect applies first.");
    await expect(decision(page).getByRole("button")).toHaveCount(2);
    await decision(page).getByRole("button", { name: pick }).click();
    await expect(decision(page)).toContainText("No decision pending.");
    await expect(unit).toHaveCount(1);
    // The effect applied last has the last word: #1 first leaves "exhausted".
    if (exhausted) await expect(unit).toHaveAttribute("data-exhausted", "true");
    else await expect(unit).not.toHaveAttribute("data-exhausted");
  });
}

test("chooseName: a free name is typed, confirmed and closes the decision", async ({ page }) => {
  await page.goto("/practice?scenario=decision-choose-name");
  await expect(decision(page)).toContainText("Name a tag.");
  const input = decision(page).getByRole("textbox", { name: "Tag name" });
  const confirm = decision(page).getByRole("button", { name: "Confirm" });
  await expect(confirm).toBeDisabled();
  await input.fill("Poro");
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(decision(page)).toContainText("No decision pending.");
  await expect(decision(page).getByRole("button")).toHaveCount(0);
});

test("chooseNumber: Confirm stays disabled outside the range", async ({ page }) => {
  await page.goto("/practice?scenario=decision-choose-number");
  const amount = decision(page).getByRole("spinbutton", { name: "Amount" });
  const confirm = decision(page).getByRole("button", { name: "Confirm" });
  await expect(decision(page)).toContainText("Choose a number from 0 to 2.");
  await amount.fill("5");
  await expect(confirm).toBeDisabled();
  await expect(decision(page).getByTestId("number-problem")).toHaveText(
    "5 is not between 0 and 2.",
  );
  await amount.fill("-1");
  await expect(confirm).toBeDisabled();
  await amount.fill("2");
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("chooseMode: one mode must be chosen before Confirm", async ({ page }) => {
  await page.goto("/practice?scenario=decision-choose-mode");
  const confirm = decision(page).getByRole("button", { name: "Confirm" });
  await expect(decision(page)).toContainText("Choose 1 mode.");
  await expect(confirm).toBeDisabled();
  await decision(page).getByRole("button", { name: "Mode 1" }).click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("the Opponent's decision: you wait and no other action is enabled", async ({ page }) => {
  await page.goto("/practice?scenario=decision-opponent");
  // Auto-switch would hand the table to Player 2, who decides: p1 stays at the screen.
  await openSetup(page);
  await controls(page).getByLabel("Switch to the player who acts").uncheck();
  await controls(page).getByRole("button", { name: "Player 1" }).click();
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  await expect(decision(page)).toContainText("Waiting for the Opponent to decide.");
  await expect(decision(page).getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("chain-action")).toBeDisabled();
  const hand = page.getByRole("region", { name: "Your hand" });
  const cards = hand.getByRole("button");
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) await expect(cards.nth(i)).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Move / })).toHaveCount(0);

  // At Player 2's seat it is answerable.
  await controls(page).getByRole("button", { name: "Player 2" }).click();
  await decision(page).getByRole("button", { name: "No" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("phone: the decision is a bottom sheet that leaves the source card in view", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the sheet is the phone layout");
  await page.goto("/practice?scenario=decision-yes-no");
  const sheet = decision(page);
  await expect(sheet).toBeInViewport();
  const viewport = page.viewportSize()!;
  const box = (await sheet.boundingBox())!;
  expect(box.y + box.height).toBeCloseTo(viewport.height, 0);
  expect(box.height).toBeLessThanOrEqual(viewport.height * 0.5);

  // The resolving spell is the source: at the end of the page it sits above the sheet.
  const source = chain(page).getByRole("list", { name: "Chain items" }).getByRole("listitem");
  await expect(source).toHaveCount(1);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const sourceBox = (await source.boundingBox())!;
  const sheetTop = (await sheet.boundingBox())!.y;
  expect(sourceBox.y + sourceBox.height).toBeLessThanOrEqual(sheetTop + 1);
  await expect(sheet.getByRole("button", { name: "Yes" })).toBeInViewport();
});

test("Repeat asks for a new mode after its optional cost is paid", async ({ page }) => {
  await page.goto("/practice?scenario=repeat-modes");
  await decision(page).getByRole("button", { name: "Mode 1" }).click();
  await decision(page).getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(decision(page)).toContainText("Pay 1 Energy in total to use Repeat?");
  await decision(page).getByRole("button", { name: "Yes", exact: true }).click();
  await page.getByTestId("chain-action").click();
  await page.getByTestId("chain-action").click();
  await expect(decision(page)).toContainText("Choose 1 mode.");
  await decision(page).getByRole("button", { name: "Mode 2" }).click();
  await decision(page).getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(decision(page)).toContainText("No decision pending.");
  await expect(page.getByRole("region", { name: "Chain", exact: true })).toContainText(
    "Nothing on the chain.",
  );
});

test("chooseTopOrBottom: Top and Bottom buttons on a dedicated panel", async ({ page }) => {
  await page.goto("/practice?scenario=decision-top-or-bottom");
  await expect(decision(page)).toContainText("Put the card on the top or bottom of the Main Deck.");
  await expect(decision(page).getByRole("group", { name: "Top or bottom" })).toBeVisible();
  await expect(decision(page)).not.toContainText("Choose an option.");
  await decision(page).getByRole("button", { name: "Bottom" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("chooseOption: the panel names the options and sends the picked one", async ({ page }) => {
  await page.goto("/practice?scenario=decision-choose-option");
  await expect(decision(page)).toContainText("Choose one: Cards or Runes.");
  await expect(decision(page).getByRole("group", { name: "Choose an option" })).toBeVisible();
  await decision(page).getByRole("button", { name: "Runes" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("choosePlayer: the seats read You and Opponent, not p1 and p2", async ({ page }) => {
  await page.goto("/practice?scenario=decision-choose-player");
  await expect(decision(page)).toContainText("Choose a player.");
  await expect(decision(page).getByRole("group", { name: "Choose a player" })).toBeVisible();
  await expect(decision(page).getByRole("button", { name: "p1" })).toHaveCount(0);
  await expect(decision(page).getByRole("button", { name: "p2" })).toHaveCount(0);
  await decision(page).getByRole("button", { name: "Opponent" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("chooseLocation: lists the destination names and sends decide", async ({ page }) => {
  await page.goto("/practice?scenario=decision-choose-location");
  await expect(decision(page)).toContainText("Choose a location.");
  const buttons = decision(page).getByRole("button");
  const count = await buttons.count();
  expect(count).toBeGreaterThan(0);
  const label = (await buttons.first().textContent())?.trim() ?? "";
  expect(label).not.toBe("");
  expect(label).not.toMatch(/^Mode \d$/);
  await buttons.first().click();
  await expect(decision(page)).toContainText("No decision pending.");
});
