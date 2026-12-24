/**
 * Melhor de 3 online de ponta a ponta (#1488): fila Ranked com
 * `ONLINE_RANKED_BO3`, um jogador no computador e outro no celular. Os dois
 * passam pela janela de resultado e pelo sideboard, a troca de Champion feita
 * entre os jogos aparece no jogo 2 (inclusive para o oponente) e a série vai até
 * 2–1. Cada tela é conferida nos cinco formatos, claro e escuro: sem rolagem
 * lateral e com todo botão clicável no lugar em que aparece.
 *
 * O harness troca o deck da fila por uma lista com sideboard (nenhum starter tem
 * um). O socket só passa por essa troca porque a própria página pede `?series=1`.
 */

import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { TOURNAMENT_DECKS } from "../../../src/lib/sim/cards/decks/tournament-decks";
import { clickHeaderButton } from "../helpers";
import {
  createRoom,
  joinRoomByCode,
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";
import { passSetup } from "./setup";

/** Where to keep a picture of every state and shape; nothing is written without it. */
const SHOTS = process.env.SERIES_SHOTS;

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
  { width: 932, height: 430 },
] as const;

const sett = TOURNAMENT_DECKS.find((deck) => deck.id === "sett-the-boss")!;

/** The Las Vegas Sett list, with a second Sett in the sideboard to show a Champion change. */
const DECK = {
  legend: sett.legend,
  champion: sett.champion,
  mainDeck: sett.mainDeck,
  runes: sett.runes,
  battlefields: sett.battlefields,
  sideboard: [
    ...sett.sideboard!.filter((entry) => entry.name !== "Rampage"),
    { name: "Sett - Brawler", count: 1 },
  ],
};

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({ env: { ONLINE_RANKED_BO3: "true" } });
  if (SHOTS !== undefined) mkdirSync(SHOTS, { recursive: true });
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

async function seriesPlayer(browser: Browser, phone: boolean): Promise<Page> {
  const context = await newAuthedContext(browser, {
    appFormat: true,
    ...(phone
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1440, height: 900 } }),
  });
  await context.routeWebSocket(/series=1/, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw)) as { type?: string; action?: string; deck?: unknown };
      if (message.type === "queue" && message.action === "join") {
        message.deck = { kind: "list", list: DECK };
      }
      server.send(JSON.stringify(message));
    });
  });
  return context.newPage();
}

/**
 * Every shape and theme of what `page` shows now: no sideways scroll, and each
 * enabled button of `root` is the one on top at its own centre.
 */
async function matrix(page: Page, name: string, root: string): Promise<void> {
  const original = page.viewportSize()!;
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const theme of ["dark", "light"] as const) {
      await page.evaluate((next) => {
        document.documentElement.setAttribute("data-theme", next);
      }, theme);
      // Long enough for the theme's colour transitions when a picture is taken.
      await page.waitForTimeout(SHOTS === undefined ? 50 : 250);
      const label = `${name}-${viewport.width}x${viewport.height}-${theme}`;
      if (SHOTS !== undefined) await page.screenshot({ path: path.join(SHOTS, `${label}.png`) });
      const problems = await page.evaluate((selector) => {
        const found: string[] = [];
        const scrolled = document.documentElement.scrollWidth - window.innerWidth;
        if (scrolled > 1) found.push(`page scrolls sideways by ${scrolled}px`);
        const host = document.querySelector(selector);
        if (host === null) return [...found, `${selector} is not on the page`];
        if (host.scrollWidth - host.clientWidth > 1) found.push(`${selector} overflows sideways`);
        for (const button of host.querySelectorAll<HTMLElement>(
          "button:not([disabled]), a[href]",
        )) {
          if (button.closest("[inert]") !== null || button.getClientRects().length === 0) continue;
          // The format of the other match type keeps its place, hidden.
          if (getComputedStyle(button).visibility === "hidden") continue;
          // A list that scrolls hides rows on purpose: bring the button in first.
          button.scrollIntoView({ block: "nearest", inline: "nearest" });
          const box = button.getBoundingClientRect();
          const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          const cut = box.bottom > window.innerHeight + 1 || box.right > window.innerWidth + 1;
          if (top === null || !button.contains(top) || cut) {
            found.push(
              `"${button.getAttribute("aria-label") ?? button.textContent}" is covered or off screen`,
            );
          }
        }
        return found;
      }, root);
      expect.soft(problems, label).toEqual([]);
    }
  }
  await page.setViewportSize(original);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
}

