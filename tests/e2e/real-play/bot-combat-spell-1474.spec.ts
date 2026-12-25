import { expect, type Page } from "@playwright/test";
import {
  answer,
  chainAction,
  endTurn,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { COMBAT_SPELL_BOT_DECK, COMBAT_SPELL_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 9964;

const logText = async (page: Page): Promise<string> =>
  (
    (await page
      .getByTestId("turn-log")
      .innerText()
      .catch(() => "")) ?? ""
  ).replace(/\s+/g, " ");

/** Joga o Clockwork Keeper sem pagar o custo opcional. */
async function playKeeper(page: Page): Promise<void> {
  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
}

// #1474: deck Irelia só com runas Calm nos dois lados, seed 9964, nível normal. O bot tem En Garde
// desde o segundo turno dele e runas prontas; na main anterior ele a jogava no próprio turno, sem combate.
// Turno 3 do jogador: o Keeper dele ataca o Keeper do bot (2 × 2, os dois morreriam). Com En Garde o
// Keeper do bot fica com 4, mata o atacante, sobrevive e segura o campo.
test("the bot keeps En Garde until it changes a Combat", async ({ page, proof }) => {
  test.setTimeout(180_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1474",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: COMBAT_SPELL_DECK,
    opponent: COMBAT_SPELL_BOT_DECK,
    seed: SEED,
    level: "normal",
    skipAnimation: true,
  });

  // Turns 1-2 of each player: a Keeper each time; the bot takes a battlefield with its own.
  await playKeeper(page);
  await endTurn(page);
  await playKeeper(page);
  await endTurn(page);
  await expect.poll(() => turnNumber(page)).toBe(3);
  const battlefields = page.getByRole("region", { name: /^Battlefield / });
  const botKeeper = battlefields.getByRole("img", { name: /^Clockwork Keeper/ });
  await expect(botKeeper).toHaveCount(1);
  const field = await battlefields
    .filter({ has: page.getByRole("img", { name: /^Clockwork Keeper/ }) })
    .getAttribute("aria-label");
  const battlefield = field!.replace(/^Battlefield /, "");
  // The whole log, not only this turn: main played En Garde on the bot's own turn.
  await page.getByRole("button", { name: "Show earlier turns" }).click();
  await expect.poll(() => logText(page)).toContain("Bot played Clockwork Keeper");
  expect(await logText(page)).not.toContain("Bot played En Garde");
  proof.note(`Before the attack (turn 3) — ${field}: ${await regionCards(page, field!)}`);
  proof.note(`Turn log before the attack: ${(await logText(page)).slice(-300)}`);
  await proof.shot("1-bot-held-en-garde");

  // Turn 3: the attack opens a Combat Showdown; passing Focus gives it to the bot.
  await page
    .getByRole("button", { name: /^Move Clockwork Keeper/ })
    .first()
    .click();
  await page.getByRole("button", { name: `Move here: ${battlefield}` }).click();
  await page.getByRole("button", { name: "Pass Focus", exact: true }).click();
  await expect.poll(() => logText(page)).toContain("Bot played En Garde");
  await proof.shot("2-en-garde-in-combat");
  await passChain(page);
  await expect.poll(() => botKeeper.getAttribute("aria-label")).toContain("4 Might");
  proof.note(`En Garde resolved — ${field}: ${await regionCards(page, field!)}`);

  const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true });
  if (await passFocus.isVisible().catch(() => false)) await passFocus.click();
  await passChain(page);
  await expect(chainAction(page)).toHaveText("End Turn");
  await expect.poll(() => logText(page)).toContain(`Bot won the Combat at ${battlefield}`);
  const after = await logText(page);
  proof.note(`After the Combat — log: ${after.slice(-420)}`);
  await expect(botKeeper).toHaveCount(1);
  expect(await regionCards(page, field!)).toContain("Bot's Might here: 4");
  proof.note(`After the Combat — ${field}: ${await regionCards(page, field!)}`);
  await proof.shot("3-bot-keeps-the-battlefield");
});
