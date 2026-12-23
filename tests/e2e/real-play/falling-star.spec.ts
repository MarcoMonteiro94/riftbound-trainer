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

// Falling Star: "Do this 2 times: Deal 3 to a unit". Cada repetição pede o seu alvo: o segundo
// alvo tem de ser perguntado depois que o primeiro resolve. Seed 16 + akali: Boar e duas
// Falling Star na mão inicial; o bot tem a First Mate em jogo na vez 2.
test("Falling Star asks for a second target after the first resolves", async ({ page, proof }) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "akali", seed: SEED });
  await playFromHand(page, "Entrenched Boar");
  await answer(page, false);
  await endTurn(page);

  await playFromHand(page, "Falling Star");
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Falling Star: choose a target");
  await chooseTarget(page, "First Mate");
  await passChain(page);

  await expect(decision).toContainText("Falling Star: choose 1 unit");
  proof.note("After the first hit resolved, Falling Star asked for the second target");
  await proof.check("Second target prompt", decision, {
    expected: "Falling Star: choose 1 unit (second of 2 repetitions)",
    observed: (await decision.textContent())?.replace(/\s+/g, " ").trim() ?? "",
    pad: 20,
  });
  await chooseTarget(page, "First Mate");
  await passChain(page);

  const hits = page.getByText(/Falling Star dealt 3 damage to/);
  await expect(hits).not.toHaveCount(0);
  proof.note(`Log lines "dealt 3 damage": ${await hits.count()}`);
  await proof.shot("2-after-second-target");
});
