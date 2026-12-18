import { expect } from "@playwright/test";
import {
  endTurn,
  mightOf,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 89;

// #834: Soul Sword's Effect Text gives the equipped unit an additional +1 Might
// while you have 3+ XP. Played from the hand on the soul-sword deck (seed 89:
// Soul Sword and Voracious Gromp in the opening hand). Voracious Gromp's
// [Hunt 3] turns the conquest into 3 XP on the same turn the equipped unit moves,
// so the Might goes 5 printed -> 6 with the base Equipment bonus -> 7 at Level 3.
test("Soul Sword adds its +1 Might at 3+ XP on the equipped unit", async ({ page, proof }) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/834",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "soul-sword", seed: SEED, skipAnimation: true });

  const base = page.getByRole("region", { name: "Your Base" });
  const grompLabel = async () =>
    (await regionCards(page, "Your Base")).find((label) => label.startsWith("Voracious Gromp")) ??
    "";

  // Turn 1: Soul Sword enters the Base. Turns 1-2 end without a unit; turn 3 plays Gromp.
  await playFromHand(page, "Soul Sword");
  await endTurn(page);
  await endTurn(page);
  await playFromHand(page, "Voracious Gromp");
  await expect.poll(grompLabel).toContain("5 Might");
  const printed = mightOf(await grompLabel());
  proof.note(`Voracious Gromp Might before Equip: ${printed} (printed)`);

  // Equip Soul Sword: +1 Might base bonus at 0 XP.
  await base.getByRole("button", { name: /^Select Soul Sword/ }).click();
  await page.getByRole("button", { name: "Equip", exact: true }).click();
  const gromp = base.getByRole("img", { name: /^Voracious Gromp/ });
  await expect(gromp).toHaveAccessibleName(/with Soul Sword attached/);
  await expect.poll(async () => mightOf(await grompLabel())).toBe(6);
  const equipped = await grompLabel();
  proof.note(`Voracious Gromp at 0 XP with Soul Sword attached: ${equipped}`);
  await proof.shot("1-soul-sword-attached-0xp");
  await proof.check("Voracious Gromp at 0 XP with Soul Sword", gromp, {
    expected: "6 Might (5 printed + 1 Equipment)",
    observed: equipped,
  });

  // Turn 4: move the equipped Gromp to the empty Altar to Unity and conquer it.
  // [Hunt 3] gains 3 XP, turning on Soul Sword's [Level 3] additional +1 Might.
  await endTurn(page);
  await page
    .getByRole("button", { name: /^Move Voracious Gromp/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  await passChain(page);
  const camp = page.getByRole("region", { name: "Battlefield Altar to Unity" });
  const atCamp = async () =>
    (await regionCards(page, "Battlefield Altar to Unity")).find((label) =>
      label.startsWith("Voracious Gromp"),
    ) ?? "";
  await expect.poll(atCamp).toContain("7 Might");
  await expect(page.getByText("You gained 3 XP").first()).toBeAttached();
  const leveled = await atCamp();
  proof.note(`Voracious Gromp at 3+ XP after conquering with Hunt 3: ${leveled}`);
  await proof.shot("2-soul-sword-level3-at-3xp");
  await proof.check(
    "Voracious Gromp at 3+ XP with Soul Sword",
    camp.getByRole("img", {
      name: /^Voracious Gromp/,
    }),
    {
      expected: "7 Might (5 printed + 1 Equipment + 1 Level 3)",
      observed: leveled,
    },
  );

  expect(printed).toBe(5);
  expect(mightOf(equipped)).toBe(6);
  expect(mightOf(leveled)).toBe(7);
});
