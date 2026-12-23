import { expect, test, type Page } from "@playwright/test";
import { closeSetup, expectChainEmpty, openSetup } from "./helpers";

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
    await expect(decision(page)).toContainText("Have a-unit-2 enter ready?");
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
    const orderPanel = decision(page).getByRole("group", { name: "Replacement order" });
    await expect(orderPanel.getByRole("button")).toHaveCount(2);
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
  await closeSetup(page);
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  await expect(decision(page)).toContainText("Waiting for Opponent to decide.");
  await expect(decision(page).getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("chain-action")).toBeDisabled();
  const hand = page.getByRole("region", { name: "Your hand" });
  const cards = hand.getByRole("button");
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) await expect(cards.nth(i)).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Move / })).toHaveCount(0);

  // At Player 2's seat it is answerable.
  await openSetup(page);
  await controls(page).getByRole("button", { name: "Player 2" }).click();
  await closeSetup(page);
  await decision(page).getByRole("button", { name: "No" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("phone: the decision is a compact card over the battlefields with source context and collapse", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the sheet is the phone layout");
  await page.goto("/practice?scenario=decision-choose-option");
  const sheet = decision(page);
  await expect(sheet).toBeInViewport();
  await expect(sheet).toHaveAttribute("role", "dialog");
  await expect(sheet).toHaveAttribute("data-layout", "prompt");
  const viewport = page.viewportSize()!;
  const box = (await sheet.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(viewport.width / 2, 0);
  expect(box.y + box.height / 2).toBeCloseTo(viewport.height / 2, 0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.height).toBeLessThanOrEqual(viewport.height * 0.6);
  await expect(sheet.getByTestId("decision-source")).toContainText("Party Favors");
  await expect(sheet.getByTestId("decision-source")).toContainText(
    "Each other player chooses Cards or Runes",
  );
  await expect(sheet.getByRole("button", { name: "Runes" })).toBeInViewport();
  // The Chain stays a chip in its bar instead of floating over the battlefield.
  const chainBar = page.getByRole("region", { name: "Chain", exact: true, includeHidden: true });
  await expect(chainBar.getByTestId("chain-chip")).toContainText("Top: Party Favors");
  await expect(chainBar.getByRole("list", { name: "Chain items" })).toBeHidden();
  // #535: while the sheet holds the table the first-match tip waits unseen.
  await expect(page.getByTestId("coach-mark")).toHaveAttribute("data-state", "hidden");

  // Collapsing frees the table and stops being modal.
  await sheet.getByRole("button", { name: "Minimize" }).click();
  await expect(sheet).toHaveAttribute("data-collapsed", "true");
  await expect(sheet).not.toHaveAttribute("role", "dialog");
  const collapsed = (await sheet.boundingBox())!;
  expect(collapsed.height).toBeLessThanOrEqual(72);
  await expect(page.getByTestId("match-header")).not.toHaveAttribute("inert", "");
  // Minimized, the tip comes back as a chip clear of the sheet.
  const tipChip = page.getByTestId("onboarding-tip-chip");
  await expect(tipChip).toBeVisible();
  const chipBox = (await tipChip.boundingBox())!;
  const clear =
    chipBox.y >= collapsed.y + collapsed.height - 1 ||
    chipBox.y + chipBox.height <= collapsed.y + 1 ||
    chipBox.x >= collapsed.x + collapsed.width - 1 ||
    chipBox.x + chipBox.width <= collapsed.x + 1;
  expect(clear, "the tip chip and the minimized sheet do not overlap").toBe(true);
  const battlefield = (await page.locator('[data-area="battlefield"]').first().boundingBox())!;
  const overlaps =
    Math.min(battlefield.x + battlefield.width, collapsed.x + collapsed.width) -
      Math.max(battlefield.x, collapsed.x) >
      0.5 &&
    Math.min(battlefield.y + battlefield.height, collapsed.y + collapsed.height) -
      Math.max(battlefield.y, collapsed.y) >
      0.5;
  expect(overlaps, "the collapsed sheet does not cover a battlefield").toBe(false);
  // #791: the minimized strip never covers the phone's bottom bar.
  const leave = await page.getByTestId("board-leave").evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return top !== null && (top === el || el.contains(top));
  });
  expect(leave, "Leave stays reachable with the decision minimized").toBe(true);
  await sheet.getByRole("button", { name: "Show decision" }).click();
  await expect(sheet).toHaveAttribute("role", "dialog");
  await expect(sheet.getByRole("button", { name: "Runes" })).toBeVisible();
});

