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
import { RECALL_ATTACHMENT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 54;
const CAMP = "Windswept Hillock";

const logText = async (page: Page): Promise<string> =>
  (
    (await page
      .getByTestId("turn-log")
      .innerText()
      .catch(() => "")) ?? ""
  ).replace(/\s+/g, " ");

const cardLabel = async (page: Page, region: string, prefix: string): Promise<string> =>
  (await regionCards(page, region)).find((label) => label.startsWith(prefix)) ?? "";

/** Answers an optional decision with No, or confirms a legal non-optional one. */
async function answerDecision(page: Page): Promise<boolean> {
  const decision = page.getByTestId("decision");
  if (!(await decision.isVisible().catch(() => false))) return false;
  const text = ((await decision.innerText().catch(() => "")) || "").replace(/\s+/g, " ");
  if (/No decision pending/i.test(text)) return false;
  const no = decision.getByRole("button", { name: "No", exact: true });
  if (await no.isVisible().catch(() => false)) {
    await no.click();
    await page.waitForTimeout(150);
    return true;
  }
  const confirm = decision.getByRole("button", { name: /^Confirm/ });
  if (
    (await confirm.isVisible().catch(() => false)) &&
    (await confirm.isEnabled().catch(() => false))
  ) {
    await confirm.click();
    await page.waitForTimeout(150);
    return true;
  }
  return false;
}

// #1137: Combat Cleanup step 3d (468.1.a.2) recalls the Attackers when Defenders are still
// present. The recall is not a Move (459, 460), and Attached cards go with their Top-Most
// Card (718.5.c). Fixed decks + seed 54 (Annie bot): turn 1 plays Scuttle Crab (0 Might); on
// turn 5 Cull (+1 Might) is equipped to it and Back Off stuns the bot's Mystic Poro (2 Might)
// at Windswept Hillock (its only defender there). Moving Scuttle Crab in opens a Combat Showdown
// where both units survive (1 damage to Mystic Poro, 0 from the Stunned defender), so step 3d
// recalls the equipped attacker: Cull must return to Your Base attached to Scuttle Crab,
// leaving no orphan gear at the battlefield.
test("an equipped attacker recalled by Combat Cleanup takes its Attachment to the Base (718.5.c)", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1137",
  });
  proof.seed = SEED;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  await startMatch(page, {
    deck: RECALL_ATTACHMENT_DECK,
    opponent: "annie",
    seed: SEED,
    skipAnimation: true,
  });

  // Turn 1: Scuttle Crab into the Base (printed 0 Might, Deathknell).
  await playFromHand(page, "Scuttle Crab");
  await expect.poll(() => cardLabel(page, "Your Base", "Scuttle Crab")).toContain("0 Might");
  await endTurn(page);
  await endTurn(page);
  await endTurn(page);
  await endTurn(page);
  await expect.poll(() => turnNumber(page)).toBe(5);

  // Turn 5: the hand has Cull and Back Off; the bot holds Windswept Hillock with Mystic Poro.
  await expect(handCard(page, "Cull")).toBeVisible();
  await expect(handCard(page, "Back Off")).toBeVisible();
  await expect
    .poll(() => cardLabel(page, `Battlefield ${CAMP}`, "Mystic Poro"))
    .toContain("2 Might");
  proof.note(
    `Turn 5 before plays — ${CAMP}: ${(await regionCards(page, `Battlefield ${CAMP}`)).join(" | ")}`,
  );

  // Play Cull and Equip it to Scuttle Crab; decline Irelia - Blade Dancer's optional trigger.
  await playFromHand(page, "Cull");
  await page.getByRole("button", { name: "Equip", exact: true }).click();
  for (let step = 0; step < 50; step++) {
    if ((await cardLabel(page, "Your Base", "Scuttle Crab")).includes("with Cull attached")) break;
    if (await answerDecision(page)) continue;
    const action = chainAction(page);
    const text = (await action.textContent().catch(() => "")) ?? "";
    if (text !== "" && text !== "End Turn" && (await action.isEnabled().catch(() => false))) {
      await action.click();
      await page.waitForTimeout(150);
      continue;
    }
    await page.waitForTimeout(100);
  }
  await expect
    .poll(() => cardLabel(page, "Your Base", "Scuttle Crab"))
    .toContain("with Cull attached");
  await expect.poll(() => cardLabel(page, "Your Base", "Scuttle Crab")).toContain("1 Might");
  const equippedInBase = await cardLabel(page, "Your Base", "Scuttle Crab");
  proof.note(`After Equip — Your Base: ${equippedInBase}`);
  await proof.shot("1-cull-equipped-in-base");

  // Back Off from hand stuns Mystic Poro at Windswept Hillock.
  await handCard(page, "Back Off").click();
  await payAndPlay(page, "Back Off");
  await chooseTarget(page, "Mystic Poro");
  await passChain(page);
  while (await answerDecision(page)) await passChain(page);
  await expect
    .poll(() => cardLabel(page, `Battlefield ${CAMP}`, "Mystic Poro"))
    .toContain("stunned");

  // Move Scuttle Crab to Windswept Hillock: the Combat Showdown opens with you attacking.
  await page
    .getByRole("button", { name: /^Move Scuttle Crab/ })
    .first()
    .click();
  await page.getByRole("button", { name: `Move here: ${CAMP}` }).click();
  await expect
    .poll(() => cardLabel(page, `Battlefield ${CAMP}`, "Scuttle Crab"))
    .toContain("with Cull attached");
  const beforeCombat = await cardLabel(page, `Battlefield ${CAMP}`, "Scuttle Crab");
  proof.note(`Before the Combat Showdown — ${CAMP}: ${beforeCombat}`);
  await proof.shot("2-combat-showdown");

  // Pass Focus through the Combat Showdown and the Combat Damage Step until the Combat ends.
  for (let step = 0; step < 60; step++) {
    const action = chainAction(page);
    const text = (await action.textContent({ timeout: 500 }).catch(() => "")) ?? "";
    if (text === "End Turn") break;
    if (await answerDecision(page)) continue;
    const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true }).first();
    if (
      (await passFocus.isVisible().catch(() => false)) &&
      (await passFocus.isEnabled().catch(() => false))
    ) {
      await passFocus.click();
      await page.waitForTimeout(200);
      continue;
    }
    const autoAssign = page.getByRole("button", { name: "Auto-assign", exact: true }).first();
    if (await autoAssign.isVisible().catch(() => false)) {
      await autoAssign.click();
      const confirm = page.getByRole("button", { name: "Confirm damage", exact: true }).first();
      if (await confirm.isEnabled().catch(() => false)) await confirm.click();
      await page.waitForTimeout(150);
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
    .poll(async () => (await logText(page)).includes(`The Combat at ${CAMP} ended`))
    .toBe(true);

  const afterLog = await logText(page);
  proof.note(`After Combat — log: ${afterLog.slice(-420)}`);
  expect(afterLog).toContain("Scuttle Crab returned to your Base");
  expect(afterLog).toContain("You assigned damage: 1 to Mystic Poro");
  expect(afterLog).toContain("Bot assigned damage: 0 to Scuttle Crab");
  expect(afterLog).toContain(`The Combat at ${CAMP} ended with no winner`);

  // 718.5.c/459.1: the recalled attacker's Cull comes back to Your Base attached to it,
  // and Windswept Hillock no longer lists Cull in gear.
  await expect
    .poll(() => cardLabel(page, "Your Base", "Scuttle Crab"))
    .toContain("with Cull attached");
  await expect.poll(() => cardLabel(page, "Your Base", "Scuttle Crab")).toContain("1 Might");
  await expect
    .poll(async () => {
      const camp = await regionCards(page, `Battlefield ${CAMP}`);
      return camp.some((label) => /^Cull\b/.test(label));
    })
    .toBe(false);

  const baseAfter = await regionCards(page, "Your Base");
  const campAfter = await regionCards(page, `Battlefield ${CAMP}`);
  const scuttleAfter = await cardLabel(page, "Your Base", "Scuttle Crab");
  proof.note(`After Combat — Your Base: ${baseAfter.join(" | ")}`);
  proof.note(`After Combat — ${CAMP}: ${campAfter.join(" | ")}`);
  expect(baseAfter.some((label) => /^Cull\b/.test(label))).toBe(true);
  expect(campAfter.some((label) => /^Cull\b/.test(label))).toBe(false);
  expect(campAfter.join(" | ")).not.toContain("Cull");
  await proof.shot("3-after-combat");

  await proof.check(
    "Scuttle Crab recalled to Your Base with Cull attached",
    page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^Scuttle Crab/ }),
    {
      expected: "Scuttle Crab in Your Base with Cull attached (recalled by Combat Cleanup)",
      observed: scuttleAfter,
    },
  );
  await proof.check(
    "Windswept Hillock has no orphan Cull",
    page.getByRole("region", { name: `Battlefield ${CAMP}` }),
    {
      expected: "Windswept Hillock without Cull in gear",
      observed: campAfter.join(" | "),
    },
  );

  expect(errors).toEqual([]);
});
