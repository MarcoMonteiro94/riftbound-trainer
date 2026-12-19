import { expect, type Page } from "@playwright/test";
import { startMatch, turnNumber } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);
test.setTimeout(240_000);

// #824: the normal bot used to move a weak unit into a stronger enemy unit because
// every non-gaining move was flattened to -1, inside the reach of LEVEL_NOISE. The
// human line below is the documented repro path: play Azir - Ascendant from the
// Champion Zone, Move it to a battlefield, then end turns. On main, seed 34 still
// sends weak units into Azir at Abandoned Hall and loses them in Combat without
// killing anything; with the fix none of the three seeds makes that move.
const CASES = [
  { seed: 10, turns: 11, battlefield: "Aspirant's Climb" },
  { seed: 34, turns: 15, battlefield: "Abandoned Hall" },
  { seed: 39, turns: 11, battlefield: "Aspirant's Climb" },
] as const;

/**
 * Flags a bot turn where a unit moved to a battlefield, Combat was staged there,
 * and the Bot's unit died with no "your" unit dying that turn. A bot spell killing
 * its own unit (no Combat) or a trade that kills a player's unit does not count.
 */
export function botSuicides(log: string): string[] {
  const found: string[] = [];
  for (const section of log.split(/\n\n+/)) {
    const lines = section.split("\n");
    const title = lines[0] ?? "";
    if (!/^Turn \d+ · Bot$/.test(title)) continue;
    const body = lines.slice(1);
    if (body.some((line) => /^You: [Yy]our .+ died/.test(line))) continue;
    const moved = new Map<string, { battlefield: string; combat: boolean }>();
    for (const line of body) {
      const move = /^Game: (.+) moved from .+ to (.+)$/.exec(line);
      if (move && !move[2]!.endsWith("Base")) {
        moved.set(move[1]!, { battlefield: move[2]!, combat: false });
      }
      const combat = /^Game: Combat staged at (.+)$/.exec(line);
      if (combat !== null) {
        for (const entry of moved.values()) {
          if (entry.battlefield === combat[1]) entry.combat = true;
        }
      }
      const death = /^Bot: Bot's (.+) died/.exec(line);
      const entry = death === null ? undefined : moved.get(death[1]!);
      if (death !== null && entry !== undefined && entry.combat) {
        found.push(
          `${title}: ${death[1]} moved to ${entry.battlefield} and died in Combat without killing anything`,
        );
      }
    }
  }
  return found;
}

async function isMyMain(page: Page): Promise<boolean> {
  return page
    .getByTestId("match-header")
    .getByText(/Your turn · Main/)
    .isVisible()
    .catch(() => false);
}

async function isFinished(page: Page): Promise<boolean> {
  return (await page.getByTestId("match-table").getAttribute("data-status")) === "finished";
}

/** Answers a pending decision without opening dialogs a player would not need. */
async function answerDecision(page: Page): Promise<boolean> {
  const auto = page.getByRole("button", { name: "Auto-assign", exact: true });
  if (await auto.isVisible().catch(() => false)) {
    await auto.click();
    const confirm = page.getByRole("button", { name: "Confirm damage", exact: true });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    return true;
  }
  const no = page.getByRole("button", { name: "No", exact: true });
  if (await no.isVisible().catch(() => false)) {
    await no.click();
    return true;
  }
  return false;
}

/** Resolves any chain, Showdown Focus or decision that keeps the turn from ending. */
async function settleOwnTurn(page: Page): Promise<void> {
  const action = page.getByTestId("chain-action");
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (await isFinished(page)) return;
    if (await answerDecision(page)) continue;
    const text = (await action.textContent().catch(() => "")) ?? "";
    if (text === "End Turn") return;
    if (text !== "" && (await action.isEnabled().catch(() => false))) {
      await action.evaluate((el) => (el as HTMLButtonElement).click());
      await page.waitForTimeout(80);
      continue;
    }
    const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true });
    if (await passFocus.isVisible().catch(() => false)) {
      await passFocus.click();
      continue;
    }
    await page.waitForTimeout(60);
  }
  throw new Error("The player's turn never settled to End Turn.");
}

