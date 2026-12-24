/**
 * E2E online #1425: o resultado casual e o Ranked mostram "Watch replay"
 * levando a `/you/matches/<id>/replay`, e o card continua cabendo nas quatro
 * telas e nos dois temas, sem scroll nem texto cortado. As capturas de aceite
 * vão para `REPLAY_SHOTS_DIR` quando definido.
 */
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { clickHeaderButton } from "../helpers";
import { setOverlayTheme, OVERLAY_THEMES, OVERLAY_VIEWPORTS } from "../support/overlay-matrix";
import {
  backFromReplay,
  escapeRe,
  expectReplayScreen,
  resultScore,
} from "../support/replay-screen-1425";
import { expectResultFits, measureResult } from "../support/result-fit";
import { newAuthedContext, startOnlineFixture, type OnlineFixture, createRoom } from "./fixture";
import { concedeSeries, passSetup } from "./setup";

test.describe.configure({ mode: "serial" });
let fixture: OnlineFixture;
const SEED = 7;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

async function contextFor(browser: Browser): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  await context.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return context;
}

async function startCasual(pages: readonly [Page, Page], practice = false): Promise<void> {
  const [pageA, pageB] = pages;
  await pageA.goto(`/online?seed=${SEED}`);
  await createRoom(pageA, { name: "Ana", undo: practice });
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await expect(pageA.getByTestId("online-seat-p2")).toHaveAttribute("data-connected", "true");
  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
}

async function startRanked(pages: readonly [Page, Page]): Promise<void> {
  const [pageA, pageB] = pages;
  await Promise.all([pageA.goto("/online?mode=ranked"), pageB.goto("/online?mode=ranked")]);
  await pageA.getByTestId("play-go").click();
  await expect(pageA.getByTestId("queue-status")).toBeVisible();
  await pageB.getByTestId("play-go").click();
  for (const page of pages) {
    await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(page.getByTestId("match-table")).toBeVisible();
  }
  await passSetup(
    [
      { page: pageA, toss: "first" },
      { page: pageB, toss: "first" },
    ],
    { steps: 80 },
  );
  await expect(pageA.getByTestId("match-header")).toContainText(/Turn \d/);
  await expect(pageB.getByTestId("match-header")).toContainText(/Turn \d/);
}

async function concede(page: Page): Promise<void> {
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(page.getByTestId("game-result")).toBeVisible();
}

function replayIdOf(href: string | null): string {
  const found = /^\/you\/matches\/([^/]+)\/replay$/.exec(href ?? "");
  expect(found, `Watch replay href ${href}`).not.toBeNull();
  return found![1]!;
}

/** O replay é gravado solto depois do histórico; espera a API confirmar antes de abrir. */
async function waitReplayAvailable(page: Page, matchId: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const detail = await page.request.get(`/api/me/matches/${matchId}`);
        if (!detail.ok()) return false;
        const body = (await detail.json()) as { hasReplay?: boolean };
        return body.hasReplay === true;
      },
      { timeout: 20_000, message: `hasReplay for ${matchId}` },
    )
    .toBe(true);
  const replay = await page.request.get(`/api/me/matches/${matchId}/replay`);
  expect(replay.status(), "replay payload").toBe(200);
}

interface Card {
  readonly testId: string;
  /** Text of the replay link on it. */
  readonly replay: string;
}

const GAME_CARD: Card = { testId: "game-result", replay: "Watch replay" };
/** Ranked is a best of 3: its end lists one replay per game. */
const SERIES_CARD: Card = { testId: "series-result", replay: "Replay" };

async function matrix(
  page: Page,
  prefix: string,
  extra?: () => Promise<void>,
  card: Card = GAME_CARD,
): Promise<void> {
  const folder = process.env.REPLAY_SHOTS_DIR;
  for (const viewport of OVERLAY_VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const theme of OVERLAY_THEMES) {
      await setOverlayTheme(page, theme);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      if (extra !== undefined) await extra();
      const metrics = await measureResult(page, card.testId);
      expectResultFits(metrics, `${prefix} ${viewport.name} ${theme}`);
      expect(metrics.actions.map((action) => action.text)).toContain(card.replay);
      if (folder !== undefined) {
        await page.screenshot({
          path: `${folder}/${prefix}-${viewport.width}x${viewport.height}-${theme}.png`,
        });
      }
    }
  }
}

