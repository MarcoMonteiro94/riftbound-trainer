import { expect } from "@playwright/test";
import {
  answer,
  chainAction,
  endTurn,
  mightOf,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { IDLE_BOT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 18;

// Abandoned Hall: "When a player plays a spell, they may give a unit they control here +1 Might
// this turn." A habilidade é opcional (Yes/No) e, pela 420.4.a, dispara quando a mágica termina
// de resolver. Seed 18 + akali: o Hall é um battlefield da mesa, Entrenched Boar e Block estão na
// mão. Boar entra na vez 1, vai ao Hall na vez 2, e Block (que não mata o Boar) resolve antes do
// prompt. Tudo jogado da mão, sem estado montado.
test("Abandoned Hall offers +1 Might after the spell resolves (420.4.a)", async ({
  page,
  proof,
}) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "akali", opponent: IDLE_BOT_DECK, seed: SEED });
  await playFromHand(page, "Entrenched Boar");
  await answer(page, false);
  await endTurn(page);

  await page
    .getByRole("button", { name: /^Move Entrenched Boar/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Abandoned Hall" }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();

  const boarAtHall = async (): Promise<string> =>
    (await regionCards(page, /Abandoned Hall/)).find((l) => l.startsWith("Entrenched Boar")) ?? "";
  const before = mightOf(await boarAtHall());
  proof.note(`Boar at Abandoned Hall before the spell: ${await boarAtHall()}`);

  await playFromHand(page, "Block");
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("give a unit they control here +1 Might this turn?");
  await expect(decision.getByRole("button", { name: "No" })).toBeVisible();
  await proof.check("Optional prompt (Yes / No)", decision, {
    expected: "Abandoned Hall: give a unit they control here +1 Might this turn? [Yes] [No]",
    observed: (await decision.textContent())?.replace(/\s+/g, " ").trim() ?? "",
    pad: 20,
  });

  await answer(page, true);
  // Auto resolve (#1285): Block já resolveu antes do gatilho do Hall (420.4.a), que agora dá
  // +1 Might ao Boar. O Boar continua no Hall; o texto do log confirma o efeito.
  await expect(chainAction(page)).toHaveText("End Turn", { timeout: 20_000 });
  const hallLine = page
    .getByTestId("turn-log")
    .getByText(/Abandoned Hall gave \+1 Might to Entrenched Boar this turn/)
    .first();
  await expect(hallLine).toBeVisible();
  proof.note(
    `Boar at Abandoned Hall before the spell: ${await boarAtHall()}; after Yes: ${before} Might -> ${mightOf(await boarAtHall())} Might`,
  );
  proof.note(`Log line: ${(await hallLine.textContent())?.replace(/\s+/g, " ").trim() ?? ""}`);
  await expect.poll(async () => mightOf(await boarAtHall())).toBe(3);
  await proof.check("Abandoned Hall trigger in the turn log", hallLine, {
    expected: "Abandoned Hall gave +1 Might to Entrenched Boar this turn",
    observed: (await hallLine.textContent())?.replace(/\s+/g, " ").trim() ?? "",
    pad: 20,
  });
  expect(before).toBe(2);
});
