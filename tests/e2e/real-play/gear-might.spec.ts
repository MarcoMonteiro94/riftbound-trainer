import { expect } from "@playwright/test";
import {
  endTurn,
  answer,
  equipPopover,
  mightOf,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { expectFailure, realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// Falha esperada até a #777 entrar: a mesa não soma o Might impresso do Gear (Keeper fica em 2).
// Quando a #777 mergear este teste passa, a falha esperada vira erro e a linha abaixo deve ser removida.
expectFailure(
  "Expected failure until #777 (Gear Might) is merged: https://github.com/MarcoMonteiro94/riftbound-trainer/issues/777",
);

// Gear equipped adds Might: Doran's Shield prints +1 Might. Played from the hand on
// the Azir deck (seed 1: Clockwork Keeper + Doran's Shield in the opening hand).
test("Doran's Shield equipped to Clockwork Keeper adds its printed +1 Might", async ({
  page,
  proof,
}) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/777",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED });

  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false); // skip the optional "Pay 2 Energy and 1 Calm Power" effect
  const keeper = async () =>
    (await regionCards(page, "Your Base")).find((l) => l.startsWith("Clockwork Keeper")) ?? "";
  await expect.poll(keeper).not.toBe("");
  const before = mightOf(await keeper());
  proof.note(`Clockwork Keeper Might before Equip: ${before}`);
  await proof.shot("1-keeper-in-base");

  await endTurn(page);
  await playFromHand(page, "Doran's Shield");
  await equipPopover(page);
  await expect.poll(keeper).toContain("Doran's Shield attached");
  const after = mightOf(await keeper());
  proof.note(`Clockwork Keeper Might after Equip: ${after} (${await keeper()})`);
  await proof.shot("2-shield-attached");

  await proof.check(
    "Clockwork Keeper Might",
    page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^Clockwork Keeper/ }),
    { expected: String((before ?? 0) + 1), observed: String(after) },
  );
  expect(before).not.toBeNull();
  expect(after).toBe((before ?? 0) + 1);
});
