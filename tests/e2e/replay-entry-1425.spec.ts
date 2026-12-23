/**
 * E2E #1425: entradas do "Watch replay" (resultado do bot, histórico do Play e
 * partida aberta no perfil). A tela do replay é a #1424; aqui se confere o
 * destino do link e, na matriz visual, que o resultado cabe nas quatro telas
 * e nos dois temas com alvos de 44 px e sem texto cortado.
 */
import { expect, test, type Page } from "@playwright/test";
import { answerChainWindow, chainAction, startMatch } from "../../scripts/play/driver";
import { clickHeaderButton } from "./helpers";
import { setOverlayTheme, OVERLAY_THEMES, OVERLAY_VIEWPORTS } from "./support/overlay-matrix";
import {
  backFromReplay,
  escapeRe,
  expectReplayScreen,
  resultScore,
} from "./support/replay-screen-1425";
import { expectResultFits, measureResult } from "./support/result-fit";
import { mockYou, WORLDS } from "./support/you-fixtures";

/** Joga uma partida real contra o bot (seed fixa) até a tela de resultado. */
async function playBotToResult(page: Page): Promise<void> {
  await startMatch(page, { deck: "annie", seed: 5, skipAnimation: true });
  const result = page.getByRole("heading", { name: /^(You win|Bot wins)$/ });
  const button = chainAction(page);
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    if (await result.isVisible()) {
      await expect(page.getByTestId("game-result")).toBeVisible();
      return;
    }
    const state = await button
      .evaluate((el) => ({
        text: el.textContent,
        locked: el.getAttribute("data-locked") === "true" || (el as HTMLButtonElement).disabled,
      }))
      .catch(() => null);
    if (state?.text === "End Turn" && !state.locked) await button.click().catch(() => {});
    else if (!(await answerChainWindow(page))) await page.waitForTimeout(100);
  }
  throw new Error("The bot match never ended.");
}

async function finishBotMatch(page: Page, seed = 3): Promise<void> {
  await page.goto(`/practice?seed=${seed}&vs=bot&setup=auto`);
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = page.locator("header").getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(page.getByTestId("game-result")).toBeVisible();
}

async function storedReplayKey(page: Page, id: string): Promise<boolean> {
  return page.evaluate(
    (key) =>
      new Promise<boolean>((resolve, reject) => {
        const open = indexedDB.open("riftbound-offline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const store = open.result.transaction("history", "readonly").objectStore("history");
          const request = store.get(key);
          request.onsuccess = () => resolve(request.result !== undefined);
          request.onerror = () => reject(request.error);
        };
      }),
    `trainingReplay.${id}`,
  );
}

async function historyOf(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open("riftbound-offline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const store = open.result.transaction("history", "readonly").objectStore("history");
          const request = store.get("trainingReplays.v1");
          request.onsuccess = () => resolve((request.result as string[] | undefined) ?? []);
          request.onerror = () => reject(request.error);
        };
      }),
  );
}

const VIEWPORTS = OVERLAY_VIEWPORTS;

