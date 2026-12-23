import { expect, type Page } from "@playwright/test";
import {
  answer,
  chooseTarget,
  endTurn,
  handCard,
  handLabels,
  passChain,
  playFromHand,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #1387 (CR 811.1.d.2): Hidden Blade played from face down only chooses a unit at the battlefield
// where it was hidden. Seed 1: Clockwork Keeper conquers Altar to Unity, the Blade is hidden there,
// the bot fills Abandoned Hall, and on turn 4 a Recruit joins the Keeper: two units there.
test("Hidden Blade from Facedown cannot target a unit at the other battlefield", async ({
  page,
  proof,
}) => {
  proof.seed = SEED;
  await startMatch(page, {
    deck: "azir-hidden-blade",
    opponent: "azir-units-only",
    seed: SEED,
    skipAnimation: true,
  });
  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
  await endTurn(page);
  await page
    .getByRole("button", { name: /^Move Clockwork Keeper/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  await handCard(page, "Hidden Blade").click();
  await page.getByRole("button", { name: "Hide card" }).click();
  await endTurn(page);
  await endTurn(page);
  await page
    .getByRole("button", { name: /^Move Recruit/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();

  const altar = page.getByRole("region", { name: "Battlefield Altar to Unity" });
  const hall = page.getByRole("region", { name: "Battlefield Abandoned Hall" });
  const units = (region: typeof altar) =>
    region.getByRole("img", { name: /, unit,/, includeHidden: true });
  const enemies = await units(hall).count();
  expect(enemies).toBeGreaterThanOrEqual(2);
  await expect(units(altar)).toHaveCount(2);
  const hand = (await handLabels(page)).length;

  await page.getByRole("button", { name: /^Select Hidden Blade, .*facedown/ }).click();
  await page.getByRole("button", { name: "Auto pay for Hidden Blade" }).click();

  const offered = await targets(page);
  await proof.check("Hidden Blade targets", altar, {
    expected: "Clockwork Keeper, Recruit",
    observed: offered.join(", "),
    pad: 110,
  });
  await proof.shot("1-targets-only-where-hidden");
  expect(offered).toEqual(["Clockwork Keeper", "Recruit"]);

  await chooseTarget(page, "Recruit");
  await page.getByRole("button", { name: "Confirm target" }).click();
  await answer(page, false); // Abandoned Hall: a spell was played.
  await passChain(page);
  await expect(units(altar)).toHaveCount(1);
  await expect(units(hall)).toHaveCount(enemies);
  // Its controller (you) draws 2.
  await expect.poll(async () => (await handLabels(page)).length).toBe(hand + 2);
  proof.note(`Recruit killed; ${enemies} enemy units still at Abandoned Hall; drew 2`);
  await proof.shot("2-after-kill");
});

/** The units the table offers to choose, by name. */
async function targets(page: Page): Promise<string[]> {
  const buttons = page.getByRole("button", { name: /^Choose .*, unit,/ });
  await expect(buttons.first()).toBeVisible();
  const labels = await buttons.evaluateAll((els) =>
    els.map((el) => el.getAttribute("aria-label") ?? ""),
  );
  return labels.map((label) => /^Choose ([^,]+),/.exec(label)![1]!).sort();
}
