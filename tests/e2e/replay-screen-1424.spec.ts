import { expect, test, type Page } from "@playwright/test";
import { answerChainWindow, chainAction, startMatch } from "../../scripts/play/driver";
import { clickHeaderButton } from "./helpers";

// #1424: uma partida real contra o bot (seed fixa), jogada da mão até o fim, e o replay dela
// aberto pela rota: placar final, uma jogada no meio com a carta na mesa e a linha do registro.

async function playToTheEnd(page: Page): Promise<void> {
  const result = page.getByRole("heading", { name: /^(You win|Bot wins)$/ });
  const button = chainAction(page);
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    if (await result.isVisible()) return;
    const state = await button
      .evaluate((el) => ({
        text: el.textContent,
        locked: el.getAttribute("data-locked") === "true" || (el as HTMLButtonElement).disabled,
      }))
      .catch(() => null);
    if (state?.text === "End Turn" && !state.locked) await button.click().catch(() => {});
    else if (!(await answerChainWindow(page))) await page.waitForTimeout(100);
  }
  throw new Error("The match never ended.");
}

async function finalScore(page: Page): Promise<{ you: string; bot: string }> {
  const [you, bot] = await page.getByLabel("Final score").locator("dd").allTextContents();
  return { you: you!, bot: bot! };
}

function lastReplayId(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open("riftbound-offline");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result
            .transaction("history")
            .objectStore("history")
            .get("trainingReplays.v1");
          get.onsuccess = () => resolve((get.result as string[] | undefined)?.[0] ?? "");
          get.onerror = () => reject(get.error);
        };
      }),
  );
}

/** No celular o registro fica atrás do botão. */
async function openLog(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Match log", exact: true });
  if (await toggle.isVisible()) await toggle.click();
}

async function closeLog(page: Page): Promise<void> {
  const close = page.getByRole("button", { name: "Close the log" });
  if (await close.isVisible()) await close.click();
}

/** Celular deitado: a volta recebe o toque e dá para reconhecer as unidades. */
async function expectLandscape(page: Page): Promise<void> {
  for (const size of [
    { width: 844, height: 390 },
    { width: 932, height: 430 },
  ]) {
    await page.setViewportSize(size);
    await expectFits(page);
    const found = await page.evaluate(() => {
      const back = [...document.querySelectorAll<HTMLElement>('a[aria-label="Back to matches"]')]
        .map((link) => ({ link, box: link.getBoundingClientRect() }))
        .find(({ box }) => box.width > 0)!;
      const top = document.elementFromPoint(
        back.box.x + back.box.width / 2,
        back.box.y + back.box.height / 2,
      );
      const units = document.querySelectorAll(
        '[data-testid="replay-board"] [data-unit-row] [data-card-id]',
      );
      return {
        back: back.link.contains(top),
        units: [...units].map((unit) => {
          const box = unit.getBoundingClientRect();
          return Math.min(box.width, box.height);
        }),
      };
    });
    expect(found.back, `back arrow on top at ${size.width}`).toBe(true);
    expect(found.units.length).toBeGreaterThan(0);
    expect(Math.min(...found.units)).toBeGreaterThanOrEqual(28);
  }
}

/** Nada rola e nenhum controle do replay é menor que 44 px. */
async function expectFits(page: Page): Promise<void> {
  const problems = await page.evaluate(() => {
    const page = document.scrollingElement!;
    const found: string[] = [];
    if (page.scrollWidth > innerWidth || page.scrollHeight > innerHeight) found.push("scrolls");
    const controls = document.querySelectorAll<HTMLElement>(
      '[data-testid="replay"] :is(button, a, [role="slider"])',
    );
    for (const control of controls) {
      if (control.closest('[data-testid="replay-board"] [data-testid="table"]')) continue;
      const box = control.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      const name = control.getAttribute("aria-label") ?? control.textContent ?? "";
      if (box.width < 43.5 || box.height < 43.5) found.push(`small: ${name}`);
      // O registro rola por dentro.
      if (control.closest('[data-testid="replay-log"]')) continue;
      if (box.right > innerWidth + 1 || box.bottom > innerHeight + 1) found.push(`cut: ${name}`);
    }
    return found;
  });
  expect(problems).toEqual([]);
}

