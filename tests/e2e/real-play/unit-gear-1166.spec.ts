import { expect, type Page } from "@playwright/test";
import {
  answer,
  answerChainWindow,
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

/** Ends the turn and plays through the bot's turn until Orianna asks to choose a gear. */
async function endTurnToOrianna(page: Page): Promise<void> {
  const action = chainAction(page);
  for (let i = 0; i < 40; i++) {
    const text = (await action.textContent({ timeout: 500 }).catch(() => "")) ?? "";
    if (text === "End Turn") break;
    await answerChainWindow(page);
    await page.waitForTimeout(150);
  }
  await expect(action).toHaveText("End Turn");
  await action.click();
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const decision = page.getByTestId("decision");
    const text = ((await decision.textContent({ timeout: 500 }).catch(() => "")) ?? "").replace(
      /\s+/g,
      " ",
    );
    const yes = decision.getByRole("button", { name: "Yes", exact: true });
    if (
      text.includes("Orianna - Lady of Clockwork") &&
      (await yes.isVisible().catch(() => false))
    ) {
      return;
    }
    await answerChainWindow(page);
    await page.waitForTimeout(100);
  }
  throw new Error("Orianna - Lady of Clockwork never asked for a gear on turn 2.");
}

// #1166: Orianna - Lady of Clockwork makes a gear a unit gear with Might equal to its
// Energy cost. A loose unit gear shows its Might and offers Standard Move by mouse and
// keyboard, while Equip stays available from the Move action bar.
test("loose unit gear shows its Might and Standard Move (Orianna, seed 5)", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1166",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: ORIANNA_REPRO_DECK,
    seed: SEED,
    skipAnimation: testInfo.project.name !== "mobile",
  });

  // Turn 1: decline Orianna (no Gear yet), play Experimental Hexplate and do not equip it.
  await answer(page, false);
  await playFromHand(page, HEXPLATE);
  await expect.poll(() => cardLabel(page, "Your Base", HEXPLATE)).toContain("ready");
  const before = await cardLabel(page, "Your Base", HEXPLATE);
  expect(before).not.toContain("Might");
  proof.note(`Turn 1 before Orianna — Your Base: ${before}`);
  await proof.shot("1-loose-hexplate-before-orianna");

  // Turn 2: pay 1 Energy to Orianna; the loose Hexplate becomes a 1 Might unit gear.
  await endTurnToOrianna(page);
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Orianna - Lady of Clockwork");
  await answer(page, true);
  const choose = decision.getByRole("button", { name: new RegExp(`^${HEXPLATE}`) }).first();
  if (await choose.isVisible().catch(() => false)) {
    await choose.click();
    const confirm = page.getByRole("button", { name: "Confirm", exact: true });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
  }
  await expect.poll(() => cardLabel(page, "Your Base", HEXPLATE)).toContain("1 Might");
  const after = await cardLabel(page, "Your Base", HEXPLATE);
  proof.note(`Turn 2 after Orianna's Yes — Your Base: ${after}`);
  await proof.check(
    "Experimental Hexplate Might in Your Base",
    page
      .getByRole("region", { name: "Your Base" })
      .getByRole("img", { name: /^Experimental Hexplate/ }),
    { expected: "1 Might", observed: /(\d+) Might/.exec(after)?.[0] ?? after },
  );
  await proof.shot("2-loose-hexplate-unit-gear");

  const move = page.getByRole("button", { name: new RegExp(`^Move ${HEXPLATE}`) }).first();
  await expect(move).toBeVisible();

  // Keyboard path: Enter on Move selects the unit gear, and Equip stays offered.
  await move.focus();
  await page.keyboard.press("Enter");
  const action = page.getByTestId("play-action");
  await expect(action).toContainText("1 unit selected");
  await expect(page.getByRole("button", { name: "Equip", exact: true })).toBeVisible();
  proof.note("Keyboard Enter on Move selected the unit gear; Equip is still offered");
  await proof.shot("3-move-selected-keyboard");
  await page.keyboard.press("Escape");
  await expect(action).toHaveCount(0);

  // Mouse path: clicking the card starts the Move and reaches Abandoned Hall.
  await move.click();
  await expect(action).toContainText("1 unit selected");
  await page.getByRole("button", { name: `Move here: ${HALL}` }).click();
  const pass = page.getByRole("button", { name: "Pass Focus" });
  if ((await pass.count()) > 0) await pass.click();

  const hall = page.getByRole("region", { name: `Battlefield ${HALL}` });
  const moved = hall.getByRole("img", {
    name: new RegExp(`^${HEXPLATE}, gear, cost 1, 1 Might, exhausted`),
  });
  await expect(moved).toBeVisible();
  const might = hall.getByRole("img", { name: "Your Might here: 1" });
  await expect(might).toBeVisible();
  const hallLabel = await cardLabel(page, new RegExp(HALL), HEXPLATE);
  proof.note(`After Move — ${HALL}: ${hallLabel}; Your Might here: 1`);
  await proof.check("Abandoned Hall Your Might here", might, {
    expected: "1",
    observed: "1",
  });
  await proof.shot("4-loose-hexplate-moved");
});

