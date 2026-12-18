import { expect } from "@playwright/test";
import {
  endTurn,
  equipPopover,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 25;

// Guardian Angel (Gear): "If I would die, kill Guardian Angel instead. Heal me, exhaust me, and
// recall me." Seed 25 + akali: Guardian Angel, Falling Star ×2 e uma unidade de custo 2 na mão
// inicial. Gem Jammer entra na vez 1; na vez 2 o Angel é jogado, equipado, e a Falling Star
// (3 de dano ×2) mata a unidade: quem morre é o Angel. Sem estado montado: tudo jogado da mão.
test("Guardian Angel dies in place of the equipped unit", async ({ page, proof }) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "akali", seed: SEED });
  await playFromHand(page, "Gem Jammer");
  await endTurn(page);

  await playFromHand(page, "Guardian Angel");
  await equipPopover(page);
  const base = page.getByRole("region", { name: "Your Base" });
  const jammer = base.getByRole("img", { name: /^Gem Jammer/ });
  await expect(jammer).toHaveAccessibleName(/with Guardian Angel attached/);
  await proof.shot("1-angel-attached");

  await playFromHand(page, "Falling Star");
  await passChain(page);

  await expect(page.getByText(/Your Guardian Angel died/).first()).toBeAttached();
  await expect(page.getByText(/Gem Jammer was healed/).first()).toBeAttached();
  await expect(page.getByText(/Gem Jammer was exhausted/).first()).toBeAttached();
  const survivor = (await regionCards(page, "Your Base")).join(" | ");
  proof.note(`Base after Falling Star: ${survivor}`);
  await proof.check("Gem Jammer survives, Guardian Angel is gone", jammer, {
    expected: "Gem Jammer still in Base without Guardian Angel (Angel died instead)",
    observed: survivor,
  });
  expect(survivor).toContain("Gem Jammer");
  expect(survivor).not.toContain("Guardian Angel");
});
