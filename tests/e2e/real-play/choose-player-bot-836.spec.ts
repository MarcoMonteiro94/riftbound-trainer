import { expect } from "@playwright/test";
import { endTurn, playFromHand, startMatch } from "../../../scripts/play/driver";
import { BEWITCHING_SPIRIT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 6;

// Bewitching Spirit: "When you play me, choose a player. They discard 1." Against the bot the
// choosePlayer decision says "Bot", never "Opponent". Seed 6 has Bewitching Spirit in the opening
// hand; it costs 3 so it is played on turn 2.
test("Bewitching Spirit's choosePlayer decision says Bot against the bot", async ({
  page,
  proof,
}) => {
  proof.seed = SEED;
  await startMatch(page, {
    deck: "annie",
    list: BEWITCHING_SPIRIT_DECK,
    seed: SEED,
    skipAnimation: true,
  });
  await endTurn(page);
  await playFromHand(page, "Bewitching Spirit");
  const decision = page.getByTestId("decision");
  await expect(decision).toBeVisible();
  await expect(decision).toContainText("Choose a player.");
  await expect(decision).toContainText("Bewitching Spirit");
  await expect(decision.getByRole("button", { name: "Bot", exact: true })).toBeVisible();
  await expect(decision.getByRole("button", { name: "You", exact: true })).toBeVisible();
  await expect(decision).not.toContainText("Opponent");
  await proof.check("choosePlayer panel vs bot", decision, {
    expected: "Choose a player. [You] [Bot]",
    observed: (await decision.textContent())?.replace(/\s+/g, " ").trim() ?? "",
    pad: 20,
  });
  await proof.shot("choose-player-bot");
  await decision.getByRole("button", { name: "Bot", exact: true }).click();
  await expect(decision.getByRole("button", { name: "Bot", exact: true })).toHaveCount(0);
});
