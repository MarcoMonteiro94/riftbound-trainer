import { expect, type Page } from "@playwright/test";
import {
  handCard,
  handLabels,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { RECALL_ATTACHMENT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 6;

// Desktop header names the buttons Undo/Redo; the phone bottom rail uses "Board undo"/"Board redo".
const undoButton = (page: Page) =>
  page
    .getByRole("button", { name: "Undo", exact: true })
    .or(page.getByRole("button", { name: "Board undo", exact: true }));
const redoButton = (page: Page) =>
  page
    .getByRole("button", { name: "Redo", exact: true })
    .or(page.getByRole("button", { name: "Board redo", exact: true }));

const baseHasScuttle = async (page: Page): Promise<boolean> =>
  (await regionCards(page, "Your Base")).some((label) => label.startsWith("Scuttle Crab"));

const handHasScuttle = async (page: Page): Promise<boolean> =>
  (await handLabels(page)).some((label) => label.startsWith("Select Scuttle Crab,"));

const handHasRebuke = async (page: Page): Promise<boolean> =>
  (await handLabels(page)).some((label) => label.startsWith("Select Rebuke,"));

// #1139: a saved practice match reopens with the same undo steps. Scuttle Crab's mandatory
// "When you play me, draw 1." trigger auto-passes Priority (#641), which must stay grouped with
// the play after a reload: the first Undo after reload takes Scuttle Crab back to the hand and
// empties Your Base, exactly like Undo without a reload.
test("Undo after reload undoes the play, not only its automatic trigger pass (#1139)", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1139",
  });
  proof.seed = SEED;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  await startMatch(page, { deck: RECALL_ATTACHMENT_DECK, seed: SEED, skipAnimation: true });
  await expect(handCard(page, "Scuttle Crab")).toBeVisible();
  await expect.poll(() => baseHasScuttle(page)).toBe(false);

  await playFromHand(page, "Scuttle Crab");
  await expect.poll(() => baseHasScuttle(page)).toBe(true);
  await expect.poll(() => handHasRebuke(page)).toBe(true);
  proof.note(
    `after play: base has Scuttle Crab=${await baseHasScuttle(page)}, hand has Rebuke=${await handHasRebuke(page)}`,
  );

  // Undo without reload takes the whole play (and its automatic pass) back.
  await undoButton(page).click();
  await expect.poll(() => baseHasScuttle(page)).toBe(false);
  await expect.poll(() => handHasScuttle(page)).toBe(true);
  proof.note(
    `undo without reload: base has Scuttle Crab=${await baseHasScuttle(page)}, hand has Scuttle Crab=${await handHasScuttle(page)}`,
  );

  await redoButton(page).click();
  await expect.poll(() => baseHasScuttle(page)).toBe(true);
  await expect.poll(() => handHasRebuke(page)).toBe(true);
  await proof.shot("before-reload");

  await page.reload();
  await page.getByTestId("match-table").waitFor({ state: "visible", timeout: 10_000 });
  await expect.poll(() => baseHasScuttle(page)).toBe(true);
  await expect.poll(() => handHasRebuke(page)).toBe(true);
  await expect(undoButton(page)).toBeEnabled();
  proof.note(
    `after reload: base has Scuttle Crab=${await baseHasScuttle(page)}, hand has Rebuke=${await handHasRebuke(page)}`,
  );

  await undoButton(page).click();
  await expect.poll(() => baseHasScuttle(page)).toBe(false);
  await expect.poll(() => handHasScuttle(page)).toBe(true);
  await expect.poll(() => handHasRebuke(page)).toBe(false);
  proof.note(
    `first undo after reload: base has Scuttle Crab=${await baseHasScuttle(page)}, hand has Scuttle Crab=${await handHasScuttle(page)}, hand has Rebuke=${await handHasRebuke(page)}`,
  );
  await proof.shot("after-reload-undo");

  expect(errors).toEqual([]);
});