test("online casual result and profile open the replay and fit every screen", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const contextA = await contextFor(browser);
  const contextB = await contextFor(browser);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await startCasual([pageA, pageB]);
    await concede(pageA);
    const score = await resultScore(pageA);
    const link = pageA.getByTestId("online-watch-replay");
    await expect(link).toHaveText("Watch replay");
    await expect(link).toHaveAttribute("href", /^\/you\/matches\/[0-9a-f-]{36}\/replay$/i);
    const href = await link.getAttribute("href");
    const matchId = replayIdOf(href);
    const history = pageA.getByTestId("online-view-history");
    if (await history.isVisible().catch(() => false)) {
      const historyHref = await history.getAttribute("href");
      expect(href).toBe(`${historyHref}/replay`);
    }
    // Clica assim que o link aparece, sem esperar a API confirmar o replay: a
    // tela segura em "Preparing the replay…" se a gravação ainda estiver em curso.
    await pageA.getByTestId("online-watch-replay").click();
    await expect(pageA).toHaveURL(new RegExp(`/you/matches/${escapeRe(matchId)}/replay$`));
    await expectReplayScreen(pageA, score);

    // Volta ao resultado pela história do navegador para a matriz de imagens.
    await pageA.goBack();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageA.getByTestId("game-result")).toBeVisible({ timeout: 20_000 });
    await matrix(pageA, "online-casual");

    // Computador: do resultado de novo, e a seta volta ao perfil.
    await pageA.setViewportSize({ width: 1440, height: 900 });
    await pageA.getByTestId("online-watch-replay").click();
    await expect(pageA).toHaveURL(new RegExp(`/you/matches/${escapeRe(matchId)}/replay$`));
    await expectReplayScreen(pageA, score);
    await backFromReplay(pageA, "/you");

    // Celular: do perfil, a partida aberta abre o mesmo replay.
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.goto("/you");
    await expect(pageA.getByTestId("you")).toHaveAttribute("data-state", "ready", {
      timeout: 20_000,
    });
    const row = pageA.locator(`[data-testid="you-match"][data-match-id="${matchId}"]`).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    const toggle = row.locator("button[aria-expanded]");
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    const panel = pageA.getByTestId("you-match-panel");
    await expect(panel).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
    const profileLink = panel.getByTestId("you-watch-replay");
    await expect(profileLink).toHaveText("Watch replay");
    await expect(profileLink).toHaveAttribute("href", `/you/matches/${matchId}/replay`);
    await profileLink.click();
    await expect(pageA).toHaveURL(new RegExp(`/you/matches/${escapeRe(matchId)}/replay$`));
    await expectReplayScreen(pageA, score);
    await backFromReplay(pageA, "/you");
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("online ranked result opens the replay and fits every screen", async ({ browser }) => {
  test.setTimeout(300_000);
  const contextA = await contextFor(browser);
  const contextB = await contextFor(browser);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await startRanked([pageA, pageB]);
    await concedeSeries(pageB);
    // Desistência no turno 1 do jogo 1: ninguém pontuou.
    const score = { you: "0", opponent: "0" };
    const result = pageA.getByTestId("series-result");
    await expect(result).toHaveAttribute("data-kind", "over");
    await expect(pageA.getByTestId("ranked-result")).toHaveAttribute("data-state", "ready", {
      timeout: 20_000,
    });
    const link = result.getByRole("link", { name: "Watch replay of game 1" });
    await expect(link).toHaveAttribute("href", /^\/you\/matches\/[0-9a-f-]{36}\/replay$/i);
    const matchId = replayIdOf(await link.getAttribute("href"));
    await waitReplayAvailable(pageA, matchId);
    await matrix(pageA, "online-ranked", undefined, SERIES_CARD);
    await pageA.setViewportSize({ width: 1440, height: 900 });
    await link.click();
    await expect(pageA).toHaveURL(new RegExp(`/you/matches/${escapeRe(matchId)}/replay$`));
    await expectReplayScreen(pageA, score);
    await backFromReplay(pageA, "/you");
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("online result without history has no empty secondary cell", async ({ browser }) => {
  test.setTimeout(120_000);
  const contextA = await contextFor(browser);
  const contextB = await contextFor(browser);
  try {
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await startCasual([pageA, pageB], true);
    await concede(pageA);
    await expect(pageA.getByTestId("online-view-history")).toHaveCount(0);
    await expect(pageA.getByTestId("online-watch-replay")).toHaveCount(0);
    for (const viewport of OVERLAY_VIEWPORTS) {
      await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of OVERLAY_THEMES) {
        await setOverlayTheme(pageA, theme);
        await pageA.evaluate(() => document.fonts.ready.then(() => true));
        const metrics = await measureResult(pageA);
        expectResultFits(metrics, `online-no-history ${viewport.name} ${theme}`);
        expect(metrics.secondaryRows.map((row) => row.labels)).toEqual([["Leave room"]]);
      }
    }
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
