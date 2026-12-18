import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton, openSetup } from "./helpers";

// Practice against the bot (#132): /practice?seed=1&vs=bot. Player 2 is the
// heuristic bot; the screen is always Player 1. Desktop and mobile projects.

const table = (page: Page) => page.getByTestId("match-table");
const action = (page: Page) => page.getByTestId("chain-action");
const header = (page: Page) => page.locator("header");
const botLines = (page: Page) => page.locator('[data-testid="turn-log"] [data-seat="p2"]');

/**
 * The log folds the earlier turns away; the bot's lines are in the turn it played,
 * so open them before counting (#615: the next turn's draw is no longer the bot's).
 */
async function botLineCount(page: Page): Promise<number> {
  // On a phone the full log is a sheet: open it to read, then close it.
  const sheet = page.getByRole("button", { name: "Close log" });
  const openSheet = page.getByRole("button", { name: "Board log" });
  const opened =
    (await openSheet.isVisible()) && !(await page.getByTestId("log-section").isVisible());
  if (opened) await openSheet.tap();
  const more = page.getByRole("button", { name: /earlier turns$/ });
  if ((await more.count()) > 0 && (await more.getAttribute("aria-expanded")) !== "true") {
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
  }
  const count = await botLines(page).count();
  if (opened) await sheet.click();
  return count;
}

/** Keeps the opening hand and starts the game if it is the human who goes first. */
async function openGame(page: Page) {
  await page.goto("/practice?seed=1&vs=bot&setup=auto");
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = header(page).getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
}

/** What the table showed right before the human's last move. */
interface Before {
  readonly seq: string;
  readonly botLines: number;
}

async function snapshot(page: Page): Promise<Before> {
  return {
    seq: (await table(page).getAttribute("data-seq"))!,
    botLines: await botLines(page).count(),
  };
}

/**
 * Plays for the human until it is their turn again: it passes Priority and
 * Focus when the bot's turn asks (a Showdown), never anything else. Resolves
 * with the table as it was before the last of those moves.
 */
async function waitForMyTurn(page: Page, last: Before): Promise<Before> {
  const deadline = Date.now() + 30_000;
  let before = last;
  while (Date.now() < deadline) {
    const mine = await header(page)
      .getByText(/Your turn · Main/)
      .isVisible();
    const button = action(page);
    if (mine && (await button.isEnabled()) && (await button.textContent()) === "End Turn") {
      return before;
    }
    if (!mine && (await button.isEnabled())) {
      const now = await snapshot(page);
      await button.click({ timeout: 2_000 }).catch(() => {});
      before = now;
    } else await page.waitForTimeout(50);
  }
  throw new Error("The bot never handed the turn back.");
}

/** Your turn from the start: nothing to answer yet. */
async function firstTurn(page: Page): Promise<Before> {
  return waitForMyTurn(page, await snapshot(page));
}

test("ending the turn makes the bot play its turn and hand it back in under 10 s", async ({
  page,
}) => {
  await openGame(page);
  const first = await firstTurn(page);
  const seq = Number(await table(page).getAttribute("data-seq"));
  const started = Date.now();
  await action(page).click();
  // Annie - Dark Child's end-of-turn trigger passes by itself (#641).
  await expect(header(page).getByText(/Bot's turn/)).toBeVisible();
  await waitForMyTurn(page, first);
  expect(Date.now() - started).toBeLessThan(10_000);
  expect(Number(await table(page).getAttribute("data-seq"))).toBeGreaterThan(seq);
  await expect(page.getByTestId("bot-status")).toHaveAttribute("data-thinking", "false");
});

test("the bot's actions are in the log under its seat label, the last one highlighted", async ({
  page,
  isMobile,
}) => {
  await openGame(page);
  const first = await firstTurn(page);
  await action(page).click();
  await waitForMyTurn(page, first);
  if (isMobile) {
    // Portrait phones show the slot in the bottom rail (#501), not a toast: on the player's
    // turn it says so instead of repeating what the bot did (#774).
    await expect(page.getByTestId("bot-status")).toContainText("Your turn");
    await expect(page.getByTestId("log-toast")).toBeHidden();
    await page.getByRole("button", { name: "Board log" }).tap();
    await expect(page.getByTestId("turn-log")).toBeVisible();
  }
  const lines = botLines(page);
  expect(await botLineCount(page)).toBeGreaterThan(0);
  await expect(lines.first()).toContainText("Bot");
  await expect(page.locator('[data-last-bot-action="true"]')).toHaveCount(1);
  // #743: the bot pays Runes inside a play, never as a loose action of its own.
  const looseRuneActions = await lines.evaluateAll((items) =>
    items
      .filter((item) => {
        const entries = [...item.querySelectorAll("[data-kind]")];
        return (
          entries.length > 0 &&
          entries.every((entry) => entry.getAttribute("data-kind") === "runeActivated")
        );
      })
      .map((item) => item.textContent),
  );
  expect(looseRuneActions).toEqual([]);
  await expect(page.getByTestId("bot-status")).not.toContainText("Bot's last action");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("undo after the bot's turn goes back to before the human's last move", async ({ page }) => {
  await openGame(page);
  const first = await firstTurn(page);
  // End Turn is the human's last move now: the trigger passes by itself (#641).
  const beforeEnd = await snapshot(page);
  await action(page).click();
  const before = await waitForMyTurn(page, beforeEnd);
  expect(await botLineCount(page)).toBeGreaterThan(first.botLines);
  await clickHeaderButton(page, "Undo");
  await expect(table(page)).toHaveAttribute("data-seq", before.seq);
  await expect(botLines(page)).toHaveCount(before.botLines);
});

test("skip animation plays the bot without pauses", async ({ page }) => {
  await openGame(page);
  const first = await firstTurn(page);
  await openSetup(page);
  await page.getByLabel("Skip animation").check();
  const started = Date.now();
  await action(page).click();
  await waitForMyTurn(page, first);
  expect(Date.now() - started).toBeLessThan(5_000);
});

test("a whole game against a human who only ends the turn ends with the bot winning", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await openGame(page);
  await openSetup(page);
  await page.getByLabel("Skip animation").check();
  const result = page.getByTestId("game-result");
  const decision = page.getByTestId("decision");
  for (let i = 0; i < 400 && !(await result.isVisible()); i++) {
    const next = action(page);
    if (await next.isEnabled()) await next.click({ timeout: 2_000 }).catch(() => {});
    else if ((await decision.getByRole("button").count()) > 0)
      await decision
        .getByRole("button")
        .first()
        .click({ timeout: 2_000 })
        .catch(() => {});
    else await page.waitForTimeout(100);
  }
  await expect(result).toBeVisible();
  await expect(result).toContainText("Bot wins");
});
