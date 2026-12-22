/**
 * E2E #1241: a revanche Ranked não pode herdar o resultado da partida
 * anterior. Dois contextos reais autenticados, fila Ranked, setup e concessão
 * pela UI; o frame `rankedResult` da segunda partida é retido no roteador do
 * primeiro jogador para observar o painel enquanto o resultado ainda não chegou.
 */
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { AUTH_STATE_PATHS } from "../support/auth-state";
import { clickHeaderButton } from "../helpers";
import { newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";
import { passSetup } from "./setup";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

function parseRating(text: string | null): number {
  return Number((text ?? "").replace(/[^\d-]/g, ""));
}

function signedDelta(text: string): number {
  return Number(
    text
      .replace(/\u2212/g, "-")
      .replace(/\+/g, "")
      .trim(),
  );
}

async function playerContext(browser: Browser, storageState: string): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, {
    storageState,
    viewport: { width: 1440, height: 900 },
  });
  await context.addInitScript((wsUrl) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
  return context;
}

async function pairRanked(pageA: Page, pageB: Page): Promise<void> {
  await Promise.all([pageA.goto("/online?mode=ranked"), pageB.goto("/online?mode=ranked")]);
  await pageA.getByTestId("quick-match").click();
  await expect(pageA.getByTestId("queue-status")).toBeVisible();
  await pageB.getByTestId("quick-match").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  await expect(pageB).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
}

async function passRankedSetup(pageA: Page, pageB: Page): Promise<void> {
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
}

interface ResultReading {
  readonly previous: number;
  readonly after: number;
  readonly deltaText: string;
}

async function waitReadyResult(page: Page): Promise<ResultReading> {
  const result = page.getByTestId("ranked-result");
  await expect(result).toBeVisible({ timeout: 15_000 });
  await expect(result).toHaveAttribute("data-state", "ready", { timeout: 15_000 });
  const previous = parseRating(await page.getByTestId("ranked-result-previous").textContent());
  const deltaText = ((await page.getByTestId("ranked-result-delta").textContent()) ?? "").trim();
  const after = previous + signedDelta(deltaText);
  await expect(page.getByTestId("ranked-result-rating")).toHaveText(String(after), {
    timeout: 5_000,
  });
  return { previous, after, deltaText };
}

test("ranked rematch clears the previous rating until the new result arrives", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const contextA = await playerContext(browser, AUTH_STATE_PATHS[7]!);
  const contextB = await playerContext(browser, AUTH_STATE_PATHS[8]!);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  let delayRankedResult = false;
  const held: Array<() => void> = [];
  const frames: Record<string, unknown>[] = [];
  await pageA.routeWebSocket(
    (url) => url.pathname === "/ws",
    (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((message) => server.send(message));
      server.onMessage((message) => {
        const text = typeof message === "string" ? message : message.toString("utf8");
        try {
          const parsed: unknown = JSON.parse(text);
          if (typeof parsed === "object" && parsed !== null) {
            frames.push(parsed as Record<string, unknown>);
          }
        } catch {
          // ignore non-JSON frames
        }
        if (delayRankedResult && text.includes('"type":"rankedResult"')) {
          held.push(() => ws.send(text));
          return;
        }
        ws.send(message);
      });
    },
  );

  try {
    await pairRanked(pageA, pageB);
    await passRankedSetup(pageA, pageB);
    const firstStart = frames.filter((frame) => frame.type === "matchStart").at(-1) as
      { snapshot?: { matchId?: string } } | undefined;
    const firstMatchId = firstStart?.snapshot?.matchId;
    expect(firstMatchId).toBeTruthy();

    await concede(pageA);
    await expect(pageA.getByTestId("game-result")).toBeVisible();
    await expect(pageB.getByTestId("game-result")).toBeVisible();
    await pageA.waitForTimeout(900);
    const firstA = await waitReadyResult(pageA);
    const firstB = await waitReadyResult(pageB);
    expect(firstA.previous).not.toBe(firstA.after);
    await testInfo.attach("match1-result", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    // Both seats vote for a rematch and reach the setup of the new match.
    await pageA.getByTestId("online-rematch").click();
    await pageB.getByTestId("online-rematch").click();
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible({ timeout: 15_000 });
    await expect(pageB.getByTestId("battlefield-pick")).toBeVisible({ timeout: 15_000 });

    const rematchStart = frames.filter((frame) => frame.type === "matchStart").at(-1) as
      | {
          snapshot?: {
            matchId?: string;
            rankedResult?: unknown;
            rankedResultError?: unknown;
          };
        }
      | undefined;
    expect(rematchStart?.snapshot?.matchId).toBeTruthy();
    expect(rematchStart?.snapshot?.matchId).not.toBe(firstMatchId);
    expect(rematchStart?.snapshot?.rankedResult).toBeUndefined();
    expect(rematchStart?.snapshot?.rankedResultError).toBeUndefined();

    // Hold the second match's rankedResult so the loading panel is observable.
    delayRankedResult = true;
    await passRankedSetup(pageA, pageB);
    await concede(pageA);
    await expect(pageA.getByTestId("game-result")).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => held.length, { timeout: 10_000 }).toBeGreaterThan(0);

    const rankedPanel = pageA.getByTestId("ranked-result");
    await expect(rankedPanel).toHaveAttribute("data-state", "loading");
    await expect(pageA.getByTestId("ranked-result-previous")).toHaveCount(0);
    await expect(rankedPanel).not.toContainText(String(firstA.previous));
    await expect(rankedPanel).not.toContainText(String(firstA.after));
    await testInfo.attach("rematch-loading-result", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });

    for (const deliver of held.splice(0)) deliver();
    const secondA = await waitReadyResult(pageA);
    expect(secondA.previous, "new result starts from the rating after match 1").toBe(firstA.after);
    expect(secondA.previous).not.toBe(firstA.previous);
    expect(secondA.after).toBeLessThan(secondA.previous);
    const secondB = await waitReadyResult(pageB);
    expect(secondB.previous, "opponent starts from its rating after match 1").toBe(firstB.after);
    await testInfo.attach("rematch-fresh-result", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