const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS !== undefined) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

async function playSetup(desktop: Page, phone: Page): Promise<void> {
  await passSetup(
    [
      { page: desktop, toss: "prefer-first" },
      { page: phone, toss: "prefer-first", mobile: true },
    ],
    { steps: 120 },
  );
}

const move = (page: Page, card: string, to: "sideboard" | "Main Deck") =>
  page
    .getByTestId("series-sideboard")
    .getByRole("button", { name: new RegExp(`^Move 1 ${card} to the ${to}`) })
    .click();

async function concedeGame(page: Page, phone: boolean): Promise<void> {
  await clickHeaderButton(page, phone ? "Concede game" : "Concede");
  await page.getByTestId("concede-confirm").getByRole("button", { name: "Concede game" }).click();
}

const result = (page: Page) => page.getByTestId("series-result");
const sideboard = (page: Page) => page.getByTestId("series-sideboard");

test("a best of 3 goes through sideboarding to 2–1, on a desktop and a phone", async ({
  browser,
}) => {
  test.setTimeout(420_000);
  const desktop = await seriesPlayer(browser, false);
  const phone = await seriesPlayer(browser, true);

  await Promise.all([desktop.goto("/online?mode=ranked"), phone.goto("/online?mode=ranked")]);
  await desktop.getByTestId("play-go").click();
  await expect(desktop.getByTestId("queue-status")).toBeVisible();
  await phone.getByTestId("play-go").click();
  await expect(desktop.getByTestId("match-table")).toBeVisible();
  await expect(phone.getByTestId("match-table")).toBeVisible();

  // Game 1: the desktop says which game it is; the phone table is unchanged.
  await playSetup(desktop, phone);
  await expect(desktop.getByTestId("match-series")).toHaveText("Game 1 of 3");
  await expect(phone.getByTestId("match-series")).toBeHidden();
  await expect(
    desktop.getByTestId("player-plate-you").getByRole("img", { name: "0 of 2 wins" }),
  ).toBeVisible();
  await expect(
    phone.getByTestId("player-plate-you").getByRole("img", { name: "0 of 2 wins" }),
  ).toBeHidden();

  // The Menu of the phone has the series and both concedes.
  await phone.getByTestId("match-menu-toggle").click();
  await expect(phone.getByTestId("series-menu")).toContainText("Best of 3, game 1");
  await expect(phone.getByRole("button", { name: "Concede series" })).toBeVisible();
  await shot(phone, "01-table-menu-phone");
  await phone.keyboard.press("Escape");
  await phone.getByTestId("match-menu-toggle").click({ force: true });

  await clickHeaderButton(desktop, "Concede");
  await expect(desktop.getByTestId("concede-confirm")).toContainText("or the whole series");
  await matrix(desktop, "02-concede-dialog", '[data-testid="concede-confirm"]');
  await desktop
    .getByTestId("concede-confirm")
    .getByRole("button", { name: "Concede game" })
    .click();

  // Result of game 1.
  await expect(result(desktop)).toContainText("wins game 1");
  await expect(result(phone)).toContainText("You win game 1");
  await expect(result(desktop)).toContainText("You lost, so you choose who goes first in game 2.");
  await expect(result(phone)).toContainText("lost, so they choose who goes first.");
  await expect(result(desktop).getByTestId("series-score")).toHaveText("0–1");
  await expect(result(phone).getByTestId("series-score")).toHaveText("1–0");
  await matrix(desktop, "03-result-lost", '[data-testid="series-result"]');
  await desktop.getByTestId("series-continue").click();
  await matrix(phone, "04-result-won", '[data-testid="series-result"]');
  if (await phone.getByTestId("series-continue").isVisible()) {
    await phone.getByTestId("series-continue").tap();
  }

  // Sideboard: the desktop changes its Champion and one card.
  await expect(sideboard(desktop)).toBeVisible();
  await expect(sideboard(phone)).toBeVisible();
  await expect(sideboard(desktop).getByTestId("sideboard-status")).toContainText("No swaps yet");
  await matrix(desktop, "05-sideboard", '[data-testid="series-sideboard"]');
  await move(desktop, "Decree of Strength", "Main Deck");
  await expect(sideboard(desktop).getByTestId("sideboard-status")).toContainText(
    "Take 1 card out.",
  );
  await expect(sideboard(desktop).getByRole("button", { name: "Ready" })).toBeDisabled();
  await matrix(desktop, "06-sideboard-one-too-many", '[data-testid="series-sideboard"]');
  await move(desktop, "Punch First", "sideboard");
  await sideboard(desktop).getByRole("button", { name: "Change Chosen Champion" }).click();
  await expect(desktop.getByRole("dialog", { name: "Chosen Champion" })).toBeVisible();
  await matrix(desktop, "07-champion-dialog", "dialog[open]");
  await desktop.getByRole("button", { name: /^Sett - Brawler/ }).click();
  await expect(sideboard(desktop).getByTestId("sideboard-status")).toContainText("2 swaps");

  // Zoom opens the card large and leaves it where it was.
  await sideboard(desktop).getByRole("button", { name: "View Punch First" }).first().click();
  await expect(desktop.getByRole("dialog", { name: /Punch First/ })).toBeVisible();
  await shot(desktop, "08-sideboard-zoom");
  await desktop.keyboard.press("Escape");

  await sideboard(desktop).getByRole("button", { name: "Ready" }).click();
  await expect(sideboard(desktop).getByTestId("sideboard-status")).toContainText("You’re ready.");
  await expect(sideboard(phone)).toContainText("Opponent is ready");
  await matrix(desktop, "09-sideboard-waiting", '[data-testid="series-sideboard"]');
  await sideboard(desktop).getByRole("button", { name: "Change again" }).click();
  await expect(sideboard(desktop).getByRole("button", { name: "Ready" })).toBeEnabled();
  await sideboard(desktop).getByRole("button", { name: "Ready" }).click();
  await expect(sideboard(desktop).getByRole("button", { name: "Change again" })).toBeVisible();

  // The phone swaps a card too, and reloads on the way.
  await matrix(phone, "10-sideboard-opponent-ready", '[data-testid="series-sideboard"]');
  await phone.reload();
  await expect(result(phone)).toBeVisible();
  await phone.getByTestId("series-continue").tap();
  await move(phone, "Repulse", "Main Deck");
  await move(phone, "Showstopper", "sideboard");
  await sideboard(phone).getByRole("button", { name: "Ready" }).tap();

  // Game 2: the new Champion is on the board, for both.
  await expect(desktop.getByTestId("match-series")).toHaveText("Game 2 of 3");
  await desktop.getByTestId("battlefield-pick").locator("[data-battlefield-index]").first().click();
  await phone.getByTestId("battlefield-pick").locator("[data-battlefield-index]").first().tap();
  await expect(desktop.getByTestId("turn-order-pick")).toContainText("You lost the last game.");
  await playSetup(desktop, phone);
  // A reload in the middle of a game keeps the series around the table.
  await desktop.reload();
  await phone.reload();
  await expect(desktop.getByTestId("match-series")).toHaveText("Game 2 of 3");
  for (const page of [desktop, phone]) {
    await expect(
      page
        .getByTestId("match-table")
        .getByRole("button", { name: /Sett - Brawler/ })
        .first(),
    ).toBeAttached();
  }
  await expect(
    desktop.getByTestId("player-plate-opponent").getByRole("img", { name: "1 of 2 wins" }),
  ).toBeVisible();
  await shot(desktop, "11-table-game-2-desktop");
  await shot(phone, "12-table-game-2-phone");
  await concedeGame(phone, true);

  // 1–1, and the sideboard for game 3 starts from the game 2 decks.
  await expect(result(desktop)).toContainText("You win game 2");
  await expect(result(desktop).getByTestId("series-score")).toHaveText("1–1");
  await matrix(phone, "13-result-game-2", '[data-testid="series-result"]');
  await desktop.getByTestId("series-continue").click();
  await expect(sideboard(desktop)).toBeVisible();
  const inDeck = sideboard(desktop).getByRole("button", {
    name: /^Move 1 Decree of Strength to the sideboard \(1 here\)/,
  });
  await expect(inDeck).toBeVisible();
  await expect(sideboard(desktop)).toContainText("Sett - Brawler");
  await shot(desktop, "14-sideboard-game-3-has-the-swap");
  await sideboard(desktop).getByRole("button", { name: "Keep my deck" }).click();
  if (await phone.getByTestId("series-continue").isVisible()) {
    await phone.getByTestId("series-continue").tap();
  }
  await expect(
    sideboard(phone).getByRole("button", {
      name: /^Move 1 Repulse to the sideboard \(1 here\)/,
    }),
  ).toBeVisible();
  await sideboard(phone).getByRole("button", { name: "Keep my deck" }).tap();

  // Game 3 decides it.
  await expect(desktop.getByTestId("match-series")).toHaveText("Game 3 of 3");
  await playSetup(desktop, phone);
  await concedeGame(phone, true);
  await expect(result(desktop)).toHaveAttribute("data-kind", "over");
  await expect(result(desktop)).toContainText("You win the series 2–1");
  await expect(result(phone)).toContainText("wins the series 2–1");
  for (const page of [desktop, phone]) {
    await expect(result(page).getByRole("list", { name: "Games" }).locator("li")).toHaveCount(3);
    await expect(result(page).getByRole("button", { name: "Rematch" })).toBeVisible();
  }
  await matrix(desktop, "15-series-won", '[data-testid="series-result"]');
  await matrix(phone, "16-series-lost", '[data-testid="series-result"]');

  // A reload after the last game still shows the series, not one game.
  await desktop.reload();
  await expect(result(desktop)).toHaveAttribute("data-kind", "over");
  await expect(result(desktop)).toContainText("You win the series 2–1");

  await desktop.context().close();
  await phone.context().close();
});

