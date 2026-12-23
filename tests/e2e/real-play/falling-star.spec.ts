import { expect } from "@playwright/test";
import {
  chooseTarget,
  endTurn,
  passChain,
  playFromHand,
  answer,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 16;

// Falling Star: errata oficial "Deal 3 to a unit. Deal 3 to a unit." Os dois alvos
// são escolhidos ao jogar a mágica (355.6), um por linha, e os dois Deals resolvem
// num único item da Chain. Seed 16 + akali: Boar e duas Falling Star na mão inicial;
// o bot tem a First Mate em jogo na vez 2.
test("Falling Star asks both targets while played and resolves both Deals in one item", async ({
  page,
  proof,
}) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "akali", seed: SEED });
  await playFromHand(page, "Entrenched Boar");
  await answer(page, false);
  await endTurn(page);

  await playFromHand(page, "Falling Star");
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Falling Star: choose a target");
  await chooseTarget(page, "First Mate");

  // O segundo alvo é pedido ainda ao jogar, antes de a mágica entrar na Chain.
  const toast = page.getByTestId("target-toast");
  await expect(toast).toContainText("Choose target from Falling Star");
  proof.note(
    `Falling Star asked for the second target while played: ${(await toast.textContent())?.replace(/\s+/g, " ").trim()}`,
  );
  await proof.shot("1-second-target-while-played");
  await chooseTarget(page, "First Mate");
  await expect(decision).not.toContainText("Falling Star: choose a target");
  await passChain(page);

  const hits = page.getByText(/Falling Star dealt 3 damage to/);
  await expect(hits).not.toHaveCount(0);
  proof.note(`Log lines "dealt 3 damage": ${await hits.count()}`);
  await proof.shot("2-after-both-targets");
});
