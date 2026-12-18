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
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 6;

// Abandoned Hall: "When a player plays a spell, they may give a unit they control here +1 Might
// this turn." A habilidade é opcional (Yes/No). Seed 6 + akali: o Hall é um battlefield da mesa,
// Entrenched Boar e Falling Star estão na mão. Boar entra na vez 1, vai ao Hall na vez 2, e a
// Falling Star dispara o prompt. Tudo jogado da mão, sem estado montado.
test("Abandoned Hall offers +1 Might as an optional prompt", async ({ page, proof }) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "akali", seed: SEED });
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

  await playFromHand(page, "Falling Star");
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("give a unit they control here +1 Might this turn?");
  await expect(decision.getByRole("button", { name: "No" })).toBeVisible();
  await proof.check("Optional prompt (Yes / No)", decision, {
    expected: "Abandoned Hall: give a unit they control here +1 Might this turn? [Yes] [No]",
    observed: (await decision.textContent())?.replace(/\s+/g, " ").trim() ?? "",
    pad: 20,
  });

  await answer(page, true);
  // Um Resolve: o gatilho do Hall resolve antes da Falling Star (que fica na chain).
  await chainAction(page).click();
  await expect.poll(boarAtHall).toContain("3 Might");
  const after = mightOf(await boarAtHall());
  proof.note(`Boar at Abandoned Hall after Yes: ${await boarAtHall()}`);
  await proof.check(
    "Entrenched Boar Might at Abandoned Hall",
    page
      .getByRole("region", { name: /Abandoned Hall/ })
      .getByRole("img", { name: /^Entrenched Boar/ }),
    { expected: String((before ?? 0) + 1), observed: String(after) },
  );
  expect(before).toBe(2);
  expect(after).toBe(3);
});