test("Repeat asks for a new mode after its optional cost is paid", async ({ page }) => {
  await page.goto("/practice?scenario=repeat-modes");
  const sheet = decision(page);
  const mode1 = sheet.getByRole("button", { name: "Mode 1" });
  const confirm = sheet.getByRole("button", { name: "Confirm", exact: true });
  // A click before hydration is lost: retry Mode 1 until Confirm is offered (#882 parallel runs).
  await expect(async () => {
    if ((await mode1.count()) > 0) await mode1.click({ timeout: 1_000 }).catch(() => {});
    await expect(confirm).toBeEnabled({ timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await confirm.click();
  await expect(decision(page)).toContainText("Pay 1 Energy in total to use Repeat?");
  await decision(page).getByRole("button", { name: "Yes", exact: true }).click();
  // #1407: the repeat's mode is chosen as the spell is played (820.2).
  await expect(decision(page)).toContainText("2nd execution");
  await decision(page).getByRole("button", { name: "Mode 2" }).click();
  await decision(page).getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(decision(page)).toContainText("No decision pending.");
  await page.getByTestId("chain-action").click();
  await page.getByTestId("chain-action").click();
  await expectChainEmpty(page);
});

test("chooseTopOrBottom: source card and Top/Bottom buttons on a dedicated panel", async ({
  page,
}) => {
  await page.goto("/practice?scenario=decision-top-or-bottom");
  await expect(decision(page)).toContainText("Put the card on the top or bottom of the Main Deck.");
  await expect(decision(page).getByRole("group", { name: "Top or bottom" })).toBeVisible();
  const source = decision(page).getByTestId("decision-source");
  await expect(source).toContainText("Altar of Memories");
  await expect(source).toContainText("top or bottom of your Main Deck");
  await expect(source.getByTestId("card-art-frame")).toBeVisible();
  await expect(decision(page)).not.toContainText("Choose an option.");
  await decision(page).getByRole("button", { name: "Bottom" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("chooseOption: the panel shows the source card and sends the picked option", async ({
  page,
}) => {
  await page.goto("/practice?scenario=decision-choose-option");
  await expect(decision(page)).toContainText("Choose one: Cards or Runes.");
  await expect(decision(page).getByRole("group", { name: "Choose an option" })).toBeVisible();
  const source = decision(page).getByTestId("decision-source");
  await expect(source).toContainText("Party Favors");
  await expect(source).toContainText("Each other player chooses Cards or Runes");
  await decision(page).getByRole("button", { name: "Runes" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("choosePlayer: source card and You/Opponent labels, not p1 and p2", async ({ page }) => {
  await page.goto("/practice?scenario=decision-choose-player");
  await expect(decision(page)).toContainText("Choose a player.");
  await expect(decision(page).getByRole("group", { name: "Choose a player" })).toBeVisible();
  const source = decision(page).getByTestId("decision-source");
  await expect(source).toContainText("Bewitching Spirit");
  await expect(source).toContainText("choose a player");
  await expect(decision(page).getByRole("button", { name: "p1" })).toHaveCount(0);
  await expect(decision(page).getByRole("button", { name: "p2" })).toHaveCount(0);
  await decision(page).getByRole("button", { name: "Opponent" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
});

test("chooseLocation: lists the destination names and sends decide", async ({ page }) => {
  await page.goto("/practice?scenario=decision-choose-location");
  // #1418: the destination is asked while the card is played; the panel starts folded so that
  // "Move here" on the table is not covered.
  await page
    .getByRole("button", { name: /^Show decision/ })
    .first()
    .click();
  await expect(decision(page)).toContainText(/choose where .+ moves?\./);
  // The open dialog heads with Setup and Minimize; the destinations follow.
  const buttons = decision(page)
    .getByRole("button")
    .filter({ hasNotText: /^(Setup|Minimize)$/ });
  const count = await buttons.count();
  expect(count).toBeGreaterThan(0);
  const label = (await buttons.first().textContent())?.trim() ?? "";
  expect(label).not.toBe("");
  expect(label).not.toMatch(/^Mode \d$/);
  await buttons.first().click();
  await expect(decision(page)).toContainText("No decision pending.");
});
