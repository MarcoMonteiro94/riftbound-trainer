import { expect, type Page } from "@playwright/test";
import {
  answer,
  chainAction,
  equipPopover,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { ORIANNA_REPRO_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 5;
const HEXPLATE = "Experimental Hexplate";
const HALL = "Abandoned Hall";

const cardLabel = async (page: Page, region: string | RegExp, prefix: string): Promise<string> =>
  (await regionCards(page, region)).find((label) => label.startsWith(prefix)) ?? "";

/** Settle the Equip chain, end the turn, and wait for Orianna's start-of-Main-Phase prompt. */
async function endTurnToOriannaPrompt(page: Page): Promise<void> {
  const action = chainAction(page);
  for (let step = 0; step < 30; step++) {
    if ((await action.textContent().catch(() => "")) === "End Turn") break;
    if (await action.isEnabled().catch(() => false)) await action.click();
    await page.waitForTimeout(150);
  }
  await expect(action).toHaveText("End Turn");
  await action.click();
  const decision = page.getByTestId("decision");
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const text = ((await decision.textContent().catch(() => "")) ?? "").replace(/\s+/g, " ");
    if (text.includes("Orianna - Lady of Clockwork")) return;
    const label = (await action.textContent().catch(() => "")) ?? "";
    if (label !== "End Turn" && (await action.isEnabled().catch(() => false))) {
      await action.click();
    }
    await page.waitForTimeout(120);
  }
  throw new Error("timeout waiting for turn 2 Orianna prompt");
}

// #1165: 718.5.c/459.1 - cards Attached to a Top-Most Card share its Location and cannot Move on
// their own. Fixed deck + seed 5: turn 1 plays Steel Paws and Experimental Hexplate, then Equips
// the Hexplate to Steel Paws; on turn 2 Orianna - Lady of Clockwork makes the Attached Hexplate a
// unit gear. The board must not offer "Move Experimental Hexplate" (moving it alone left it at
// Abandoned Hall while Steel Paws stayed in Your Base with the Hexplate still attached).
test("an Attached unit gear cannot Standard Move on its own (718.5.c)", async ({ page, proof }) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1165",
  });
  proof.seed = SEED;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  // Mobile's decision sheet inerts the board while Orianna's turn-1 prompt is open, so the
  // "Skip animation" checkbox cannot be clicked mid-decision; store the same UI preference first.
  await page.addInitScript(() => window.localStorage.setItem("riftbound.skipBotAnimation", "true"));
  await startMatch(page, { deck: ORIANNA_REPRO_DECK, seed: SEED });

  // Turn 1: decline Orianna (no Gear yet), play Steel Paws and Experimental Hexplate, Equip.
  await answer(page, false);
  await playFromHand(page, "Steel Paws");
  await playFromHand(page, HEXPLATE);
  await equipPopover(page);
  await expect
    .poll(() => cardLabel(page, "Your Base", "Steel Paws"))
    .toContain("with Experimental Hexplate attached");
  await expect.poll(() => cardLabel(page, "Your Base", HEXPLATE)).toContain("attached");
  const equipped = await regionCards(page, "Your Base");
  proof.note(`Turn 1 after Equip — Your Base: ${equipped.join(" | ")}`);
  await proof.shot("1-equipped-in-base");

  // Turn 2: pay 1 Energy to Orianna; the only friendly Gear is the attached Hexplate.
  await endTurnToOriannaPrompt(page);
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Orianna - Lady of Clockwork");
  await answer(page, true);
  await expect(decision).toContainText("No decision pending.");

  // Steel Paws (the Top-Most Card) may Move; the Attached Hexplate may not (718.5.c).
  await expect.poll(() => page.getByRole("button", { name: /^Move Steel Paws/ }).count()).toBe(1);
  const moveLabels = await page
    .getByRole("button", { name: /^Move / })
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));
  proof.note(`Move controls after Orianna's Yes: ${JSON.stringify(moveLabels)}`);
  await proof.shot("2-turn2-after-yes");
  expect(moveLabels.some((label) => /^Move Experimental Hexplate\b/.test(label))).toBe(false);
  await expect(page.getByRole("button", { name: /^Move Experimental Hexplate/ })).toHaveCount(0);

  // The pair stays in Your Base attached, with no Hexplate orphan at Abandoned Hall.
  const baseAfter = await regionCards(page, "Your Base");
  const hallAfter = await regionCards(page, new RegExp(HALL));
  proof.note(`After Orianna — Your Base: ${baseAfter.join(" | ")}`);
  proof.note(`After Orianna — ${HALL}: ${hallAfter.join(" | ")}`);
  expect(baseAfter.filter((label) => label.startsWith(HEXPLATE))).toHaveLength(1);
  const steelPaws = baseAfter.find((label) => label.startsWith("Steel Paws")) ?? "";
  expect(steelPaws).toContain("with Experimental Hexplate attached");
  expect(hallAfter.some((label) => label.includes(HEXPLATE))).toBe(false);
  await proof.check(
    "Steel Paws stays in Your Base with Experimental Hexplate attached",
    page
      .getByRole("region", { name: "Your Base" })
      .getByRole("img", { name: /^Steel Paws.*with Experimental Hexplate attached/ }),
    {
      expected: "Steel Paws in Your Base with Experimental Hexplate attached (718.5.c)",
      observed: steelPaws,
    },
  );
  await proof.check(
    "Abandoned Hall has no orphan Experimental Hexplate",
    page.getByRole("region", { name: new RegExp(HALL) }),
    {
      expected: "Abandoned Hall without Experimental Hexplate",
      observed: hallAfter.join(" | "),
    },
  );
  await proof.shot("3-attached-pair-preserved");

  expect(errors).toEqual([]);
});
