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
import { createBot, playMatch, type Bot } from "../../src/lib/sim/ai";
import { localSeriesMatch, newLocalSeries } from "../../src/lib/sim/client/local-series";
import { practiceDeckList, practiceMatchSetup } from "../../src/lib/sim/client/practice-decks";
import { hashState } from "../../src/lib/sim/engine";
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
  // Giving up is final: there is nothing to take back.
  await expect(resultCard(page).getByRole("button", { name: "Undo" })).toHaveCount(0);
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

const LOST_LINK = "/practice?seed=7&p1=annie&p2=garen&vs=bot&level=facil&bestOf=3";

/** A player who only passes, so the bot wins on points. */
const passive: Bot = {
  name: "passive",
  choose({ legal }) {
    const moves = legal.filter((intent) => intent.type !== "concede");
    const wanted = ["endTurn", "passFocus", "passPriority"];
    return (
      wanted.map((type) => moves.find((intent) => intent.type === type)).find(Boolean) ?? moves[0]!
    );
  },
};

/** Game 1 of the series of `LOST_LINK` as saved once the bot reached the Victory Score. */
function gameLostOnPoints() {
  const key = "seed:7:bot:annie:garen::bo3";
  const record = newLocalSeries(key, "lost", {
    p1: practiceDeckList("annie"),
    p2: practiceDeckList("garen"),
  });
  const { config, defs } = localSeriesMatch(
    practiceMatchSetup(7, { p1: "annie", p2: "garen" }),
    record,
    { seed: 7 },
  );
  const { winner, reason, log, state } = playMatch(
    config,
    defs,
    { p1: passive, p2: createBot("facil", 0, { defs }) },
    { maxSteps: 2000 },
  );
  expect(winner).toBe("p2");
  expect(reason).not.toBe("concede");
  return {
    v: 1,
    key: `${key}:g1`,
    href: LOST_LINK,
    label: "Annie",
    deck: "Annie",
    vs: "bot",
    level: "facil",
    turn: state.turn.number,
    intents: log,
    applied: log.length,
    hash: hashState(state),
  };
}

test("no clock against the bot: the card waits, and a loss on points can be taken back", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const saved = gameLostOnPoints();
  await openPlay(page);
  await page.evaluate(
    (match) => localStorage.setItem("riftbound.practice.activeMatch", JSON.stringify(match)),
    saved,
  );
  await page.goto(LOST_LINK);

  const card = resultCard(page);
  await expect(card).toContainText("Bot wins game 1");
  const next = page.getByTestId("series-continue");
  await expect(next).toHaveText(/^(Go to sideboard|Play the next game)$/);
  // Longer than the 12 s after which the online window goes on by itself.
  await page.waitForTimeout(13_000);
  await expect(card).toContainText("Bot wins game 1");
  await expect(sideboard(page)).toHaveCount(0);
  await shot(page, "lost-on-points");

  await card.getByRole("button", { name: "Undo" }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-status", "playing");
  // The game no longer counts: no result in the history.
  expect(
    await page.evaluate(() => localStorage.getItem("riftbound.practice.results") ?? "[]"),
  ).toBe("[]");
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