test("either player can give the whole series up, from a desktop or from a phone", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  for (const quitter of ["desktop", "phone"] as const) {
    const desktop = await seriesPlayer(browser, false);
    const phone = await seriesPlayer(browser, true);
    await Promise.all([desktop.goto("/online?mode=ranked"), phone.goto("/online?mode=ranked")]);
    await desktop.getByTestId("play-go").click();
    await expect(desktop.getByTestId("queue-status")).toBeVisible();
    await phone.getByTestId("play-go").click();
    await expect(desktop.getByTestId("match-table")).toBeVisible();
    await expect(phone.getByTestId("match-table")).toBeVisible();
    await playSetup(desktop, phone);

    if (quitter === "desktop") {
      // One question, one answer: the dialog already offers the game or the series.
      await clickHeaderButton(desktop, "Concede");
      await desktop
        .getByTestId("concede-confirm")
        .getByRole("button", { name: "Concede series" })
        .click();
    } else {
      await clickHeaderButton(phone, "Concede series");
      await phone
        .getByTestId("concede-series-confirm")
        .getByRole("button", { name: "Concede series" })
        .click();
    }

    const [loser, winner] = quitter === "desktop" ? [desktop, phone] : [phone, desktop];
    await expect(result(loser)).toHaveAttribute("data-kind", "over");
    await expect(result(loser)).toContainText("You conceded the series.");
    await expect(result(winner)).toContainText("You win the series");
    await expect(result(winner)).toContainText("conceded the series.");

    await desktop.context().close();
    await phone.context().close();
  }
});

