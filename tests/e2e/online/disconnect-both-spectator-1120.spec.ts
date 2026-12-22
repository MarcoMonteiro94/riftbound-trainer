/**
 * E2E do #1120: com os dois assentos desconectados durante a partida, o
 * resultado depois do grace não pode depender de existir um espectador. Dois
 * browsers jogam via UI (Annie × Garen, seed 7, setup interativo); os dois
 * fecham as abas e, passado o grace, reabrem a sala pelo token: sem e com um
 * terceiro contexto em `/online/watch/<code>`, `match-table` volta em setup,
 * `data-seq=0`, `battlefield-pick` visível e nenhum `game-result` — o
 * espectador nunca faz um assento ausente conceder quando o outro também está
 * ausente.
 */

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { newAuthedContext, startOnlineFixture, openPrivateRoom, selectLobbyDeck } from "./fixture";

test.use({
  video: "on-first-retry",
  trace: "on-first-retry",
  screenshot: "only-on-failure",
});

const SEED = 7;

interface ScenarioObservation {
  readonly p1Status: string | null;
  readonly p1Seq: string | null;
  readonly p2Status: string | null;
  readonly p2Seq: string | null;
  readonly p1ResultCount: number;
  readonly p2ResultCount: number;
  readonly p1BattlefieldPick: boolean;
  readonly p2BattlefieldPick: boolean;
  readonly watchStatus: string | null;
  readonly watchSeq: string | null;
  readonly watchResultCount: number;
}

async function authedContext(
  browser: Browser,
  wsUrl: string,
  options: BrowserContextOptions = {},
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, options);
  await context.addInitScript((url: string) => {
    (window as Window & { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ = url;
  }, wsUrl);
  return context;
}

async function startSetupMatch(
  browser: Browser,
  wsUrl: string,
  withSpectator: boolean,
  options: BrowserContextOptions = {},
): Promise<{
  readonly contextA: BrowserContext;
  readonly contextB: BrowserContext;
  readonly pageA: Page;
  readonly pageB: Page;
  readonly spectator: { readonly context: BrowserContext; readonly page: Page } | null;
  readonly code: string;
}> {
  const contextA = await authedContext(browser, wsUrl, options);
  const contextB = await authedContext(browser, wsUrl, options);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  await selectLobbyDeck(pageA, "starter:annie");

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await selectLobbyDeck(pageB, "starter:garen");

  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-status", "setup");
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();

  let spectator: { readonly context: BrowserContext; readonly page: Page } | null = null;
  if (withSpectator) {
    const contextC = await authedContext(browser, wsUrl, options);
    const pageC = await contextC.newPage();
    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute("data-status", "setup");
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute("data-seq", "0");
    spectator = { context: contextC, page: pageC };
  }
  return { contextA, contextB, pageA, pageB, spectator, code };
}

async function runScenario(
  browser: Browser,
  wsUrl: string,
  withSpectator: boolean,
  testInfo: TestInfo,
): Promise<ScenarioObservation> {
  const started = await startSetupMatch(browser, wsUrl, withSpectator);
  const { contextA, contextB, pageA, pageB, spectator, code } = started;
  const label = withSpectator ? "with-spectator" : "no-spectator";
  try {
    await Promise.all([pageA.close(), pageB.close()]);
    // Grace is 2 s in the fixture; wait well past it with no seat connected.
    await new Promise((resolve) => setTimeout(resolve, 3_500));

    let watchStatus: string | null = null;
    let watchSeq: string | null = null;
    let watchResultCount = 0;
    if (spectator !== null) {
      // The spectator may be dropped and reconnected while the room is idle,
      // but it must still see the live setup match and never a result.
      await expect(spectator.page.getByTestId("spectator-table")).toBeVisible({ timeout: 10_000 });
      watchStatus = await spectator.page.getByTestId("online-watch").getAttribute("data-status");
      watchSeq = await spectator.page.getByTestId("online-watch").getAttribute("data-seq");
      watchResultCount = await spectator.page.getByTestId("watch-result").count();
      expect(watchStatus).toBe("setup");
      expect(watchSeq).toBe("0");
      expect(watchResultCount).toBe(0);
      await testInfo.attach(`watch-after-grace-${label}`, {
        body: await spectator.page.screenshot(),
        contentType: "image/png",
      });
    }

    const pageA2 = await contextA.newPage();
    const pageB2 = await contextB.newPage();
    await pageA2.goto(`/online/room/${code}`);
    await pageB2.goto(`/online/room/${code}`);
    await expect(pageA2.getByTestId("match-table")).toBeVisible();
    await expect(pageB2.getByTestId("match-table")).toBeVisible();
    await expect(pageA2.getByTestId("match-table")).toHaveAttribute("data-status", "setup");
    await expect(pageA2.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-status", "setup");
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
    await expect(pageA2.getByTestId("battlefield-pick")).toBeVisible();
    await expect(pageB2.getByTestId("battlefield-pick")).toBeVisible();
    await expect(pageA2.getByTestId("game-result")).toHaveCount(0);
    await expect(pageB2.getByTestId("game-result")).toHaveCount(0);

    const observation: ScenarioObservation = {
      p1Status: await pageA2.getByTestId("match-table").getAttribute("data-status"),
      p1Seq: await pageA2.getByTestId("match-table").getAttribute("data-seq"),
      p2Status: await pageB2.getByTestId("match-table").getAttribute("data-status"),
      p2Seq: await pageB2.getByTestId("match-table").getAttribute("data-seq"),
      p1ResultCount: await pageA2.getByTestId("game-result").count(),
      p2ResultCount: await pageB2.getByTestId("game-result").count(),
      p1BattlefieldPick: await pageA2.getByTestId("battlefield-pick").isVisible(),
      p2BattlefieldPick: await pageB2.getByTestId("battlefield-pick").isVisible(),
      watchStatus,
      watchSeq,
      watchResultCount,
    };
    await testInfo.attach(`resumed-${label}`, {
      body: await pageA2.screenshot(),
      contentType: "image/png",
    });
    await pageA2.close();
    await pageB2.close();
    return observation;
  } finally {
    await spectator?.context.close().catch(() => undefined);
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
  }
}

test("both seats disconnecting give the same setup result after grace with and without a spectator", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const fixture = await startOnlineFixture({
    env: { ONLINE_DISCONNECT_GRACE_MS: "2000", ONLINE_ACTION_TIMEOUT_MS: "300000" },
  });
  try {
    const withoutSpectator = await runScenario(browser, fixture.wsUrl, false, testInfo);
    const withSpectator = await runScenario(browser, fixture.wsUrl, true, testInfo);

    expect(withoutSpectator).toEqual({
      p1Status: "setup",
      p1Seq: "0",
      p2Status: "setup",
      p2Seq: "0",
      p1ResultCount: 0,
      p2ResultCount: 0,
      p1BattlefieldPick: true,
      p2BattlefieldPick: true,
      watchStatus: null,
      watchSeq: null,
      watchResultCount: 0,
    });
    expect(withSpectator).toEqual({
      ...withoutSpectator,
      watchStatus: "setup",
      watchSeq: "0",
    });
  } finally {
    await fixture.stop();
  }
});
