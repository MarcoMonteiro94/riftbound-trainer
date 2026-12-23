import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import {
  endTurn,
  playFromHand,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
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

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  const body = await page.screenshot();
  await test.info().attach(name, { body, contentType: "image/png" });
  if (dir === undefined || dir === "") return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${test.info().project.name}-${name}.png`) });
}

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
  await shot(page, "1-before");

  await playFromHand(page, "Ride The Wind");
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Ride The Wind: choose where Ravenbloom Student moves");
  await expect(page.getByRole("button", { name: /^Move here: / }).first()).toBeVisible();
  await shot(page, "2-destination-asked");
  await decision.getByRole("button", { name: "Base", exact: true }).click();

  // The Chain tells the destination next to the target until the spell resolves.
  const items = page.getByRole("list", { name: "Chain items", includeHidden: true });
  await expect(items).toContainText("Ravenbloom Student to Base");
  const action = page.getByTestId("chain-action").first();
  await expect(action).toHaveText("Resolve");
  // Not moved yet: the destination is known before anyone lets it resolve. The Student's
  // "when you play a spell" trigger sits on top and resolves first.
  expect(await studentIn(page, /Sandswept Tomb/)).not.toBe("");
  await action.click();
  // Desktop: the central band says where the top spell moves the unit.
  if (test.info().project.name === "desktop") {
    await expect(page.getByTitle("Ravenbloom Student to Base")).toBeVisible();
  } else {
    await page.getByRole("button", { name: "Show chain" }).click();
    await expect(items.getByText("Ravenbloom Student to Base")).toBeVisible();
  }
  await shot(page, "3-on-the-chain");
  await action.click();

  // It moves without a second question and is readied.
  await expect.poll(() => studentIn(page, "Your Base")).not.toBe("");
  await expect(decision.getByRole("button", { name: "Base", exact: true })).toHaveCount(0);
  const after = await studentIn(page, "Your Base");
  proof.note(`After Ride The Wind, in Your Base: ${after}`);
  await shot(page, "4-after");
  // Still turn 2: the Student is ready because of Ride The Wind, not a new turn.
  expect(await turnNumber(page)).toBe(2);
  expect(before).toContain("exhausted");
  expect(after).not.toContain("exhausted");
});
