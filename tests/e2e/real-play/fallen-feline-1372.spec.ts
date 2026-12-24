import { expect } from "@playwright/test";
import {
  endTurn,
  handLabels,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { openMenu } from "../helpers";
import { FALLEN_FELINE_BOT_DECK, NO_SPELL_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 13;

// #1372: the bot (p2) plays Fallen Feline ("When you play me, name a spell") against a deck
// with no spells. Seed 13: on turn 2 the bot plays Fallen Feline; the bot must answer the
// name-a-spell choice and the match goes on (on a match whose definitions have no spell the
// decision used to leave only Concede).
test("the bot plays Fallen Feline against a deck with no spells and the match goes on", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1372",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: NO_SPELL_DECK,
    opponent: FALLEN_FELINE_BOT_DECK,
    seed: SEED,
    level: "normal",
    skipAnimation: true,
  });

  const opening = await handLabels(page);
  proof.note(`Opening hand: ${opening.map((label) => label.replace(/^Select /, "")).join(" | ")}`);
  const playerTurn = await turnNumber(page);
  await proof.shot("1-turn-1");

  // Turn 1: the player ends the turn. On turn 2 the bot plays Fallen Feline and answers it.
  await endTurn(page);

  await openMenu(page);
  const logToggle = page.getByRole("button", { name: "Log", exact: true });
  if (await logToggle.isVisible().catch(() => false)) await logToggle.click();
  if (await page.getByRole("button", { name: "Show earlier turns" }).count()) {
    await page.getByRole("button", { name: "Show earlier turns" }).first().click();
  }
  await expect(page.getByTestId("turn-log")).toContainText("Bot played Fallen Feline");
  const log = ((await page.getByTestId("turn-log").innerText()) ?? "").replace(/\s+/g, " ");
  proof.note(`Turn log: ${log.slice(-260)}`);

  const base = await regionCards(page, "Bot's Base");
  proof.note(`Bot's Base: ${base.join(" | ")}`);
  const feline = base.find((label) => label.startsWith("Fallen Feline,"));
  expect(feline).toBeDefined();
  await proof.shot("2-after-fallen-feline");

  // The match is still running and the turn came back to the player.
  expect(await turnNumber(page)).toBeGreaterThan(playerTurn);
  await expect(page.getByTestId("chain-action")).toHaveText("End Turn");
  await expect(page.getByRole("dialog", { name: /result/i })).toHaveCount(0);

  await proof.check(
    "Fallen Feline on the board",
    page
      .getByRole("region", { name: "Bot's Base" })
      .getByRole("img", { name: /^Fallen Feline,/ })
      .first(),
    {
      expected: "Fallen Feline in the bot's Base with the match still in progress",
      observed: feline ?? "none",
      pad: 30,
    },
  );
});
