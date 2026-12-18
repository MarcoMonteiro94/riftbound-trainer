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

const SEED = 11;
const BF = "Navori Fighting Pit";
const OTHER_BF = "Aspirant's Climb";

// #833: Jagged Cutlass printed "I can't be moved by enemy spells and abilities". Seed 11 with
// these fixed decks: p1 plays Vanguard Sergeant, equips Jagged Cutlass and moves it to Navori
// Fighting Pit; on turn 10 the bot's Skyward Strike must not be able to move the equipped unit.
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
    opponentDeck: "verify-skyward",
    seed: SEED,
    skipAnimation: true,
  });

  const battlefield = page.getByRole("region", { name: `Battlefield ${BF}` });
  const otherBattlefield = page.getByRole("region", { name: `Battlefield ${OTHER_BF}` });
  const sergeantAt = async (region: string) =>
    (await regionCards(page, `Battlefield ${region}`)).find((label) =>
      label.startsWith("Vanguard Sergeant"),
    ) ?? "";
  const sergeantLabel = async () =>
    (await regionCards(page, "Your Base")).find((label) => label.startsWith("Vanguard Sergeant")) ??
    "";

  // Turn 1: no playable card yet.
  await endTurn(page);

  // Turn 3: Vanguard Sergeant to the Base.
  await playFromHand(page, "Vanguard Sergeant");
  await expect.poll(sergeantLabel).toContain("Vanguard Sergeant");
  await endTurn(page);

  // Turn 5: nothing to play yet.
  await endTurn(page);

  // Turn 7: Jagged Cutlass, attach it to Vanguard Sergeant, and move the unit to Navori Fighting Pit.
  await playFromHand(page, "Jagged Cutlass");
  await equipPopover(page);
  await expect.poll(sergeantLabel).toContain("with Jagged Cutlass attached");
  await page
    .getByRole("button", { name: /^Move Vanguard Sergeant/ })
    .first()
    .click();
  await page.getByRole("button", { name: `Move here: ${BF}` }).click();
  await expect.poll(() => sergeantAt(BF)).toContain("with Jagged Cutlass attached");
  const passFocus = page.getByRole("button", { name: "Pass Focus" });
  if (await passFocus.isVisible().catch(() => false)) await passFocus.click();
  const before = await sergeantAt(BF);
  proof.note(`Equipped unit at ${BF} before the enemy turn: ${before}`);
  await proof.check(
    "Vanguard Sergeant equipped with Jagged Cutlass at Navori Fighting Pit",
    battlefield.getByRole("img", { name: /^Vanguard Sergeant/ }),
    {
      expected: "Vanguard Sergeant … at Navori Fighting Pit, with Jagged Cutlass attached",
      observed: before,
    },
  );
  await proof.shot("1-equipped-at-navori");

  // Finish turn 7; the bot takes turn 8 and then turn 10 (the Skyward Strike turn).
  await endTurn(page);
  await passChain(page);
  await endTurn(page);
  await expect(page.getByTestId("match-header")).toContainText("Your turn");

  const after = await sergeantAt(BF);
  const atOther = await sergeantAt(OTHER_BF);
  proof.note(
    `After the bot's Skyward Strike turn: at ${BF} "${after}"; at ${OTHER_BF} "${atOther}"`,
  );
  await proof.shot("2-after-enemy-spell");

  expect(atOther, `Vanguard Sergeant moved to ${OTHER_BF}`).toBe("");
  expect(after).toContain("with Jagged Cutlass attached");
  await proof.check("Vanguard Sergeant stays at Navori Fighting Pit", otherBattlefield, {
    expected: `Vanguard Sergeant stays at ${BF}, with Jagged Cutlass attached`,
    observed: `${BF}: ${after || "(absent)"} | ${OTHER_BF}: ${atOther || "(absent)"}`,
  });
  expect(errors).toEqual([]);
});
