/**
 * E2E #1242: reconexão automática na tela de resultado não pode perder o
 * aviso de revanche pendente. Dois contextos reais, sala privada com seed 7,
 * A concede e vota Rematch; o frame `rematch` para B é engolido e o socket
 * de B cai, então o cliente reconecta e o `welcome` no mesmo seq precisa
 * reaplicar o voto pendente.
 */
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type WebSocketRoute,
} from "@playwright/test";
import { AUTH_STATE_PATHS } from "../support/auth-state";
import { clickHeaderButton } from "../helpers";
import {
  newAuthedContext,
  openPrivateRoom,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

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

async function createAndJoin(p1: Page, p2: Page): Promise<string> {
  await p1.goto("/online?seed=7");
  await openPrivateRoom(p1);
  await p1.getByTestId("online-create-name").fill("Ana");
  await p1.getByTestId("online-create").click();
  await expect(p1).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await p1.getByTestId("online-room-code").textContent())!.trim();
  await p2.goto(`/online/room/${code}`);
  await expect(p2.getByTestId("online-lobby")).toBeVisible();
  return code;
}

async function readyBoth(p1: Page, p2: Page): Promise<void> {
  await p1.getByTestId("online-ready").click();
  await p2.getByTestId("online-ready").click();
  await expect(p1.getByTestId("match-table")).toBeVisible({ timeout: 10_000 });
  await expect(p2.getByTestId("match-table")).toBeVisible({ timeout: 10_000 });
  for (const page of [p1, p2]) {
    const enter = page.getByTestId("match-found-enter");
    if (await enter.isVisible().catch(() => false)) await enter.click().catch(() => {});
  }
}

test("auto-reconnect on the result applies the pending rematch vote from welcome", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const contextA = await playerContext(browser, AUTH_STATE_PATHS[5]!);
  const contextB = await playerContext(browser, AUTH_STATE_PATHS[6]!);
  const p1 = await contextA.newPage();
  const p2 = await contextB.newPage();

  let swallowRematch = false;
  let connections = 0;
  const p2Frames: string[] = [];
  await p2.routeWebSocket(
    (url) => url.pathname === "/ws",
    (ws: WebSocketRoute) => {
      connections += 1;
      const server = ws.connectToServer();
      ws.onMessage((message) => server.send(message));
      server.onMessage((message) => {
        const text = typeof message === "string" ? message : message.toString("utf8");
        p2Frames.push(text);
        if (swallowRematch && text.includes('"type":"rematch"')) {
          swallowRematch = false;
          // The rematch frame is lost and the socket drops on the same flaky network.
          ws.close({ code: 1011, reason: "network" });
          return;
        }
        ws.send(message);
      });
    },
  );

  try {
    await createAndJoin(p1, p2);
    await readyBoth(p1, p2);
    await clickHeaderButton(p1, "Concede");
    await p1.getByRole("button", { name: "Concede game" }).click();
    await expect(p1.getByTestId("game-result")).toBeVisible({ timeout: 10_000 });
    await expect(p2.getByTestId("game-result")).toBeVisible({ timeout: 10_000 });
    await expect(p2.getByTestId("online-rematch")).toBeEnabled();

    const before = connections;
    swallowRematch = true;
    await p1.getByTestId("online-rematch").click();
    await expect(p1.getByTestId("online-rematch")).toHaveText("Waiting for Opponent…");
    await expect.poll(() => connections, { timeout: 10_000 }).toBeGreaterThan(before);

    await expect
      .poll(
        () => {
          const welcome = [...p2Frames]
            .reverse()
            .find((frame) => frame.includes('"type":"welcome"'));
          return welcome?.match(/"rematch":\{[^}]*\}/)?.[0] ?? null;
        },
        { timeout: 10_000 },
      )
      .toContain('"votes":["p1"]');

    const hint = p2.getByTestId("online-rematch-hint");
    await expect(hint).toBeVisible({ timeout: 10_000 });
    await expect(hint).toHaveText("Opponent wants a rematch.");
    await expect(hint).toHaveCount(1);
    const rematch = p2.getByTestId("online-rematch");
    await expect(rematch).toBeEnabled();
    await expect(rematch).toHaveText("Rematch");
    await expect(rematch).toHaveCount(1);
    await testInfo.attach("p2-reconnected-rematch-hint", {
      body: await p2.screenshot(),
      contentType: "image/png",
    });

    // The pending vote is usable: P2's click finishes the rematch and opens setup.
    await rematch.click();
    await expect(p1.getByTestId("battlefield-pick")).toBeVisible({ timeout: 15_000 });
    await expect(p2.getByTestId("battlefield-pick")).toBeVisible({ timeout: 15_000 });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
