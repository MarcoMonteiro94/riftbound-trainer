/**
 * E2E #1425: entradas do "Watch replay" (resultado do bot, histórico do Play e
 * partida aberta no perfil). A tela do replay é a #1424; aqui se confere o
 * destino do link e, na matriz visual, que o resultado cabe nas quatro telas
 * e nos dois temas com alvos de 44 px e sem texto cortado.
 */
import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton } from "./helpers";
import { setOverlayTheme, OVERLAY_THEMES, OVERLAY_VIEWPORTS } from "./support/overlay-matrix";
import { expectResultFits, measureResult } from "./support/result-fit";
import { mockYou, WORLDS } from "./support/you-fixtures";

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

test("a finished bot match gets Watch replay only after its replay is saved, and Play lists it", async ({
  page,
}) => {
  await finishBotMatch(page);
  const result = page.getByTestId("game-result");
  const link = result.getByTestId("training-watch-replay");
  await expect(link).toBeVisible({ timeout: 10_000 });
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

  await page.goto("/play");
  await page.getByTestId("play-history").click();
  const recent = page.getByTestId("recent-match").first();
  const historyLink = recent.getByTestId("recent-watch-replay");
  await expect(historyLink).toHaveText("Watch replay");
  await expect(historyLink).toHaveAttribute("href", `/play/replay/${encodeURIComponent(id)}`);
  // Rematch continua ao lado; remover o resultado apaga o replay e o botão.
  await expect(recent.locator("a", { hasText: "Rematch" })).toBeVisible();
  await recent.locator('button[aria-label^="Delete match"]').click();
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
