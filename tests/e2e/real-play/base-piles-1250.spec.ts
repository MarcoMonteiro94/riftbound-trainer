/**
 * #1250: Base com 3 cartas (Ravenbloom Student pronta, Patched Porobot e Recruit
 * exaustos) e 3 pilhas (Main Deck, Trash, Banishment) em 1440x900. O leque curto
 * ficava com 137px para ~313px de cartas e cobria o botão Move; o Base agora
 * ganha a linha larga e todas as cartas continuam clicáveis no centro e na grade 7x7.
 */

import { expect, type Page } from "@playwright/test";
import {
  activateAbility,
  endTurn,
  handCard,
  passChain,
  payAndPlay,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 7;

async function baseHitMetrics(page: Page) {
  return page.evaluate(() => {
    const base = [...document.querySelectorAll("section")].find(
      (section) => section.getAttribute("aria-label") === "Your Base",
    );
    if (base === undefined) return null;
    const list = base.querySelector("ul");
    const buttons = [...base.querySelectorAll<HTMLElement>("li > button")];
    const cards = buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      const center = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      let hits = 0;
      for (let i = 0; i < 7; i += 1) {
        for (let j = 0; j < 7; j += 1) {
          const hit = document.elementFromPoint(
            rect.left + ((i + 0.5) / 7) * rect.width,
            rect.top + ((j + 0.5) / 7) * rect.height,
          );
          if (hit !== null && (hit === button || button.contains(hit))) hits += 1;
        }
      }
      return {
        label: button.getAttribute("aria-label"),
        centerSelf: center !== null && (center === button || button.contains(center)),
        centerHit: center?.closest("button")?.getAttribute("aria-label") ?? null,
        hits,
      };
    });
    return {
      wide: list?.getAttribute("data-wide") ?? null,
      cards,
      scroll: {
        sh: document.documentElement.scrollHeight,
        sw: document.documentElement.scrollWidth,
        ih: innerHeight,
        iw: innerWidth,
      },
    };
  });
}

test("Base with 3 cards + 3 piles keeps every card center tappable", async ({
  page,
  proof,
}, testInfo) => {
  test.setTimeout(180_000);
  testInfo.annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1250",
  });
  proof.seed = SEED;
  await page.addInitScript(() => window.localStorage.setItem("riftbound.skipBotAnimation", "true"));
  await startMatch(page, {
    deck: "hwei-unit-gear",
    seed: SEED,
    skipAnimation: testInfo.project.name !== "mobile",
  });

  // Turn 1: Dredge Up goes to the Trash.
  await playFromHand(page, "Dredge Up");
  await passChain(page);
  await endTurn(page);

  // Turn 2: Ravenbloom Student stays ready in the Base.
  await playFromHand(page, "Ravenbloom Student");
  for (let i = 0; i < 8; i += 1) {
    await endTurn(page);
    const runes = await page.getByRole("region", { name: "You: Runes", exact: true }).innerText();
    const ready = Number(/(\d+)\s+ready/i.exec(runes.replace(/\s+/g, " "))?.[1] ?? 0);
    const poro = handCard(page, "Patched Porobot");
    const flow = page
      .getByRole("region", { name: "Playable from Trash" })
      .getByRole("button", { name: /^Select Dredge Up/ });
    if (ready >= 7 && (await flow.count()) > 0 && (await poro.isEnabled().catch(() => false))) {
      break;
    }
  }

  // Dredge Up from the Trash (Flow) fills Banishment: the Base now has 3 piles.
  await page
    .getByRole("region", { name: "Playable from Trash" })
    .getByRole("button", { name: /^Select Dredge Up/ })
    .click();
  await payAndPlay(page, "Dredge Up");
  await page.waitForTimeout(400);
  await passChain(page);
  await page.waitForTimeout(300);

  // Patched Porobot (gear enters exhausted) + Viktor's Recruit token (exhausted).
  await playFromHand(page, "Patched Porobot");
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Patched Porobot, gear, cost 2, 2 Might, exhausted");
  await activateAbility(page, "Viktor - Herald of the Arcane", "Play a 1");
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Recruit, unit, cost 0, 1 Might, exhausted");
  await page.waitForTimeout(300);

  const base = await regionCards(page, "Your Base");
  expect(base).toHaveLength(3);
  expect(base[0]).toMatch(/^Ravenbloom Student, unit, cost 2, .*ready$/);
  expect(base[1]).toContain("Patched Porobot, gear, cost 2, 2 Might, exhausted");
  expect(base[2]).toContain("Recruit, unit, cost 0, 1 Might, exhausted");

  const piles = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-area="you"] [data-pile]')].map(
      (pile) => pile.getAttribute("aria-label") ?? pile.textContent?.trim() ?? "",
    ),
  );
  expect(piles.filter((label) => /Main Deck|Trash|Banishment/.test(label))).toHaveLength(3);

  const metrics = await baseHitMetrics(page);
  expect(metrics).not.toBeNull();
  proof.note(`Base with 3 piles: ${base.join(" | ")}`);
  proof.note(`Base geometry: ${JSON.stringify(metrics)}`);
  expect(metrics!.wide, "narrow Base switches to the wide row").toBe("rows");
  expect(metrics!.cards).toHaveLength(3);
  for (const card of metrics!.cards) {
    expect(card.centerSelf, `center of ${card.label} hits itself`).toBe(true);
    expect(card.centerHit, `center of ${card.label}`).toBe(card.label);
    expect(card.hits, `${card.label} keeps at least 15% of the 7x7 grid`).toBeGreaterThanOrEqual(8);
  }
  expect(metrics!.scroll.sh).toBeLessThanOrEqual(metrics!.scroll.ih);
  expect(metrics!.scroll.sw).toBeLessThanOrEqual(metrics!.scroll.iw);

  const ready = page
    .getByRole("region", { name: "Your Base" })
    .getByRole("button", { name: /^Move Ravenbloom Student/ })
    .first();
  await proof.check("Ready Ravenbloom Student center", ready, {
    expected: "Move Ravenbloom Student center hits its own button",
    observed: `${metrics!.cards[0]!.centerSelf ? "Move Ravenbloom Student center hits its own button" : metrics!.cards[0]!.centerHit}`,
  });
  await proof.shot("1-base-3-cards-3-piles");

  // The button is genuinely reachable: clicking its center opens the Move destinations.
  await ready.click();
  await expect(page.getByRole("button", { name: /^Move here:/ }).first()).toBeVisible();
  proof.note("Clicking the Move button center opened the Move here destinations");
  await proof.shot("2-move-destinations-open");
});