test("the bot result and Play history open the saved replay and its back arrow lands on Play", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await playBotToResult(page);
  const score = await resultScore(page);
  const result = page.getByTestId("game-result");
  const link = result.getByTestId("training-watch-replay");
  await expect(link).toBeVisible({ timeout: 30_000 });
  const results = await page.evaluate(
    () =>
      JSON.parse(window.localStorage.getItem("riftbound.practice.results") ?? "[]") as {
        readonly id: string;
      }[],
  );
  const id = results[0]!.id;
  await expect(link).toHaveText("Watch replay");
  await expect(link).toHaveAttribute("href", `/play/replay/${encodeURIComponent(id)}`);
  expect(await storedReplayKey(page, id)).toBe(true);
  expect(await historyOf(page)).toContain(id);
  // Fica logo depois do botão principal, antes dos outros secundários.
  const secondary = result.getByTestId("result-secondary").locator("> *");
  await expect(secondary.first()).toHaveAttribute("data-testid", "training-watch-replay");
  await expect(result.getByTestId("training-replay-placeholder")).toHaveCount(0);

  // Clica no resultado e vê a tela do replay com o placar final.
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/play/replay/${escapeRe(id)}$`));
  await expectReplayScreen(page, score);
  await backFromReplay(page, "/play");

  // O mesmo a partir do histórico em Play.
  await page.getByTestId("play-history").click();
  const recent = page.getByTestId("recent-match").first();
  const historyLink = recent.getByTestId("recent-watch-replay");
  await expect(historyLink).toHaveText("Watch replay");
  await expect(historyLink).toHaveAttribute("href", `/play/replay/${encodeURIComponent(id)}`);
  // Rematch continua ao lado.
  await expect(recent.locator("a", { hasText: "Rematch" })).toBeVisible();
  await historyLink.click();
  await expect(page).toHaveURL(new RegExp(`/play/replay/${escapeRe(id)}$`));
  await expectReplayScreen(page, score);
  await backFromReplay(page, "/play");

  // Remover o resultado apaga o replay e o botão some.
  await page.getByTestId("play-history").click();
  const cleanup = page.getByTestId("recent-match").first();
  await cleanup.locator('button[aria-label^="Delete match"]').click();
  await expect(page.getByTestId("recent-watch-replay")).toHaveCount(0);
  await expect
    .poll(async () =>
      page.evaluate(
        (key) =>
          new Promise<boolean>((resolve, reject) => {
            const open = indexedDB.open("riftbound-offline");
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const store = open.result.transaction("history", "readonly").objectStore("history");
              const request = store.get(key);
              request.onsuccess = () => resolve(request.result === undefined);
              request.onerror = () => reject(request.error);
            };
          }),
        `trainingReplay.${id}`,
      ),
    )
    .toBe(true);
});

test("the opened profile match shows Watch replay only when hasReplay is true", async ({
  page,
}) => {
  const base = WORLDS.full();
  const withReplay = { ...base.matches[0]!, hasReplay: true };
  const withoutReplay = { ...base.matches[1]!, hasReplay: false };
  const world = {
    ...base,
    matches: [withReplay, withoutReplay, ...base.matches.slice(2)],
  };
  await mockYou(page, world);
  await page.goto("/you");
  await expect(page.getByTestId("you")).toHaveAttribute("data-state", "ready");
  const rows = page.getByTestId("you-match");

  await rows.nth(0).locator("button[aria-expanded]").click();
  const panel = page.getByTestId("you-match-panel");
  await expect(panel).toContainText("Opening hand");
  const link = panel.getByTestId("you-watch-replay");
  await expect(link).toHaveText("Watch replay");
  await expect(link).toHaveAttribute("href", `/you/matches/${withReplay.matchId}/replay`);

  await rows.nth(1).locator("button[aria-expanded]").click();
  await expect(page.getByTestId("you-match-panel")).toContainText("Opening hand");
  await expect(page.getByTestId("you-watch-replay")).toHaveCount(0);

  await page.goto(`/you/matches/${withReplay.matchId}`);
  await expect(page.getByTestId("you-match-panel")).toContainText("Opening hand");
  await expect(page.getByTestId("you-watch-replay")).toHaveText("Watch replay");
  await expect(page.getByTestId("you-watch-replay")).toHaveAttribute(
    "href",
    `/you/matches/${withReplay.matchId}/replay`,
  );
});

test("the bot result with Watch replay fits every viewport and theme", async ({ page }) => {
  test.setTimeout(180_000);
  await finishBotMatch(page);
  const result = page.getByTestId("game-result");
  await expect(result.getByTestId("training-watch-replay")).toBeVisible({ timeout: 10_000 });
  const folder = process.env.REPLAY_SHOTS_DIR;
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const theme of OVERLAY_THEMES) {
      await setOverlayTheme(page, theme);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const metrics = await measureResult(page);
      expectResultFits(metrics, `bot ${viewport.name} ${theme}`);
      const actions = metrics.actions.map((action) => action.text);
      expect(actions).toContain("Watch replay");
      if (folder !== undefined) {
        await page.screenshot({
          path: `${folder}/bot-${viewport.width}x${viewport.height}-${theme}.png`,
        });
      }
    }
  }
});
