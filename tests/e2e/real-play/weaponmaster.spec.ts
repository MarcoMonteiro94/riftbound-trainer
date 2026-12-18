import { expect } from "@playwright/test";
import {
  activateAbility,
  chooseTarget,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// Weaponmaster (Azir): after playing an Equipment this turn, Azir's ability makes a Sand Soldier
// with [Weaponmaster]; its prompt takes the Equipment and the Gear ends attached to the token.
// Seed 1 opens with Doran's Shield (cost 1), so it all fits in turn 1.
test("Azir's Sand Soldier with Weaponmaster takes the Gear in the Base", async ({
  page,
  proof,
}) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED });
  const base = page.getByRole("region", { name: "Your Base" });
  const soldier = async () =>
    (await regionCards(page, "Your Base")).find((l) => l.startsWith("Sand Soldier")) ?? "";

  await playFromHand(page, "Doran's Shield");
  await expect(base.getByRole("img", { name: /^Doran's Shield, gear/ })).toBeVisible();
  proof.note("Doran's Shield in the Base, unequipped");
  await proof.shot("1-gear-in-base");

  await activateAbility(page, "Azir", "Play a 2 Might Sand Soldier");
  await expect(page.getByTestId("decision")).toContainText(
    "Sand Soldier (Weaponmaster): attach up to 1 Equipment to it",
  );
  await chooseTarget(page, "Doran's Shield");
  await passChain(page);
  await expect.poll(soldier).toContain("with Doran's Shield attached");
  await proof.shot("2-after-weaponmaster");

  await proof.check("Sand Soldier in the Base", base.getByRole("img", { name: /^Sand Soldier/ }), {
    expected: "Sand Soldier … with Doran's Shield attached",
    observed: await soldier(),
  });
  expect(await soldier()).toContain("with Doran's Shield attached");
});
