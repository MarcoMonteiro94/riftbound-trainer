import { expect, test, type Page } from "@playwright/test";
import { answerChainWindow } from "../../scripts/play/driver";
import { openSetup } from "./helpers";

// Bot speed (#276): the Skip animation toggle lives in the bot status (visible
// on the board without opening Practice), persists across reloads/rematches,
// makes the bot hand the turn back in under 2 s, and a bot failure offers
// a working Retry. Desktop and mobile projects.

const table = (page: Page) => page.getByTestId("match-table");
const header = (page: Page) => page.locator("header");
const action = (page: Page) => page.getByTestId("chain-action");
const botStatus = (page: Page) => page.getByTestId("bot-status");
const speedToggle = (page: Page) => page.getByTestId("bot-speed-toggle");

async function openGame(page: Page) {
  await page.goto("/practice?seed=1&vs=bot&setup=auto");
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = header(page).getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
}

async function endTurn(page: Page, expectOpponentTurn = true) {
  await action(page).click();
  // Annie - Dark Child's end-of-turn trigger passes by itself (#641).
  if (expectOpponentTurn) {
    await expect(header(page).getByText(/Bot's turn/)).toBeVisible();
  }
}

async function waitForMyTurn(page: Page, deadlineMs = 30_000) {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    const mine = await header(page)
      .getByText(/Your turn · Main/)
      .isVisible();
    const button = action(page);
    if (mine && (await button.isEnabled()) && (await button.textContent()) === "End Turn") return;
    if (!mine) {
      const clicked = await answerChainWindow(page);
      if (!clicked) await page.waitForTimeout(50);
    } else await page.waitForTimeout(50);
  }
  throw new Error("The bot never handed the turn back.");
}

test("the speed toggle is visible and focusable in the first viewport during the bot's turn", async ({
  page,
}) => {
  await openGame(page);
  await endTurn(page);
  const toggle = botStatus(page).getByLabel("Skip animation");
  await expect(toggle).toBeVisible();
  await toggle.focus();
  await expect(toggle).toBeFocused();
  const box = (await toggle.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
});

test("Skip animation persists across reload and rematch", async ({ page }) => {
  await openGame(page);
  const toggle = speedToggle(page);
  await toggle.check();
  expect(await page.evaluate(() => localStorage.getItem("riftbound.skipBotAnimation"))).toBe(
    "true",
  );
  await page.reload();
  await expect(table(page)).toBeVisible();
  await expect(speedToggle(page)).toBeChecked();
  await openSetup(page);
  await page.getByRole("button", { name: "Replay same shuffle" }).click();
  await page.getByRole("button", { name: "Abandon match" }).click();
  await expect(table(page)).toBeVisible();
  await expect(speedToggle(page)).toBeChecked();
});

test("with Skip animation on, End Turn returns to the human's turn in under 2 s", async ({
  page,
}) => {
  await openGame(page);
  await speedToggle(page).check();
  const started = Date.now();
  await endTurn(page, false);
  await waitForMyTurn(page, 10_000);
  expect(Date.now() - started).toBeLessThan(2_000);
});

test("a slow worker shows a countdown and falls back to the heuristic move", async ({ page }) => {
  // Swallow the first choose message: the worker never answers, so the runner's
  // time cap must fire, show the countdown and play the heuristic candidate.
  await page.addInitScript(() => {
    const RealWorker = window.Worker;
    let swallowed = false;
    class SlowFirstWorker {
      private inner: Worker;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: { message?: string }) => void) | null = null;
      constructor(url: string | URL, options?: WorkerOptions) {
        this.inner = new RealWorker(url, options);
        this.inner.onmessage = (event) => this.onmessage?.(event);
        this.inner.onerror = (event) => this.onerror?.({ message: (event as ErrorEvent).message });
      }
      postMessage(message: unknown) {
        if (
          !swallowed &&
          typeof message === "object" &&
          message !== null &&
          (message as { type?: string }).type === "choose"
        ) {
          swallowed = true;
          return;
        }
        this.inner.postMessage(message);
      }
      terminate() {
        this.inner.terminate();
      }
    }
    window.Worker = SlowFirstWorker as unknown as typeof Worker;
  });
  await page.goto("/practice?scenario=opponent-turn&vs=bot&level=facil");
  await expect(table(page)).toBeVisible();
  const countdown = page.getByTestId("bot-countdown");
  await expect(countdown).toBeVisible({ timeout: 3_000 });
  await expect(countdown).toContainText(/\d+s/);
  const initial = await countdown.textContent();
  await page.waitForTimeout(1_200);
  await expect(countdown).not.toHaveText(initial ?? "");
  await expect(botStatus(page)).toHaveAttribute("data-thinking", "false", { timeout: 12_000 });
  await expect(header(page).getByText(/Your turn · Main/)).toBeVisible({ timeout: 12_000 });
});

test("a bot failure shows Retry bot turn and Retry resumes the match", async ({ page }) => {
  // Fail the first bot Worker's choice, then delegate to the real worker.
  await page.addInitScript(() => {
    const RealWorker = window.Worker;
    let failedOnce = false;
    class FlakyWorker {
      private inner: Worker | null = null;
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: { message?: string }) => void) | null = null;
      constructor(url: string | URL, options?: WorkerOptions) {
        if (failedOnce) {
          this.inner = new RealWorker(url, options);
          this.inner.onmessage = (event) => this.onmessage?.(event);
          this.inner.onerror = (event) =>
            this.onerror?.({ message: (event as ErrorEvent).message });
        }
      }
      postMessage(message: unknown) {
        if (this.inner) return this.inner.postMessage(message);
        if (
          !failedOnce &&
          typeof message === "object" &&
          message !== null &&
          (message as { type?: string }).type === "choose"
        ) {
          failedOnce = true;
          setTimeout(() => this.onerror?.({ message: "Simulated bot failure" }), 0);
        }
      }
      terminate() {
        this.inner?.terminate();
      }
    }
    window.Worker = FlakyWorker as unknown as typeof Worker;
  });
  await page.goto("/practice?scenario=opponent-turn&vs=bot");
  await expect(table(page)).toBeVisible();
  const alert = botStatus(page).getByRole("alert");
  await expect(alert).toContainText("The bot couldn't play");
  const retry = page.getByTestId("bot-retry");
  await expect(retry).toHaveText("Retry bot turn");
  await retry.click();
  await expect(botStatus(page).getByRole("alert")).toHaveCount(0);
  await expect(header(page).getByText(/Your turn · Main/)).toBeVisible({
    timeout: 12_000,
  });
});