test("a match against the bot opens as a replay", async ({ page }) => {
  test.setTimeout(240_000);
  await startMatch(page, { deck: "annie", seed: 5, skipAnimation: true });
  await playToTheEnd(page);
  const score = await finalScore(page);
  await expect.poll(() => lastReplayId(page)).not.toBe("");

  await page.goto(`/play/replay/${await lastReplayId(page)}`);
  const replay = page.getByTestId("replay");
  await expect(replay).toBeVisible();
  await expectFits(page);

  // Fim: quem venceu e o placar da partida.
  await page.keyboard.press("End");
  const result = page.getByTestId("replay-result");
  await expect(result.getByTestId("replay-score-bottom")).toHaveText(score.you);
  await expect(result.getByTestId("replay-score-top")).toHaveText(score.bot);
  await expect(result.getByRole("button", { name: "Watch again" })).toBeVisible();
  await expect(result.getByRole("link", { name: "Back to matches" })).toBeVisible();
  await expectFits(page);
  await result.getByRole("button", { name: "View board" }).click();

  // Uma jogada no meio: clicar na linha leva a mesa até ela, com a carta na mesa.
  await page.keyboard.press("Home");
  await openLog(page);
  await expectFits(page);
  const row = page
    .getByTestId("replay-log")
    .getByRole("button")
    .filter({ hasText: /^Bot played / })
    .nth(3);
  const card = (await row.locator("b").first().textContent())!;
  await row.click();
  await expect(row).toHaveAttribute("aria-current", "step");
  await expect(row).toContainText(`Bot played ${card}`);
  await closeLog(page);
  const board = page.getByTestId("replay-board");
  await expect(board.locator(`[data-card-id][aria-label^="${card},"]`).first()).toBeVisible();
  await expect(page.getByTestId("replay-caption")).toContainText(card);

  const size = page.viewportSize()!;
  await expectLandscape(page);
  await page.setViewportSize(size);

  // Space toca (1,5 s por jogada a 1x) e pausa.
  const at = Number(await replay.getAttribute("data-play"));
  await page.locator("body").press(" ");
  await expect
    .poll(async () => Number(await replay.getAttribute("data-play")), { timeout: 8_000 })
    .toBeGreaterThan(at);
  await page.locator("body").press(" ");
  await expect(page.getByRole("button", { name: "Play (Space)" })).toBeVisible();

  // Escondida, a mão do bot não tem carta nenhuma na tela.
  const theirs = board.locator('[data-area="opponent-hand"]');
  await openLog(page);
  await page.getByRole("button", { name: "Opponent’s hand" }).click();
  await expect(theirs.locator("[data-card-id]")).toHaveCount(0);
  await closeLog(page);

  // Arrastar a barra muda a mesa na hora.
  const bar = page.getByTestId("replay-timeline");
  const box = (await bar.boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Number(await replay.getAttribute("data-play"))).toBeGreaterThan(5);
  await expectFits(page);
});

test("a replay that is not in this browser says so, with a way back", async ({ page }) => {
  await page.goto("/play/replay/nothing-here");
  await expect(page.getByRole("heading", { name: "No replay for this match" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to matches" })).toBeVisible();
});

test("a failed request offers Try again", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/me/matches/*/replay", (route) => {
    calls += 1;
    return route.fulfill({ status: 500, json: { error: "internal_error" } });
  });
  await page.goto("/you/matches/12345678-1234-4123-8123-123456789012/replay");
  await expect(page.getByRole("heading", { name: "Couldn't load the replay" })).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => calls).toBe(2);
  await expect(page.getByRole("link", { name: "Back to matches" })).toBeVisible();
});

test("a saved training replay still opens without internet", async ({ page, context }) => {
  // O build de E2E só liga o service worker quando pedido (como em offline.spec).
  await page.addInitScript(() => {
    (window as Window & { __RIFTBOUND_E2E_SW__?: boolean }).__RIFTBOUND_E2E_SW__ = true;
  });
  await page.goto("/practice?seed=3&vs=bot&setup=auto");
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = page.locator("header").getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect.poll(() => lastReplayId(page)).not.toBe("");
  const url = `/play/replay/${await lastReplayId(page)}`;

  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready;
    return navigator.serviceWorker.controller !== null;
  });
  await page.goto(url);
  await expect(page.getByTestId("replay")).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId("replay")).toBeVisible();
});
