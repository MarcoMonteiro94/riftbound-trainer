/**
 * E2E #1243: trocar de conta na mesma aba não pode fazer o assento online herdar o
 * nome escolhido pela conta anterior. A cria sala (grava o nome em sessionStorage),
 * os cookies da aba passam para B, e ao entrar pelo link numa sala com vaga o
 * assento p2 mostra o nome da conta B, não o de A.
 */

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { AUTH_STATE_PATH, AUTH_STATE_PATHS } from "../support/auth-state";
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

async function accountContext(browser: Browser, storageState: string): Promise<BrowserContext> {
  return newAuthedContext(browser, {
    storageState,
    viewport: { width: 1440, height: 900 },
  });
}

async function addWsOverride(context: BrowserContext): Promise<void> {
  await context.addInitScript((wsUrl: string) => {
    (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
      wsUrl;
  }, fixture.wsUrl);
}

async function authCookies(context: BrowserContext) {
  return (await context.cookies()).filter(
    (cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"),
  );
}

async function createRoom(page: Page): Promise<string> {
  await page.goto("/online");
  await expect(page.getByTestId("online-hub")).toBeVisible();
  await openPrivateRoom(page);
  await page.getByTestId("online-create").click();
  await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  await expect(page.getByTestId("online-lobby")).toBeVisible();
  return (await page.getByTestId("online-room-code").textContent())!.trim();
}

test("account switch in the same tab does not reuse the previous account's online name (#1243)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  // A = player@riftbound.gg ("Player One"), B = e2e1 ("E2E Player 1"), C = e2e2 ("E2E Player 2").
  const contextA = await accountContext(browser, AUTH_STATE_PATH);
  const contextB = await accountContext(browser, AUTH_STATE_PATHS[1]!);
  const contextC = await accountContext(browser, AUTH_STATE_PATHS[2]!);
  await Promise.all([addWsOverride(contextA), addWsOverride(contextB), addWsOverride(contextC)]);
  try {
    const pageA = await contextA.newPage();
    const pageC = await contextC.newPage();

    await pageA.goto("/online?view=room");
    await expect(pageA.getByTestId("account-name")).toHaveText("Player One");
    await openPrivateRoom(pageA);
    await expect(pageA.getByTestId("online-create-name")).toHaveValue("Player One");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageA.getByTestId("online-lobby")).toBeVisible();
    await expect
      .poll(() =>
        pageA.evaluate(() =>
          Object.entries(window.sessionStorage)
            .filter(([key]) => key.startsWith("riftbound.online.name"))
            .map(([, value]) => value),
        ),
      )
      .toContain("Player One");

    // Account C opens a room with only p1, leaving p2 open.
    const codeC = await createRoom(pageC);
    await expect(pageC.getByTestId("online-seat-p1").locator("strong")).toHaveText("E2E Player 2");
    await expect(pageC.getByTestId("online-seat-p2").locator("strong")).toHaveText(
      "Waiting for opponent",
    );

    // Same tab (pageA keeps its sessionStorage): swap the cookies to account B.
    const cookiesB = await authCookies(contextB);
    expect(cookiesB.length).toBeGreaterThan(0);
    await contextA.clearCookies();
    await contextA.addCookies(cookiesB);

    await pageA.goto(`/online/room/${codeC}`);
    await expect(pageA.getByTestId("online-lobby")).toBeVisible();
    const seatP2 = pageA.getByTestId("online-seat-p2");
    await expect(seatP2).toHaveAttribute("data-you", "true");
    await expect(seatP2.locator("strong")).toHaveText("E2E Player 1");
    await expect(seatP2).not.toContainText("Player One");
    await expect(pageC.getByTestId("online-seat-p2").locator("strong")).toHaveText("E2E Player 1");

    await testInfo.attach("account-switch-name-lobby", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
    await contextC.close().catch(() => undefined);
  }
});
