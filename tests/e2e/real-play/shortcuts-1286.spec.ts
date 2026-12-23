import { expect, type Page } from "@playwright/test";
import { chooseAutoResolve } from "../helpers";
import {
  chainAction,
  chooseTarget,
  handLabels,
  playFromHand,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 16;

const decision = (page: Page) => page.getByTestId("decision");

/** Passes the bot's Chain items with Space and waits for the player's next turn. */
async function waitForNextTurn(page: Page, turn: number): Promise<void> {
  await expect
    .poll(
      async () => {
        if ((await turnNumber(page)) >= turn) return true;
        const button = chainAction(page);
        if (
          (await button.isEnabled().catch(() => false)) &&
          (await button.textContent()) !== "End Turn" &&
          (await button.getAttribute("data-locked")) !== "true"
        ) {
          await page.keyboard.press("Space");
        }
        return (await turnNumber(page)) >= turn;
      },
      { timeout: 30_000, intervals: [100, 200, 300, 500] },
    )
    .toBe(true);
}

// #1286: keyboard shortcuts in a real match, played from the hand against the bot with
// a fixed deck and seed (akali, seed 16): no injected state, no /dev/table.
// Auto resolve is turned off so the Chain waits for Space. Turn 1 plays Entrenched Boar,
// Space resolves it, the optional entry prompt is answered with "2" (No), and E ends the
// turn. Turn 2 plays Falling Star (a spell): its two targets are chosen only with 1..9 and
// Confirm with Enter, each resolution goes through Space, then Z undoes the last play.
test("play a spell, resolve with Space, answer decisions by keyboard and Undo with Z", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop keyboard proof");
  test.setTimeout(180_000);
  proof.seed = SEED;
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1286",
  });

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  await startMatch(page, { deck: "akali", seed: SEED, skipAnimation: true });
  await chooseAutoResolve(page, "Off");

  // Turn 1: play Entrenched Boar. Its optional "enter ready" prompt (Yes = 1, No = 2)
  // opens while it resolves; choose No with the 2 key, then let the Chain resolve with Space.
  await playFromHand(page, "Entrenched Boar");
  const action = chainAction(page);
  await expect(decision(page)).toContainText("Apply Entrenched Boar to Entrenched Boar?");
  await expect(decision(page).locator("kbd")).toHaveCount(2);
  proof.note(`Turn 1 prompt: ${(await decision(page).innerText()).replace(/\s+/g, " ").trim()}`);
  await page.keyboard.press("2");
  await expect(page.getByTestId("decision-layer")).toHaveCount(0);
  if ((await action.textContent()) !== "End Turn") {
    await expect(action).toHaveText(/^(Resolve|Pass)$/);
    await expect(action.locator("kbd")).toHaveAttribute("data-key", "Space");
    await expect(action).not.toHaveAttribute("data-locked", "true", { timeout: 3_000 });
    const beforeResolve = Number(await page.getByTestId("match-table").getAttribute("data-seq"));
    await page.keyboard.press("Space");
    await expect
      .poll(async () => Number(await page.getByTestId("match-table").getAttribute("data-seq")))
      .toBeGreaterThan(beforeResolve);
  }
  const boar = async () =>
    (await regionCards(page, "Your Base")).find((label) => label.startsWith("Entrenched Boar")) ??
    "";
  await expect.poll(boar).not.toBe("");
  proof.note(`Entrenched Boar in Base after keyboard No: ${await boar()}`);
  await proof.shot("1-boar-in-base");

  // E ends the turn; the bot plays its own Chain items (passed with Space), then turn 2 starts.
  await expect(action).toHaveText("End Turn");
  await page.keyboard.press("e");
  await waitForNextTurn(page, 2);

  // Turn 2: play Falling Star (a spell), choose its targets on the table and resolve with Space.
  await playFromHand(page, "Falling Star");
  const target = "First Mate";
  const beforeSpell = (await regionCards(page, /First Mate|Battlefield|Base/)).filter((label) =>
    label.includes(target),
  ).length;
  const logText = page.getByTestId("turn-log");
  const hitsBefore = await page
    .getByText(new RegExp(`${target} was dealt 3 damage|Falling Star dealt 3 damage`))
    .count();
  proof.note(
    `Before Falling Star: ${target} copies on board=${beforeSpell}, damage log lines=${hitsBefore}`,
  );
  await chooseTarget(page, target);
  await expect(action).toHaveText(/^(Resolve|Pass)$/);
  await expect(action).not.toHaveAttribute("data-locked", "true", { timeout: 3_000 });
  await page.keyboard.press("Space");

  // The second target is chosen after the first hit resolves; the spell resolves with Space.
  await chooseTarget(page, target);
  await expect(page.getByTestId("decision-layer")).toHaveCount(0, { timeout: 15_000 });
  if ((await action.textContent()) !== "End Turn") {
    await expect(action).not.toHaveAttribute("data-locked", "true", { timeout: 3_000 });
    await page.keyboard.press("Space");
  }
  const hits = page.getByText(/Falling Star dealt 3 damage to/);
  await expect(hits).not.toHaveCount(0);
  const hitLines = await hits.allInnerTexts();
  proof.note(`Falling Star log after keyboard target choices: ${hitLines.join(" | ")}`);
  await proof.shot("2-falling-star-resolved");
  proof.note(
    `Turn log tail after spell: ${(await logText.innerText()).slice(-240).replace(/\s+/g, " ")}`,
  );

  // Z undoes the last human play without a click.
  const handBefore = await handLabels(page);
  const seqBeforeUndo = Number(await page.getByTestId("match-table").getAttribute("data-seq"));
  await page.keyboard.press("z");
  await expect
    .poll(async () => Number(await page.getByTestId("match-table").getAttribute("data-seq")))
    .not.toBe(seqBeforeUndo);
  const handAfter = await handLabels(page);
  proof.note(
    `Hand before Z: ${handBefore.join(",")}; after Z: ${handAfter.join(",")}; seq ${seqBeforeUndo} -> ${await page.getByTestId("match-table").getAttribute("data-seq")}`,
  );
  await expect
    .poll(async () =>
      (await handLabels(page)).some((label) => label.startsWith("Select Falling Star,")),
    )
    .toBe(true);
  await proof.shot("3-after-undo");
  expect(errors).toEqual([]);
});