test("Play says the format of each match type, and a friend room says it is a best of 3", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const desktop = await seriesPlayer(browser, false);
  const phone = await seriesPlayer(browser, true);
  const hub = '[data-testid="online-hub"]';

  // Casual: best of 3 until the player says otherwise.
  await desktop.goto("/online?mode=casual");
  await expect(desktop.getByTestId("format-caption")).toHaveText("Best of 3, about 45 min.");
  await matrix(desktop, "17-play-casual", hub);
  await desktop.getByTestId("play-type-ranked").click();
  await expect(desktop.getByText("Always in Ranked")).toBeVisible();
  await matrix(desktop, "18-play-ranked", hub);

  // Friend: no undo in a series.
  await desktop.goto("/online?view=room");
  await expect(desktop.getByTestId("online-practice")).toBeDisabled();
  await expect(desktop.getByText("Undo needs One game")).toBeVisible();
  await matrix(desktop, "19-play-friend", hub);

  await createRoom(desktop);
  await expect(desktop.getByTestId("online-lobby")).toContainText(
    "Best of 3. Send this code to your friend.",
  );
  await matrix(desktop, "20-room-waiting", '[data-testid="online-lobby"]');

  const code = (await desktop.getByTestId("online-room-code").textContent())!.trim();
  await phone.goto("/online?view=room");
  await joinRoomByCode(phone, code);
  await expect(phone.getByTestId("online-lobby")).toContainText("Your friend, best of 3");
  await expect(desktop.getByTestId("online-lobby")).toContainText("Friend, best of 3");
  await matrix(phone, "21-room-joined", '[data-testid="online-lobby"]');

  await desktop.context().close();
  await phone.context().close();
});
