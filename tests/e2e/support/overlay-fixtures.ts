import { expect, type Page } from "@playwright/test";
import {
  answer,
  chooseTarget,
  endTurn,
  handCard,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
  turnNumber,
  type DeckFile,
} from "../../../scripts/play/driver";

/**
 * Decks fixos dos cenários reais da matriz de overlays (#1051). Ficam fora de
 * `tests/e2e/real-play/` porque esta spec mede layout/overlay; mesmo assim as
 * partidas são jogadas da mão contra o bot, com seed fixa, sem estado injetado.
 */

// Zed (fury/chaos): seed 12 abre com Death Mark + Blood Rush. Death Mark faz [Burn 3]
// e depois Blood Rush (Repeat = No) leva o Trash a 5 cartas reais no turno 2.
export const TRASH_DEATH_MARK_DECK: DeckFile = {
  legend: "Zed - Master of Shadows",
  champion: "Zed - From the Shadows",
  mainDeck: [
    { name: "Death Mark", count: 3 },
    { name: "Pouty Poro", count: 3 },
    { name: "Mystic Poro", count: 3 },
    { name: "Sneaky Deckhand", count: 3 },
    { name: "Maddened Marauder", count: 3 },
    { name: "Sai Scout", count: 3 },
    { name: "Blood Rush", count: 3 },
    { name: "Cleave", count: 3 },
    { name: "Hextech Ray", count: 3 },
    { name: "Gust", count: 3 },
    { name: "Flash", count: 3 },
    { name: "Incinerate", count: 3 },
    { name: "Morbid Return", count: 2 },
    { name: "Disintegrate", count: 2 },
  ],
  runes: [
    { name: "Fury Rune", count: 6 },
    { name: "Chaos Rune", count: 6 },
  ],
  battlefields: ["Void Gate", "Windswept Hillock", "Grove of the God-Willow"],
};

// #1050 (copiado como fixture de layout real): Garen com Punch First leva 12 de Might
// para o combate em Bandle Scouts' Academy (seed 5, turno 6).
export const PUNCH_COMBAT_DECK: DeckFile = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: [
    { name: "Garen - Rugged", count: 3 },
    { name: "Punch First", count: 3 },
    { name: "Daring Poro", count: 3 },
    { name: "First Mate", count: 3 },
    { name: "Faithful Manufactor", count: 3 },
    { name: "Noxian Drummer", count: 3 },
    { name: "Vanguard Sergeant", count: 3 },
    { name: "Dune Drake", count: 3 },
    { name: "Petty Officer", count: 3 },
    { name: "Vanguard Attendant", count: 3 },
    { name: "Confront", count: 3 },
    { name: "Back to Back", count: 3 },
    { name: "Decisive Strike", count: 3 },
  ],
  runes: [
    { name: "Body Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Bandle Scouts' Academy", "Altar to Unity", "Navori Fighting Pit"],
};

// #1050: seed 300 abre com Blood Rose, duas Cithrias e Reluctant Leader; no turno 4
// First Mate dispara cinco habilidades simultâneas (orderItems com 5 itens).
export const ORDER_TRIGGERS_DECK: DeckFile = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: [
    { name: "Blood Rose", count: 3 },
    { name: "Cithria of Cloudfield", count: 3 },
    { name: "Reluctant Leader", count: 3 },
    { name: "Determined Sentry", count: 3 },
    { name: "Daring Poro", count: 3 },
    { name: "First Mate", count: 3 },
    { name: "Faithful Manufactor", count: 3 },
    { name: "Noxian Drummer", count: 3 },
    { name: "Vanguard Sergeant", count: 3 },
    { name: "Dune Drake", count: 3 },
    { name: "Petty Officer", count: 3 },
    { name: "Confront", count: 3 },
    { name: "Back to Back", count: 3 },
  ],
  runes: [
    { name: "Body Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Bandle Scouts' Academy", "Altar to Unity", "Navori Fighting Pit"],
};

