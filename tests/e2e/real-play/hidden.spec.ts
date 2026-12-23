import { expect } from "@playwright/test";
import {
  answer,
  endTurn,
  handCard,
  passChain,
  payAndPlay,
  playFromHand,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// Hidden: Hide Block (Hidden spell) at a battlefield you control, then play it from the
// Facedown Zone on a later turn. Seed 1: Clockwork Keeper + Block in the opening hand; the
// Keeper conquers Altar to Unity (empty) on turn 2, which is what lets Block be hidden there.
test("Block hidden at a conquered battlefield is played from Facedown next turn", async ({
  page,
  proof,
}) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });
  const facedownZone = page.getByRole("region", { name: /^Facedown Zone at/ });

  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
  await endTurn(page);

  await page
    .getByRole("button", { name: /^Move Clockwork Keeper/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  await expect(page.getByText("Controlled by you")).toBeVisible();
  proof.note("Altar to Unity: Controlled by you (score 1–0)");

  await handCard(page, "Block").click();
  await page.getByRole("button", { name: "Hide card" }).click();
  await expect(handCard(page, "Block")).toHaveCount(0);
  const hidden = facedownZone.getByRole("img", { name: /^Block.*facedown$/ });
  await expect(hidden).toHaveCount(1);
  proof.note(
    `Hand: Block left the hand; Facedown Zone shows "${await hidden.getAttribute("aria-label")}"`,
  );
  await expect(facedownZone).toContainText("Hidden this turn: play it on a later turn");
  await expect(facedownZone.getByRole("button")).toBeDisabled();
  await proof.shot("1-hidden-this-turn");
  await proof.check("Facedown Zone after Hide card", facedownZone, {
    expected: "Block, facedown, disabled this turn",
    observed: `${await hidden.getAttribute("aria-label")}; button disabled`,
    pad: 110,
  });

  await endTurn(page);
  const facedown = facedownZone.getByRole("button", { name: /^Select Block/ });
  await expect(facedown).toBeEnabled();
  await proof.check("Facedown Zone next turn", facedownZone, {
    expected: "Block playable (button enabled)",
    observed: (await facedown.isEnabled())
      ? "Block playable (button enabled)"
      : "Block not playable",
    pad: 110,
  });
  await proof.shot("2-playable-next-turn");

  await facedown.click();
  await payAndPlay(page, "Block");
  // 811.1.d.2: the Keeper is the only unit where Block was hidden, so it comes preselected.
  await expect(page.getByTestId("auto-play-summary")).toContainText("Block: Clockwork Keeper");
  await page.getByRole("button", { name: "Confirm play" }).click();
  await passChain(page);
  await expect(facedownZone.getByRole("img")).toHaveCount(0);
  proof.note("Block played from Facedown: Facedown Zone empty");
  await proof.shot("3-played-from-facedown");
});
