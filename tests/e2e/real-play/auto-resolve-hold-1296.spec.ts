import { expect } from "@playwright/test";
import {
  chainAction,
  endTurn,
  mightOf,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { withMetaCards } from "../../../scripts/play/meta";
import { IDLE_BOT_DECK, loadMetaTemplate } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

// #1296: Hold stops your Chain, you answer it with a Reaction, and the Chain goes on.
// Seed 203, meta-azir with Discipline and Steel Paws on both sides: Steel Paws is played on
// turn 1 and two Disciplines ([Reaction], +2 Might) are in hand on the next turn.
const SEED = 203;

test("Hold stops the Chain, a Reaction answers it, and the Chain goes on", async ({
  page,
  proof,
}) => {
  test.setTimeout(150_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1296",
  });
  proof.seed = SEED;
  await page.addInitScript(() =>
    window.localStorage.setItem("riftbound.autoResolveTriggers", "hold"),
  );
  const deck = withMetaCards(loadMetaTemplate("meta-azir"), "Discipline", "Steel Paws");
  await startMatch(page, {
    deck,
    opponent: IDLE_BOT_DECK,
    seed: SEED,
    level: "facil",
    skipAnimation: true,
  });

  const paws = async () =>
    mightOf(
      (await regionCards(page, "Your Base")).find((label) => label.startsWith("Steel Paws")) ?? "",
    );
  const action = chainAction(page);

  await playFromHand(page, "Steel Paws");
  await expect.poll(paws).not.toBeNull();
  await endTurn(page);

  const before = (await paws())!;
  proof.note(`Before: Steel Paws ${before} Might`);
  await proof.shot("1-before");

  // Steel Paws is the only unit on the board, so Discipline targets it by itself.
  const castDiscipline = () => playFromHand(page, "Discipline");

  await castDiscipline();
  await expect(action).toHaveText("Hold");
  await action.click();
  await expect(action).toHaveText("Resolve");
  // Longer than the 2s window: the held spell is still on the Chain and nothing changed.
  await page.waitForTimeout(3_000);
  await expect(action).toHaveText("Resolve");
  expect(await paws()).toBe(before);
  await expect(page.locator('section[aria-label="Chain"] h2')).toContainText("1");
  await proof.shot("2-held");

  // Answer from the hand with the second Discipline: the new item gets its own countdown.
  await castDiscipline();
  await expect(action).toHaveText("Hold");
  await proof.shot("3-response-counting");
  await expect.poll(paws, { timeout: 15_000 }).toBe(before + 2);
  // Only the held item waits: it is back on top, with Resolve.
  await expect(action).toHaveText("Resolve");
  await page.waitForTimeout(3_000);
  expect(await paws()).toBe(before + 2);
  proof.note(`Response resolved: Steel Paws ${before + 2} Might; the held Discipline waits`);
  await proof.shot("4-response-resolved");

  await action.click();
  await expect.poll(paws, { timeout: 15_000 }).toBe(before + 4);
  await expect(action).toHaveText("End Turn", { timeout: 15_000 });
  proof.note(`After Resolve: Steel Paws ${before + 4} Might`);
  await proof.shot("5-chain-done");
});
