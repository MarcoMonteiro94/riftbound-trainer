import { expect, type Page } from "@playwright/test";
import {
  chainAction,
  endTurn,
  loadDeck,
  playFromHand,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 71;
const AZIR = loadDeck("azir");

const hasShieldAndTank = (label: string) => label.includes("Shield 3") && label.includes("Tank");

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

/**
 * Clica End Turn e acompanha o turno do bot até o Block resolver: Shield 3 + Tank duram só
 * este turno, então a prova é lida da mesa antes de o turno do bot terminar.
 */
async function endTurnWatchingBlock(page: Page): Promise<BoardCard[]> {
  const header = page.locator("header");
  const before = await turnNumber(page);
  await expect(chainAction(page)).toHaveText("End Turn");
  await chainAction(page).click();
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const shielded = (await boardCards(page)).filter((card) => hasShieldAndTank(card.label));
    if (shielded.length > 0) return shielded;
    const mine =
      (await header.getByText(/Your turn · Main/).isVisible()) && (await turnNumber(page)) > before;
    const text =
      (await chainAction(page)
        .textContent()
        .catch(() => "")) ?? "";
    const enabled = await chainAction(page)
      .isEnabled()
      .catch(() => false);
    if (mine && text === "End Turn") return shielded;
    if (!mine && text !== "End Turn" && enabled) {
      await chainAction(page)
        .click({ timeout: 1_000 })
        .catch(() => {});
    } else {
      await page.waitForTimeout(50);
    }
  }
  throw new Error("The bot never showed Shield 3 + Tank on the board.");
}

// #825: com deck azir nos dois lados, seed 71 e nível normal, o bot (p2) esconde o Block no
// próprio turno e joga do Facedown depois: na vez 1 o jogador joga Clockwork Keeper e passa; o
// bot joga o Honest Broker dele e esconde o Block; na vez 3 o jogador passa; na vez 4 o bot
// move o Honest Broker para Abandoned Hall e joga o Block. O alvo tem de ser o Honest Broker do
// bot, nunca o Clockwork Keeper do jogador na Base.
test("bot's Block targets its own unit, never the player's unit", async ({ page, proof }) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/825",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: "azir",
    list: AZIR,
    opponent: AZIR,
    seed: SEED,
    level: "normal",
  });

  await playFromHand(page, "Clockwork Keeper");
  const no = page.getByRole("button", { name: "No", exact: true });
  if (await no.isVisible().catch(() => false)) await no.click();
  await endTurn(page);

  const shielded = await endTurnWatchingBlock(page);
  const shieldedRegions = shielded.map((card) => `${card.region}: ${card.label}`);
  proof.note(`Shield 3 + Tank after Block: ${shieldedRegions.join(" | ")}`);
  await proof.shot("1-after-block");

  const target = page
    .getByTestId("match-table")
    .getByRole("img", { name: /Shield 3, Tank/ })
    .first();
  await proof.check("Block target is the bot's own unit", target, {
    expected: "the bot's own unit at a battlefield has Shield 3, Tank",
    observed: shieldedRegions.join(" | ") || "none",
  });
  expect(shielded).toHaveLength(1);
  expect(shielded[0]!.region).not.toBe("Your Base");
  expect(shielded[0]!.label).toMatch(/^(Honest Broker|Sand Soldier), .*Shield 3, Tank/);
  expect(shielded.some((card) => card.label.startsWith("Clockwork Keeper"))).toBe(false);
});