/** Ends the turn and shepherds the bot's reply, answering any decision the board asks. */
async function endTurnWithBot(page: Page): Promise<void> {
  await settleOwnTurn(page);
  if (await isFinished(page)) return;
  const before = await turnNumber(page);
  const action = page.getByTestId("chain-action");
  await expect(action).toHaveText("End Turn");
  await action.click();
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (await isFinished(page)) return;
    if (
      (await turnNumber(page)) > before &&
      (await action.textContent().catch(() => "")) === "End Turn" &&
      (await isMyMain(page))
    ) {
      return;
    }
    if (await answerDecision(page)) continue;
    const text = (await action.textContent().catch(() => "")) ?? "";
    if (text !== "End Turn" && (await action.isEnabled().catch(() => false))) {
      await action.evaluate((el) => (el as HTMLButtonElement).click());
      await page.waitForTimeout(80);
      continue;
    }
    const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true });
    if (await passFocus.isVisible().catch(() => false)) {
      await passFocus.click();
      continue;
    }
    await page.waitForTimeout(60);
  }
  throw new Error("The bot never handed the turn back.");
}

async function readLog(page: Page): Promise<string> {
  // The phone log sheet is hidden while closed; the button is still in the DOM.
  await page
    .locator('[data-testid="log-section"] button', { hasText: "Copy log" })
    .evaluate((el) => (el as HTMLButtonElement).click());
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()), { timeout: 5_000 })
    .not.toBe("");
  return page.evaluate(() => navigator.clipboard.readText());
}

async function playAzirLine(page: Page, turns: number, battlefield: string): Promise<string> {
  let played = false;
  let moved = false;
  let turn = 1;
  while (turn < turns) {
    if (await isFinished(page)) break;
    turn = await turnNumber(page).catch(() => turns);
    if (turn >= turns) break;
    await settleOwnTurn(page);
    if (await isFinished(page)) break;
    const champion = page
      .getByRole("region", { name: "Your Champion Zone" })
      .getByRole("button", { name: /^Select Azir - Ascendant/ });
    if (!played && (await champion.count()) > 0) {
      const label = await champion.first().getAttribute("aria-label");
      if (label !== null && !label.includes("unplayable")) {
        await champion.first().click();
        const confirm = page.getByRole("button", { name: "Confirm play", exact: true });
        if (await confirm.isVisible().catch(() => false)) await confirm.click();
        played = true;
      }
    }
    const move = page.getByRole("button", { name: /^Move Azir - Ascendant/ });
    if (played && !moved && (await move.count()) > 0) {
      await move.first().click();
      const destination = page.getByRole("button", { name: `Move here: ${battlefield}` });
      if ((await destination.count()) > 0 && (await destination.first().isVisible())) {
        await destination.first().click();
        moved = true;
        const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true });
        if (await passFocus.isVisible().catch(() => false)) await passFocus.click();
      } else {
        await move.first().click();
      }
    }
    if (turn < turns && !(await isFinished(page))) await endTurnWithBot(page);
  }
  expect(played, "Azir - Ascendant was played from the Champion Zone").toBe(true);
  expect(moved, `Azir - Ascendant moved to ${battlefield}`).toBe(true);
  return readLog(page);
}

for (const { seed, turns, battlefield } of CASES) {
  test(`normal bot never suicides a unit into Azir (seed ${seed}) (#824)`, async ({
    page,
    context,
    proof,
  }) => {
    test.info().annotations.push({
      type: "issue",
      description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/824",
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    proof.seed = seed;
    await startMatch(page, {
      deck: "azir",
      opponent: "akali",
      seed,
      level: "normal",
      skipAnimation: true,
    });
    const log = await playAzirLine(page, turns, battlefield);
    expect(log).toContain(`Azir - Ascendant moved from your Base to ${battlefield}`);
    const suicides = botSuicides(log);
    proof.note(
      `Seed ${seed}: BOT moves to a battlefield followed by a death without killing anything: ${suicides.length}`,
    );
    for (const line of suicides) proof.note(line);
    await proof.shot(`seed-${seed}-after-turn-${turns}`);
    expect(suicides).toEqual([]);
  });
}
