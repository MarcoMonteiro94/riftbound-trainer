import { expect, type Page } from "@playwright/test";
import {
  chainAction,
  chooseTarget,
  endTurn,
  handCard,
  passChain,
  payAndPlay,
  playFromHand,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { STUNNED_COMBAT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

const logText = async (page: Page): Promise<string> =>
  (
    (await page
      .getByTestId("turn-log")
      .innerText()
      .catch(() => "")) ?? ""
  ).replace(/\s+/g, " ");

const cardLabel = async (page: Page, region: string, prefix: string): Promise<string> =>
  (await regionCards(page, region)).find((label) => label.startsWith(prefix)) ?? "";

// #923: a Stunned unit does not contribute its Might to Combat damage (424.1.b),
// but still needs its full Might to die (424.1.c). Fixed deck + seed 1: the opening
// hand has Tideturner (2 Might) and Back Off; on turn 3 the bot's First Mate (3 Might)
// holds Sunken Temple. Moving Tideturner in opens a Combat Showdown; Back Off from
// hand stuns First Mate before Focus closes it. On main, First Mate still dealt its
// 3 Might and killed Tideturner; with the fix its assignment is 0, Tideturner survives,
// and First Mate's 2 damage is below its full 3 Might (healed in the Combat Cleanup).
test("a Stunned unit deals no Combat damage after Back Off (424.1.b)", async ({ page, proof }) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/923",
  });
  proof.seed = SEED;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  await startMatch(page, { deck: STUNNED_COMBAT_DECK, seed: SEED, skipAnimation: true });

  // Turn 1: Tideturner into the Base; confirm its optional choose on play with no target.
  await playFromHand(page, "Tideturner");
  const decision = page.getByTestId("decision");
  await expect(decision).toBeVisible();
  const showDecision = decision.getByRole("button", { name: "Show decision" });
  if (await showDecision.isVisible().catch(() => false)) {
    await showDecision.evaluate((el) => (el as HTMLButtonElement).click());
  }
  await decision.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect.poll(() => cardLabel(page, "Your Base", "Tideturner")).toContain("2 Might");
  await endTurn(page);

  // Turns 2-3: the bot's First Mate holds Sunken Temple by turn 3.
  await endTurn(page);
  await expect.poll(() => turnNumber(page)).toBe(3);
  await expect
    .poll(() => cardLabel(page, "Battlefield Sunken Temple", "First Mate"))
    .toContain("3 Might");
  const firstMateBefore = await cardLabel(page, "Battlefield Sunken Temple", "First Mate");
  proof.note(`Before the Combat Showdown — Sunken Temple: ${firstMateBefore}`);

  // Turn 3: Tideturner moves to Sunken Temple; the Combat Showdown opens with the bot defending.
  await page
    .getByRole("button", { name: /^Move Tideturner/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Sunken Temple" }).click();
  await expect
    .poll(() => cardLabel(page, "Battlefield Sunken Temple", "Tideturner"))
    .toContain("2 Might");
  await expect.poll(async () => (await logText(page)).includes("you have Focus")).toBe(true);
  proof.note(
    `Combat Showdown — Sunken Temple: ${(await regionCards(page, "Battlefield Sunken Temple")).join(" | ")}`,
  );
  await proof.shot("1-combat-showdown");

  // Back Off from hand during the Combat Showdown stuns First Mate before Focus closes it.
  await handCard(page, "Back Off").click();
  await payAndPlay(page, "Back Off");
  await chooseTarget(page, "First Mate");
  await passChain(page);
  await expect
    .poll(() => cardLabel(page, "Battlefield Sunken Temple", "First Mate"))
    .toContain("stunned");
  await expect
    .poll(async () => (await logText(page)).includes("First Mate was stunned"))
    .toBe(true);
  const firstMateStunned = await cardLabel(page, "Battlefield Sunken Temple", "First Mate");
  proof.note(`After Back Off — First Mate: ${firstMateStunned}`);
  await proof.shot("2-first-mate-stunned");

  // Pass Focus, then the bot passes too: the Combat Showdown closes and the Combat Damage Step runs.
  for (let step = 0; step < 30; step++) {
    const action = chainAction(page);
    const text = (await action.textContent().catch(() => "")) ?? "";
    if (text === "End Turn") break;
    const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true });
    if (
      (await passFocus.isVisible().catch(() => false)) &&
      (await passFocus.isEnabled().catch(() => false))
    ) {
      await passFocus.click();
      await page.waitForTimeout(200);
      continue;
    }
    if (text !== "" && (await action.isEnabled().catch(() => false))) {
      await action.click();
      await page.waitForTimeout(200);
      continue;
    }
    await page.waitForTimeout(100);
  }
  await expect(chainAction(page)).toHaveText("End Turn");
  await expect
    .poll(async () => (await logText(page)).includes("The Combat at Sunken Temple ended"))
    .toBe(true);

  const afterLog = await logText(page);
  proof.note(`After Combat — log: ${afterLog.slice(-420)}`);
  expect(afterLog).toContain("First Mate was stunned");
  expect(afterLog).toContain("You assigned damage: 2 to First Mate");
  expect(afterLog).toContain("Bot assigned damage: 0 to Tideturner");
  expect(afterLog).not.toContain("First Mate dealt");
  expect(afterLog).not.toContain("Tideturner died");
  expect(afterLog).toContain("The Combat at Sunken Temple ended with no winner");

  // Tideturner was recalled to the Base unharmed; First Mate survived 2 damage below its
  // full 3 Might and was healed in the Combat Cleanup.
  await expect.poll(() => cardLabel(page, "Your Base", "Tideturner")).toContain("2 Might");
  await expect
    .poll(() => cardLabel(page, "Battlefield Sunken Temple", "First Mate"))
    .toContain("3 Might");
  const tideturnerAfter = await cardLabel(page, "Your Base", "Tideturner");
  const firstMateAfter = await cardLabel(page, "Battlefield Sunken Temple", "First Mate");
  const templeAfter = (await regionCards(page, "Battlefield Sunken Temple")).join(" | ");
  proof.note(`After Combat — Your Base: ${tideturnerAfter}`);
  proof.note(`After Combat — Sunken Temple: ${templeAfter}`);
  await proof.shot("3-after-combat");

  await proof.check(
    "Tideturner survives the Combat in your Base",
    page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^Tideturner/ }),
    {
      expected: "Tideturner, … 2 Might, recalled (no lethal damage from the stunned First Mate)",
      observed: tideturnerAfter,
    },
  );
  await proof.check(
    "First Mate survives 2 damage below its full 3 Might",
    page
      .getByRole("region", { name: "Battlefield Sunken Temple" })
      .getByRole("img", { name: /^First Mate/ }),
    {
      expected: "First Mate, … 3 Might, healed (424.1.c full Might to die)",
      observed: firstMateAfter,
    },
  );

  expect(errors).toEqual([]);
});