const decision = (page: Page) => page.getByTestId("decision");
const chainAction = (page: Page) => page.getByTestId("chain-action");

/** Joga a carta da mão pagando automático, como um jogador no desktop. */
async function playCard(page: Page, name: string): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled();
  await card.click();
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  const autoPay = page.getByRole("button", { name: new RegExp(`Auto pay for ${name}`) });
  if (await autoPay.isVisible().catch(() => false)) await autoPay.click();
  await page.waitForTimeout(200);
}

/** Resolve prompts pequenos (Yes/No/Confirm) até abrir o orderItems pedido. */
async function settleUntilLongOrder(page: Page, minimum: number): Promise<number> {
  const sheet = decision(page);
  const action = chainAction(page);
  for (let step = 0; step < 60; step += 1) {
    if (await sheet.isVisible().catch(() => false)) {
      const text = (await sheet.innerText().catch(() => "")) ?? "";
      if (text.includes("Put the items in order.")) {
        const items = sheet.getByRole("list", { name: "Items in order" }).getByRole("listitem");
        const count = await items.count();
        if (minimum > 0 && count >= minimum) return count;
        const confirmOrder = sheet.getByRole("button", { name: "Confirm order" });
        if (await confirmOrder.isVisible().catch(() => false)) {
          await confirmOrder.click();
          await page.waitForTimeout(150);
          continue;
        }
      }
      let answered = false;
      for (const name of ["Yes", "No"] as const) {
        const button = sheet.getByRole("button", { name, exact: true });
        if (await button.isVisible().catch(() => false)) {
          await button.click();
          await page.waitForTimeout(120);
          answered = true;
          break;
        }
      }
      if (answered) continue;
      const confirm = sheet.getByRole("button", { name: "Confirm", exact: true });
      if (
        (await confirm.isVisible().catch(() => false)) &&
        (await confirm.isEnabled().catch(() => false))
      ) {
        await confirm.click();
        await page.waitForTimeout(120);
        continue;
      }
    }
    const label = (await action.textContent().catch(() => "")) ?? "";
    if (
      label !== "" &&
      label !== "End Turn" &&
      (await action.isVisible().catch(() => false)) &&
      (await action.isEnabled().catch(() => false))
    ) {
      await action.click();
      await page.waitForTimeout(150);
      continue;
    }
    await page.waitForTimeout(120);
  }
  return 0;
}

/** Chega ao trashed com 5 cartas reais no turno 2 (Death Mark + Blood Rush). */
export async function reachTrashWithFiveCards(page: Page): Promise<void> {
  await startMatch(page, { deck: TRASH_DEATH_MARK_DECK, seed: 12, skipAnimation: true });
  await playFromHand(page, "Death Mark");
  await page.waitForTimeout(400);
  await passChain(page);
  await expect
    .poll(
      async () =>
        (await page
          .locator('[data-pile="trash"][aria-label^="You: Trash,"]')
          .getAttribute("aria-label")
          .catch(() => "")) ?? "",
    )
    .toContain("4 cards");
  await endTurn(page);
  await playFromHand(page, "Blood Rush");
  await page.waitForTimeout(300);
  await answer(page, false);
  await passChain(page);
  await expect
    .poll(
      async () =>
        (await page
          .locator('[data-pile="trash"][aria-label^="You: Trash,"]')
          .getAttribute("aria-label")
          .catch(() => "")) ?? "",
    )
    .toContain("5 cards");
}

