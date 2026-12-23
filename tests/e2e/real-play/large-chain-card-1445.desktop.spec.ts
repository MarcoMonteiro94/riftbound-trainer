import { expect, type Page } from "@playwright/test";
import {
  chainAction,
  chooseTarget,
  endTurn,
  playFromHand,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { withMetaCards } from "../../../scripts/play/meta";
import { chooseAutoResolve } from "../helpers";
import { chainPanel, chainRows, expectChainLayout } from "../support/chain-card-1445";
import { loadMetaTemplate } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

// #1445: no desktop, com o botão no centro, a carta do topo da Chain fica no painel lateral.
// Seed 37: meta-azir com [Reaction] de 1 Energy dos dois lados; a mão inicial tem Steel Paws,
// duas En Garde e uma Hunker Down.
const SEED = 37;
const deck = () =>
  withMetaCards(loadMetaTemplate("meta-azir"), "En Garde", "Steel Paws", {
    extra: { "Hunker Down": 3, Discipline: 3 },
  });

const band = (page: Page) => page.getByTestId("main-action-band");
const large = (page: Page) => chainPanel(page).getByText("Resolves next");

/** Resolve o que estiver na Chain até o botão voltar a End Turn. */
async function resolveAll(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const button = chainAction(page);
        const text = (await button.textContent()) ?? "";
        if (/^(Resolve|Pass)/.test(text) && (await button.getAttribute("data-locked")) !== "true") {
          await button.click({ timeout: 1_000 }).catch(() => {});
        }
        return text;
      },
      { timeout: 30_000 },
    )
    .toContain("End Turn");
}

/** Joga uma [Reaction] na Steel Paws, escolhendo o alvo quando há mais de um. */
async function react(page: Page, name: string): Promise<void> {
  const before = await chainRows(page).count();
  await playFromHand(page, name);
  const added = () => expect(chainRows(page)).toHaveCount(before + 1, { timeout: 3_000 });
  await added().catch(async () => {
    await chooseTarget(page, "Steel Paws");
    await added();
  });
}

/** Steel Paws no turno 1 e volta ao turno 2, com as Reactions na mão. */
async function toSecondTurn(page: Page): Promise<void> {
  await startMatch(page, { deck: deck(), opponent: deck(), seed: SEED, skipAnimation: true });
  await chooseAutoResolve(page, "Off");
  await playFromHand(page, "Steel Paws");
  await resolveAll(page);
  await endTurn(page);
  await expect.poll(() => turnNumber(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await resolveAll(page);
}

test("your card and a Chain of 3 sit in the side panel, with nothing over the battlefields", async ({
  page,
  proof,
}) => {
  test.setTimeout(240_000);
  proof.seed = SEED;
  await toSecondTurn(page);
  await expect(large(page)).toHaveCount(0);

  await react(page, "En Garde");
  await expect(large(page)).toContainText("You");
  await expect(band(page).getByTestId("band-chain-thumb")).toBeVisible();
  await expect(page.getByTestId("band-chain-stage")).toHaveCount(0);
  await expectChainLayout(page, "bot-own-card");
  await proof.shot("1-own-card");

  await react(page, "En Garde");
  await react(page, "Hunker Down");
  await expect(chainRows(page)).toHaveCount(3);
  // Resolve order: the newest is the large card, then one row per item left.
  await expect(chainRows(page).nth(0)).toContainText("Hunker Down");
  await expect(chainRows(page).nth(1)).toContainText("En Garde");
  await expect(chainRows(page).nth(2)).toContainText("En Garde");
  await expectChainLayout(page, "bot-chain-3");
  await proof.shot("2-chain-3");

  // The large card and a row open the enlarged card.
  for (const name of ["Hunker Down", "En Garde"]) {
    await chainPanel(page)
      .getByRole("button", { name: `View ${name}` })
      .first()
      .click();
    const preview = page.getByTestId("card-preview-backdrop");
    await expect(preview).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
  }
});

test("Auto resolve On never pops your card in; Hold shows it", async ({ page, proof }) => {
  test.setTimeout(240_000);
  proof.seed = SEED;
  await toSecondTurn(page);

  // Records every time the large card appears, even for one frame.
  await page.evaluate(() => {
    const seen = window as unknown as { largeSeen: number };
    seen.largeSeen = 0;
    new MutationObserver(() => {
      if (document.querySelector('section[aria-label="Chain"][data-large="true"]') !== null) {
        seen.largeSeen += 1;
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  const largeSeen = () =>
    page.evaluate(() => (window as unknown as { largeSeen: number }).largeSeen);

  await chooseAutoResolve(page, "On");
  await playFromHand(page, "En Garde");
  await expect(page.getByTestId("turn-log")).toContainText("En Garde");
  await expect(chainPanel(page)).toHaveAttribute("data-empty", "true", { timeout: 15_000 });
  expect(await largeSeen(), "large card flashed with Auto resolve On").toBe(0);
  proof.note("Auto resolve On: En Garde resolved and the large card never appeared");

  await chooseAutoResolve(page, "Hold");
  await playFromHand(page, "Hunker Down");
  await expect(chainAction(page)).toHaveText(/^Hold/);
  await expect(large(page)).toBeVisible();
  await proof.shot("3-hold");
});

test("the bot's card sits in the side panel with its owner", async ({ page, proof }) => {
  test.setTimeout(240_000);
  proof.seed = SEED;
  await startMatch(page, { deck: deck(), opponent: deck(), seed: SEED, skipAnimation: true });
  await chooseAutoResolve(page, "Off");
  await playFromHand(page, "Steel Paws");
  await resolveAll(page);
  // End your turns until the bot plays something: its item waits for you in the Chain.
  // Not `endTurn`: the driver would answer the bot's window for us.
  const bots = large(page).filter({ hasText: "Bot" });
  await expect
    .poll(
      async () => {
        if ((await bots.count()) > 0) return true;
        const button = chainAction(page);
        if (
          (await button.textContent()) === "End Turn" &&
          (await button.getAttribute("data-locked")) !== "true"
        ) {
          await button.click({ timeout: 1_000 }).catch(() => {});
        }
        return false;
      },
      { timeout: 45_000 },
    )
    .toBe(true);
  await expect(band(page).getByTestId("band-context-left")).toContainText("Bot");
  await expectChainLayout(page, "bot-opponent-card");
  await proof.shot("4-bot-card");
});
