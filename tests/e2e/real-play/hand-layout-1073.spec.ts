import { expect, type Page } from "@playwright/test";
import {
  chainAction,
  endTurn,
  observe,
  playFromHand,
  regionCards,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

// #1073: no /practice real (seed 1 + deck gold-1073, sem estado injetado), no turno 6
// com quatro tokens Gold na Base e um Showdown/Focus aberto, a mão inteira fica acima
// da barra inferior e fora do menu, em 390x844, 360x740, 844x390 e desktop dark/light;
// o campo continua acessível e uma carta da mão continua selecionável.
const DECK = "gold-1073";
const SEED = 1;

type Box = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width - 0.5 &&
  b.x < a.x + a.width - 0.5 &&
  a.y < b.y + b.height - 0.5 &&
  b.y < a.y + a.height - 0.5;

async function reachCrowdedCombatT6(page: Page): Promise<string> {
  await startMatch(page, { deck: DECK, seed: SEED, skipAnimation: true });
  for (let turn = 0; turn < 3; turn += 1) await endTurn(page);
  expect(await turnNumber(page)).toBe(4);
  await playFromHand(page, "Trove Golem");
  await expect
    .poll(
      async () =>
        (await regionCards(page, "Your Base")).filter((name) => /^Gold\b/.test(name)).length,
    )
    .toBe(4);
  await endTurn(page);
  await endTurn(page);
  expect(await turnNumber(page)).toBe(6);
  await expect(chainAction(page)).toHaveText("End Turn");

  // The hand answers a real tap and selects a playable card before the Showdown opens.
  const playable = page.locator('[data-area="hand"] button[data-playable="true"]').first();
  await expect(playable).toBeVisible();
  const box = await playable.boundingBox();
  expect(box, "playable hand card box").not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await expect(playable).toHaveAttribute("aria-pressed", "true");
  const tapped = (await playable.getAttribute("aria-label")) ?? "hand card";
  await page.keyboard.press("Escape");
  await expect(playable).toHaveAttribute("aria-pressed", "false");

  await page
    .getByRole("button", { name: /^Move Trove Golem/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /^Move here:/ })
    .first()
    .click();
  const prompt = page.getByTestId("battlefield-prompt");
  await expect(prompt).toContainText("Focus: You");
  await expect(chainAction(page)).toHaveText("Pass Focus");
  await expect(chainAction(page)).toBeVisible();
  return tapped.replace(/^Select /, "").split(",")[0] ?? "hand card";
}

async function expectHandDock(page: Page, label: string): Promise<string> {
  const metrics = await page.evaluate(() => {
    const rectOf = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        rect.width > 1 &&
        rect.height > 1 &&
        style.display !== "none" &&
        style.visibility !== "hidden"
      );
    };
    const cards = [...document.querySelectorAll<HTMLElement>('[data-area="hand"] li')].map((li) => {
      const rect = li.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        box: rectOf(li),
        hit: hit !== null && li.contains(hit),
      };
    });
    const chrome = [
      '[data-testid="board-rail"]',
      '[data-testid="match-header"]',
      '[data-testid="board-icons"]',
      '[data-testid="battlefield-prompt"]',
    ]
      .map((selector) => document.querySelector(selector))
      .filter((element): element is Element => element !== null && visible(element))
      .map((element) => rectOf(element));
    const base = document.querySelector('[data-area="you"] [aria-label="Your Base"]');
    const battlefields = document.querySelector('[aria-label="Battlefields"]');
    const hand = document.querySelector('[data-area="hand"]');
    return {
      cards,
      chrome,
      base: base === null ? null : rectOf(base),
      baseBottom: base?.getBoundingClientRect().bottom ?? null,
      handTop: hand?.getBoundingClientRect().top ?? null,
      battlefields: battlefields === null ? null : rectOf(battlefields),
      viewport: { width: innerWidth, height: innerHeight },
      scroll: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      },
    };
  });

  expect(metrics.cards.length, `${label}: hand cards`).toBeGreaterThan(0);
  expect(metrics.scroll.height, `${label}: no vertical page scroll`).toBeLessThanOrEqual(
    metrics.viewport.height + 0.5,
  );
  expect(metrics.scroll.width, `${label}: no horizontal page scroll`).toBeLessThanOrEqual(
    metrics.viewport.width + 0.5,
  );
  for (const [index, card] of metrics.cards.entries()) {
    expect(card.box.x, `${label}: card ${index} left`).toBeGreaterThanOrEqual(-0.5);
    expect(card.box.y, `${label}: card ${index} top`).toBeGreaterThanOrEqual(-0.5);
    expect(card.box.x + card.box.width, `${label}: card ${index} right`).toBeLessThanOrEqual(
      metrics.viewport.width + 0.5,
    );
    expect(card.box.y + card.box.height, `${label}: card ${index} bottom`).toBeLessThanOrEqual(
      metrics.viewport.height + 0.5,
    );
    for (const [chromeIndex, chrome] of metrics.chrome.entries()) {
      expect(
        overlaps(card.box, chrome),
        `${label}: card ${index} clear of chrome ${chromeIndex}`,
      ).toBe(false);
    }
    expect(card.hit, `${label}: card ${index} answers elementFromPoint at its centre`).toBe(true);
  }
  expect(metrics.battlefields, `${label}: battlefields present`).not.toBeNull();
  expect(metrics.battlefields!.height, `${label}: battlefield height`).toBeGreaterThanOrEqual(100);
  expect(metrics.battlefields!.y, `${label}: battlefields on screen`).toBeGreaterThanOrEqual(-0.5);
  expect(
    metrics.battlefields!.y + metrics.battlefields!.height,
    `${label}: battlefields above the hand`,
  ).toBeLessThanOrEqual(metrics.handTop! + 0.5);
  expect(metrics.base, `${label}: base on screen`).not.toBeNull();
  expect(metrics.base!.x, `${label}: base left`).toBeGreaterThanOrEqual(-0.5);
  expect(metrics.base!.x + metrics.base!.width, `${label}: base right`).toBeLessThanOrEqual(
    metrics.viewport.width + 0.5,
  );
  expect(metrics.baseBottom!, `${label}: base above the hand`).toBeLessThanOrEqual(
    metrics.handTop! + 0.5,
  );
  return `${label}: ${metrics.cards.length} hand cards, battlefields ${Math.round(metrics.battlefields!.height)}px, base ${Math.round(metrics.base!.width)}x${Math.round(metrics.base!.height)}`;
}

