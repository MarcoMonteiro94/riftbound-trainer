/**
 * Melhor de 3 contra o bot (#1498), no computador e no celular: a série vem da
 * escolha no Play, passa pelo resultado e pelo sideboard com uma troca, retoma
 * depois de um reload em cada fase e termina com o replay de cada jogo.
 *
 * Os jogos acabam por desistência, para o resultado não depender das cartas.
 */

import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton, openMenu } from "./helpers";
import { passSetup } from "./online/setup";
import { chooseMode, openPlay } from "./support/play";

/** Where to keep a picture of every state; nothing is written without it. */
const SHOTS = process.env.SERIES_SHOTS;

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 720;

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === undefined) return;
  mkdirSync(SHOTS, { recursive: true });
  const original = page.viewportSize()!;
  const sizes = isPhone(page)
    ? [
        { width: 390, height: 844 },
        { width: 844, height: 390 },
      ]
    : [{ width: 1440, height: 900 }];
  for (const size of sizes) {
    await page.setViewportSize(size);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, `${size.width}x${size.height}-${name}.png`) });
  }
  await page.setViewportSize(original);
}

const setUpGame = (page: Page) => passSetup([{ page, mobile: isPhone(page), toss: "first" }]);

async function concedeGame(page: Page): Promise<void> {
  if (isPhone(page)) await clickHeaderButton(page, "Concede game");
  else await clickHeaderButton(page, "Concede");
  await page
    .getByRole("dialog", { name: "Confirm concede" })
    .or(page.getByTestId("concede-confirm"))
    .first()
    .getByRole("button", { name: "Concede game" })
    .click();
}

const resultCard = (page: Page) => page.getByTestId("series-result");
const sideboard = (page: Page) => page.getByTestId("series-sideboard");

async function noSidewaysScroll(page: Page): Promise<void> {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

test("a best of 3 against the bot, with a reload in every phase", async ({ page }) => {
  test.setTimeout(150_000);
  // A tournament list: it has a sideboard. The format is the one Play remembers.
  await page.goto("/practice?vs=bot&p1=sett-the-boss&level=facil");
  await expect(page).toHaveURL(/bestOf=3/);
  await setUpGame(page);
  if (isPhone(page)) {
    await openMenu(page);
    await expect(page.getByTestId("series-menu")).toContainText("Best of 3, game 1");
    await page.keyboard.press("Escape");
  } else {
    await expect(page.getByTestId("match-series")).toHaveText("Game 1 of 3");
    // The game chip does not squeeze the deck and seed into a few letters.
    expect((await page.getByTestId("match-source").boundingBox())!.width).toBeGreaterThan(100);
  }
  await shot(page, "game-1");

  // Reload during the game: same game, past the setup.
  await page.reload();
  await expect(
    page
      .getByTestId("match-header")
      .getByText(/^(Turn \d|T\d)/)
      .first(),
  ).toBeAttached();
  await expect(page.getByTestId("battlefield-pick")).toHaveCount(0);

  await concedeGame(page);
  await expect(resultCard(page)).toHaveAttribute("data-kind", "game");
  await expect(resultCard(page)).toContainText("Bot wins game 1");
  await expect(resultCard(page)).toContainText("You lost, so you choose who goes first in game 2.");
  await noSidewaysScroll(page);
  await shot(page, "between-result");

  // Reload between games: the same window, over the same board.
  await page.reload();
  await expect(resultCard(page)).toContainText("Bot wins game 1");
  await page.getByTestId("series-continue").click();

  await expect(sideboard(page)).toBeVisible();
  await expect(sideboard(page)).toContainText("Opponent is ready");
  await noSidewaysScroll(page);
  await shot(page, "sideboard");

  // Reload on the sideboard: still on it.
  await page.reload();
  await expect(sideboard(page)).toBeVisible();
  await sideboard(page)
    .getByRole("button", { name: /^(Keep my deck|Ready)$/ })
    .click();

  // Game 2: the loser chooses the turn order, and one battlefield is gone.
  const pick = page.getByTestId("battlefield-pick");
  await expect(pick.locator("[data-battlefield-index]")).toHaveCount(2);
  await pick.locator("[data-battlefield-index]").first().click();
  await expect(page.getByTestId("turn-order-pick")).toBeVisible();
  await setUpGame(page);
  if (!isPhone(page)) {
    await expect(page.getByTestId("match-series")).toHaveText("Game 2 of 3");
  }

  await concedeGame(page);
  await expect(resultCard(page)).toHaveAttribute("data-kind", "over");
  await expect(resultCard(page)).toContainText("Bot wins the series 2–0");
  const replays = resultCard(page).getByRole("link", { name: /^Watch replay of game/ });
  await expect(replays).toHaveCount(2);
  await noSidewaysScroll(page);
  await shot(page, "over");

  // Reload after the series: the result and both replays are still there.
  await page.reload();
  await expect(resultCard(page)).toContainText("Bot wins the series 2–0");
  await expect(replays).toHaveCount(2);
  // Game 2 has the series fields in its config: its replay opens like game 1's.
  for (const index of [0, 1]) {
    await replays.nth(index).click();
    await expect(page).toHaveURL(/\/play\/replay\//);
    await expect(page.getByTestId("replay")).toBeVisible();
    await page.goBack();
    await expect(resultCard(page)).toHaveAttribute("data-kind", "over");
  }

  await resultCard(page).getByRole("button", { name: "Rematch" }).click();
  await expect(page.getByTestId("battlefield-pick")).toBeVisible();
  await expect(
    page.getByTestId("battlefield-pick").locator("[data-battlefield-index]"),
  ).toHaveCount(3);
});

test("conceding the series ends it at once", async ({ page }) => {
  await page.goto("/practice?vs=bot&level=facil");
  await setUpGame(page);
  await clickHeaderButton(page, isPhone(page) ? "Concede series" : "Concede");
  await page.getByRole("button", { name: "Concede series" }).last().click();
  await expect(resultCard(page)).toHaveAttribute("data-kind", "over");
  await expect(resultCard(page)).toContainText("You conceded the series.");
});

test('Play offers Best of 3 against the bot and remembers "One game"', async ({ page }) => {
  await openPlay(page);
  await chooseMode(page, "Bot");
  const format = page.getByRole("group", { name: "Format" });
  await expect(format.getByRole("button", { name: "Best of 3" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await noSidewaysScroll(page);
  await shot(page, "play-bot");
  await format.getByRole("button", { name: "One game" }).click();
  await page.reload();
  await chooseMode(page, "Bot");
  await expect(format.getByRole("button", { name: "One game" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("link", { name: "Play vs Bot" }).click();
  await expect(page).toHaveURL(/seed=\d+/);
  expect(new URL(page.url()).searchParams.get("bestOf")).toBeNull();
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByTestId("match-series")).toHaveCount(0);
});

test("Same device stays one game", async ({ page }) => {
  await page.goto("/practice?vs=hotseat");
  await expect(page).toHaveURL(/seed=\d+/);
  expect(new URL(page.url()).searchParams.get("bestOf")).toBeNull();
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByTestId("match-series")).toHaveCount(0);
});
