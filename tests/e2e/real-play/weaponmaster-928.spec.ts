import { expect, type Locator, type TestInfo } from "@playwright/test";
import {
  activateAbility,
  mightOf,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 3;

/** A tap on the phone, a click on the laptop: the peek is a touch gesture. */
const press = (locator: Locator, testInfo: TestInfo) =>
  testInfo.project.name === "mobile" ? locator.tap() : locator.click();

// #928: Azir's Sand Soldier with [Weaponmaster] takes Eye of the Herald from the
// Base. Seed 3 + azir-eye opens with Eye of the Herald; everything is played
// from the hand against the bot, with no injected state. On the phone the tap
// that selects the Equipment must not open the large preview over the board,
// and the decision's Confirm stays reachable.
test("Azir's Sand Soldier with Weaponmaster takes Eye of the Herald from the Base", async ({
  page,
  proof,
}, testInfo) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/928",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "azir-eye", seed: SEED, skipAnimation: true });
  const base = page.getByRole("region", { name: "Your Base" });
  const decision = page.getByTestId("decision");
  const soldier = async () =>
    (await regionCards(page, "Your Base")).find((label) => label.startsWith("Sand Soldier")) ?? "";

  await playFromHand(page, "Eye of the Herald");
  await expect(base.getByRole("img", { name: /^Eye of the Herald, gear/ })).toBeVisible();
  proof.note("Eye of the Herald in the Base before the trigger");

  await activateAbility(page, "Azir", "Play a 2 Might Sand Soldier");
  await passChain(page);
  await expect(decision).toContainText(
    "Sand Soldier (Weaponmaster): attach up to 1 Equipment to it",
  );
  await proof.shot("1-weaponmaster-prompt");

  const pick =
    testInfo.project.name === "mobile"
      ? page.getByRole("button", { name: /^Choose Eye of the Herald/ })
      : decision.getByRole("button", { name: /Eye of the Herald \(in your Base, unequipped\)/ });
  await press(pick, testInfo);
  // The tap selects the Equipment; no large preview covers the board during the choice.
  await expect(decision).toContainText("1 of up to 1 chosen");
  await expect(page.getByTestId("card-preview")).toHaveCount(0);
  await proof.shot("2-equipment-selected");

  await press(decision.getByRole("button", { name: "Confirm", exact: true }), testInfo);
  await passChain(page);
  await expect.poll(soldier).toContain("with Eye of the Herald attached");
  await proof.shot("3-attached");

  const attached = await soldier();
  proof.note(`Sand Soldier after Weaponmaster: ${attached}`);
  await proof.check("Sand Soldier in the Base", base.getByRole("img", { name: /^Sand Soldier/ }), {
    expected: "Sand Soldier … 2 Might … with Eye of the Herald attached",
    observed: attached,
  });
  expect(mightOf(attached)).toBe(2);
  expect(attached).toContain("with Eye of the Herald attached");
});
