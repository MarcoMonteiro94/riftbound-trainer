import { expect, type Page } from "@playwright/test";
import {
  endTurn,
  playFromHand,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { expectMoveHereUncovered, shot } from "../support/move-here";
import { loadMetaTemplate, PASSIVE_BOT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);
test.setTimeout(120_000);

// #1418 (355.4): the destination of a Move is chosen while the card is played, before it is
// paid and goes on the Chain. Seed 142 + meta-diana: Sandswept Tomb is on the board and
// Ravenbloom Student and Ride The Wind are in the opening hand.
const SEED = 142;
const DECK = loadMetaTemplate("meta-diana");

const studentIn = async (page: Page, region: RegExp | string) =>
  (await regionCards(page, region)).find((label) => label.startsWith("Ravenbloom Student")) ?? "";

test("Ride The Wind asks the destination while it is played", async ({ page, proof }) => {
  proof.seed = SEED;
  // Auto resolve off: the spell waits on the Chain, where its destination is read.
  await page.addInitScript(() =>
    window.localStorage.setItem("riftbound.autoResolveTriggers", "off"),
  );
  await startMatch(page, {
    deck: DECK,
    opponent: PASSIVE_BOT_DECK,
    seed: SEED,
    skipAnimation: true,
  });
  await playFromHand(page, "Ravenbloom Student");
  await endTurn(page);
  await page
    .getByRole("button", { name: /^Move Ravenbloom Student/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Sandswept Tomb" }).click();
  const passFocus = page.getByRole("button", { name: "Pass Focus" });
  if (await passFocus.isVisible({ timeout: 1_500 }).catch(() => false)) await passFocus.click();
  await expect.poll(() => studentIn(page, /Sandswept Tomb/)).not.toBe("");
  const before = await studentIn(page, /Sandswept Tomb/);
  proof.note(`Before Ride The Wind, at Sandswept Tomb: ${before}`);
  await shot(page, `${test.info().project.name}-1-before`);

  await playFromHand(page, "Ride The Wind");
  // The panel starts folded, so that "Move here" on the table is not covered; it still asks.
  const show = page.getByRole("button", { name: /^Show decision/ });
  await expect(show.first()).toBeVisible();
  const project = test.info().project.name;
  await expectMoveHereUncovered(page, `${project}-own-unit`, 2);
  await show.first().click();
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Ride The Wind: choose where Ravenbloom Student moves");
  await expect(decision.getByRole("button", { name: "Base", exact: true })).toBeVisible();
  await decision.getByRole("button", { name: "Minimize" }).click();
  await page.getByRole("button", { name: "Move here: Your Base" }).click();

  // The Chain tells the destination next to the target while the spell is on top.
  const items = page.getByRole("list", { name: "Chain items", includeHidden: true });
  await expect(items).toContainText("Ravenbloom Student to Base");
  const action = page.getByTestId("chain-action").first();
  await expect(action).toHaveText("Resolve");
  // Desktop: the central band says where the top spell moves the unit.
  if (project === "desktop") {
    await expect(page.getByTitle("Ravenbloom Student to Base")).toBeVisible();
  } else {
    await page.getByRole("button", { name: "Show chain" }).click();
    await expect(items.getByText("Ravenbloom Student to Base")).toBeVisible();
  }
  // Not moved yet: the destination is known before anyone lets it resolve. By 420.4.a the
  // spell resolves first; the Student's "when you play a spell" trigger goes on the Chain after.
  expect(await studentIn(page, /Sandswept Tomb/)).not.toBe("");
  await shot(page, `${project}-3-on-the-chain`);
  await action.click();
  await expect(action).toHaveText("Resolve");
  await action.click();

  // It moves without a second question and is readied.
  await expect.poll(() => studentIn(page, "Your Base")).not.toBe("");
  await expect(page.getByRole("button", { name: /^Show decision/ })).toHaveCount(0);
  const after = await studentIn(page, "Your Base");
  proof.note(`After Ride The Wind, in Your Base: ${after}`);
  await shot(page, `${test.info().project.name}-4-after`);
  // Still turn 2: the Student is ready because of Ride The Wind, not a new turn.
  expect(await turnNumber(page)).toBe(2);
  expect(before).toContain("exhausted");
  expect(after).not.toContain("exhausted");
});