// #1166: an Attached unit gear shows its Might in the tag label. While its Standard Move is
// legal it is reachable by mouse; when it is not (718.5.c, #1165) the tag still opens the
// gear preview (#892).
test("attached unit gear shows 1 Might and keeps its control reachable (Orianna, seed 5)", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1166",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: ORIANNA_REPRO_DECK,
    seed: SEED,
    skipAnimation: testInfo.project.name !== "mobile",
  });

  await answer(page, false);
  await playFromHand(page, "Steel Paws");
  await playFromHand(page, HEXPLATE);
  await equipPopover(page);
  await expect.poll(() => cardLabel(page, "Your Base", HEXPLATE)).toContain("attached");

  await endTurnToOrianna(page);
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Orianna - Lady of Clockwork");
  await answer(page, true);

  await expect.poll(() => cardLabel(page, "Your Base", HEXPLATE)).toContain("1 Might");
  const attached = await cardLabel(page, "Your Base", HEXPLATE);
  proof.note(`Turn 2 after Orianna's Yes — attached Hexplate: ${attached}`);
  await proof.check(
    "Attached Experimental Hexplate label",
    page
      .getByRole("region", { name: "Your Base" })
      .getByRole("img", { name: /^Experimental Hexplate/ }),
    { expected: "1 Might", observed: /(\d+) Might/.exec(attached)?.[0] ?? attached },
  );
  await proof.shot("1-attached-hexplate-unit-gear");

  const attachedMove = page.getByRole("button", { name: new RegExp(`^Move ${HEXPLATE}`) });
  if ((await attachedMove.count()) > 0) {
    // With a legal Standard Move, a mouse click on the card (including its tag) starts it
    // instead of being covered by the attached gear preview.
    await attachedMove.first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("play-action")).toContainText("1 unit selected");
    proof.note("Attached unit gear: mouse click starts Standard Move, no preview covers it");
    await proof.shot("2-attached-move-selected");
    await page.keyboard.press("Escape");
  } else {
    // 718.5.c: an Attached card cannot Move on its own; its tag still reads the gear.
    const tag = page.locator("[data-attached-to]").first();
    // #1291: on the phone the host can Move, so its tap includes the tag: hold it instead.
    if (testInfo.project.name === "mobile") {
      const box = (await tag.boundingBox())!;
      const at = { pointerType: "touch", pointerId: 7, isPrimary: true };
      const point = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
      const handle = (await tag.elementHandle())!;
      await handle.dispatchEvent("pointerdown", { ...at, ...point });
      await page.waitForTimeout(650);
      await handle.dispatchEvent("pointerup", { ...at, ...point });
    } else {
      await tag.click();
    }
    await expect(page.getByRole("dialog")).toHaveAttribute(
      "aria-label",
      new RegExp(`^${HEXPLATE}, .*large preview$`),
    );
    proof.note("Attached unit gear without a legal Move: its tag opens its preview");
    await proof.shot("2-attached-gear-preview");
    // The long-press dialog ignores a close right after it opens.
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
  }
});