/** Garen - Rugged no Base e pronto para atacar Bandle Scouts' Academy (seed 5). */
async function reachGarenAttackReady(page: Page): Promise<void> {
  // #1285: this overlay matrix asks about the target toast/arrow and the combat damage sheet, so
  // it holds the Chain open like a player who wants to read it instead of auto resolving it.
  await page.addInitScript(() =>
    window.localStorage.setItem("riftbound.autoResolveTriggers", "false"),
  );
  await startMatch(page, { deck: PUNCH_COMBAT_DECK, seed: 5, skipAnimation: true });
  const base = page.getByRole("region", { name: "Your Base" });
  const garenInBase = base.getByRole("img", { name: /^Garen - Rugged/ });

  let played = false;
  for (let step = 0; step < 6 && !played; step += 1) {
    const card = handCard(page, "Garen - Rugged");
    if (
      (await card.isVisible().catch(() => false)) &&
      (await card.isEnabled().catch(() => false))
    ) {
      await card.click();
      const confirm = page.getByRole("button", { name: "Confirm play" });
      if (await confirm.isVisible().catch(() => false)) await confirm.click();
      const autoPay = page.getByRole("button", { name: /Auto pay/ });
      if (await autoPay.isVisible().catch(() => false)) await autoPay.click();
      played = await garenInBase.waitFor({ state: "visible", timeout: 3_000 }).then(
        () => true,
        () => false,
      );
    }
    if (!played) await endTurn(page);
  }
  expect(played, "Garen - Rugged in the Base").toBe(true);

  let ready = false;
  for (let step = 0; step < 8; step += 1) {
    const defenders = (await regionCards(page, "Battlefield Bandle Scouts' Academy")).filter(
      (label) => /^(Vanguard Attendant|Daring Poro)/.test(label),
    );
    const canMove = await page
      .getByRole("button", { name: /^Move Garen - Rugged/ })
      .first()
      .isVisible()
      .catch(() => false);
    if (defenders.length >= 2 && canMove) {
      ready = true;
      break;
    }
    await endTurn(page);
    await page.waitForTimeout(200);
  }
  expect(ready, "Garen ready to attack Bandle Scouts' Academy").toBe(true);

  await page
    .getByRole("button", { name: /^Move Garen - Rugged/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Bandle Scouts' Academy" }).click();
}

/**
 * #1188: chega ao target toast real do Punch First (Garen em Bandle Scouts'
 * Academy, seed 5), com o toast aberto e o alvo ainda não escolhido.
 */
export async function reachGarenTargetToast(page: Page): Promise<void> {
  await reachGarenAttackReady(page);
  await playFromHand(page, "Punch First");
  await expect(page.getByTestId("target-toast")).toBeVisible();
  await expect(page.getByTestId("target-toast")).toContainText("Choose target from Punch First");
}

/** Chega ao Assign 12 damage em Bandle Scouts' Academy (Garen + Punch First, seed 5). */
export async function reachCombatDamageAssignment(page: Page): Promise<void> {
  await reachGarenAttackReady(page);
  await playFromHand(page, "Punch First");
  await expect(decision(page)).toContainText(/choose a target/i);
  await chooseTarget(page, "Garen - Rugged");
  await passChain(page);
  await expect
    .poll(async () => (await regionCards(page, "Battlefield Bandle Scouts' Academy")).join(" | "))
    .toContain("Garen - Rugged");
  await expect
    .poll(async () => (await regionCards(page, "Battlefield Bandle Scouts' Academy")).join(" | "))
    .toContain("12 Might");

  const auto = page.getByRole("button", { name: "Auto-assign", exact: true });
  const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true });
  const action = chainAction(page);
  for (let step = 0; step < 80; step += 1) {
    if (await auto.isVisible().catch(() => false)) break;
    if (
      (await passFocus.isVisible().catch(() => false)) &&
      (await passFocus.isEnabled().catch(() => false))
    ) {
      await passFocus.click();
      await page.waitForTimeout(120);
      continue;
    }
    let answered = false;
    for (const name of ["No", "Yes"] as const) {
      const button = decision(page).getByRole("button", { name, exact: true });
      if (await button.isVisible().catch(() => false)) {
        await button.click();
        await page.waitForTimeout(120);
        answered = true;
        break;
      }
    }
    if (answered) continue;
    const label = (await action.textContent().catch(() => "")) ?? "";
    if (
      label !== "" &&
      label !== "End Turn" &&
      (await action.isVisible().catch(() => false)) &&
      (await action.isEnabled().catch(() => false))
    ) {
      await action.click();
      await page.waitForTimeout(150);
      continue;
    }
    await page.waitForTimeout(120);
  }
  await expect(page.getByRole("form", { name: "Assign combat damage" })).toBeVisible();
  await expect(decision(page)).toContainText(
    "Assign 12 damage among the enemy units at Bandle Scouts' Academy.",
  );
}

