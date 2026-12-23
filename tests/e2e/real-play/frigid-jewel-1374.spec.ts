import { expect } from "@playwright/test";
import {
  chooseTarget,
  endTurn,
  mightOf,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { FRIGID_JEWEL_DECK, PASSIVE_BOT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 50;

// #1374: Frigid Jewel says "When you draw your second card each turn, give a friendly unit +2
// Might this turn." Seed 50 + this deck opens with Frigid Jewel, Dredge Up, Daring Poro and
// Watchful Sentry: Daring Poro enters on turn 1, Watchful Sentry and Frigid Jewel on turn 2.
// On turn 3 the automatic draw is the first card of the turn and must not trigger it; Dredge
// Up draws the second card and asks for the friendly unit, which gains +2 Might.
test("Frigid Jewel triggers on the second draw of the turn, never on the automatic first draw", async ({
  page,
  proof,
}) => {
  test.setTimeout(90_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1374",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: FRIGID_JEWEL_DECK,
    opponent: PASSIVE_BOT_DECK,
    seed: SEED,
    skipAnimation: true,
  });

  await playFromHand(page, "Daring Poro");
  await endTurn(page);
  await playFromHand(page, "Watchful Sentry");
  await playFromHand(page, "Frigid Jewel");
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Frigid Jewel");
  await endTurn(page);

  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("No decision pending.");
  await expect(decision).not.toContainText("Frigid Jewel");

  const poroLabel = async () =>
    (await regionCards(page, "Your Base")).find((label) => label.startsWith("Daring Poro")) ?? "";
  await expect.poll(poroLabel).toContain("Daring Poro");
  const before = mightOf(await poroLabel());
  proof.note(`Daring Poro Might before the second draw: ${before} (${await poroLabel()})`);
  expect(before).toBe(2);
  await proof.shot("1-new-turn-first-draw-no-decision");

  await playFromHand(page, "Dredge Up");
  await passChain(page);
  await expect(decision).toContainText(/Frigid Jewel/i);
  await chooseTarget(page, "Daring Poro");
  await expect(decision).toContainText("No decision pending.");
  await expect.poll(async () => mightOf(await poroLabel())).toBe((before ?? 0) + 2);

  const after = mightOf(await poroLabel());
  const afterLabel = await poroLabel();
  proof.note(`Daring Poro Might after the second draw: ${after} (${afterLabel})`);
  await proof.check(
    "Daring Poro Might after Frigid Jewel",
    page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^Daring Poro/ }),
    { expected: String((before ?? 0) + 2), observed: String(after) },
  );
  await proof.shot("2-second-draw-frigid-jewel");
});
