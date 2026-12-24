import { expect, type Page } from "@playwright/test";
import {
  answer,
  endTurn,
  passChain,
  playFromHand,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { BLOCK_BOT_DECK, COMBAT_SPELL_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 12;

interface BoardCard {
  readonly region: string;
  readonly label: string;
}

/** Toda carta visível nas regiões da mesa (Base dos dois lados, battlefields) com o seu rótulo. */
async function boardCards(page: Page): Promise<BoardCard[]> {
  return page
    .getByTestId("match-table")
    .getByRole("region")
    .evaluateAll((regions) =>
      regions
        .filter((region) => {
          const name = region.getAttribute("aria-label") ?? "";
          return (
            name === "Your Base" || name.endsWith("'s Base") || name.startsWith("Battlefield ")
          );
        })
        .flatMap((region) => {
          const regionName = region.getAttribute("aria-label") ?? "";
          const labels = [...region.querySelectorAll('img, [role="img"]')]
            .map((img) => img.getAttribute("aria-label") ?? "")
            .filter(Boolean);
          return labels.map((label) => ({ region: regionName, label }));
        }),
    );
}

/** Joga o Clockwork Keeper sem pagar o custo opcional. */
async function playKeeper(page: Page): Promise<void> {
  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
}

// #825: o alvo do Block do bot tem de ser a unidade dele, nunca a do jogador. Desde a #1474 o bot
// só joga o Block num Combat em que ele muda algo: deck Irelia só com runas Calm nos dois lados,
// seed 12, nível normal. No turno 3 o Keeper do jogador ataca o Keeper do bot (2 × 2); o Block
// dá Shield 3 e Tank ao defensor, que mata o atacante e sobrevive.
test("bot's Block targets its own unit, never the player's unit", async ({ page, proof }) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/825",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: COMBAT_SPELL_DECK,
    opponent: BLOCK_BOT_DECK,
    seed: SEED,
    level: "normal",
    skipAnimation: true,
  });
  await playKeeper(page);
  await endTurn(page);
  await playKeeper(page);
  await endTurn(page);
  await expect.poll(() => turnNumber(page)).toBe(3);

  const field = (await boardCards(page)).find(
    (card) => card.region.startsWith("Battlefield ") && card.label.startsWith("Clockwork Keeper"),
  )!.region;
  await page
    .getByRole("button", { name: /^Move Clockwork Keeper/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: `Move here: ${field.replace(/^Battlefield /, "")}` })
    .click();
  await page.getByRole("button", { name: "Pass Focus", exact: true }).click();
  await expect.poll(() => page.getByTestId("turn-log").innerText()).toContain("Bot played Block");
  await passChain(page);

  const shielded = () =>
    boardCards(page).then((cards) =>
      cards.filter((card) => card.label.includes("Shield 3") && card.label.includes("Tank")),
    );
  await expect.poll(async () => (await shielded()).length).toBe(1);
  const target = (await shielded())[0]!;
  proof.note(
    `Block target (expected: the bot's Clockwork Keeper) | observed: ${target.region}: ${target.label}`,
  );
  await proof.shot("1-after-block");
  expect(target.region).toBe(field);
  expect(target.label).toMatch(/^Clockwork Keeper, .*Shield 3, Tank/);

  // The defender took Block: it survives and the player's Keeper dies.
  const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true });
  if (await passFocus.isVisible().catch(() => false)) await passFocus.click();
  await passChain(page);
  await expect
    .poll(() => page.getByTestId("turn-log").innerText())
    .toContain("Bot won the Combat at");
  expect((await shielded()).map((card) => card.region)).toEqual([field]);
  proof.note(`After the Combat: ${(await shielded())[0]!.label}`);
  await proof.shot("2-bot-unit-survives");
});