// #1188: Irelia (calm/chaos), seed 4: Scryer's Bloom na mão do turno 1; no turno 2
// a habilidade (Predict 2) abre chooseObjects off-board e depois orderItems.
export const IRELIA_PREDICT_DECK: DeckFile = {
  legend: "Irelia - Blade Dancer",
  champion: "Irelia - Fervent",
  mainDeck: [
    { name: "Irelia - Fervent", count: 1 },
    { name: "Clockwork Keeper", count: 3 },
    { name: "Scryer's Bloom", count: 3 },
    { name: "Tideturner", count: 3 },
    { name: "Discipline", count: 3 },
    { name: "Defiant Dance", count: 3 },
    { name: "Back Off", count: 3 },
    { name: "Hunker Down", count: 3 },
    { name: "Meditation", count: 3 },
    { name: "Boots of Swiftness", count: 3 },
    { name: "Find Your Center", count: 3 },
    { name: "Guardian Angel", count: 3 },
    { name: "Star-Crossed", count: 3 },
    { name: "The Good Stuff", count: 3 },
  ],
  runes: [{ name: "Calm Rune", count: 12 }],
  battlefields: ["Void Gate", "Sunken Temple", "Ruined Monastery"],
};

/**
 * #1188: receita real do chooseObjects off-board em prática: Irelia seed 4,
 * Scryer's Bloom no turno 1, endTurn, turno 2 ativa "Kill predict draw xp" e
 * para no Predict 2 ("Recycle any of the top 2 cards of your Main Deck.").
 */
export async function reachPredictChooseObjects(page: Page): Promise<void> {
  await startMatch(page, { deck: IRELIA_PREDICT_DECK, seed: 4, skipAnimation: true });
  await playFromHand(page, "Scryer's Bloom");
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Scryer's Bloom");
  await endTurn(page);
  expect(await turnNumber(page)).toBe(2);
  await page
    .getByRole("button", { name: /^Abilities of Scryer's Bloom/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /^Activate:/ })
    .first()
    .click();
  await expect(decision(page)).toHaveAttribute("data-decision-kind", "chooseObjects");
  await expect(decision(page)).toContainText("Recycle any of the top 2 cards of your Main Deck.");
  await expect(decision(page)).toHaveAttribute("data-off-board", "true");
}

/** Chega ao orderItems com 5 itens simultâneos (First Mate no turno 4, seed 300). */
export async function reachLongOrderItems(page: Page): Promise<number> {
  await startMatch(page, { deck: ORDER_TRIGGERS_DECK, seed: 300, skipAnimation: true });
  await playCard(page, "Blood Rose");
  expect(await settleUntilLongOrder(page, 0)).toBe(0);
  await endTurn(page);
  await playCard(page, "Cithria of Cloudfield");
  await settleUntilLongOrder(page, 0);
  await playCard(page, "Cithria of Cloudfield");
  await settleUntilLongOrder(page, 0);
  await endTurn(page);
  await playCard(page, "Reluctant Leader");
  await settleUntilLongOrder(page, 0);
  await endTurn(page);
  expect(await turnNumber(page)).toBe(4);
  await playCard(page, "First Mate");
  const count = await settleUntilLongOrder(page, 4);
  await expect(decision(page)).toContainText("Put the items in order.");
  await expect(
    decision(page).getByRole("list", { name: "Items in order" }).getByRole("listitem"),
  ).toHaveCount(count);
  return count;
}