test("T6 with four Gold tokens and Showdown Focus keeps the whole hand above the phone rail", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(180_000);
  proof.seed = SEED;
  const tapped = await reachCrowdedCombatT6(page);
  proof.note(`Tapped ${tapped} in hand at turn 6 with 4 Gold tokens: selected (aria-pressed=true)`);
  const snapshot = await observe(page);
  expect(snapshot.turn).toBe(6);
  const base = await regionCards(page, "Your Base");
  expect(base.filter((name) => /^Gold\b/.test(name))).toHaveLength(4);
  const handBefore = snapshot.hand.length;
  expect(handBefore).toBeGreaterThanOrEqual(5);
  proof.note(
    `Real turn ${snapshot.turn} (seq ${snapshot.seq}): Base has 4 Gold tokens, ${handBefore} cards in hand, Showdown Focus prompt open`,
  );

  const mobile = testInfo.project.name === "mobile";
  const viewports = mobile
    ? [
        { width: 390, height: 844, name: "390x844" },
        { width: 360, height: 740, name: "360x740" },
        { width: 844, height: 390, name: "844x390" },
      ]
    : [{ width: 1440, height: 900, name: "1440x900" }];

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.waitForTimeout(250);
    proof.note(await expectHandDock(page, `${viewport.name} dark`));
    await proof.shot(`${viewport.name}-dark`);
    if (viewport.name === "390x844" || viewport.name === "1440x900") {
      await page.locator("html").evaluate((element) => element.setAttribute("data-theme", "light"));
      await page.waitForTimeout(150);
      proof.note(await expectHandDock(page, `${viewport.name} light`));
      await proof.shot(`${viewport.name}-light`);
      await page.locator("html").evaluate((element) => element.setAttribute("data-theme", "dark"));
      await page.waitForTimeout(100);
    }
  }
});
