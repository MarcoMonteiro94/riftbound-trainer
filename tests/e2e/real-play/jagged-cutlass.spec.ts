import { expect } from "@playwright/test";
import {
  endTurn,
  equipPopover,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 25;
const BF = "Altar to Unity";

// #833: Jagged Cutlass prints "I can't be moved by enemy spells and abilities". Seed 25 with
// these fixed decks: p1 plays Daring Poro, equips Jagged Cutlass and moves it to Altar to Unity;
// on the bot's next turn its Skyward Strike cannot move the equipped unit, which stays there.
test("Jagged Cutlass keeps its equipped unit from enemy move spells (#833)", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/833",
  });
  proof.seed = SEED;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  await startMatch(page, {
    deck: "verify-cutlass",
    opponent: "verify-skyward",
    seed: SEED,
    skipAnimation: true,
  });

  const battlefield = page.getByRole("region", { name: `Battlefield ${BF}` });
  const unitAt = async (region: string) =>
    (await regionCards(page, `Battlefield ${region}`)).find((label) =>
      label.startsWith("Daring Poro"),
    ) ?? "";
  const unitInBase = async () =>
    (await regionCards(page, "Your Base")).find((label) => label.startsWith("Daring Poro")) ?? "";

  // Turn 1: Daring Poro in the Base.
  await playFromHand(page, "Daring Poro");
  await expect.poll(unitInBase).toContain("Daring Poro");
  await endTurn(page);

  // Next p1 turn: Jagged Cutlass, attach it to Daring Poro, and move the unit to Altar to Unity.
  await playFromHand(page, "Jagged Cutlass");
  await equipPopover(page);
  await expect.poll(unitInBase).toContain("with Jagged Cutlass attached");
  await page
    .getByRole("button", { name: /^Move Daring Poro/ })
    .first()
    .click();
  await page.getByRole("button", { name: `Move here: ${BF}` }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  await expect(page.getByRole("button", { name: "Pass Focus" })).toHaveCount(0);
  await expect.poll(() => unitAt(BF)).toContain("with Jagged Cutlass attached");
  const before = await unitAt(BF);
  proof.note(`Equipped unit at ${BF} before the enemy turn: ${before}`);
  await proof.check(
    "Daring Poro equipped with Jagged Cutlass at Altar to Unity",
    battlefield.getByRole("img", { name: /^Daring Poro/ }),
    {
      expected: "Daring Poro … at Altar to Unity, with Jagged Cutlass attached",
      observed: before,
    },
  );
  await proof.shot("1-equipped-at-altar");

  // The bot's turn plays Skyward Strike against the equipped unit; it must stay at Altar to Unity.
  await endTurn(page);
  const after = await unitAt(BF);
  const inBaseAfter = await unitInBase();
  proof.note(
    `After the bot's Skyward Strike turn: at ${BF} "${after}"; in Your Base "${inBaseAfter}"`,
  );
  await proof.shot("2-after-enemy-spell");

  expect(inBaseAfter).toBe("");
  expect(after).toContain("with Jagged Cutlass attached");
  await proof.check("Daring Poro stays at Altar to Unity", battlefield, {
    expected: `Daring Poro stays at ${BF}, with Jagged Cutlass attached`,
    observed: after || `(absent); Your Base: ${inBaseAfter || "(absent)"}`,
  });
  expect(errors).toEqual([]);
});
